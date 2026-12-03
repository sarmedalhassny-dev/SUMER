using Sumer.Server.Data;
using Sumer.Server.Infrastructure;

namespace Sumer.Server.Endpoints;

public record RegisterRequest(string? FullName, string? Phone, string? Email, string? Password,
                              string? Plan, string? PaymentMethod, bool AcceptTerms);
public record LoginRequest(string? Identity, string? Password);
public record SubscribeRequest(string? Plan, string? PaymentMethod);
public record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);

public static class AccountEndpoints
{
    public static readonly string[] PaymentMethods = ["zaincash", "qicard", "fib", "visa", "cash"];
    private static readonly string[] DocTypes = ["national", "driver", "passport"];
    private static readonly Dictionary<string, string[]> AllowedUploads = new()
    {
        ["image/jpeg"] = [".jpg", ".jpeg"],
        ["image/png"] = [".png"],
        ["image/webp"] = [".webp"],
        ["application/pdf"] = [".pdf"],
    };
    private const long MaxUploadBytes = 5 * 1024 * 1024;

    public static void MapAccountEndpoints(this IEndpointRouteBuilder app, string uploadsDir)
    {
        var auth = app.MapGroup("/api/auth").RequireRateLimiting("auth");

        auth.MapPost("/register", (RegisterRequest req, Db db, Sessions sessions, HttpContext http) =>
        {
            var errors = new Dictionary<string, string[]>();
            var fullName = Validate.Clean(req.FullName, 120);
            var email = Validate.Clean(req.Email, 160).ToLowerInvariant();
            var phone = Validate.NormalizeIraqiPhone(req.Phone);
            var password = req.Password ?? "";
            var plan = req.Plan ?? "";
            var payment = req.PaymentMethod ?? "";

            if (fullName.Length < 3) errors["fullName"] = ["required"];
            if (phone is null) errors["phone"] = ["phone"];
            if (!Validate.IsEmail(email)) errors["email"] = ["email"];
            if (password.Length < 8 || password.Length > 128) errors["password"] = ["password"];
            if (!req.AcceptTerms) errors["terms"] = ["required"];
            // The mobile app signs up without a plan (pay as you go); the website always picks one.
            var withPlan = plan.Length > 0 || !Sessions.IsMobile(http);
            if (withPlan && db.Scalar<long>("SELECT COUNT(*) FROM plans WHERE code = $c AND active = 1 AND subscribable = 1", ("c", plan)) == 0)
                errors["plan"] = ["plan"];
            if (withPlan && !PaymentMethods.Contains(payment)) errors["paymentMethod"] = ["required"];

            if (errors.Count == 0)
            {
                if (db.Scalar<long>("SELECT COUNT(*) FROM users WHERE email = $e", ("e", email)) > 0) errors["email"] = ["taken"];
                if (db.Scalar<long>("SELECT COUNT(*) FROM users WHERE phone = $p", ("p", phone)) > 0) errors["phone"] = ["taken"];
            }
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            long userId = 0;
            db.Transaction((conn, tx) =>
            {
                using (var cmd = Db.Build(conn, """
                    INSERT INTO users(full_name, phone, email, password_hash) VALUES ($n, $p, $e, $h);
                    SELECT last_insert_rowid();
                    """, [("n", fullName), ("p", phone), ("e", email), ("h", Passwords.Hash(password))], tx))
                {
                    userId = Convert.ToInt64(cmd.ExecuteScalar());
                }
                if (!withPlan) return;
                using var sub = Db.Build(conn,
                    "INSERT INTO subscriptions(user_id, plan_code, payment_method) VALUES ($u, $plan, $pay)",
                    [("u", userId), ("plan", plan), ("pay", payment)], tx);
                sub.ExecuteNonQuery();
            });

            var token = sessions.SignIn(http, "user", userId);
            return Results.Ok(Profile(db, userId, token));
        });

        auth.MapPost("/login", (LoginRequest req, Db db, Sessions sessions, HttpContext http) =>
        {
            var identity = Validate.Clean(req.Identity, 160);
            var phone = Validate.NormalizeIraqiPhone(identity);
            var row = db.QuerySingle(
                "SELECT id, password_hash AS hash, status FROM users WHERE email = $e OR phone = $p",
                ("e", identity.ToLowerInvariant()), ("p", phone ?? "-"));

            if (row is null || !Passwords.Verify(req.Password ?? "", (string)row["hash"]!))
                return Results.Problem(statusCode: 401, title: "invalid_credentials");
            if ((string)row["status"]! == "blocked")
                return Results.Problem(statusCode: 403, title: "blocked");

            var id = (long)row["id"]!;
            var token = sessions.SignIn(http, "user", id);
            return Results.Ok(Profile(db, id, token));
        });

        auth.MapPost("/logout", (Sessions sessions, HttpContext http) =>
        {
            sessions.SignOut(http, "user");
            return Results.Ok(new { ok = true });
        });

        var me = app.MapGroup("/api/me").AddEndpointFilter(async (ctx, next) =>
        {
            var sessions = ctx.HttpContext.RequestServices.GetRequiredService<Sessions>();
            var id = sessions.Current(ctx.HttpContext, "user");
            if (id is null) return Results.Problem(statusCode: 401, title: "unauthenticated");
            ctx.HttpContext.Items["userId"] = id.Value;
            return await next(ctx);
        });

        me.MapGet("/", (Db db, HttpContext http) => Results.Ok(Profile(db, UserId(http))));

        me.MapPost("/subscriptions", (SubscribeRequest req, Db db, HttpContext http) =>
        {
            var userId = UserId(http);
            if (db.Scalar<long>("SELECT COUNT(*) FROM plans WHERE code = $c AND active = 1 AND subscribable = 1", ("c", req.Plan ?? "")) == 0)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["plan"] = ["plan"] });
            if (!PaymentMethods.Contains(req.PaymentMethod ?? ""))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["paymentMethod"] = ["required"] });
            if (db.Scalar<long>("SELECT COUNT(*) FROM subscriptions WHERE user_id = $u AND status IN ('pending','active')", ("u", userId)) > 0)
                return Results.Problem(statusCode: 409, title: "subscription_exists");

            db.Execute("INSERT INTO subscriptions(user_id, plan_code, payment_method) VALUES ($u, $p, $m)",
                ("u", userId), ("p", req.Plan), ("m", req.PaymentMethod));
            return Results.Ok(Profile(db, userId));
        });

        me.MapPost("/subscriptions/{id:long}/cancel", (long id, Db db, HttpContext http) =>
        {
            var changed = db.Execute(
                "UPDATE subscriptions SET status = 'cancelled' WHERE id = $id AND user_id = $u AND status IN ('pending','active')",
                ("id", id), ("u", UserId(http)));
            return changed == 0 ? Results.NotFound() : Results.Ok(Profile(db, UserId(http)));
        });

        me.MapPost("/documents", async (HttpRequest request, Db db, HttpContext http) =>
        {
            if (!request.HasFormContentType) return Results.BadRequest();
            var form = await request.ReadFormAsync();
            var docType = form["docType"].ToString();
            var file = form.Files.GetFile("file");

            if (!DocTypes.Contains(docType))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["docType"] = ["required"] });
            if (file is null || file.Length == 0)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["file"] = ["required"] });
            if (file.Length > MaxUploadBytes)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["file"] = ["too_large"] });

            var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (!AllowedUploads.TryGetValue(file.ContentType, out var exts) || !exts.Contains(ext) || !await LooksLike(file, file.ContentType))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["file"] = ["type"] });

            var userId = UserId(http);
            var stored = $"{userId}_{Guid.NewGuid():N}{ext}";
            await using (var output = File.Create(Path.Combine(uploadsDir, stored)))
            {
                await file.CopyToAsync(output);
            }

            db.Execute("""
                INSERT INTO documents(user_id, doc_type, original_name, stored_name, content_type, size_bytes)
                VALUES ($u, $t, $o, $s, $c, $n)
                """,
                ("u", userId), ("t", docType), ("o", Validate.Clean(Path.GetFileName(file.FileName), 160)),
                ("s", stored), ("c", file.ContentType), ("n", file.Length));
            return Results.Ok(Profile(db, userId));
        }).DisableAntiforgery().RequireRateLimiting("forms");

        me.MapPost("/password", (ChangePasswordRequest req, Db db, Sessions sessions, HttpContext http) =>
        {
            var userId = UserId(http);
            var hash = db.Scalar<string>("SELECT password_hash FROM users WHERE id = $id", ("id", userId))!;
            if (!Passwords.Verify(req.CurrentPassword ?? "", hash))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["currentPassword"] = ["wrong"] });
            if ((req.NewPassword ?? "").Length is < 8 or > 128)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["newPassword"] = ["password"] });

            db.Execute("UPDATE users SET password_hash = $h WHERE id = $id", ("h", Passwords.Hash(req.NewPassword!)), ("id", userId));
            sessions.RevokeAll("user", userId, keep: http);
            return Results.Ok(new { ok = true });
        }).RequireRateLimiting("auth");
    }

    private static long UserId(HttpContext http) => (long)http.Items["userId"]!;

    public static Dictionary<string, object?> Profile(Db db, long userId, string? token = null)
    {
        var user = db.QuerySingle(
            "SELECT id, full_name AS fullName, phone, email, status, created_at AS createdAt FROM users WHERE id = $id",
            ("id", userId));
        var subscriptions = db.Query("""
            SELECT s.id, s.plan_code AS planCode, p.name_ar AS planNameAr, p.name_en AS planNameEn, p.name_ku AS planNameKu,
                   p.price_iqd AS priceIqd, s.payment_method AS paymentMethod, s.status, s.starts_at AS startsAt,
                   s.ends_at AS endsAt, s.created_at AS createdAt
            FROM subscriptions s JOIN plans p ON p.code = s.plan_code
            WHERE s.user_id = $id ORDER BY s.id DESC
            """, ("id", userId));
        var documents = db.Query("""
            SELECT id, doc_type AS docType, original_name AS originalName, status, created_at AS createdAt
            FROM documents WHERE user_id = $id ORDER BY id DESC
            """, ("id", userId));
        var profile = new Dictionary<string, object?>
        {
            ["user"] = user,
            ["subscriptions"] = subscriptions,
            ["documents"] = documents,
            ["balanceIqd"] = MobilityEndpoints.Balance(db, userId),
            ["activeRide"] = MobilityEndpoints.ActiveRide(db, userId),
            ["activeRental"] = MobilityEndpoints.ActiveRental(db, userId),
            ["reservation"] = MobilityEndpoints.ActiveReservation(db, userId),
        };
        var (kyc, card) = VerifyEndpoints.Load(db, userId);
        profile["kyc"] = kyc;
        profile["card"] = card;
        if (token is not null) profile["token"] = token;
        return profile;
    }

    /// <summary>Checks the file signature so a renamed executable cannot pass as an image.</summary>
    private static async Task<bool> LooksLike(IFormFile file, string contentType)
    {
        var head = new byte[12];
        await using var stream = file.OpenReadStream();
        var read = await stream.ReadAsync(head);
        if (read < 4) return false;
        return contentType switch
        {
            "image/jpeg" => head[0] == 0xFF && head[1] == 0xD8,
            "image/png" => head[0] == 0x89 && head[1] == 0x50 && head[2] == 0x4E && head[3] == 0x47,
            "application/pdf" => head[0] == 0x25 && head[1] == 0x50 && head[2] == 0x44 && head[3] == 0x46,
            "image/webp" => read >= 12 && head[0] == 0x52 && head[1] == 0x49 && head[8] == 0x57 && head[9] == 0x45,
            _ => false,
        };
    }
}
