using System.Text.Json;
using Sumer.Server.Data;
using Sumer.Server.Infrastructure;

namespace Sumer.Server.Endpoints;

public record CardRequest(string? Holder, string? Last4, string? Brand, int? ExpMonth, int? ExpYear);

/// <summary>
/// Account verification for the mobile app: linking a bank card (display data only) and
/// identity verification (ID document photos + a live selfie checked by AI, then staff).
/// </summary>
public static class VerifyEndpoints
{
    public const long MaxImageBytes = 4 * 1024 * 1024;

    public static void MapVerifyEndpoints(this IEndpointRouteBuilder app, string uploadsDir)
    {
        var kycDir = Path.Combine(uploadsDir, "kyc");
        Directory.CreateDirectory(kycDir);

        var me = app.MapGroup("/api/me").AddEndpointFilter(async (ctx, next) =>
        {
            var id = ctx.HttpContext.RequestServices.GetRequiredService<Sessions>().Current(ctx.HttpContext, "user");
            if (id is null) return Results.Problem(statusCode: 401, title: "unauthenticated");
            ctx.HttpContext.Items["userId"] = id.Value;
            return await next(ctx);
        });

        // ---- Cards: the app validates the full number locally and sends only brand + last 4 digits + expiry.
        me.MapPost("/cards", (CardRequest req, Db db, HttpContext http) =>
        {
            var errors = new Dictionary<string, string[]>();
            var last4 = Validate.Clean(req.Last4, 4);
            var holder = Validate.Clean(req.Holder, 80);
            var brand = req.Brand is "visa" or "mastercard" or "qicard" or "other" ? req.Brand : "other";
            if (last4.Length != 4 || !last4.All(char.IsAsciiDigit)) errors["number"] = ["card"];
            if (holder.Length < 3) errors["holder"] = ["required"];
            var now = DateTime.UtcNow;
            if (req.ExpMonth is not (>= 1 and <= 12) || req.ExpYear is null ||
                new DateTime(req.ExpYear.Value, req.ExpMonth.Value, 1).AddMonths(1) <= now || req.ExpYear > now.Year + 20)
                errors["expiry"] = ["expiry"];
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            var userId = UserId(http);
            // One card per account keeps the flow simple: a new card replaces the old one.
            db.Execute("DELETE FROM cards WHERE user_id = $u", ("u", userId));
            db.Execute("INSERT INTO cards(user_id, brand, last4, exp_month, exp_year, holder) VALUES ($u, $b, $l, $m, $y, $h)",
                ("u", userId), ("b", brand), ("l", last4), ("m", req.ExpMonth), ("y", req.ExpYear), ("h", holder));
            return Results.Ok(AccountEndpoints.Profile(db, userId));
        }).RequireRateLimiting("forms");

        me.MapDelete("/cards", (Db db, HttpContext http) =>
        {
            db.Execute("DELETE FROM cards WHERE user_id = $u", ("u", UserId(http)));
            return Results.Ok(AccountEndpoints.Profile(db, UserId(http)));
        });

        // ---- Identity verification
        me.MapPost("/kyc", async (HttpRequest request, Db db, HttpContext http, AiVision ai, IConfiguration config, CancellationToken ct) =>
        {
            if (!request.HasFormContentType) return Results.BadRequest();
            var form = await request.ReadFormAsync(ct);
            var docType = form["docType"].ToString();
            if (docType is not ("national" or "passport" or "driver"))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["docType"] = ["required"] });

            var front = await ReadJpeg(form.Files.GetFile("front"), ct);
            var back = await ReadJpeg(form.Files.GetFile("back"), ct);
            var selfie = await ReadJpeg(form.Files.GetFile("selfie"), ct);
            if (front is null) return Results.ValidationProblem(new Dictionary<string, string[]> { ["front"] = ["image"] });
            if (selfie is null) return Results.ValidationProblem(new Dictionary<string, string[]> { ["selfie"] = ["image"] });
            if (docType == "national" && back is null)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["back"] = ["image"] });

            var userId = UserId(http);
            string Save(byte[] bytes, string tag)
            {
                var name = $"{userId}_{tag}_{Guid.NewGuid():N}.jpg";
                File.WriteAllBytes(Path.Combine(kycDir, name), bytes);
                return name;
            }
            var frontFile = Save(front, "front");
            var backFile = back is null ? null : Save(back, "back");
            var selfieFile = Save(selfie, "selfie");

            var fullName = db.Scalar<string>("SELECT full_name FROM users WHERE id = $id", ("id", userId)) ?? "";
            var docs = back is null ? new List<byte[]> { front } : [front, back];
            var result = await ai.CheckIdentity(docs, selfie, docType, fullName, ct);

            string status, verdict, reasonAr, reasonEn;
            if (result is { } r)
            {
                verdict = r.GetProperty("verdict").GetString() ?? "needs_review";
                reasonAr = r.GetProperty("reason_ar").GetString() ?? "";
                reasonEn = r.GetProperty("reason_en").GetString() ?? "";
                // AI-approved accounts are activated straight away; staff still compare the face with the ID photo.
                status = verdict switch
                {
                    "approved" when config.GetValue("Kyc:AutoApprove", true) => "approved",
                    "rejected" => "rejected",
                    _ => "review",
                };
            }
            else
            {
                verdict = ai.Enabled ? "error" : "unavailable";
                status = "review";
                reasonAr = "استلمنا صورك، وفريقنا راح يراجعها قريبًا.";
                reasonEn = "We received your photos; our team will review them shortly.";
            }

            db.Execute("""
                INSERT INTO kyc(user_id, doc_type, front_file, back_file, selfie_file, status, ai_verdict, ai_json, reason_ar, reason_en,
                                reviewed_at)
                VALUES ($u, $t, $f, $b, $s, $st, $v, $j, $ra, $re, CASE WHEN $st = 'review' THEN NULL ELSE datetime('now') END)
                """,
                ("u", userId), ("t", docType), ("f", frontFile), ("b", backFile), ("s", selfieFile), ("st", status),
                ("v", verdict), ("j", result?.GetRawText()), ("ra", reasonAr), ("re", reasonEn));
            if (status == "approved")
                db.Execute("UPDATE users SET status = 'verified' WHERE id = $u AND status = 'pending'", ("u", userId));

            return Results.Ok(AccountEndpoints.Profile(db, userId));
        }).DisableAntiforgery().RequireRateLimiting("forms");
    }

    public static void MapVerifyAdmin(this RouteGroupBuilder admin, string uploadsDir)
    {
        var kycDir = Path.Combine(uploadsDir, "kyc");

        admin.MapGet("/kyc", (string? status, Db db) => Results.Ok(db.Query("""
            SELECT k.id, k.user_id AS userId, u.full_name AS fullName, u.phone, k.doc_type AS docType, k.status,
                   k.ai_verdict AS aiVerdict, k.ai_json AS aiJson, k.reason_ar AS reasonAr, k.back_file IS NOT NULL AS hasBack,
                   k.created_at AS createdAt, k.reviewed_at AS reviewedAt
            FROM kyc k JOIN users u ON u.id = k.user_id
            WHERE $st = '' OR k.status = $st
            ORDER BY k.id DESC LIMIT 300
            """, ("st", Validate.Clean(status, 20)))));

        admin.MapGet("/kyc/{id:long}/{which}", (long id, string which, Db db) =>
        {
            var column = which switch { "front" => "front_file", "back" => "back_file", "selfie" => "selfie_file", _ => null };
            if (column is null) return Results.NotFound();
            var file = db.Scalar<string>($"SELECT {column} FROM kyc WHERE id = $id", ("id", id));
            var path = file is null ? null : Path.Combine(kycDir, Path.GetFileName(file));
            return path is not null && File.Exists(path) ? Results.File(path, "image/jpeg") : Results.NotFound();
        });

        admin.MapPatch("/kyc/{id:long}", (long id, StatusRequest req, Db db) =>
        {
            if (req.Status is not ("approved" or "rejected" or "review")) return Results.BadRequest();
            var userId = db.Scalar<long?>("SELECT user_id FROM kyc WHERE id = $id", ("id", id));
            if (userId is null) return Results.NotFound();
            var (ar, en) = req.Status switch
            {
                "approved" => ("تم توثيق حسابك. رحلة سعيدة!", "Your account is verified. Enjoy your ride!"),
                "rejected" => ("ما گدرنا نوثّق حسابك. ارفع صور أوضح لمستمسك ساري.", "We couldn't verify your account. Please upload clearer photos of a valid ID."),
                _ => ("طلبك قيد المراجعة.", "Your request is under review."),
            };
            db.Execute("UPDATE kyc SET status = $s, reason_ar = $ar, reason_en = $en, reviewed_at = datetime('now') WHERE id = $id",
                ("s", req.Status), ("ar", ar), ("en", en), ("id", id));
            if (req.Status == "approved")
                db.Execute("UPDATE users SET status = 'verified' WHERE id = $u AND status = 'pending'", ("u", userId));
            return Results.Ok(new { ok = true });
        });
    }

    /// <summary>The latest verification attempt and the linked card, for the profile.</summary>
    public static (Dictionary<string, object?>? Kyc, Dictionary<string, object?>? Card) Load(Db db, long userId) => (
        db.QuerySingle("""
            SELECT status, doc_type AS docType, reason_ar AS reasonAr, reason_en AS reasonEn, created_at AS createdAt
            FROM kyc WHERE user_id = $u ORDER BY id DESC LIMIT 1
            """, ("u", userId)),
        db.QuerySingle("SELECT brand, last4, exp_month AS expMonth, exp_year AS expYear, holder FROM cards WHERE user_id = $u",
            ("u", userId)));

    /// <summary>Reads an uploaded photo, accepting JPEG only (the app re-encodes every photo as JPEG).</summary>
    public static async Task<byte[]?> ReadJpeg(IFormFile? file, CancellationToken ct)
    {
        if (file is null || file.Length is 0 or > MaxImageBytes) return null;
        using var ms = new MemoryStream();
        await file.CopyToAsync(ms, ct);
        var bytes = ms.ToArray();
        return bytes.Length > 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF ? bytes : null;
    }

    private static long UserId(HttpContext http) => (long)http.Items["userId"]!;
}
