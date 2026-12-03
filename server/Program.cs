using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.FileProviders;
using Sumer.Server.Data;
using Sumer.Server.Endpoints;
using Sumer.Server.Infrastructure;

var builder = WebApplication.CreateBuilder(args);

// ---- Paths (all configurable in appsettings.json) ----
string ResolvePath(string? configured, string fallback) =>
    Path.GetFullPath(Path.Combine(builder.Environment.ContentRootPath, configured is { Length: > 0 } ? configured : fallback));

var siteRoot = ResolvePath(builder.Configuration["Site:Root"], "../web");
var dataDir = ResolvePath(builder.Configuration["Data:Directory"], "App_Data");
var uploadsDir = Path.Combine(dataDir, "uploads");
Directory.CreateDirectory(uploadsDir);

builder.Services.AddSingleton(new Db(Path.Combine(dataDir, "sumer.db")));
builder.Services.AddSingleton<Sessions>();
builder.Services.AddSingleton<AiVision>();
builder.Services.AddProblemDetails();
builder.Services.Configure<Microsoft.AspNetCore.Http.Features.FormOptions>(o => o.MultipartBodyLengthLimit = 14 * 1024 * 1024);
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 14 * 1024 * 1024);

builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
});

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    static string Ip(HttpContext c) => c.Connection.RemoteIpAddress?.ToString() ?? "unknown";
    o.AddPolicy("auth", c => RateLimitPartition.GetFixedWindowLimiter(Ip(c),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("forms", c => RateLimitPartition.GetFixedWindowLimiter(Ip(c),
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1) }));
});

var app = builder.Build();

Schema.Initialize(app.Services.GetRequiredService<Db>(), app.Configuration, app.Logger, dataDir);

app.UseForwardedHeaders();
app.UseExceptionHandler();
app.UseStatusCodePages();

app.Use(async (context, next) =>
{
    var headers = context.Response.Headers;
    headers.XContentTypeOptions = "nosniff";
    headers.XFrameOptions = "SAMEORIGIN";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    headers["Permissions-Policy"] = "geolocation=(self), camera=(), microphone=()";
    if (context.Request.Path.StartsWithSegments("/api"))
    {
        headers.CacheControl = "no-store";
    }
    await next();
});

// ---- Static site ----
var files = new PhysicalFileProvider(siteRoot);
app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = files,
    OnPrepareResponse = ctx =>
    {
        // Images/fonts are versioned rarely: cache a week. HTML/CSS/JS revalidate so edits show up immediately.
        var path = ctx.File.Name;
        var longCache = path.EndsWith(".jpg") || path.EndsWith(".png") || path.EndsWith(".webp") || path.EndsWith(".svg");
        ctx.Context.Response.Headers.CacheControl = longCache ? "public, max-age=604800" : "no-cache";
    },
});

// Routing must come after static files, otherwise the 404 fallback swallows "/" and "/admin/".
app.UseRouting();
app.UseRateLimiter();

// ---- API ----
app.MapPublicEndpoints();
app.MapAccountEndpoints(uploadsDir);
app.MapMobilityEndpoints(uploadsDir);
app.MapVerifyEndpoints(uploadsDir);
app.MapAdminEndpoints(uploadsDir);

// Unknown API routes return JSON 404; unknown pages get the site's 404 page.
app.MapFallback("/api/{**rest}", () => Results.NotFound());
app.MapFallback(async context =>
{
    context.Response.StatusCode = StatusCodes.Status404NotFound;
    var notFound = files.GetFileInfo("404.html");
    if (notFound.Exists)
    {
        context.Response.ContentType = "text/html; charset=utf-8";
        await context.Response.SendFileAsync(notFound);
    }
});

app.Logger.LogInformation("Serving site from {Root}; data in {Data}", siteRoot, dataDir);
app.Run();
