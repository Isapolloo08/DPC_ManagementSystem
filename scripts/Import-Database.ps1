[CmdletBinding()]
param(
    [string]$BackupFile,
    [string]$Database,
    [string]$DatabaseHost = 'localhost',
    [int]$Port = 5432,
    [string]$Username = 'postgres',
    [Security.SecureString]$Password,
    [string]$PostgresBin,
    [string[]]$EnvFile = @(),
    [switch]$NoPrompt
)

$ErrorActionPreference = 'Stop'

function Find-PostgresTool([string]$Name) {
    if ($PostgresBin) {
        $candidate = Join-Path $PostgresBin "$Name.exe"
        if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
        throw "Cannot find $Name.exe in the PostgreSQL bin folder."
    }
    $command = Get-Command "$Name.exe" -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    $installRoot = Join-Path $env:ProgramFiles 'PostgreSQL'
    if (Test-Path -LiteralPath $installRoot) {
        $versions = Get-ChildItem -LiteralPath $installRoot -Directory | Sort-Object { [version]$_.Name } -Descending
        foreach ($version in $versions) {
            $candidate = Join-Path $version.FullName "bin\$Name.exe"
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
        }
    }
    throw "Install PostgreSQL command-line tools, or pass -PostgresBin 'C:\Program Files\PostgreSQL\18\bin'."
}

function Invoke-Psql([string[]]$QueryArguments, [string]$Target = 'postgres') {
    $result = & $script:psql -X -w -h $DatabaseHost -p $Port -U $Username -d $Target -v ON_ERROR_STOP=1 @QueryArguments
    if ($LASTEXITCODE -ne 0) { throw "PostgreSQL command failed (exit $LASTEXITCODE). Configuration was not changed." }
    return $result
}

function Save-DatabaseUrl([string]$FilePath, [string]$ConnectionUrl) {
    $fullPath = [IO.Path]::GetFullPath($FilePath)
    $content = if (Test-Path -LiteralPath $fullPath) { [IO.File]::ReadAllText($fullPath) } else { '' }
    $assignment = "DATABASE_URL='$ConnectionUrl'"
    if ($content -match '(?m)^\s*(?:export\s+)?DATABASE_URL\s*=') {
        $content = [regex]::Replace($content, '(?m)^\s*(?:export\s+)?DATABASE_URL\s*=.*$', [System.Text.RegularExpressions.MatchEvaluator]{ param($match) $assignment })
    } else {
        $content = $content.TrimEnd() + "`r`n$assignment`r`n"
    }
    # Only the database URL is updated; existing application secrets/settings remain intact.
    [IO.File]::WriteAllText($fullPath, $content, (New-Object Text.UTF8Encoding($false)))
    Write-Host "Saved connection in $fullPath"
}

try {
    if (!$NoPrompt) {
        Write-Host 'DPC database import - run on the Master PC with the app closed.'
        Write-Host 'Use a trusted single-database pg_dump backup. Existing databases are never replaced.'
        if (!$BackupFile) { $BackupFile = Read-Host 'Full path to .sql, .backup, or .dump file' }
        if (!$Database) { $Database = Read-Host 'NEW database name (example: chms_db)' }
        $inputHost = Read-Host "PostgreSQL host [$DatabaseHost]"
        if ($inputHost) { $DatabaseHost = $inputHost }
        $inputPort = Read-Host "PostgreSQL port [$Port]"
        if ($inputPort) { $Port = [int]$inputPort }
        $inputUser = Read-Host "PostgreSQL user [$Username]"
        if ($inputUser) { $Username = $inputUser }
    }
    if (!$Database -or $Database -cnotmatch '^[a-z][a-z0-9_]{0,62}$' -or $Database -in @('postgres', 'template0', 'template1')) {
        throw 'Choose a new database name: lowercase letters, numbers, underscores; start with a letter (max 63).'
    }
    if ($Port -lt 1 -or $Port -gt 65535) { throw 'Port must be between 1 and 65535.' }
    if ($DatabaseHost -notin @('localhost', '127.0.0.1', '::1')) { throw 'Run setup on the Master PC using localhost, 127.0.0.1, or ::1.' }
    if (!$Username -or $Username.StartsWith('-')) { throw 'Enter a PostgreSQL username.' }
    if (!$BackupFile) { throw 'BackupFile is required.' }
    $BackupFile = (Resolve-Path -LiteralPath $BackupFile.Trim('"')).Path
    if (!(Test-Path -LiteralPath $BackupFile -PathType Leaf) -or (Get-Item -LiteralPath $BackupFile).Length -eq 0) { throw 'Backup must be a non-empty file.' }
    $extension = [IO.Path]::GetExtension($BackupFile).ToLowerInvariant()
    if ($extension -notin @('.sql', '.backup', '.dump')) { throw 'Use a .sql, .backup, or .dump PostgreSQL backup. App JSON backups use Settings > Restore.' }
    $script:psql = Find-PostgresTool 'psql'
    $restore = if ($extension -ne '.sql') { Find-PostgresTool 'pg_restore' }
    if (!$Password) {
        if ($NoPrompt) { throw 'Supply -Password as a SecureString with -NoPrompt.' }
        $Password = Read-Host 'PostgreSQL password (hidden)' -AsSecureString
    }
    if (!$NoPrompt) {
        Write-Host "Import: $BackupFile -> ${DatabaseHost}:${Port}/$Database"
        if ((Read-Host 'Type IMPORT to create this database and restore the backup') -cne 'IMPORT') { throw 'Import cancelled.' }
    }

    $previousPassword = $env:PGPASSWORD
    $previousTimeout = $env:PGCONNECT_TIMEOUT
    try {
        $env:PGPASSWORD = [Net.NetworkCredential]::new('', $Password).Password
        $env:PGCONNECT_TIMEOUT = '10'
        $exists = Invoke-Psql -QueryArguments @('-tAc', "SELECT 1 FROM pg_database WHERE datname = '$Database'")
        if ($exists -eq '1') { throw "Database '$Database' already exists. Choose a NEW name; nothing was imported." }
        # CREATE DATABASE also rejects a name created concurrently after the check.
        Invoke-Psql -QueryArguments @('-c', "CREATE DATABASE `"$Database`" TEMPLATE template0") | Out-Host
        Write-Host 'Database created. Restoring backup...'
        if ($extension -eq '.sql') {
            Invoke-Psql -Target $Database -QueryArguments @('--single-transaction', '-f', $BackupFile) | Out-Host
        } else {
            & $restore -w -h $DatabaseHost -p $Port -U $Username -d $Database --single-transaction --exit-on-error --no-owner --no-privileges $BackupFile
            if ($LASTEXITCODE -ne 0) { throw "pg_restore failed (exit $LASTEXITCODE). Configuration was not changed." }
        }
        $valid = Invoke-Psql -Target $Database -QueryArguments @('-tAc', "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('users','roles','members','ministries')")
        if ($valid -ne '4') { throw 'Import completed but required DPC tables are missing. Configuration was not changed.' }
        Write-Host 'Import successful. DPC core tables verified.' -ForegroundColor Green
        if (!$NoPrompt -and !$EnvFile.Count) {
            if ((Read-Host 'Save connection for this source checkout? (y/N)') -match '^[yY]$') {
                $repo = Split-Path $PSScriptRoot -Parent
                $EnvFile = @((Join-Path $repo '.env'), (Join-Path $repo 'server\.env'))
            }
        }
        $encodedUser = [Uri]::EscapeDataString($Username)
        $encodedPassword = [Uri]::EscapeDataString($env:PGPASSWORD)
        $urlHost = if ($DatabaseHost -eq '::1') { '[::1]' } else { $DatabaseHost }
        $url = "postgres://${encodedUser}:${encodedPassword}@${urlHost}:${Port}/$Database"
        foreach ($file in $EnvFile) { Save-DatabaseUrl $file $url }
        Write-Host 'Restart the app in Master PC mode. Sign in with an account from the backup.'
    } finally {
        $env:PGPASSWORD = $previousPassword
        $env:PGCONNECT_TIMEOUT = $previousTimeout
    }
} catch {
    Write-Host "Setup stopped: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'If a new database was created, it is retained for inspection. Retry with another name after fixing the error.'
    exit 1
}
