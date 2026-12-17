param(
    [Parameter(Mandatory=$true)][string]$BackupFile,
    [string]$HostName = "localhost",
    [int]$Port = 5432,
    [string]$Database = "aivitals",
    [string]$User = "postgres"
)

if (-not (Test-Path $BackupFile)) {
    throw "Backup file was not found: $BackupFile"
}
$env:PGPASSWORD = $env:AIVITALS_DB_PASSWORD
if (-not $env:PGPASSWORD) {
    throw "Set AIVITALS_DB_PASSWORD before running a restore."
}

& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" `
    --host=$HostName --port=$Port --username=$User --dbname=$Database `
    --clean --if-exists --no-owner --single-transaction $BackupFile
if ($LASTEXITCODE -ne 0) {
    throw "Database restore failed."
}
