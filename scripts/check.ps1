# Repo gate: TypeScript check plus the full test suite (the focused .accdb suite runs inside it).
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

node ./node_modules/typescript/bin/tsc
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

node ./node_modules/vitest/vitest.mjs run --testTimeout=30000
exit $LASTEXITCODE
