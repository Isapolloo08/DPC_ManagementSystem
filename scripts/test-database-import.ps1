$ErrorActionPreference = 'Stop'
$tools = Split-Path (Get-Command psql.exe).Source
$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$workspace = Join-Path $tempRoot ('dpc-import-test-' + [Guid]::NewGuid().ToString('N'))
$data = Join-Path $workspace 'data'
$importer = Join-Path $PSScriptRoot 'Import-Database.ps1'
$ps = (Get-Process -Id $PID).Path
$password = ConvertTo-SecureString 'fixture@pass$word' -AsPlainText -Force
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = $listener.LocalEndpoint.Port
$listener.Stop()
$started = $false

function Query([string]$Database, [string]$Sql) {
    $value = & "$tools\psql.exe" -X -w -h 127.0.0.1 -p $port -U postgres -d $Database -v ON_ERROR_STOP=1 -tAc $Sql
    if ($LASTEXITCODE -ne 0) { throw 'Fixture query failed.' }
    return $value
}
function Import-Fixture([string]$File, [string]$Database, [string]$EnvPath, [bool]$ExpectSuccess) {
    # SecureString is constructed in the child; no password in the command line.
    $command = "& '$importer' -NoPrompt -BackupFile '$File' -Database '$Database' -DatabaseHost 127.0.0.1 -Port $port -Password (ConvertTo-SecureString 'fixture@pass`$word' -AsPlainText -Force) -EnvFile '$EnvPath'"
    & $ps -NoProfile -Command $command | Out-Host
    if (($LASTEXITCODE -eq 0) -ne $ExpectSuccess) { throw "Unexpected import result for $Database" }
}

try {
    New-Item -ItemType Directory -Path $workspace | Out-Null
    & "$tools\initdb.exe" -D $data -U postgres --auth=trust --encoding=UTF8 --no-locale | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'initdb failed.' }
    $startup = Start-Process -FilePath "$tools\pg_ctl.exe" -ArgumentList @('-D', "`"$data`"", '-l', "`"$(Join-Path $workspace 'postgres.log')`"", '-o', "`"-h 127.0.0.1 -p $port`"", '-w', 'start') -WindowStyle Hidden -PassThru
    # Wait only for pg_ctl, not its long-running postgres descendant.
    $startup.WaitForExit()
    if ($startup.ExitCode -ne 0) { throw 'Temporary PostgreSQL failed to start.' }
    $started = $true
    Query postgres 'CREATE DATABASE fixture' | Out-Null
    Query fixture "CREATE TABLE users (id int, name text); CREATE TABLE roles (id int); CREATE TABLE members (id int); CREATE TABLE ministries (id int); INSERT INTO users VALUES (7, 'Fixture member');" | Out-Null
    $config = Join-Path $workspace '.env'
    [IO.File]::WriteAllText($config, "JWT_SECRET=keep-existing-secret`nDATABASE_URL=old-value`nPORT=4000`n")
    foreach ($format in @('plain', 'custom')) {
        $extension = if ($format -eq 'plain') { 'sql' } else { 'backup' }
        $dump = Join-Path $workspace "fixture.$extension"
        & "$tools\pg_dump.exe" -h 127.0.0.1 -p $port -U postgres -d fixture --no-owner --no-acl "--format=$format" -f $dump
        if ($LASTEXITCODE -ne 0) { throw 'pg_dump fixture failed.' }
        Import-Fixture $dump "import_$format" $config $true
        if ((Query "import_$format" 'SELECT name FROM users WHERE id=7') -ne 'Fixture member') { throw 'Restored data mismatch.' }
        $saved = [IO.File]::ReadAllText($config)
        if (!$saved.Contains('JWT_SECRET=keep-existing-secret') -or !$saved.Contains('fixture%40pass%24word') -or !$saved.Contains("/import_$format")) { throw 'Configuration preservation or URL encoding failed.' }
        Import-Fixture $dump "import_$format" $config $false
        if ([IO.File]::ReadAllText($config) -cne $saved) { throw 'Existing database changed configuration.' }
        if ((Query "import_$format" 'SELECT count(*) FROM users') -ne '1') { throw 'Existing database was modified.' }
    }
    $broken = Join-Path $workspace 'broken.sql'
    & node (Join-Path $PSScriptRoot '..\electron\databaseSetup.integration.cjs') (Join-Path $workspace 'fixture.backup') $port
    if ($LASTEXITCODE -ne 0) { throw 'Native desktop bridge integration failed.' }
    if ((Query import_native_bridge 'SELECT count(*) FROM users') -ne '1') { throw 'Native desktop bridge restored incorrect data.' }
    [IO.File]::WriteAllText($broken, 'CREATE TABLE should_rollback(id int); SELECT missing_column;')
    Import-Fixture $broken 'import_failure' $config $false
    if ((Query import_failure "SELECT count(*) FROM information_schema.tables WHERE table_name='should_rollback'") -ne '0') { throw 'Failed restore did not roll back.' }
    if ([IO.File]::ReadAllText($config) -cne $saved) { throw 'Failed restore changed configuration.' }
    $unrelated = Join-Path $workspace 'unrelated.sql'
    [IO.File]::WriteAllText($unrelated, 'CREATE TABLE unrelated(id int);')
    Import-Fixture $unrelated 'import_unrelated' $config $false
    if ([IO.File]::ReadAllText($config) -cne $saved) { throw 'Non-DPC import changed configuration.' }
    Import-Fixture $unrelated 'bad-name' $config $false
    Write-Host 'PASS: SQL/archive restore, existing database protection, rollback, DPC validation, configuration preservation, URL encoding.' -ForegroundColor Green
} finally {
    if ($started) { Start-Process -FilePath "$tools\pg_ctl.exe" -ArgumentList @('-D', "`"$data`"", '-m', 'fast', '-w', 'stop') -WindowStyle Hidden -Wait }
    $resolved = [IO.Path]::GetFullPath($workspace)
    if ($resolved.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and (Split-Path $resolved -Leaf).StartsWith('dpc-import-test-')) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
