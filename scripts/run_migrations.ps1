param(
    [string]$HostName = "localhost",
    [int]$Port = 5432,
    [string]$Database = "aivitals",
    [string]$User = "postgres"
)

$env:PGPASSWORD = $env:AIVITALS_DB_PASSWORD
if (-not $env:PGPASSWORD) {
    throw "Set AIVITALS_DB_PASSWORD before running migrations."
}

foreach ($file in Get-ChildItem ".\db" -Filter "*.sql" | Sort-Object Name) {
    & "C:\Program Files\PostgreSQL\16\bin\psql.exe" `
        --host=$HostName --port=$Port --username=$User --dbname=$Database `
        --set=ON_ERROR_STOP=1 --file=$file.FullName
    if ($LASTEXITCODE -ne 0) {
        throw "Migration failed: $($file.Name)"
    }
}
