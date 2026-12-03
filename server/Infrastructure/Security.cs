using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Sumer.Server.Data;

namespace Sumer.Server.Infrastructure;

public static class Passwords
{
    private const int Iterations = 210_000;
    private const int SaltSize = 16;
    private const int KeySize = 32;

    public static string Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltSize);
        var key = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, KeySize);
        return $"pbkdf2-sha256${Iterations}${Convert.ToBase64String(salt)}${Convert.ToBase64String(key)}";
    }

    public static bool Verify(string password, string stored)
    {
        var parts = stored.Split('$');
        if (parts.Length != 4 || parts[0] != "pbkdf2-sha256" || !int.TryParse(parts[1], out var iterations)) return false;
        var salt = Convert.FromBase64String(parts[2]);
        var expected = Convert.FromBase64String(parts[3]);
        var actual = Rfc2898DeriveBytes.Pbkdf2(password, salt, iterations, HashAlgorithmName.SHA256, expected.Length);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }
}

/// <summary>Opaque session tokens stored hashed in the database and sent as HttpOnly cookies.</summary>
public sealed class Sessions(Db db)
{
    public const string UserCookie = "sumer_session";
    public const string AdminCookie = "sumer_admin";

    /// <summary>Header the mobile app sends; it receives the token in the response body and uses it as a Bearer token.</summary>
    public const string MobileClientHeader = "X-Sumer-Client";

    public static bool IsMobile(HttpContext http) =>
        http.Request.Headers.TryGetValue(MobileClientHeader, out var v) && v == "mobile";

    /// <summary>Creates a session. Browsers get an HttpOnly cookie; the mobile app gets the token returned.</summary>
    public string? SignIn(HttpContext http, string kind, long subjectId)
    {
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        var mobile = kind == "user" && IsMobile(http);
        var lifetime = kind == "admin" ? TimeSpan.FromHours(12) : TimeSpan.FromDays(mobile ? 180 : 30);
        var expires = DateTime.UtcNow.Add(lifetime);
        db.Execute("INSERT INTO sessions(token_hash, kind, subject_id, expires_at) VALUES ($h, $k, $s, $e)",
            ("h", HashToken(token)), ("k", kind), ("s", subjectId), ("e", expires.ToString("yyyy-MM-dd HH:mm:ss")));

        if (mobile) return token;
        http.Response.Cookies.Append(CookieName(kind), token, new CookieOptions
        {
            HttpOnly = true,
            Secure = http.Request.IsHttps,
            SameSite = SameSiteMode.Strict,
            Expires = expires,
            Path = "/",
        });
        return null;
    }

    public void SignOut(HttpContext http, string kind)
    {
        if (Token(http, kind) is { } token)
        {
            db.Execute("DELETE FROM sessions WHERE token_hash = $h", ("h", HashToken(token)));
        }
        http.Response.Cookies.Delete(CookieName(kind), new CookieOptions { Path = "/" });
    }

    public long? Current(HttpContext http, string kind)
    {
        if (Token(http, kind) is not { } token) return null;
        return db.Scalar<long?>(
            "SELECT subject_id FROM sessions WHERE token_hash = $h AND kind = $k AND expires_at > datetime('now')",
            ("h", HashToken(token)), ("k", kind));
    }

    /// <summary>The session token from the cookie, or (users only) from an "Authorization: Bearer" header.</summary>
    private static string? Token(HttpContext http, string kind)
    {
        if (http.Request.Cookies.TryGetValue(CookieName(kind), out var cookie) && !string.IsNullOrEmpty(cookie)) return cookie;
        if (kind != "user") return null;
        var auth = http.Request.Headers.Authorization.ToString();
        return auth.StartsWith("Bearer ", StringComparison.Ordinal) && auth.Length > 7 ? auth[7..].Trim() : null;
    }

    public void RevokeAll(string kind, long subjectId, HttpContext? keep = null)
    {
        var keepHash = keep is not null && Token(keep, kind) is { } t ? HashToken(t) : "";
        db.Execute("DELETE FROM sessions WHERE kind = $k AND subject_id = $s AND token_hash <> $keep",
            ("k", kind), ("s", subjectId), ("keep", keepHash));
    }

    private static string CookieName(string kind) => kind == "admin" ? AdminCookie : UserCookie;

    private static string HashToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}

public static partial class Validate
{
    [GeneratedRegex(@"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")]
    private static partial Regex EmailRegex();

    [GeneratedRegex(@"^07[3-9]\d{8}$")]
    private static partial Regex IraqiMobileRegex();

    public static string Clean(string? value, int max = 200)
    {
        var s = (value ?? string.Empty).Trim();
        return s.Length > max ? s[..max] : s;
    }

    public static bool IsEmail(string value) => value.Length <= 160 && EmailRegex().IsMatch(value);

    /// <summary>Normalises +9647xx / 009647xx / 7xx forms to the local 07xxxxxxxxx form.</summary>
    public static string? NormalizeIraqiPhone(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var digits = new string(raw.Where(char.IsDigit).Select(c => (char)('0' + (int)char.GetNumericValue(c))).ToArray());
        if (digits.StartsWith("00964")) digits = "0" + digits[5..];
        else if (digits.StartsWith("964")) digits = "0" + digits[3..];
        else if (digits.Length == 10 && digits.StartsWith('7')) digits = "0" + digits;
        return IraqiMobileRegex().IsMatch(digits) ? digits : null;
    }
}
