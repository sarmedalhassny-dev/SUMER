using Sumer.Server.Data;
using Sumer.Server.Infrastructure;

namespace Sumer.Server.Endpoints;

public record StartRideRequest(string? ScooterCode);
public record IssueRequest(string? Kind, string? ScooterCode, string? Note);
public record StationRequest(long? StationId, string? StationCode);
public record TopUpRequest(int? AmountIqd, string? Method);
public record StationUpsert(string? Code, string? VenueType, string? NameAr, string? NameEn, string? NameKu,
                            string? AddressAr, string? AddressEn, string? AddressKu, double? Lat, double? Lng,
                            int? SlotsTotal, int? Available, string? Hours, bool? Active, int? Sort);
public record ScooterUpsert(string? Code, double? Lat, double? Lng, int? Battery, string? Status);

/// <summary>
/// Scooter rides, portable-charger (power bank) rentals and the rider wallet.
/// Used by the mobile app; the website reads the public station/scooter lists.
/// </summary>
public static class MobilityEndpoints
{
    private const int MinBatteryToRide = 15;
    private const int UnlimitedRideMinutes = 45;

    public static void MapMobilityEndpoints(this IEndpointRouteBuilder app, string uploadsDir)
    {
        var parkingDir = Path.Combine(uploadsDir, "parking");
        Directory.CreateDirectory(parkingDir);

        // ---------- Public ----------
        app.MapGet("/api/stations", (Db db) => Results.Ok(LoadStations(db, onlyActive: true)));
        // Reserved scooters are hidden from everyone (the rider holding the reservation sees it via /api/me).
        app.MapGet("/api/scooters", (Db db) => Results.Ok(db.Query("""
            SELECT code, lat, lng, battery FROM scooters
            WHERE status = 'available' AND battery >= $min
              AND id NOT IN (SELECT scooter_id FROM reservations WHERE expires_at > datetime('now'))
            ORDER BY code
            """, ("min", MinBatteryToRide))));

        // ---------- Signed-in rider ----------
        var me = app.MapGroup("/api/me").AddEndpointFilter(async (ctx, next) =>
        {
            var sessions = ctx.HttpContext.RequestServices.GetRequiredService<Sessions>();
            var id = sessions.Current(ctx.HttpContext, "user");
            if (id is null) return Results.Problem(statusCode: 401, title: "unauthenticated");
            ctx.HttpContext.Items["userId"] = id.Value;
            return await next(ctx);
        });

        // Wallet
        me.MapGet("/wallet", (Db db, HttpContext http) =>
        {
            var userId = UserId(http);
            return Results.Ok(new
            {
                balanceIqd = Balance(db, userId),
                transactions = db.Query("""
                    SELECT id, amount_iqd AS amountIqd, kind, method, ref_id AS refId, created_at AS createdAt
                    FROM wallet_tx WHERE user_id = $u ORDER BY id DESC LIMIT 100
                    """, ("u", userId)),
            });
        });

        me.MapPost("/wallet/topup", (TopUpRequest req, Db db, HttpContext http, IConfiguration config) =>
        {
            var amount = req.AmountIqd ?? 0;
            if (amount is < 1000 or > 500_000)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["amountIqd"] = ["range"] });
            if (req.Method is not ("zaincash" or "qicard" or "fib" or "visa"))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["method"] = ["required"] });
            // Until a payment gateway (ZainCash / Qi / FIB) is connected, top-ups are credited directly in demo mode.
            if (!config.GetValue("Payments:DemoTopUp", true))
                return Results.Problem(statusCode: 501, title: "payment_gateway_not_configured");

            var userId = UserId(http);
            db.Execute("INSERT INTO wallet_tx(user_id, amount_iqd, kind, method) VALUES ($u, $a, 'topup', $m)",
                ("u", userId), ("a", amount), ("m", req.Method));
            return Results.Ok(new { balanceIqd = Balance(db, userId) });
        }).RequireRateLimiting("forms");

        // Rides
        me.MapGet("/rides", (Db db, HttpContext http) => Results.Ok(db.Query("""
            SELECT r.id, s.code AS scooterCode, r.plan_code AS planCode, r.status, r.started_at AS startedAt,
                   r.ended_at AS endedAt, r.minutes, r.cost_iqd AS costIqd
            FROM rides r JOIN scooters s ON s.id = r.scooter_id
            WHERE r.user_id = $u ORDER BY r.id DESC LIMIT 100
            """, ("u", UserId(http)))));

        me.MapPost("/rides/start", (StartRideRequest req, Db db, HttpContext http, IConfiguration config) =>
        {
            var userId = UserId(http);
            if (Blocked(db, userId)) return Results.Problem(statusCode: 403, title: "blocked");
            if (ActiveRide(db, userId) is not null) return Results.Problem(statusCode: 409, title: "ride_active");
            if (VerificationProblem(db, userId, config) is { } problem) return problem;

            var code = NormalizeCode(req.ScooterCode, "SM-");
            var scooter = db.QuerySingle("SELECT id, status, battery FROM scooters WHERE code = $c", ("c", code));
            if (scooter is null) return Results.Problem(statusCode: 404, title: "scooter_not_found");
            if ((string)scooter["status"]! != "available") return Results.Problem(statusCode: 409, title: "scooter_unavailable");
            if (Convert.ToInt32(scooter["battery"]) < MinBatteryToRide) return Results.Problem(statusCode: 409, title: "scooter_low_battery");
            if (db.Scalar<long>("SELECT COUNT(*) FROM reservations WHERE scooter_id = $s AND user_id <> $u AND expires_at > datetime('now')",
                    ("s", scooter["id"]), ("u", userId)) > 0)
                return Results.Problem(statusCode: 409, title: "scooter_reserved");

            var plan = CurrentPlan(db, userId);
            if (plan.Code == "payg" && Balance(db, userId) < plan.UnlockFee + plan.PerMinute * 10)
                return Results.Problem(statusCode: 402, title: "insufficient_balance");

            var started = false;
            db.Transaction((conn, tx) =>
            {
                using var lockScooter = Db.Build(conn,
                    "UPDATE scooters SET status = 'in_use', updated_at = datetime('now') WHERE id = $id AND status = 'available'",
                    [("id", scooter["id"])], tx);
                if (lockScooter.ExecuteNonQuery() == 0) return;
                using var insert = Db.Build(conn, "INSERT INTO rides(user_id, scooter_id, plan_code) VALUES ($u, $s, $p)",
                    [("u", userId), ("s", scooter["id"]), ("p", plan.Code)], tx);
                insert.ExecuteNonQuery();
                using var release = Db.Build(conn, "DELETE FROM reservations WHERE user_id = $u", [("u", userId)], tx);
                release.ExecuteNonQuery();
                started = true;
            });
            return started ? Results.Ok(AccountEndpoints.Profile(db, userId)) : Results.Problem(statusCode: 409, title: "scooter_unavailable");
        });

        // Ending a ride: the rider must be inside a service zone and send a photo of the parked, locked scooter.
        // The photo is checked by AI; a rejected photo can be retaken, or sent for staff review with force=true.
        me.MapPost("/rides/end", async (HttpRequest request, Db db, HttpContext http, AiVision ai, CancellationToken ct) =>
        {
            var userId = UserId(http);
            var ride = db.QuerySingle("""
                SELECT r.id, r.scooter_id AS scooterId, r.plan_code AS planCode,
                       CAST((julianday('now') - julianday(r.started_at)) * 86400 AS INTEGER) AS seconds
                FROM rides r WHERE r.user_id = $u AND r.status = 'active'
                """, ("u", userId));
            if (ride is null) return Results.Problem(statusCode: 404, title: "no_active_ride");
            if (!request.HasFormContentType) return Results.BadRequest();

            var form = await request.ReadFormAsync(ct);
            double? lat = double.TryParse(form["lat"], System.Globalization.CultureInfo.InvariantCulture, out var la) ? la : null;
            double? lng = double.TryParse(form["lng"], System.Globalization.CultureInfo.InvariantCulture, out var lo) ? lo : null;
            var force = form["force"] == "true";
            var hasLocation = lat is > 29 and < 38 && lng is > 38 and < 49; // inside Iraq

            // 1) Service zone (only enforced when zones have been drawn and the phone sent a location).
            var zone = hasLocation ? ZoneGeo.Find(db, lat!.Value, lng!.Value) : null;
            if (zone is { Inside: false })
                return Results.Problem(statusCode: 409, title: "outside_zone", detail: zone.NearestName);

            // 2) Parking photo.
            var photo = await VerifyEndpoints.ReadJpeg(form.Files.GetFile("photo"), ct);
            if (photo is null) return Results.Problem(statusCode: 400, title: "photo_required");
            var verdict = await ai.CheckParking(photo, ct);
            var approved = verdict is { } v && v.GetProperty("approved").GetBoolean();
            if (verdict is not null && !approved && !force)
            {
                return Results.Json(new
                {
                    title = "parking_rejected",
                    reasonAr = verdict.Value.GetProperty("reason_ar").GetString(),
                    reasonEn = verdict.Value.GetProperty("reason_en").GetString(),
                }, statusCode: 422);
            }

            var photoName = $"{userId}_{ride["id"]}_{Guid.NewGuid():N}.jpg";
            await File.WriteAllBytesAsync(Path.Combine(parkingDir, photoName), photo, ct);
            var aiStatus = approved ? "approved" : verdict is null ? "review" : "rejected";

            var minutes = Math.Max(1, (int)Math.Ceiling(Convert.ToInt64(ride["seconds"]) / 60.0));
            var cost = RideCost(db, (string)ride["planCode"]!, minutes);

            db.Transaction((conn, tx) =>
            {
                void Run(string sql, params (string, object?)[] args)
                {
                    using var cmd = Db.Build(conn, sql, args, tx);
                    cmd.ExecuteNonQuery();
                }
                Run("""
                    UPDATE rides SET status = 'ended', ended_at = datetime('now'), minutes = $m, cost_iqd = $c, end_lat = $lat, end_lng = $lng
                    WHERE id = $id
                    """, ("m", minutes), ("c", cost), ("lat", hasLocation ? lat : null), ("lng", hasLocation ? lng : null), ("id", ride["id"]));
                Run("""
                    UPDATE scooters SET status = 'available', battery = MAX(0, battery - $drain), updated_at = datetime('now'),
                                        lat = COALESCE($lat, lat), lng = COALESCE($lng, lng)
                    WHERE id = $id
                    """, ("drain", Math.Min(60, minutes / 2 + 1)), ("lat", hasLocation ? lat : null), ("lng", hasLocation ? lng : null), ("id", ride["scooterId"]));
                if (cost > 0)
                    Run("INSERT INTO wallet_tx(user_id, amount_iqd, kind, ref_id) VALUES ($u, $a, 'ride', $r)", ("u", userId), ("a", -cost), ("r", ride["id"]));
                Run("""
                    INSERT INTO parking_checks(ride_id, photo_file, in_zone, zone_name, ai_status, ai_json)
                    VALUES ($r, $f, $z, $zn, $s, $j)
                    """, ("r", ride["id"]), ("f", photoName), ("z", zone is null ? null : 1), ("zn", zone?.Name),
                    ("s", aiStatus), ("j", verdict?.GetRawText()));
            });

            var profile = AccountEndpoints.Profile(db, userId);
            profile["receipt"] = new
            {
                kind = "ride", minutes, costIqd = cost, parking = aiStatus, zone = zone?.Name,
                reasonAr = verdict?.GetProperty("reason_ar").GetString(),
                reasonEn = verdict?.GetProperty("reason_en").GetString(),
            };
            return Results.Ok(profile);
        }).DisableAntiforgery();

        // Reserve a scooter for 10 minutes while walking to it (free, one at a time).
        me.MapPost("/reserve", (StartRideRequest req, Db db, HttpContext http, IConfiguration config) =>
        {
            var userId = UserId(http);
            if (VerificationProblem(db, userId, config) is { } problem) return problem;
            var scooter = db.QuerySingle("SELECT id, status FROM scooters WHERE code = $c", ("c", NormalizeCode(req.ScooterCode, "SM-")));
            if (scooter is null) return Results.Problem(statusCode: 404, title: "scooter_not_found");
            if ((string)scooter["status"]! != "available") return Results.Problem(statusCode: 409, title: "scooter_unavailable");
            if (db.Scalar<long>("SELECT COUNT(*) FROM reservations WHERE scooter_id = $s AND user_id <> $u AND expires_at > datetime('now')",
                    ("s", scooter["id"]), ("u", userId)) > 0)
                return Results.Problem(statusCode: 409, title: "scooter_reserved");
            db.Execute("DELETE FROM reservations WHERE user_id = $u OR expires_at <= datetime('now')", ("u", userId));
            db.Execute("INSERT INTO reservations(user_id, scooter_id, expires_at) VALUES ($u, $s, datetime('now', '+10 minutes'))",
                ("u", userId), ("s", scooter["id"]));
            return Results.Ok(AccountEndpoints.Profile(db, userId));
        });

        me.MapDelete("/reserve", (Db db, HttpContext http) =>
        {
            db.Execute("DELETE FROM reservations WHERE user_id = $u", ("u", UserId(http)));
            return Results.Ok(AccountEndpoints.Profile(db, UserId(http)));
        });

        me.MapPost("/issues", (IssueRequest req, Db db, HttpContext http) =>
        {
            if (req.Kind is not ("damaged" or "battery" or "brakes" or "lock" or "parking" or "other"))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["kind"] = ["required"] });
            db.Execute("INSERT INTO issues(user_id, kind, scooter_code, note) VALUES ($u, $k, $c, $n)",
                ("u", UserId(http)), ("k", req.Kind), ("c", Validate.Clean(req.ScooterCode, 20)), ("n", Validate.Clean(req.Note, 1000)));
            return Results.Ok(new { ok = true });
        }).RequireRateLimiting("forms");

        // Personal impact: rides, minutes, estimated distance (≈15 km/h average) and CO₂ saved versus a car (≈120 g/km).
        me.MapGet("/stats", (Db db, HttpContext http) =>
        {
            var row = db.QuerySingle("""
                SELECT COUNT(*) AS rides, COALESCE(SUM(minutes), 0) AS minutes, COALESCE(SUM(cost_iqd), 0) AS spent
                FROM rides WHERE user_id = $u AND status = 'ended'
                """, ("u", UserId(http)))!;
            var minutes = Convert.ToInt64(row["minutes"]);
            var km = Math.Round(minutes * 15 / 60.0, 1);
            return Results.Ok(new
            {
                rides = Convert.ToInt64(row["rides"]), minutes, km, co2Kg = Math.Round(km * 0.12, 1),
                spentIqd = Convert.ToInt64(row["spent"]),
                chargers = db.Scalar<long>("SELECT COUNT(*) FROM charger_rentals WHERE user_id = $u", ("u", UserId(http))),
            });
        });

        // Portable chargers
        me.MapGet("/chargers", (Db db, HttpContext http) => Results.Ok(db.Query("""
            SELECT c.id, c.status, c.started_at AS startedAt, c.ended_at AS endedAt, c.minutes, c.cost_iqd AS costIqd,
                   s.name_ar AS stationNameAr, s.name_en AS stationNameEn, s.name_ku AS stationNameKu,
                   r.name_ar AS returnNameAr, r.name_en AS returnNameEn, r.name_ku AS returnNameKu
            FROM charger_rentals c JOIN stations s ON s.id = c.station_id LEFT JOIN stations r ON r.id = c.return_station_id
            WHERE c.user_id = $u ORDER BY c.id DESC LIMIT 100
            """, ("u", UserId(http)))));

        me.MapPost("/chargers/rent", (StationRequest req, Db db, HttpContext http, IConfiguration config) =>
        {
            var userId = UserId(http);
            if (Blocked(db, userId)) return Results.Problem(statusCode: 403, title: "blocked");
            if (VerificationProblem(db, userId, config) is { } problem) return problem;
            if (ActiveRental(db, userId) is not null) return Results.Problem(statusCode: 409, title: "charger_active");
            var station = FindStation(db, req);
            if (station is null) return Results.Problem(statusCode: 404, title: "station_not_found");

            // The deposit is not charged; the wallet must simply cover it in case the power bank is not returned.
            var deposit = Setting(db, "charger_deposit_iqd", 15000);
            if (Balance(db, userId) < deposit) return Results.Problem(statusCode: 402, title: "insufficient_balance");

            var rented = false;
            db.Transaction((conn, tx) =>
            {
                using var take = Db.Build(conn,
                    "UPDATE stations SET available = available - 1, updated_at = datetime('now') WHERE id = $id AND active = 1 AND available > 0",
                    [("id", station["id"])], tx);
                if (take.ExecuteNonQuery() == 0) return;
                using var insert = Db.Build(conn, "INSERT INTO charger_rentals(user_id, station_id) VALUES ($u, $s)",
                    [("u", userId), ("s", station["id"])], tx);
                insert.ExecuteNonQuery();
                rented = true;
            });
            return rented ? Results.Ok(AccountEndpoints.Profile(db, userId)) : Results.Problem(statusCode: 409, title: "station_empty");
        });

        me.MapPost("/chargers/return", (StationRequest req, Db db, HttpContext http) =>
        {
            var userId = UserId(http);
            var rental = db.QuerySingle("""
                SELECT id, CAST((julianday('now') - julianday(started_at)) * 1440 AS INTEGER) AS minutes
                FROM charger_rentals WHERE user_id = $u AND status = 'active'
                """, ("u", userId));
            if (rental is null) return Results.Problem(statusCode: 404, title: "no_active_charger");
            var station = FindStation(db, req);
            if (station is null) return Results.Problem(statusCode: 404, title: "station_not_found");

            var minutes = Math.Max(1, Convert.ToInt32(rental["minutes"]) + 1);
            var cost = ChargerCost(db, minutes);
            var returned = false;
            db.Transaction((conn, tx) =>
            {
                using var slot = Db.Build(conn,
                    "UPDATE stations SET available = available + 1, updated_at = datetime('now') WHERE id = $id AND available < slots_total",
                    [("id", station["id"])], tx);
                if (slot.ExecuteNonQuery() == 0) return;
                using var end = Db.Build(conn, """
                    UPDATE charger_rentals SET status = 'returned', ended_at = datetime('now'), minutes = $m, cost_iqd = $c, return_station_id = $s
                    WHERE id = $id
                    """, [("m", minutes), ("c", cost), ("s", station["id"]), ("id", rental["id"])], tx);
                end.ExecuteNonQuery();
                if (cost > 0)
                {
                    using var pay = Db.Build(conn, "INSERT INTO wallet_tx(user_id, amount_iqd, kind, ref_id) VALUES ($u, $a, 'charger', $r)",
                        [("u", userId), ("a", -cost), ("r", rental["id"])], tx);
                    pay.ExecuteNonQuery();
                }
                returned = true;
            });
            if (!returned) return Results.Problem(statusCode: 409, title: "station_full");

            var profile = AccountEndpoints.Profile(db, userId);
            profile["receipt"] = new { kind = "charger", minutes, costIqd = cost };
            return Results.Ok(profile);
        });
    }

    public static void MapMobilityAdmin(this RouteGroupBuilder admin, string uploadsDir)
    {
        var parkingDir = Path.Combine(uploadsDir, "parking");

        admin.MapGet("/parking", (Db db) => Results.Ok(db.Query("""
            SELECT p.id, p.ride_id AS rideId, u.full_name AS fullName, s.code AS scooterCode, p.in_zone AS inZone,
                   p.zone_name AS zoneName, p.ai_status AS aiStatus, p.ai_json AS aiJson, p.created_at AS createdAt
            FROM parking_checks p JOIN rides r ON r.id = p.ride_id JOIN users u ON u.id = r.user_id
            JOIN scooters s ON s.id = r.scooter_id
            ORDER BY p.id DESC LIMIT 200
            """)));

        admin.MapGet("/parking/{id:long}/photo", (long id, Db db) =>
        {
            var file = db.Scalar<string>("SELECT photo_file FROM parking_checks WHERE id = $id", ("id", id));
            var path = file is null ? null : Path.Combine(parkingDir, Path.GetFileName(file));
            return path is not null && File.Exists(path) ? Results.File(path, "image/jpeg") : Results.NotFound();
        });

        admin.MapGet("/issues", (Db db) => Results.Ok(db.Query("""
            SELECT i.id, u.full_name AS fullName, u.phone, i.kind, i.scooter_code AS scooterCode, i.note, i.status,
                   i.created_at AS createdAt
            FROM issues i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.id DESC LIMIT 300
            """)));

        admin.MapPatch("/issues/{id:long}", (long id, StatusRequest req, Db db) =>
        {
            if (req.Status is not ("new" or "contacted" or "closed")) return Results.BadRequest();
            return db.Execute("UPDATE issues SET status = $s WHERE id = $id", ("s", req.Status), ("id", id)) == 0
                ? Results.NotFound() : Results.Ok(new { ok = true });
        });
        admin.MapGet("/stations", (Db db) => Results.Ok(LoadStations(db, onlyActive: false)));

        admin.MapPost("/stations", (StationUpsert req, Db db) =>
        {
            var errors = StationErrors(req, creating: true);
            if (errors.Count > 0) return Results.ValidationProblem(errors);
            var code = NormalizeCode(req.Code, "ST-");
            if (code.Length < 4) code = $"ST-{db.Scalar<long>("SELECT COALESCE(MAX(id), 0) + 1 FROM stations"):00}";
            if (db.Scalar<long>("SELECT COUNT(*) FROM stations WHERE code = $c", ("c", code)) > 0)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["code"] = ["taken"] });
            var nameAr = Validate.Clean(req.NameAr, 120);
            var slots = req.SlotsTotal ?? 12;
            var id = db.Insert("""
                INSERT INTO stations(code, venue_type, name_ar, name_en, name_ku, address_ar, address_en, address_ku, lat, lng,
                                     slots_total, available, hours, active, sort)
                VALUES ($code, $t, $ar, $en, $ku, $aar, $aen, $aku, $lat, $lng, $slots, $avail, $hours, $active,
                        COALESCE($sort, (SELECT COALESCE(MAX(sort), 0) + 1 FROM stations)))
                """,
                ("code", code), ("t", req.VenueType), ("ar", nameAr), ("en", Or(req.NameEn, nameAr)), ("ku", Or(req.NameKu, nameAr)),
                ("aar", Validate.Clean(req.AddressAr, 200)), ("aen", Validate.Clean(req.AddressEn, 200)), ("aku", Validate.Clean(req.AddressKu, 200)),
                ("lat", req.Lat), ("lng", req.Lng), ("slots", slots), ("avail", Math.Clamp(req.Available ?? slots / 2, 0, slots)),
                ("hours", Or(req.Hours, "10:00-22:00")), ("active", req.Active == false ? 0 : 1), ("sort", req.Sort));
            return Results.Ok(new { id, code });
        });

        admin.MapPut("/stations/{id:long}", (long id, StationUpsert req, Db db) =>
        {
            var errors = StationErrors(req, creating: false);
            if (errors.Count > 0) return Results.ValidationProblem(errors);
            var changed = db.Execute("""
                UPDATE stations SET
                    venue_type = COALESCE($t, venue_type),
                    name_ar = COALESCE(NULLIF($ar, ''), name_ar), name_en = COALESCE(NULLIF($en, ''), name_en), name_ku = COALESCE(NULLIF($ku, ''), name_ku),
                    address_ar = COALESCE($aar, address_ar), address_en = COALESCE($aen, address_en), address_ku = COALESCE($aku, address_ku),
                    lat = COALESCE($lat, lat), lng = COALESCE($lng, lng),
                    slots_total = COALESCE($slots, slots_total),
                    available = MIN(COALESCE($avail, available), COALESCE($slots, slots_total)),
                    hours = COALESCE(NULLIF($hours, ''), hours),
                    active = COALESCE($active, active), sort = COALESCE($sort, sort), updated_at = datetime('now')
                WHERE id = $id
                """,
                ("id", id), ("t", req.VenueType), ("ar", Validate.Clean(req.NameAr, 120)), ("en", Validate.Clean(req.NameEn, 120)),
                ("ku", Validate.Clean(req.NameKu, 120)), ("aar", req.AddressAr is null ? null : Validate.Clean(req.AddressAr, 200)),
                ("aen", req.AddressEn is null ? null : Validate.Clean(req.AddressEn, 200)), ("aku", req.AddressKu is null ? null : Validate.Clean(req.AddressKu, 200)),
                ("lat", req.Lat), ("lng", req.Lng), ("slots", req.SlotsTotal), ("avail", req.Available),
                ("hours", Validate.Clean(req.Hours, 20)), ("active", req.Active is null ? null : req.Active.Value ? 1 : 0), ("sort", req.Sort));
            return changed == 0 ? Results.NotFound() : Results.Ok(new { ok = true });
        });

        admin.MapDelete("/stations/{id:long}", (long id, Db db) =>
        {
            if (db.Scalar<long>("SELECT COUNT(*) FROM charger_rentals WHERE station_id = $id OR return_station_id = $id", ("id", id)) > 0)
            {
                // Keep history intact: stations with rentals are deactivated instead of deleted.
                db.Execute("UPDATE stations SET active = 0 WHERE id = $id", ("id", id));
                return Results.Ok(new { ok = true, deactivated = true });
            }
            return db.Execute("DELETE FROM stations WHERE id = $id", ("id", id)) == 0 ? Results.NotFound() : Results.Ok(new { ok = true });
        });

        admin.MapGet("/scooters", (Db db) => Results.Ok(db.Query("""
            SELECT id, code, lat, lng, battery, status, updated_at AS updatedAt FROM scooters ORDER BY code
            """)));

        admin.MapPost("/scooters", (ScooterUpsert req, Db db) =>
        {
            var code = NormalizeCode(req.Code, "SM-");
            if (code.Length < 4 || req.Lat is null || req.Lng is null)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["code"] = ["required"] });
            if (db.Scalar<long>("SELECT COUNT(*) FROM scooters WHERE code = $c", ("c", code)) > 0)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["code"] = ["taken"] });
            var id = db.Insert("INSERT INTO scooters(code, lat, lng, battery) VALUES ($c, $lat, $lng, $b)",
                ("c", code), ("lat", req.Lat), ("lng", req.Lng), ("b", Math.Clamp(req.Battery ?? 100, 0, 100)));
            return Results.Ok(new { id });
        });

        admin.MapPatch("/scooters/{id:long}", (long id, ScooterUpsert req, Db db) =>
        {
            if (req.Status is not (null or "available" or "maintenance")) return Results.BadRequest();
            var changed = db.Execute("""
                UPDATE scooters SET status = CASE WHEN status = 'in_use' THEN status ELSE COALESCE($s, status) END,
                                    battery = COALESCE($b, battery), lat = COALESCE($lat, lat), lng = COALESCE($lng, lng),
                                    updated_at = datetime('now')
                WHERE id = $id
                """, ("id", id), ("s", req.Status), ("b", req.Battery is null ? null : Math.Clamp(req.Battery.Value, 0, 100)),
                ("lat", req.Lat), ("lng", req.Lng));
            return changed == 0 ? Results.NotFound() : Results.Ok(new { ok = true });
        });

        admin.MapGet("/rides", (Db db) => Results.Ok(db.Query("""
            SELECT r.id, u.full_name AS fullName, u.phone, s.code AS scooterCode, r.plan_code AS planCode, r.status,
                   r.started_at AS startedAt, r.ended_at AS endedAt, r.minutes, r.cost_iqd AS costIqd
            FROM rides r JOIN users u ON u.id = r.user_id JOIN scooters s ON s.id = r.scooter_id
            ORDER BY r.id DESC LIMIT 500
            """)));

        admin.MapGet("/charger-rentals", (Db db) => Results.Ok(db.Query("""
            SELECT c.id, u.full_name AS fullName, u.phone, s.name_ar AS stationNameAr, r.name_ar AS returnNameAr,
                   c.status, c.started_at AS startedAt, c.ended_at AS endedAt, c.minutes, c.cost_iqd AS costIqd
            FROM charger_rentals c JOIN users u ON u.id = c.user_id JOIN stations s ON s.id = c.station_id
            LEFT JOIN stations r ON r.id = c.return_station_id
            ORDER BY c.id DESC LIMIT 500
            """)));
    }

    // ---------- Shared helpers ----------

    public static List<Dictionary<string, object?>> LoadStations(Db db, bool onlyActive) => db.Query($"""
        SELECT id, code, venue_type AS venueType, name_ar AS nameAr, name_en AS nameEn, name_ku AS nameKu,
               address_ar AS addressAr, address_en AS addressEn, address_ku AS addressKu, lat, lng,
               slots_total AS slotsTotal, available, slots_total - available AS freeSlots, hours, active, sort
        FROM stations {(onlyActive ? "WHERE active = 1" : "")} ORDER BY sort, id
        """);

    public static long Balance(Db db, long userId) =>
        db.Scalar<long>("SELECT COALESCE(SUM(amount_iqd), 0) FROM wallet_tx WHERE user_id = $u", ("u", userId));

    public static Dictionary<string, object?>? ActiveRide(Db db, long userId) => db.QuerySingle("""
        SELECT r.id, s.code AS scooterCode, s.battery, r.plan_code AS planCode, r.started_at AS startedAt,
               CAST((julianday('now') - julianday(r.started_at)) * 86400 AS INTEGER) AS elapsedSeconds
        FROM rides r JOIN scooters s ON s.id = r.scooter_id WHERE r.user_id = $u AND r.status = 'active'
        """, ("u", userId));

    public static Dictionary<string, object?>? ActiveRental(Db db, long userId) => db.QuerySingle("""
        SELECT c.id, s.code AS stationCode, s.name_ar AS stationNameAr, s.name_en AS stationNameEn, s.name_ku AS stationNameKu,
               c.started_at AS startedAt, CAST((julianday('now') - julianday(c.started_at)) * 86400 AS INTEGER) AS elapsedSeconds
        FROM charger_rentals c JOIN stations s ON s.id = c.station_id WHERE c.user_id = $u AND c.status = 'active'
        """, ("u", userId));

    public static Dictionary<string, object?>? ActiveReservation(Db db, long userId) => db.QuerySingle("""
        SELECT s.code AS scooterCode, s.lat, s.lng, s.battery, r.expires_at AS expiresAt,
               CAST((julianday(r.expires_at) - julianday('now')) * 86400 AS INTEGER) AS secondsLeft
        FROM reservations r JOIN scooters s ON s.id = r.scooter_id
        WHERE r.user_id = $u AND r.expires_at > datetime('now')
        """, ("u", userId));

    /// <summary>Riding and renting need a linked card and an approved identity check (both configurable).</summary>
    private static IResult? VerificationProblem(Db db, long userId, IConfiguration config)
    {
        if (config.GetValue("Verification:RequireCard", true) &&
            db.Scalar<long>("SELECT COUNT(*) FROM cards WHERE user_id = $u", ("u", userId)) == 0)
            return Results.Problem(statusCode: 403, title: "card_required");
        if (config.GetValue("Verification:RequireIdentity", true))
        {
            var kyc = db.Scalar<string>("SELECT status FROM kyc WHERE user_id = $u ORDER BY id DESC LIMIT 1", ("u", userId));
            if (kyc != "approved") return Results.Problem(statusCode: 403, title: kyc is null ? "kyc_required" : "kyc_" + kyc);
        }
        return null;
    }

    private record Plan(string Code, int UnlockFee, int PerMinute);

    /// <summary>The rider's active subscription plan, or pay-as-you-go.</summary>
    private static Plan CurrentPlan(Db db, long userId)
    {
        var row = db.QuerySingle("""
            SELECT p.code, COALESCE(p.unlock_fee_iqd, 0) AS unlock, COALESCE(p.per_minute_iqd, 0) AS perMin
            FROM subscriptions s JOIN plans p ON p.code = s.plan_code
            WHERE s.user_id = $u AND s.status = 'active' AND (s.ends_at IS NULL OR s.ends_at > datetime('now'))
            ORDER BY s.id DESC LIMIT 1
            """, ("u", userId)) ?? db.QuerySingle("""
            SELECT code, COALESCE(unlock_fee_iqd, 0) AS unlock, COALESCE(per_minute_iqd, 0) AS perMin FROM plans WHERE code = 'payg'
            """);
        return row is null
            ? new Plan("payg", 1000, 150)
            : new Plan((string)row["code"]!, Convert.ToInt32(row["unlock"]), Convert.ToInt32(row["perMin"]));
    }

    private static int RideCost(Db db, string planCode, int minutes)
    {
        var plan = db.QuerySingle("""
            SELECT COALESCE(unlock_fee_iqd, 0) AS unlock, COALESCE(per_minute_iqd, 0) AS perMin FROM plans WHERE code = $c
            """, ("c", planCode));
        var payg = db.Scalar<int?>("SELECT per_minute_iqd FROM plans WHERE code = 'payg'") ?? 150;
        if (plan is null) return 1000 + payg * minutes;
        var cost = Convert.ToInt32(plan["unlock"]) + Convert.ToInt32(plan["perMin"]) * minutes;
        // Unlimited covers rides up to 45 minutes; extra minutes are billed at the pay-as-you-go rate.
        if (planCode == "unlimited" && minutes > UnlimitedRideMinutes) cost += (minutes - UnlimitedRideMinutes) * payg;
        return cost;
    }

    /// <summary>Free minutes, then a rate per started hour, capped per 24 hours.</summary>
    public static int ChargerCost(Db db, int minutes)
    {
        var free = Setting(db, "charger_free_minutes", 10);
        var hour = Setting(db, "charger_hour_iqd", 1000);
        var cap = Setting(db, "charger_day_cap_iqd", 5000);
        if (minutes <= free) return 0;
        var days = minutes / 1440;
        var rest = minutes % 1440;
        return days * cap + Math.Min((int)Math.Ceiling(rest / 60.0) * hour, cap);
    }

    private static int Setting(Db db, string key, int fallback) =>
        int.TryParse(db.Scalar<string>("SELECT value FROM settings WHERE key = $k", ("k", key)), out var v) && v >= 0 ? v : fallback;

    private static Dictionary<string, object?>? FindStation(Db db, StationRequest req) =>
        req.StationId is { } id
            ? db.QuerySingle("SELECT id FROM stations WHERE id = $id AND active = 1", ("id", id))
            : db.QuerySingle("SELECT id FROM stations WHERE code = $c AND active = 1", ("c", NormalizeCode(req.StationCode, "ST-")));

    private static bool Blocked(Db db, long userId) =>
        db.Scalar<string>("SELECT status FROM users WHERE id = $id", ("id", userId)) == "blocked";

    /// <summary>Accepts "1004", "sm1004", "SM-1004" or a QR payload such as "sumer://scooter/SM-1004".</summary>
    public static string NormalizeCode(string? raw, string prefix)
    {
        var s = Validate.Clean(raw, 80).ToUpperInvariant();
        var slash = s.LastIndexOf('/');
        if (slash >= 0) s = s[(slash + 1)..];
        s = new string(s.Where(c => char.IsAsciiLetterOrDigit(c) || c == '-').ToArray());
        var bare = prefix.TrimEnd('-');
        if (s.StartsWith(prefix)) return s;
        if (s.StartsWith(bare)) return prefix + s[bare.Length..].TrimStart('-');
        return s.Length > 0 && s.All(char.IsAsciiDigit) ? prefix + s : s;
    }

    private static Dictionary<string, string[]> StationErrors(StationUpsert req, bool creating)
    {
        var errors = new Dictionary<string, string[]>();
        if (creating && Validate.Clean(req.NameAr, 120).Length == 0) errors["nameAr"] = ["required"];
        if ((creating || req.VenueType is not null) && !Schema.VenueTypes.Contains(req.VenueType ?? "")) errors["venueType"] = ["required"];
        if ((creating || req.Lat is not null) && req.Lat is not (> -90 and < 90)) errors["lat"] = ["required"];
        if ((creating || req.Lng is not null) && req.Lng is not (> -180 and < 180)) errors["lng"] = ["required"];
        if (req.SlotsTotal is { } s && s is < 1 or > 200) errors["slotsTotal"] = ["range"];
        if (req.Available is { } a && a < 0) errors["available"] = ["range"];
        return errors;
    }

    private static string Or(string? value, string fallback) =>
        Validate.Clean(value, 120) is { Length: > 0 } v ? v : fallback;

    private static long UserId(HttpContext http) => (long)http.Items["userId"]!;
}
