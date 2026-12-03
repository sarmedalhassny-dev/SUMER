using System.Text.Json;
using Anthropic;
using Anthropic.Models.Beta;
using Anthropic.Models.Beta.Messages;

namespace Sumer.Server.Infrastructure;

/// <summary>
/// Claude vision checks: the end-of-ride parking photo and identity documents (ID + live selfie).
/// Credentials come from Ai:ApiKey in appsettings or the ANTHROPIC_API_KEY environment variable.
/// When none is configured, <see cref="Enabled"/> is false and callers fall back to manual review.
/// </summary>
public sealed class AiVision
{
    private const string Model = "claude-opus-5-5";
    private readonly AnthropicClient? _client;
    private readonly ILogger<AiVision> _log;

    public AiVision(IConfiguration config, ILogger<AiVision> log)
    {
        _log = log;
        var key = config["Ai:ApiKey"];
        if (string.IsNullOrWhiteSpace(key)) key = Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY");
        if (!string.IsNullOrWhiteSpace(key)) _client = new AnthropicClient { ApiKey = key };
    }

    public bool Enabled => _client is not null;

    // ---------------- Parking photo ----------------

    private const string ParkingPrompt = """
        You review the end-of-ride photo for SUMER, an electric scooter rental service in Baghdad.
        Riders must park the scooter upright and secure it to a fixed object (a pole, tree, fence or
        bike rack) with the scooter's lock or cable, without blocking a sidewalk, doorway, ramp or road.

        Look at the photo and judge:
        - scooter_visible: an electric kick scooter is clearly in the photo.
        - upright: it is standing on its kickstand or leaning safely, not lying on the ground.
        - secured: it is attached to a fixed object (lock/cable visibly touching a pole, tree, fence or rack).
        - secured_to: what it is attached to ("pole", "tree", "fence", "rack", "other" or "none").
        - blocking: it blocks a walkway, entrance, ramp or the road.
        Approve only when scooter_visible, upright and secured are all true and blocking is false.
        If the photo is too dark or blurry to judge, reject and ask for a clearer photo.
        Write reason_ar in Iraqi-friendly Modern Standard Arabic and reason_en in English: one short sentence
        telling the rider what is good or exactly what to fix.
        """;

    private static readonly Dictionary<string, JsonElement> ParkingSchema = Schema(new
    {
        type = "object",
        additionalProperties = false,
        required = new[] { "scooter_visible", "upright", "secured", "secured_to", "blocking", "approved", "reason_ar", "reason_en" },
        properties = new
        {
            scooter_visible = new { type = "boolean" },
            upright = new { type = "boolean" },
            secured = new { type = "boolean" },
            secured_to = new { type = "string", @enum = new[] { "pole", "tree", "fence", "rack", "other", "none" } },
            blocking = new { type = "boolean" },
            approved = new { type = "boolean" },
            reason_ar = new { type = "string" },
            reason_en = new { type = "string" },
        },
    });

    public Task<JsonElement?> CheckParking(byte[] jpeg, CancellationToken ct) =>
        Ask(ParkingPrompt, [jpeg], "Check this parking photo.", ParkingSchema, Effort.Low, ct);

    // ---------------- Identity (KYC) ----------------

    private const string IdentityPrompt = """
        You assist SUMER's account verification (know-your-customer) for scooter and power-bank rentals in Iraq.
        You receive photos of an identity document (the Iraqi unified national ID card, an older Iraqi civil ID,
        an Iraqi or foreign passport, or an Iraqi driving licence) and a live selfie taken in the app.
        The name the person registered with is given in the request.

        Check the document:
        - document_type: what the document is ("iraqi_national_id", "iraqi_civil_id", "passport", "driving_licence", "other", "none").
        - document_readable: the text and photo on the document are clear enough to read.
        - document_genuine_looking: it looks like a photo of a real physical document, not a screenshot, a photo of a
          screen, a photocopy or an edited image. Report what you see; you cannot prove authenticity.
        - full_name, document_number, expiry_date (YYYY-MM-DD or ""), as printed. Use "" when not visible.
        - expired: the expiry date is before today's date given in the request.
        - name_matches: the printed name plausibly matches the registered name (allow Arabic/Latin transliteration
          differences and missing middle names).
        Check the selfie:
        - selfie_live: it shows exactly one real person photographed directly (not a photo of a photo, a screen or a mask).
        - selfie_quality_ok: the face is well lit, sharp and not covered.
        Do NOT try to identify who the person is and do not compare faces; matching the selfie to the document photo
        is done separately by a human reviewer.

        Set verdict to "approved" only when the document is readable, genuine-looking, not expired, the name matches
        and the selfie is live and of good quality. Use "rejected" when the document is clearly not an identity
        document, expired, or the selfie is not live. Otherwise use "needs_review".
        issues: short English codes for problems found (empty when none).
        reason_ar / reason_en: one sentence for the user explaining the result and what to fix if anything.
        """;

    private static readonly Dictionary<string, JsonElement> IdentitySchema = Schema(new
    {
        type = "object",
        additionalProperties = false,
        required = new[]
        {
            "document_type", "document_readable", "document_genuine_looking", "full_name", "document_number",
            "expiry_date", "expired", "name_matches", "selfie_live", "selfie_quality_ok", "issues", "verdict",
            "reason_ar", "reason_en",
        },
        properties = new
        {
            document_type = new { type = "string", @enum = new[] { "iraqi_national_id", "iraqi_civil_id", "passport", "driving_licence", "other", "none" } },
            document_readable = new { type = "boolean" },
            document_genuine_looking = new { type = "boolean" },
            full_name = new { type = "string" },
            document_number = new { type = "string" },
            expiry_date = new { type = "string" },
            expired = new { type = "boolean" },
            name_matches = new { type = "boolean" },
            selfie_live = new { type = "boolean" },
            selfie_quality_ok = new { type = "boolean" },
            issues = new { type = "array", items = new { type = "string" } },
            verdict = new { type = "string", @enum = new[] { "approved", "needs_review", "rejected" } },
            reason_ar = new { type = "string" },
            reason_en = new { type = "string" },
        },
    });

    public Task<JsonElement?> CheckIdentity(IReadOnlyList<byte[]> documentImages, byte[] selfie, string docType,
                                            string registeredName, CancellationToken ct)
    {
        var images = documentImages.Append(selfie).ToList();
        var text =
            $"Registered name: {registeredName}\nDocument type chosen by the user: {docType}\n" +
            $"Today's date: {DateTime.UtcNow:yyyy-MM-dd}\n" +
            $"The first {documentImages.Count} image(s) are the document (front, then back); the last image is the live selfie.";
        return Ask(IdentityPrompt, images, text, IdentitySchema, Effort.Medium, ct);
    }

    // ---------------- Shared request ----------------

    private async Task<JsonElement?> Ask(string system, IReadOnlyList<byte[]> images, string text,
                                         Dictionary<string, JsonElement> schema, Effort effort, CancellationToken ct)
    {
        if (_client is null) return null;

        var content = new List<BetaContentBlockParam>();
        foreach (var img in images)
        {
            content.Add(new BetaImageBlockParam
            {
                Source = new BetaBase64ImageSource { Data = Convert.ToBase64String(img), MediaType = MediaType.ImageJpeg },
            });
        }
        content.Add(new BetaTextBlockParam { Text = text });

        try
        {
            var response = await _client.Beta.Messages.Create(new MessageCreateParams
            {
                Model = Model,
                MaxTokens = 4000,
                // A policy decline is re-served by the API's default fallback model inside the same call.
                Betas = [AnthropicBeta.ServerSideFallback2026_07_01],
                Fallbacks = new Default(),
                System = system,
                OutputConfig = new BetaOutputConfig { Effort = effort, Format = new BetaJsonOutputFormat { Schema = schema } },
                Messages = [new BetaUserMessageParam { Content = content }],
            }, ct);

            if (response.StopReason == "refusal")
            {
                _log.LogWarning("AI check declined by the model; sending to manual review");
                return null;
            }
            var json = string.Concat(response.Content.Select(b => b.TryPickText(out var t) ? t.Text : ""));
            using var doc = JsonDocument.Parse(json);
            return doc.RootElement.Clone();
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // Network/API problems must not block riders: the caller falls back to manual review.
            _log.LogWarning(ex, "AI vision request failed");
            return null;
        }
    }

    private static Dictionary<string, JsonElement> Schema(object shape)
    {
        var el = JsonSerializer.SerializeToElement(shape);
        return el.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.Clone());
    }
}
