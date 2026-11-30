using System.Security.Cryptography;
using Sumer.Server.Infrastructure;

namespace Sumer.Server.Data;

public static class Schema
{
    private const string Ddl = """
        CREATE TABLE IF NOT EXISTS users (
            id            INTEGER PRIMARY KEY,
            full_name     TEXT NOT NULL,
            phone         TEXT NOT NULL UNIQUE,
            email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
            password_hash TEXT NOT NULL,
            status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','blocked')),
            created_at    TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS admins (
            id            INTEGER PRIMARY KEY,
            username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
            password_hash TEXT NOT NULL,
            created_at    TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            kind       TEXT NOT NULL CHECK (kind IN ('user','admin')),
            subject_id INTEGER NOT NULL,
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS ix_sessions_subject ON sessions(kind, subject_id);

        CREATE TABLE IF NOT EXISTS plans (
            code           TEXT PRIMARY KEY,
            sort           INTEGER NOT NULL DEFAULT 0,
            active         INTEGER NOT NULL DEFAULT 1,
            featured       INTEGER NOT NULL DEFAULT 0,
            subscribable   INTEGER NOT NULL DEFAULT 1,
            price_iqd      INTEGER,
            unlock_fee_iqd INTEGER,
            per_minute_iqd INTEGER,
            period         TEXT,
            name_ar TEXT NOT NULL, name_en TEXT NOT NULL, name_ku TEXT NOT NULL,
            desc_ar TEXT NOT NULL, desc_en TEXT NOT NULL, desc_ku TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS subscriptions (
            id             INTEGER PRIMARY KEY,
            user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            plan_code      TEXT NOT NULL REFERENCES plans(code),
            payment_method TEXT NOT NULL,
            status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','cancelled','expired')),
            starts_at      TEXT,
            ends_at        TEXT,
            created_at     TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS ix_subscriptions_user ON subscriptions(user_id);

        CREATE TABLE IF NOT EXISTS documents (
            id            INTEGER PRIMARY KEY,
            user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            doc_type      TEXT NOT NULL CHECK (doc_type IN ('national','driver','passport')),
            original_name TEXT NOT NULL,
            stored_name   TEXT NOT NULL,
            content_type  TEXT NOT NULL,
            size_bytes    INTEGER NOT NULL,
            status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
            reviewed_at   TEXT,
            created_at    TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS ix_documents_user ON documents(user_id);

        CREATE TABLE IF NOT EXISTS zones (
            id         INTEGER PRIMARY KEY,
            name_ar    TEXT NOT NULL,
            name_en    TEXT NOT NULL,
            name_ku    TEXT NOT NULL,
            geojson    TEXT,
            active     INTEGER NOT NULL DEFAULT 1,
            sort       INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS leads (
            id         INTEGER PRIMARY KEY,
            kind       TEXT NOT NULL DEFAULT 'business' CHECK (kind IN ('business','contact')),
            name       TEXT NOT NULL,
            company    TEXT,
            phone      TEXT NOT NULL,
            email      TEXT,
            city       TEXT,
            fleet_size TEXT,
            message    TEXT,
            status     TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','closed')),
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS settings (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL DEFAULT ''
        );
        """;

    /// <summary>Settings shown on the public site. Admins can edit them from the dashboard.</summary>
    public static readonly (string Key, string Value)[] DefaultSettings =
    [
        ("support_email", "support@sumer.com"),
        ("support_phone", "+964 781 760 2170"),
        ("whatsapp", "+9647817602170"),
        ("app_store_url", ""),
        ("play_store_url", ""),
        ("instagram_url", ""),
        ("linkedin_url", ""),
        ("x_url", ""),
        ("stat_trips", "+1.2M"),
        ("stat_satisfaction", "95%"),
        ("stat_arrival_min", "3"),
        ("max_speed_kmh", "25"),
        ("range_km", "40"),
        ("min_age", "18"),
    ];

    public static void Initialize(Db db, IConfiguration config, ILogger logger, string dataDir)
    {
        using (var conn = db.Open())
        using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = Ddl;
            cmd.ExecuteNonQuery();
        }

        foreach (var (key, value) in DefaultSettings)
        {
            db.Execute("INSERT OR IGNORE INTO settings(key, value) VALUES ($k, $v)", ("k", key), ("v", value));
        }

        SeedPlans(db);
        SeedZones(db);
        SeedAdmin(db, config, logger, dataDir);
        db.Execute("DELETE FROM sessions WHERE expires_at < datetime('now')");
    }

    private static void SeedPlans(Db db)
    {
        if (db.Scalar<long>("SELECT COUNT(*) FROM plans") > 0) return;

        const string sql = """
            INSERT INTO plans(code, sort, featured, subscribable, price_iqd, unlock_fee_iqd, per_minute_iqd, period,
                              name_ar, name_en, name_ku, desc_ar, desc_en, desc_ku)
            VALUES ($code, $sort, $featured, $sub, $price, $unlock, $perMin, $period, $nar, $nen, $nku, $dar, $den, $dku)
            """;

        void Add(string code, int sort, bool featured, bool sub, int? price, int? unlock, int? perMin, string? period,
                 string nar, string nen, string nku, string dar, string den, string dku)
            => db.Execute(sql, ("code", code), ("sort", sort), ("featured", featured ? 1 : 0), ("sub", sub ? 1 : 0),
                ("price", price), ("unlock", unlock), ("perMin", perMin), ("period", period),
                ("nar", nar), ("nen", nen), ("nku", nku), ("dar", dar), ("den", den), ("dku", dku));

        Add("payg", 1, false, false, null, 1000, 150, null,
            "حسب الاستخدام", "Pay as you go", "بەپێی بەکارهێنان",
            "ادفع رسوم فتح بسيطة ثم حسب الدقائق فقط. مثالي للرحلات المتفرقة.",
            "A small unlock fee, then pay per minute. Ideal for occasional rides.",
            "کرێی کردنەوەیەکی کەم، پاشان بەپێی خولەک. گونجاو بۆ گەشتی کاتی.");
        Add("monthly", 2, false, true, 12000, 0, 100, "month",
            "الخطة الشهرية", "Monthly plan", "پلانی مانگانە",
            "فتح مجاني لكل رحلة وسعر دقيقة مخفّض طوال الشهر.",
            "Free unlocks on every ride and a discounted per-minute rate all month.",
            "کردنەوەی بەخۆڕایی و نرخی خولەکی داشکاو بۆ هەموو مانگ.");
        Add("unlimited", 3, true, true, 25000, 0, 0, "month",
            "بلا حدود", "Unlimited", "بێ سنوور",
            "رحلات غير محدودة داخل مناطق الخدمة حتى 45 دقيقة للرحلة الواحدة.",
            "Unlimited rides inside service zones, up to 45 minutes per ride.",
            "گەشتی بێ سنوور لە ناوچەکانی خزمەتگوزاری تا 45 خولەک بۆ هەر گەشتێک.");
        Add("business", 4, false, false, null, null, null, null,
            "للشركات", "Business", "بۆ کۆمپانیاکان",
            "أسطول مخصص، فاتورة شهرية موحدة، ولوحة تحكم وتقارير.",
            "Dedicated fleet, one monthly invoice, dashboard and reports.",
            "فلیتی تایبەت، یەک پسوولەی مانگانە، داشبۆرد و ڕاپۆرت.");
    }

    private static void SeedZones(Db db)
    {
        if (db.Scalar<long>("SELECT COUNT(*) FROM zones") > 0) return;

        // Approximate rectangles around well-known Baghdad areas. Areas without reliable
        // coordinates are created without a shape; draw them from the admin dashboard.
        static string? Box(double lat, double lng, double dLat, double dLng) =>
            $$$"""{"type":"Feature","properties":{},"geometry":{"type":"Polygon","coordinates":[[[{{{lng - dLng}}},{{{lat - dLat}}}],[{{{lng + dLng}}},{{{lat - dLat}}}],[{{{lng + dLng}}},{{{lat + dLat}}}],[{{{lng - dLng}}},{{{lat + dLat}}}],[{{{lng - dLng}}},{{{lat - dLat}}}]]]}}""";

        var zones = new (string Ar, string En, string Ku, string? Geo)[]
        {
            ("المنصور", "Al-Mansour", "مەنسور", Box(33.3150, 44.3450, 0.0090, 0.0110)),
            ("حديقة الزوراء", "Al-Zawraa Park", "پارکی زەوراء", Box(33.3110, 44.3740, 0.0050, 0.0060)),
            ("جامعة بغداد – الجادرية", "University of Baghdad – Jadriya", "زانکۆی بەغدا – جادریە", Box(33.2730, 44.3780, 0.0060, 0.0070)),
            ("مجمع بوابة العراق", "Iraq Gate Complex", "کۆمەڵگەی دەروازەی عێراق", null),
            ("مجمع النخيل", "Al-Nakhil Complex", "کۆمەڵگەی نەخیل", null),
            ("مجمع أبراج النخيل", "Al-Nakhil Towers", "ئەبراجی نەخیل", null),
            ("مجمع بدور السكني", "Budoor Residential Complex", "کۆمەڵگەی نیشتەجێیی بدور", null),
        };

        var sort = 0;
        foreach (var z in zones)
        {
            db.Execute("INSERT INTO zones(name_ar, name_en, name_ku, geojson, sort) VALUES ($ar, $en, $ku, $geo, $sort)",
                ("ar", z.Ar), ("en", z.En), ("ku", z.Ku), ("geo", z.Geo), ("sort", ++sort));
        }
    }

    private static void SeedAdmin(Db db, IConfiguration config, ILogger logger, string dataDir)
    {
        if (db.Scalar<long>("SELECT COUNT(*) FROM admins") > 0) return;

        var username = config["Admin:Username"] is { Length: > 0 } u ? u : "admin";
        var password = config["Admin:InitialPassword"];
        var generated = string.IsNullOrWhiteSpace(password);
        if (generated)
        {
            password = Convert.ToBase64String(RandomNumberGenerator.GetBytes(12)).Replace('+', 'A').Replace('/', 'B').TrimEnd('=');
        }

        db.Execute("INSERT INTO admins(username, password_hash) VALUES ($u, $p)",
            ("u", username), ("p", Passwords.Hash(password!)));

        if (generated)
        {
            var file = Path.Combine(dataDir, "admin-initial-password.txt");
            File.WriteAllText(file,
                $"SUMER admin account\nusername: {username}\npassword: {password}\n\nChange this password from the admin dashboard, then delete this file.\n");
            logger.LogWarning("Created admin account '{User}'. Initial password saved to {File}", username, file);
        }
    }
}
