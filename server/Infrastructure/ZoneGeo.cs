using System.Text.Json;
using Sumer.Server.Data;

namespace Sumer.Server.Infrastructure;

/// <summary>Point-in-polygon checks against the service zones drawn in the admin dashboard.</summary>
public static class ZoneGeo
{
    public sealed record Result(bool Inside, string? Name, string? NearestName);

    /// <summary>
    /// Returns null when no zone has a drawn shape (nothing to enforce yet); otherwise whether the point
    /// is inside an active zone, with that zone's name or the nearest zone's name.
    /// </summary>
    public static Result? Find(Db db, double lat, double lng)
    {
        var zones = db.Query("SELECT name_ar AS name, geojson FROM zones WHERE active = 1 AND geojson IS NOT NULL");
        string? nearest = null;
        var best = double.MaxValue;
        var any = false;
        foreach (var z in zones)
        {
            List<List<(double Lng, double Lat)>> polygons;
            try { polygons = Polygons((string)z["geojson"]!); }
            catch (JsonException) { continue; }
            if (polygons.Count == 0) continue;
            any = true;
            var name = (string)z["name"]!;
            foreach (var ring in polygons)
            {
                if (Contains(ring, lat, lng)) return new Result(true, name, name);
                var d = ring.Min(p => (p.Lat - lat) * (p.Lat - lat) + (p.Lng - lng) * (p.Lng - lng));
                if (d < best) { best = d; nearest = name; }
            }
        }
        return any ? new Result(false, null, nearest) : null;
    }

    /// <summary>Outer rings of every polygon in a GeoJSON Feature, FeatureCollection, Polygon or MultiPolygon.</summary>
    private static List<List<(double Lng, double Lat)>> Polygons(string geojson)
    {
        var rings = new List<List<(double, double)>>();
        using var doc = JsonDocument.Parse(geojson);
        void Walk(JsonElement g)
        {
            var type = g.TryGetProperty("type", out var t) ? t.GetString() : null;
            switch (type)
            {
                case "FeatureCollection":
                    foreach (var f in g.GetProperty("features").EnumerateArray()) Walk(f);
                    break;
                case "Feature":
                    if (g.TryGetProperty("geometry", out var geom) && geom.ValueKind == JsonValueKind.Object) Walk(geom);
                    break;
                case "Polygon":
                    rings.Add(Ring(g.GetProperty("coordinates")[0]));
                    break;
                case "MultiPolygon":
                    foreach (var poly in g.GetProperty("coordinates").EnumerateArray()) rings.Add(Ring(poly[0]));
                    break;
            }
        }
        Walk(doc.RootElement);
        return rings;
    }

    private static List<(double, double)> Ring(JsonElement coords) =>
        coords.EnumerateArray().Select(p => (p[0].GetDouble(), p[1].GetDouble())).ToList();

    // Ray casting; fine for city-scale polygons.
    private static bool Contains(List<(double Lng, double Lat)> ring, double lat, double lng)
    {
        var inside = false;
        for (int i = 0, j = ring.Count - 1; i < ring.Count; j = i++)
        {
            var (xi, yi) = ring[i];
            var (xj, yj) = ring[j];
            if ((yi > lat) != (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
        }
        return inside;
    }
}
