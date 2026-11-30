# Instructions for AI assistants

- **Site** (`web/`): static HTML/CSS/JS, no build step. Arabic copy is authored directly in the HTML; `assets/js/i18n.js` holds English and Kurdish (plus Arabic strings produced by JS). Every translatable element uses `data-i18n="key"` or `data-i18n-attr="attr:key"`.
- The header and footer are rendered by `assets/js/app.js`; pages provide `<div data-site-header>` / `<div data-site-footer>` and `<body data-page="...">`.
- Design tokens and components live in `assets/css/sumer.css` (lapis night, gold, clay, cuneiform/ziggurat motifs). Use logical CSS properties so RTL and LTR both work.
- **Server** (`server/`): ASP.NET Core minimal API on .NET 11 with SQLite (`Microsoft.Data.Sqlite`). Schema and seed data are in `Data/Schema.cs`; endpoints in `Endpoints/`. Run with `cd server && dotnet run` → http://localhost:8000.
- Never store card numbers/CVV. Uploaded documents live in `server/App_Data/uploads` (outside the web root) and are served only to admins.
- After changing `web/`, run `android-webview/sync-assets.ps1` to update the Android app assets.
