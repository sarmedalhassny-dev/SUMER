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

        -- Power-bank stations placed in malls, complexes, colleges, hospitals and government offices.
        CREATE TABLE IF NOT EXISTS stations (
            id          INTEGER PRIMARY KEY,
            code        TEXT NOT NULL UNIQUE COLLATE NOCASE,
            venue_type  TEXT NOT NULL CHECK (venue_type IN ('mall','complex','college','hospital','government')),
            name_ar     TEXT NOT NULL, name_en TEXT NOT NULL, name_ku TEXT NOT NULL,
            address_ar  TEXT NOT NULL DEFAULT '', address_en TEXT NOT NULL DEFAULT '', address_ku TEXT NOT NULL DEFAULT '',
            lat         REAL NOT NULL,
            lng         REAL NOT NULL,
            slots_total INTEGER NOT NULL DEFAULT 12 CHECK (slots_total BETWEEN 1 AND 200),
            available   INTEGER NOT NULL DEFAULT 8 CHECK (available >= 0),
            hours       TEXT NOT NULL DEFAULT '10:00-22:00',
            active      INTEGER NOT NULL DEFAULT 1,
            sort        INTEGER NOT NULL DEFAULT 0,
            updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS scooters (
            id         INTEGER PRIMARY KEY,
            code       TEXT NOT NULL UNIQUE COLLATE NOCASE,
            lat        REAL NOT NULL,
            lng        REAL NOT NULL,
            battery    INTEGER NOT NULL DEFAULT 100 CHECK (battery BETWEEN 0 AND 100),
            status     TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','in_use','maintenance')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS rides (
            id         INTEGER PRIMARY KEY,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            scooter_id INTEGER NOT NULL REFERENCES scooters(id),
            plan_code  TEXT NOT NULL,
            status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
            started_at TEXT NOT NULL DEFAULT (datetime('now')),
            ended_at   TEXT,
            minutes    INTEGER,
            cost_iqd   INTEGER,
            end_lat    REAL,
            end_lng    REAL
        );
        CREATE INDEX IF NOT EXISTS ix_rides_user ON rides(user_id);
        CREATE UNIQUE INDEX IF NOT EXISTS ux_rides_active_user ON rides(user_id) WHERE status = 'active';

        CREATE TABLE IF NOT EXISTS charger_rentals (
            id                INTEGER PRIMARY KEY,
            user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            station_id        INTEGER NOT NULL REFERENCES stations(id),
            return_station_id INTEGER REFERENCES stations(id),
            status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','returned')),
            started_at        TEXT NOT NULL DEFAULT (datetime('now')),
            ended_at          TEXT,
            minutes           INTEGER,
            cost_iqd          INTEGER
        );
        CREATE INDEX IF NOT EXISTS ix_charger_rentals_user ON charger_rentals(user_id);
        CREATE UNIQUE INDEX IF NOT EXISTS ux_charger_active_user ON charger_rentals(user_id) WHERE status = 'active';

        -- Wallet ledger: the balance is the sum of amounts (top-ups positive, charges negative).
        CREATE TABLE IF NOT EXISTS wallet_tx (
            id         INTEGER PRIMARY KEY,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            amount_iqd INTEGER NOT NULL,
            kind       TEXT NOT NULL CHECK (kind IN ('topup','ride','charger','refund')),
            method     TEXT,
            ref_id     INTEGER,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS ix_wallet_user ON wallet_tx(user_id);

        -- Identity verification: ID document photos + live selfie, checked by AI, reviewed by staff.
        CREATE TABLE IF NOT EXISTS kyc (
            id          INTEGER PRIMARY KEY,
            user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            doc_type    TEXT NOT NULL CHECK (doc_type IN ('national','passport','driver')),
            front_file  TEXT NOT NULL,
            back_file   TEXT,
            selfie_file TEXT NOT NULL,
            status      TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('approved','review','rejected')),
            ai_verdict  TEXT,
            ai_json     TEXT,
            reason_ar   TEXT,
            reason_en   TEXT,
            reviewed_at TEXT,
            created_at  TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS ix_kyc_user ON kyc(user_id);

        -- Linked bank cards. Only display data is stored: never the full card number or the CVV.
        CREATE TABLE IF NOT EXISTS cards (
            id         INTEGER PRIMARY KEY,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            brand      TEXT NOT NULL,
            last4      TEXT NOT NULL,
            exp_month  INTEGER NOT NULL,
            exp_year   INTEGER NOT NULL,
            holder     TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS ix_cards_user ON cards(user_id);

        -- End-of-ride checks: service-zone check + AI review of the parking photo.
        CREATE TABLE IF NOT EXISTS parking_checks (
            id         INTEGER PRIMARY KEY,
            ride_id    INTEGER NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
            photo_file TEXT NOT NULL,
            in_zone    INTEGER,
            zone_name  TEXT,
            ai_status  TEXT NOT NULL CHECK (ai_status IN ('approved','rejected','review')),
            ai_json    TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS reservations (
            id         INTEGER PRIMARY KEY,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            scooter_id INTEGER NOT NULL REFERENCES scooters(id),
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS issues (
            id           INTEGER PRIMARY KEY,
            user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
            kind         TEXT NOT NULL CHECK (kind IN ('damaged','battery','brakes','lock','parking','other')),
            scooter_code TEXT,
            note         TEXT,
            status       TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','closed')),
            created_at   TEXT NOT NULL DEFAULT (datetime('now'))
        );
        """;

    public static readonly string[] VenueTypes = ["mall", "complex", "college", "hospital", "government"];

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
        // Portable charger (power bank) pricing, all in IQD.
        ("charger_free_minutes", "10"),
        ("charger_hour_iqd", "1000"),
        ("charger_day_cap_iqd", "5000"),
        ("charger_deposit_iqd", "15000"),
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
        SeedStations(db);
        SeedScooters(db);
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

    private static void SeedStations(Db db)
    {
        if (db.Scalar<long>("SELECT COUNT(*) FROM stations") > 0) return;

        // Approximate locations of well-known Baghdad venues; refine them from the admin dashboard.
        var stations = new (string Type, string Ar, string En, string Ku, string AddrAr, string AddrEn, double Lat, double Lng, int Slots, int Avail, string Hours)[]
        {
            ("mall", "بغداد مول", "Baghdad Mall", "بەغدا مۆڵ", "الحارثية – الطابق الأرضي قرب المدخل الرئيسي", "Harthiya – ground floor by the main entrance", 33.3133, 44.3570, 16, 11, "10:00-23:00"),
            ("mall", "المنصور مول", "Mansour Mall", "مەنسور مۆڵ", "المنصور – قرب صالة الطعام", "Al-Mansour – next to the food court", 33.3168, 44.3440, 16, 9, "10:00-23:00"),
            ("mall", "زيونة مول", "Zayouna Mall", "زەیونە مۆڵ", "زيونة – الطابق الأول", "Zayouna – first floor", 33.3332, 44.4530, 12, 7, "10:00-23:00"),
            ("mall", "بابليون مول", "Babylon Mall", "بابلیۆن مۆڵ", "الكرادة – الجادرية", "Karrada – Jadriya", 33.2985, 44.4190, 12, 6, "10:00-23:00"),
            ("complex", "مجمع بوابة العراق", "Iraq Gate Complex", "کۆمەڵگەی دەروازەی عێراق", "مكتب الاستقبال – البوابة الرئيسية", "Reception – main gate", 33.3010, 44.3390, 12, 8, "00:00-24:00"),
            ("complex", "مجمع بسماية السكني", "Bismayah New City", "شاری نوێی بسمایە", "المركز التجاري – الحي الأول", "Commercial centre – district 1", 33.1650, 44.6120, 12, 10, "08:00-24:00"),
            ("college", "جامعة بغداد – الجادرية", "University of Baghdad – Jadriya", "زانکۆی بەغدا – جادریە", "المكتبة المركزية", "Central library", 33.2740, 44.3785, 20, 14, "07:30-18:00"),
            ("college", "الجامعة المستنصرية", "Al-Mustansiriya University", "زانکۆی موستەنسیریە", "رئاسة الجامعة – القاعة الكبرى", "Presidency – main hall", 33.3445, 44.3915, 16, 9, "07:30-17:00"),
            ("college", "الجامعة التكنولوجية", "University of Technology", "زانکۆی تەکنەلۆجی", "مبنى الخدمات الطلابية", "Student services building", 33.3130, 44.4465, 12, 5, "07:30-17:00"),
            ("hospital", "مدينة الطب", "Medical City", "شاری پزیشکی", "استعلامات مستشفى بغداد التعليمي", "Baghdad Teaching Hospital reception", 33.3485, 44.3830, 16, 12, "00:00-24:00"),
            ("hospital", "مستشفى اليرموك التعليمي", "Al-Yarmouk Teaching Hospital", "نەخۆشخانەی یەرموک", "صالة الانتظار – الطوارئ", "Emergency waiting hall", 33.2960, 44.3460, 12, 7, "00:00-24:00"),
            ("government", "أمانة بغداد", "Baghdad Mayoralty", "شارەوانی بەغدا", "قاعة مراجعة المواطنين", "Citizens' service hall", 33.3340, 44.4000, 12, 8, "08:00-15:00"),
            ("government", "دائرة الأحوال المدنية – المنصور", "Civil Status Directorate – Mansour", "بەڕێوەبەرایەتی باری شارستانی – مەنسور", "صالة البطاقة الوطنية", "National ID hall", 33.3195, 44.3510, 12, 6, "08:00-14:00"),
        };

        var n = 0;
        foreach (var s in stations)
        {
            n++;
            db.Execute("""
                INSERT INTO stations(code, venue_type, name_ar, name_en, name_ku, address_ar, address_en, address_ku, lat, lng, slots_total, available, hours, sort)
                VALUES ($code, $t, $ar, $en, $ku, $aar, $aen, $aen, $lat, $lng, $slots, $avail, $hours, $sort)
                """,
                ("code", $"ST-{n:00}"), ("t", s.Type), ("ar", s.Ar), ("en", s.En), ("ku", s.Ku), ("aar", s.AddrAr), ("aen", s.AddrEn),
                ("lat", s.Lat), ("lng", s.Lng), ("slots", s.Slots), ("avail", s.Avail), ("hours", s.Hours), ("sort", n));
        }
    }

    private static void SeedScooters(Db db)
    {
        if (db.Scalar<long>("SELECT COUNT(*) FROM scooters") > 0) return;

        // Spread a demo fleet around the service areas (deterministic so every install looks the same).
        var centres = new (double Lat, double Lng)[] { (33.3150, 44.3450), (33.3110, 44.3740), (33.2730, 44.3780), (33.3010, 44.3390) };
        var rng = new Random(1042);
        for (var i = 0; i < 28; i++)
        {
            var c = centres[i % centres.Length];
            db.Execute("INSERT INTO scooters(code, lat, lng, battery) VALUES ($code, $lat, $lng, $b)",
                ("code", $"SM-{1001 + i}"),
                ("lat", Math.Round(c.Lat + (rng.NextDouble() - 0.5) * 0.012, 6)),
                ("lng", Math.Round(c.Lng + (rng.NextDouble() - 0.5) * 0.014, 6)),
                ("b", rng.Next(35, 100)));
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
