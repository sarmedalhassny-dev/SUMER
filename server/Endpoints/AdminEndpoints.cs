using System.Text.Json;
using Sumer.Server.Data;
using Sumer.Server.Infrastructure;

namespace Sumer.Server.Endpoints;

public record StatusRequest(string? Status);
public record ZoneRequest(string? NameAr, string? NameEn, string? NameKu, JsonElement? Geojson, bool? Active, int? Sort);
public record PlanUpdate(bool? Active, bool? Featured, int? PriceIqd, int? UnlockFeeIqd, int? PerMinuteIqd,
                         string? NameAr, string? NameEn, string? NameKu, string? DescAr, string? DescEn, string? DescKu);

public static class AdminEndpoints
{
    public static void MapAdminEndpoints(this IEndpointRouteBuilder app, string uploadsDir)
    {
        app.MapPost("/api/admin/login", (LoginRequest req, Db db, Sessions sessions, HttpContext http) =>
        {
            var row = db.QuerySingle("SELECT id, password_hash AS hash FROM admins WHERE username = $u",
                ("u", Validate.Clean(req.Identity, 80)));
            if (row is null || !Passwords.Verify(req.Password ?? "", (string)row["hash"]!))
                return Results.Problem(statusCode: 401, title: "invalid_credentials");
            sessions.SignIn(http, "admin", (long)row["id"]!);
            return Results.Ok(new { ok = true });
        }).RequireRateLimiting("auth");

        var admin = app.MapGroup("/api/admin").AddEndpointFilter(async (ctx, next) =>
        {
            var sessions = ctx.HttpContext.RequestServices.GetRequiredService<Sessions>();
            var id = sessions.Current(ctx.HttpContext, "admin") ?? LocalAdmin(ctx.HttpContext);
            if (id is null) return Results.Problem(statusCode: 401, title: "unauthenticated");
            ctx.HttpContext.Items["adminId"] = id.Value;
            return await next(ctx);
        });

        admin.MapPost("/logout", (Sessions sessions, HttpContext http) =>
        {
            sessions.SignOut(http, "admin");
            return Results.Ok(new { ok = true });
        });

        admin.MapGet("/me", (Db db, HttpContext http) =>
        {
            var me = db.QuerySingle("SELECT id, username FROM admins WHERE id = $id", ("id", (long)http.Items["adminId"]!));
            me!["localMode"] = LocalAdmin(http) is not null;
            return Results.Ok(me);
        });

        admin.MapPost("/password", (ChangePasswordRequest req, Db db, Sessions sessions, HttpContext http) =>
        {
            var id = (long)http.Items["adminId"]!;
            var hash = db.Scalar<string>("SELECT password_hash FROM admins WHERE id = $id", ("id", id))!;
            if (!Passwords.Verify(req.CurrentPassword ?? "", hash))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["currentPassword"] = ["wrong"] });
            if ((req.NewPassword ?? "").Length is < 10 or > 128)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["newPassword"] = ["password"] });
            db.Execute("UPDATE admins SET password_hash = $h WHERE id = $id", ("h", Passwords.Hash(req.NewPassword!)), ("id", id));
            sessions.RevokeAll("admin", id, keep: http);
            return Results.Ok(new { ok = true });
        });

        admin.MapGet("/stats", (Db db) => Results.Ok(new
        {
            users = db.Scalar<long>("SELECT COUNT(*) FROM users"),
            usersPending = db.Scalar<long>("SELECT COUNT(*) FROM users WHERE status = 'pending'"),
            subscriptionsActive = db.Scalar<long>("SELECT COUNT(*) FROM subscriptions WHERE status = 'active'"),
            subscriptionsPending = db.Scalar<long>("SELECT COUNT(*) FROM subscriptions WHERE status = 'pending'"),
            documentsPending = db.Scalar<long>("SELECT COUNT(*) FROM documents WHERE status = 'pending'"),
            leadsNew = db.Scalar<long>("SELECT COUNT(*) FROM leads WHERE status = 'new'"),
            zonesActive = db.Scalar<long>("SELECT COUNT(*) FROM zones WHERE active = 1"),
            kycReview = db.Scalar<long>("SELECT COUNT(*) FROM kyc WHERE status = 'review'"),
            parkingReview = db.Scalar<long>("SELECT COUNT(*) FROM parking_checks WHERE ai_status <> 'approved' AND created_at >= date('now', '-7 days')"),
            issuesNew = db.Scalar<long>("SELECT COUNT(*) FROM issues WHERE status = 'new'"),
            stationsActive = db.Scalar<long>("SELECT COUNT(*) FROM stations WHERE active = 1"),
            powerbanksAvailable = db.Scalar<long>("SELECT COALESCE(SUM(available), 0) FROM stations WHERE active = 1"),
            chargersActive = db.Scalar<long>("SELECT COUNT(*) FROM charger_rentals WHERE status = 'active'"),
            scootersAvailable = db.Scalar<long>("SELECT COUNT(*) FROM scooters WHERE status = 'available'"),
            ridesActive = db.Scalar<long>("SELECT COUNT(*) FROM rides WHERE status = 'active'"),
            ridesToday = db.Scalar<long>("SELECT COUNT(*) FROM rides WHERE started_at >= date('now')"),
            monthlyRevenueIqd = db.Scalar<long>("""
                SELECT COALESCE(SUM(p.price_iqd), 0) FROM subscriptions s JOIN plans p ON p.code = s.plan_code
                WHERE s.status = 'active'
                """),
            signupsByDay = db.Query("""
                SELECT date(created_at) AS day, COUNT(*) AS count FROM users
                WHERE created_at >= date('now', '-13 days') GROUP BY day ORDER BY day
                """),
        }));

        // ---- Users ----
        admin.MapGet("/users", (string? q, Db db) => Results.Ok(db.Query("""
            SELECT u.id, u.full_name AS fullName, u.phone, u.email, u.status, u.created_at AS createdAt,
                   (SELECT plan_code FROM subscriptions WHERE user_id = u.id ORDER BY id DESC LIMIT 1) AS lastPlan,
                   (SELECT COUNT(*) FROM documents WHERE user_id = u.id) AS documents
            FROM users u
            WHERE $q = '' OR u.full_name LIKE '%' || $q || '%' OR u.phone LIKE '%' || $q || '%' OR u.email LIKE '%' || $q || '%'
            ORDER BY u.id DESC LIMIT 500
            """, ("q", Validate.Clean(q, 80)))));

        admin.MapPatch("/users/{id:long}", (long id, StatusRequest req, Db db, Sessions sessions) =>
        {
            if (req.Status is not ("pending" or "verified" or "blocked")) return Results.BadRequest();
            var changed = db.Execute("UPDATE users SET status = $s WHERE id = $id", ("s", req.Status), ("id", id));
            if (req.Status == "blocked") sessions.RevokeAll("user", id);
            return changed == 0 ? Results.NotFound() : Results.Ok(new { ok = true });
        });

        admin.MapDelete("/users/{id:long}", (long id, Db db) =>
        {
            foreach (var doc in db.Query("SELECT stored_name AS s FROM documents WHERE user_id = $id", ("id", id)))
            {
                TryDelete(Path.Combine(uploadsDir, (string)doc["s"]!));
            }
            db.Execute("DELETE FROM sessions WHERE kind = 'user' AND subject_id = $id", ("id", id));
            return db.Execute("DELETE FROM users WHERE id = $id", ("id", id)) == 0 ? Results.NotFound() : Results.Ok(new { ok = true });
        });

        // ---- Subscriptions ----
        admin.MapGet("/subscriptions", (string? status, Db db) => Results.Ok(db.Query("""
            SELECT s.id, s.user_id AS userId, u.full_name AS fullName, u.phone, s.plan_code AS planCode,
                   p.name_ar AS planNameAr, p.name_en AS planNameEn, p.price_iqd AS priceIqd,
                   s.payment_method AS paymentMethod, s.status, s.starts_at AS startsAt, s.ends_at AS endsAt,
                   s.created_at AS createdAt
            FROM subscriptions s JOIN users u ON u.id = s.user_id JOIN plans p ON p.code = s.plan_code
            WHERE $st = '' OR s.status = $st
            ORDER BY s.id DESC LIMIT 500
            """, ("st", Validate.Clean(status, 20)))));

        admin.MapPatch("/subscriptions/{id:long}", (long id, StatusRequest req, Db db) =>
        {
            int changed = req.Status switch
            {
                // Activating starts a fresh 30-day period.
                "active" => db.Execute("""
                    UPDATE subscriptions SET status = 'active', starts_at = datetime('now'), ends_at = datetime('now', '+30 days')
                    WHERE id = $id
                    """, ("id", id)),
                "pending" or "cancelled" or "expired" =>
                    db.Execute("UPDATE subscriptions SET status = $s WHERE id = $id", ("s", req.Status), ("id", id)),
                _ => -1,
            };
            return changed switch { -1 => Results.BadRequest(), 0 => Results.NotFound(), _ => Results.Ok(new { ok = true }) };
        });

        // ---- Documents ----
        admin.MapGet("/documents", (string? status, Db db) => Results.Ok(db.Query("""
            SELECT d.id, d.user_id AS userId, u.full_name AS fullName, u.phone, d.doc_type AS docType,
                   d.original_name AS originalName, d.content_type AS contentType, d.size_bytes AS sizeBytes,
                   d.status, d.created_at AS createdAt, d.reviewed_at AS reviewedAt
            FROM documents d JOIN users u ON u.id = d.user_id
            WHERE $st = '' OR d.status = $st
            ORDER BY d.id DESC LIMIT 500
            """, ("st", Validate.Clean(status, 20)))));

        admin.MapGet("/documents/{id:long}/file", (long id, Db db) =>
        {
            var doc = db.QuerySingle("SELECT stored_name AS s, content_type AS c FROM documents WHERE id = $id", ("id", id));
            if (doc is null) return Results.NotFound();
            var path = Path.Combine(uploadsDir, (string)doc["s"]!);
            return File.Exists(path) ? Results.File(path, (string)doc["c"]!) : Results.NotFound();
        });

        admin.MapPatch("/documents/{id:long}", (long id, StatusRequest req, Db db) =>
        {
            if (req.Status is not ("pending" or "approved" or "rejected")) return Results.BadRequest();
            var userId = db.Scalar<long?>("SELECT user_id FROM documents WHERE id = $id", ("id", id));
            if (userId is null) return Results.NotFound();
            db.Execute("UPDATE documents SET status = $s, reviewed_at = datetime('now') WHERE id = $id", ("s", req.Status), ("id", id));
            // An approved ID verifies the account (unless it was blocked).
            if (req.Status == "approved")
                db.Execute("UPDATE users SET status = 'verified' WHERE id = $u AND status = 'pending'", ("u", userId));
            return Results.Ok(new { ok = true });
        });

        // ---- Leads ----
        admin.MapGet("/leads", (string? status, Db db) => Results.Ok(db.Query("""
            SELECT id, kind, name, company, phone, email, city, fleet_size AS fleetSize, message, status, created_at AS createdAt
            FROM leads WHERE $st = '' OR status = $st ORDER BY id DESC LIMIT 500
            """, ("st", Validate.Clean(status, 20)))));

        admin.MapPatch("/leads/{id:long}", (long id, StatusRequest req, Db db) =>
        {
            if (req.Status is not ("new" or "contacted" or "closed")) return Results.BadRequest();
            return db.Execute("UPDATE leads SET status = $s WHERE id = $id", ("s", req.Status), ("id", id)) == 0
                ? Results.NotFound() : Results.Ok(new { ok = true });
        });

        admin.MapDelete("/leads/{id:long}", (long id, Db db) =>
            db.Execute("DELETE FROM leads WHERE id = $id", ("id", id)) == 0 ? Results.NotFound() : Results.Ok(new { ok = true }));

        // ---- Zones ----
        admin.MapGet("/zones", (Db db) => Results.Ok(PublicEndpoints.LoadZones(db, onlyActive: false)));

        admin.MapPost("/zones", (ZoneRequest req, Db db) =>
        {
            var nameAr = Validate.Clean(req.NameAr, 120);
            if (nameAr.Length == 0) return Results.ValidationProblem(new Dictionary<string, string[]> { ["nameAr"] = ["required"] });
            var id = db.Insert("""
                INSERT INTO zones(name_ar, name_en, name_ku, geojson, active, sort)
                VALUES ($ar, $en, $ku, $geo, $active, COALESCE($sort, (SELECT COALESCE(MAX(sort), 0) + 1 FROM zones)))
                """,
                ("ar", nameAr), ("en", Fallback(req.NameEn, nameAr)), ("ku", Fallback(req.NameKu, nameAr)),
                ("geo", GeoText(req.Geojson)), ("active", req.Active == false ? 0 : 1), ("sort", req.Sort));
            return Results.Ok(new { id });
        });

        admin.MapPut("/zones/{id:long}", (long id, ZoneRequest req, Db db) =>
        {
            var current = db.QuerySingle("SELECT name_ar, name_en, name_ku, geojson, active, sort FROM zones WHERE id = $id", ("id", id));
            if (current is null) return Results.NotFound();
            db.Execute("""
                UPDATE zones SET name_ar = $ar, name_en = $en, name_ku = $ku, geojson = $geo, active = $active, sort = $sort,
                                 updated_at = datetime('now')
                WHERE id = $id
                """,
                ("id", id),
                ("ar", Fallback(req.NameAr, (string)current["name_ar"]!)),
                ("en", Fallback(req.NameEn, (string)current["name_en"]!)),
                ("ku", Fallback(req.NameKu, (string)current["name_ku"]!)),
                ("geo", req.Geojson is null ? current["geojson"] : GeoText(req.Geojson)),
                ("active", req.Active is null ? current["active"] : req.Active.Value ? 1 : 0),
                ("sort", req.Sort ?? current["sort"]));
            return Results.Ok(new { ok = true });
        });

        admin.MapDelete("/zones/{id:long}", (long id, Db db) =>
            db.Execute("DELETE FROM zones WHERE id = $id", ("id", id)) == 0 ? Results.NotFound() : Results.Ok(new { ok = true }));

        // ---- Plans ----
        admin.MapGet("/plans", (Db db) => Results.Ok(PublicEndpoints.LoadPlans(db, onlyActive: false)));

        admin.MapPut("/plans/{code}", (string code, PlanUpdate req, Db db) =>
        {
            var changed = db.Execute("""
                UPDATE plans SET
                    active = COALESCE($active, active), featured = COALESCE($featured, featured),
                    price_iqd = COALESCE($price, price_iqd), unlock_fee_iqd = COALESCE($unlock, unlock_fee_iqd),
                    per_minute_iqd = COALESCE($perMin, per_minute_iqd),
                    name_ar = COALESCE(NULLIF($nar, ''), name_ar), name_en = COALESCE(NULLIF($nen, ''), name_en),
                    name_ku = COALESCE(NULLIF($nku, ''), name_ku), desc_ar = COALESCE(NULLIF($dar, ''), desc_ar),
                    desc_en = COALESCE(NULLIF($den, ''), desc_en), desc_ku = COALESCE(NULLIF($dku, ''), desc_ku)
                WHERE code = $code
                """,
                ("code", code), ("active", Bool(req.Active)), ("featured", Bool(req.Featured)),
                ("price", req.PriceIqd), ("unlock", req.UnlockFeeIqd), ("perMin", req.PerMinuteIqd),
                ("nar", Validate.Clean(req.NameAr, 80)), ("nen", Validate.Clean(req.NameEn, 80)), ("nku", Validate.Clean(req.NameKu, 80)),
                ("dar", Validate.Clean(req.DescAr, 400)), ("den", Validate.Clean(req.DescEn, 400)), ("dku", Validate.Clean(req.DescKu, 400)));
            return changed == 0 ? Results.NotFound() : Results.Ok(new { ok = true });
        });

        // ---- Settings ----
        admin.MapGet("/settings", (Db db) => Results.Ok(PublicEndpoints.LoadSettings(db)));

        admin.MapPut("/settings", (Dictionary<string, string> values, Db db) =>
        {
            var allowed = Schema.DefaultSettings.Select(s => s.Key).ToHashSet();
            var updates = values.Where(v => allowed.Contains(v.Key))
                                .ToDictionary(v => v.Key, v => Validate.Clean(v.Value, 300));
            var invalid = updates
                .Where(u => u.Key.EndsWith("_url") && u.Value.Length > 0 &&
                            !(Uri.TryCreate(u.Value, UriKind.Absolute, out var uri) && uri.Scheme is "https" or "http"))
                .ToDictionary(u => u.Key, _ => new[] { "url" });
            if (invalid.Count > 0) return Results.ValidationProblem(invalid);

            foreach (var (key, clean) in updates)
            {
                db.Execute("INSERT INTO settings(key, value) VALUES ($k, $v) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    ("k", key), ("v", clean));
            }
            return Results.Ok(PublicEndpoints.LoadSettings(db));
        });

        // ---- Stations, scooters, rides, charger rentals ----
        admin.MapMobilityAdmin(uploadsDir);
        admin.MapVerifyAdmin(uploadsDir);
    }

    /// <summary>
    /// When Admin:LocalAccessWithoutLogin is on, requests made on this computer (loopback address
    /// AND a localhost Host header) open the dashboard without a password. Remote requests always need a login.
    /// </summary>
    private static long? LocalAdmin(HttpContext http)
    {
        var config = http.RequestServices.GetRequiredService<IConfiguration>();
        if (!config.GetValue("Admin:LocalAccessWithoutLogin", false)) return null;
        var ip = http.Connection.RemoteIpAddress;
        var host = http.Request.Host.Host;
        var isLocal = ip is not null && System.Net.IPAddress.IsLoopback(ip) &&
                      (host == "localhost" || host == "127.0.0.1" || host == "[::1]" || host == "::1");
        if (!isLocal || http.Request.Headers.ContainsKey("X-Forwarded-For")) return null;
        return http.RequestServices.GetRequiredService<Db>().Scalar<long?>("SELECT MIN(id) FROM admins");
    }

    private static string Fallback(string? value, string fallback) =>
        Validate.Clean(value, 120) is { Length: > 0 } v ? v : fallback;

    private static object? Bool(bool? value) => value is null ? null : value.Value ? 1 : 0;

    private static string? GeoText(JsonElement? geo) =>
        geo is { ValueKind: JsonValueKind.Object } g ? g.GetRawText() : null;

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch (IOException) { }
    }
}
