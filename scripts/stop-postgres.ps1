$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$bin = "C:\Program Files\PostgreSQL\17\bin"
$data = Join-Path $root "data\postgresql"
& (Join-Path $bin "pg_ctl.exe") -D $data -m fast stop
if ($LASTEXITCODE -ne 0) { throw "PostgreSQL stop failed: $LASTEXITCODE" }
