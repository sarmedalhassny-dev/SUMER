param(
  [string]$Source = (Resolve-Path (Join-Path $PSScriptRoot "../web")).Path,
  [string]$Destination = (Join-Path $PSScriptRoot "app/src/main/assets")
)

# Copies the public website (web/) into the Android app assets so the app works offline.
# The admin dashboard is excluded: it only makes sense on the server.

$ErrorActionPreference = "Stop"

if (Test-Path -LiteralPath $Destination) {
  Remove-Item -LiteralPath $Destination -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $Destination | Out-Null

Get-ChildItem -LiteralPath $Source -Force | Where-Object { $_.Name -ne "admin" } | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination $Destination -Recurse -Force
}

Write-Host "Synced $Source -> $Destination"
