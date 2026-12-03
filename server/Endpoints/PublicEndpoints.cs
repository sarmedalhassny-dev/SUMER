using Sumer.Server.Data;
using Sumer.Server.Infrastructure;

namespace Sumer.Server.Endpoints;

public record LeadRequest(string? Kind, string? Name, string? Company, string? Phone, string? Email,
                          string? City, string? FleetSize, string? Message, string? Website);

public static class PublicEndpoints
{
    /// <summary>Settings that are safe to expose on the public site.</summary>
    private static readonly string[] PublicSettingKeys =
        Schema.DefaultSettings.Select(s => s.Key).ToArray();

    public static void MapPublicEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/health", () => Results.Ok(new { status = "ok", time = DateTime.UtcNow }));

        // Everything the public pages need in one request: settings, plans and zones.
        api.MapGet("/site", (Db db) => Results.Ok(new
        {
            settings = LoadSettings(db),
            plans = LoadPlans(db, onlyActive: true),
            zones = LoadZones(db, onlyActive: true),
            stations = MobilityEndpoints.LoadStations(db, onlyActive: true),
        }));

        api.MapGet("/plans", (Db db) => Results.Ok(LoadPlans(db, onlyActive: true)));
        api.MapGet("/zones", (Db db) => Results.Ok(LoadZones(db, onlyActive: true)));

        api.MapPost("/leads", (LeadRequest req, Db db) =>
        {
            // Honeypot field: real visitors never fill it in.
            if (!string.IsNullOrEmpty(req.Website)) return Results.Ok(new { ok = true });

            var errors = new Dictionary<string, string>();
            var name = Validate.Clean(req.Name, 120);
            var phone = Validate.NormalizeIraqiPhone(req.Phone);
            var email = Validate.Clean(req.Email, 160);
            if (name.Length < 2) errors["name"] = "required";
            if (phone is null) errors["phone"] = "phone";
            if (email.Length > 0 && !Validate.IsEmail(email)) errors["email"] = "email";
            if (errors.Count > 0) return Results.ValidationProblem(errors.ToDictionary(e => e.Key, e => new[] { e.Value }));

            var kind = req.Kind == "contact" ? "contact" : "business";
            var id = db.Insert("""
                INSERT INTO leads(kind, name, company, phone, email, city, fleet_size, message)
                VALUES ($kind, $name, $company, $phone, $email, $city, $fleet, $message)
                """,
                ("kind", kind), ("name", name), ("company", Validate.Clean(req.Company, 160)), ("phone", phone),
                ("email", email), ("city", Validate.Clean(req.City, 80)), ("fleet", Validate.Clean(req.FleetSize, 40)),
                ("message", Validate.Clean(req.Message, 2000)));
            return Results.Ok(new { ok = true, id });
        }).RequireRateLimiting("forms");
    }

    public static Dictionary<string, string> LoadSettings(Db db)
    {
        var all = db.Query("SELECT key, value FROM settings")
            .ToDictionary(r => (string)r["key"]!, r => (string?)r["value"] ?? "");
        return PublicSettingKeys.ToDictionary(k => k, k => all.GetValueOrDefault(k, ""));
    }

    public static List<Dictionary<string, object?>> LoadPlans(Db db, bool onlyActive) => db.Query($"""
        SELECT code, sort, active, featured, subscribable, price_iqd AS priceIqd, unlock_fee_iqd AS unlockFeeIqd,
               per_minute_iqd AS perMinuteIqd, period, name_ar AS nameAr, name_en AS nameEn, name_ku AS nameKu,
               desc_ar AS descAr, desc_en AS descEn, desc_ku AS descKu
        FROM plans {(onlyActive ? "WHERE active = 1" : "")} ORDER BY sort, code
        """);

    public static List<Dictionary<string, object?>> LoadZones(Db db, bool onlyActive) => db.Query($"""
        SELECT id, name_ar AS nameAr, name_en AS nameEn, name_ku AS nameKu, geojson, active, sort, updated_at AS updatedAt
        FROM zones {(onlyActive ? "WHERE active = 1" : "")} ORDER BY sort, id
        """);
}
