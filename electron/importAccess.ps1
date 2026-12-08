param(
  [Parameter(Mandatory = $true)][string]$DatabasePath,
  [Parameter(Mandatory = $true)][string]$OutputPath
)

$ErrorActionPreference = 'Stop'
$connection = New-Object -ComObject ADODB.Connection
$opened = $false
$chosenProvider = $null
$resultTables = New-Object System.Collections.Generic.List[object]
$resultQueries = New-Object System.Collections.Generic.List[object]
$queryWarnings = New-Object System.Collections.Generic.List[string]

try {
  foreach ($provider in @('Microsoft.ACE.OLEDB.16.0', 'Microsoft.ACE.OLEDB.12.0')) {
    try {
      $connection.ConnectionString = "Provider=$provider;Data Source=$DatabasePath;Persist Security Info=False;"
      $connection.Open()
      $opened = $true
      $chosenProvider = $provider
      break
    } catch {
      if ($connection.State -ne 0) { $connection.Close() }
    }
  }

  if (-not $opened) {
    throw 'Microsoft Access Database Engine (ACE) could not open this file. Install the Access Database Engine with the same 32/64-bit architecture as OpenAccess Studio.'
  }

  $catalog = $connection.OpenSchema(20) # adSchemaTables
  $tableNames = New-Object System.Collections.Generic.List[string]
  while (-not $catalog.EOF) {
    $type = [string]$catalog.Fields.Item('TABLE_TYPE').Value
    $name = [string]$catalog.Fields.Item('TABLE_NAME').Value
    if ($type -eq 'TABLE' -and
      -not $name.StartsWith('MSys', [System.StringComparison]::OrdinalIgnoreCase) -and
      -not $name.StartsWith('USys', [System.StringComparison]::OrdinalIgnoreCase) -and
      -not $name.StartsWith('_OA_', [System.StringComparison]::OrdinalIgnoreCase)) {
      $tableNames.Add($name)
    }
    $catalog.MoveNext()
  }
  $catalog.Close()

  foreach ($tableName in $tableNames) {
    $escapedTable = $tableName.Replace(']', ']]')
    $recordset = New-Object -ComObject ADODB.Recordset
    $recordset.Open("SELECT * FROM [$escapedTable]", $connection, 0, 1)
    $columns = New-Object System.Collections.Generic.List[object]
    foreach ($field in $recordset.Fields) {
      $columns.Add(@{ name = [string]$field.Name; adoType = [int]$field.Type; size = [int]$field.DefinedSize })
    }
    $rows = New-Object System.Collections.Generic.List[object]
    while (-not $recordset.EOF) {
      $values = New-Object System.Collections.Generic.List[object]
      foreach ($field in $recordset.Fields) {
        $value = $field.Value
        if ($null -eq $value -or $value -is [System.DBNull]) {
          $values.Add($null)
        } elseif ($value -is [byte[]]) {
          $values.Add([Convert]::ToBase64String($value))
        } elseif ($value -is [datetime]) {
          $values.Add($value.ToString('o', [Globalization.CultureInfo]::InvariantCulture))
        } elseif ($value -is [bool]) {
          $values.Add($value)
        } elseif ($value -is [string] -or $value -is [int] -or $value -is [long] -or $value -is [double] -or $value -is [decimal]) {
          $values.Add($value)
        } else {
          $values.Add([string]$value)
        }
      }
      $rows.Add(@($values.ToArray()))
      $recordset.MoveNext()
    }
    $recordset.Close()
    $resultTables.Add(@{ name = $tableName; columns = @($columns.ToArray()); rows = @($rows.ToArray()) })
  }

  # DAO exposes saved Access QueryDefs, including their SQL and query type. Keep
  # them as OpenAccess query objects rather than attempting to execute action SQL.
  $daoDatabase = $null
  $daoEngine = $null
  foreach ($daoProgId in @('DAO.DBEngine.120', 'DAO.DBEngine.160')) {
    try {
      $daoEngine = New-Object -ComObject $daoProgId
      $daoDatabase = $daoEngine.OpenDatabase($DatabasePath, $false, $true)
      break
    } catch {
      $daoDatabase = $null
      $daoEngine = $null
    }
  }
  if ($null -ne $daoDatabase) {
    try {
      foreach ($queryDef in $daoDatabase.QueryDefs) {
        $queryName = [string]$queryDef.Name
        if ($queryName.StartsWith('~', [System.StringComparison]::Ordinal) -or $queryName.StartsWith('MSys', [System.StringComparison]::OrdinalIgnoreCase)) { continue }
        $querySql = [string]$queryDef.SQL
        if (-not [string]::IsNullOrWhiteSpace($querySql)) {
          $resultQueries.Add(@{ name = $queryName; sql = $querySql; queryType = [int]$queryDef.Type })
        }
      }
    } catch {
      $queryWarnings.Add("Access tables were read, but saved queries could not be enumerated: $($_.Exception.Message)")
    } finally {
      try { $daoDatabase.Close() } catch {}
    }
  } else {
    $queryWarnings.Add('Access tables were read, but saved query definitions could not be read because DAO is unavailable. Install the Microsoft Access Database Engine matching the app architecture.')
  }

  $payload = @{ provider = $chosenProvider; tables = @($resultTables.ToArray()); queries = @($resultQueries.ToArray()); warnings = @($queryWarnings.ToArray()) } | ConvertTo-Json -Depth 8 -Compress
  [System.IO.File]::WriteAllText($OutputPath, $payload, (New-Object System.Text.UTF8Encoding -ArgumentList $false))
} finally {
  if ($connection.State -ne 0) { $connection.Close() }
  [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($connection)
}
