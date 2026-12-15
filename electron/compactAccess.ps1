param(
  [Parameter(Mandatory = $true)][string]$DatabasePath,
  [Parameter(Mandatory = $true)][string]$OutputPath,
  [Parameter(Mandatory = $true)][string]$ResultPath
)

# Compact a .accdb/.mdb with the Access Database Engine (DAO). The caller closes
# the UCanAccess bridge first so Jet/ACE owns the file exclusively.
$ErrorActionPreference = 'Stop'
$engine = $null
$check = $null

try {
  if (-not (Test-Path -LiteralPath $DatabasePath -PathType Leaf)) {
    throw "Database file not found: $DatabasePath"
  }
  if (Test-Path -LiteralPath $OutputPath) {
    throw "The compact destination already exists: $OutputPath"
  }

  foreach ($progId in @('DAO.DBEngine.120', 'DAO.DBEngine.160')) {
    try {
      $engine = New-Object -ComObject $progId
      break
    } catch {
      $engine = $null
    }
  }
  if ($null -eq $engine) {
    throw 'DAO is not available. Install Microsoft Access or the Microsoft Access Database Engine matching the app architecture.'
  }

  $source = (Get-Item -LiteralPath $DatabasePath).FullName
  $engine.CompactDatabase($source, $OutputPath)

  if (-not (Test-Path -LiteralPath $OutputPath -PathType Leaf)) {
    throw 'Compact & Repair reported success but no compacted file was created.'
  }

  $tableCount = 0
  foreach ($provider in @('Microsoft.ACE.OLEDB.16.0', 'Microsoft.ACE.OLEDB.12.0')) {
    try {
      $check = New-Object -ComObject ADODB.Connection
      $check.ConnectionString = "Provider=$provider;Data Source=$OutputPath;Persist Security Info=False;"
      $check.Open()
      break
    } catch {
      if ($null -ne $check -and $check.State -ne 0) { $check.Close() }
      $check = $null
    }
  }
  if ($null -eq $check) {
    throw 'The compacted file was created but could not be reopened with the Access Database Engine.'
  }
  $catalog = $check.OpenSchema(20) # adSchemaTables
  while (-not $catalog.EOF) {
    if ([string]$catalog.Fields.Item('TABLE_TYPE').Value -eq 'TABLE') { $tableCount++ }
    $catalog.MoveNext()
  }
  $catalog.Close()

  $payload = @{
    ok = $true
    tables = $tableCount
    sizeBytes = (Get-Item -LiteralPath $OutputPath).Length
  } | ConvertTo-Json -Depth 4 -Compress
  [System.IO.File]::WriteAllText($ResultPath, $payload, (New-Object System.Text.UTF8Encoding -ArgumentList $false))
} catch {
  $message = $_.Exception.Message
  $payload = @{ ok = $false; error = $message } | ConvertTo-Json -Depth 4 -Compress
  [System.IO.File]::WriteAllText($ResultPath, $payload, (New-Object System.Text.UTF8Encoding -ArgumentList $false))
  throw
} finally {
  if ($null -ne $check) {
    try { if ($check.State -ne 0) { $check.Close() } } catch {}
    try { [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($check) } catch {}
  }
  if ($null -ne $engine) {
    try { [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($engine) } catch {}
  }
}
