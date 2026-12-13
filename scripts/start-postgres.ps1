$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$bin = "C:\Program Files\PostgreSQL\17\bin"
$data = Join-Path $root "data\postgresql"
$log = Join-Path $root "logs\postgres.log"
if (-not (Test-Path (Join-Path $data "PG_VERSION"))) { throw "Project PostgreSQL data directory is missing." }
& (Join-Path $bin "pg_ctl.exe") -D $data -o "-p 5433 -h 127.0.0.1" -l $log start
if ($LASTEXITCODE -ne 0) { throw "PostgreSQL start failed: $LASTEXITCODE" }
& (Join-Path $bin "pg_isready.exe") -h 127.0.0.1 -p 5433
