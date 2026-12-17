param(
    [string]$HostName = "localhost",
    [int]$Port = 5432,
    [string]$Database = "aivitals",
    [string]$User = "postgres",
    [string]$OutputDir = ".\backups"
)

$env:PGPASSWORD = $env:AIVITALS_DB_PASSWORD
if (-not $env:PGPASSWORD) {
    throw "Set AIVITALS_DB_PASSWORD before running a backup."
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$file = Join-Path $OutputDir "aivitals-$timestamp.dump"
& "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" `
    --host=$HostName --port=$Port --username=$User --dbname=$Database `
    --format=custom --file=$file
if ($LASTEXITCODE -ne 0) {
    throw "Database backup failed."
}
Write-Output $file
