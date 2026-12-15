param(
  [Parameter(Mandatory = $true)][string]$DatabasePath,
  [Parameter(Mandatory = $true)][string]$OutputPath
)

$ErrorActionPreference = 'Stop'
$connection = New-Object -ComObject ADODB.Connection
$opened = $false
$chosenProvider = $null
$useAccessAutomation = $false
$accessApp = $null
$daoDatabase = $null
$resultTables = New-Object System.Collections.Generic.List[object]
$resultQueries = New-Object System.Collections.Generic.List[object]
$resultRelationships = New-Object System.Collections.Generic.List[object]
$queryWarnings = New-Object System.Collections.Generic.List[string]

try {
  $providerCandidates = if ($env:OPENACCESS_FORCE_ACCESS_DAO -eq '1') { @() } else { @('Microsoft.ACE.OLEDB.16.0', 'Microsoft.ACE.OLEDB.12.0') }
  foreach ($provider in $providerCandidates) {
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
    # Access may be installed without registering the ACE OLEDB provider. In
    # that case, use Access' own DAO automation instead of rejecting the file.
    try {
      $accessApp = New-Object -ComObject Access.Application
      $accessApp.Visible = $false
      $accessApp.OpenCurrentDatabase($DatabasePath, $true)
      $daoDatabase = $accessApp.CurrentDb()
      $opened = $true
      $useAccessAutomation = $true
      $chosenProvider = 'Microsoft Access DAO Automation'
    } catch {
      if ($null -ne $accessApp) { try { $accessApp.Quit() } catch {} }
      throw "Could not read this Access database. ACE OLEDB was unavailable and Access automation could not open it: $($_.Exception.Message)"
    }
  }

  $tableNames = New-Object System.Collections.Generic.List[string]
  if ($useAccessAutomation) {
    foreach ($tableDef in $daoDatabase.TableDefs) {
      $name = [string]$tableDef.Name
      if ([string]::IsNullOrEmpty([string]$tableDef.Connect) -and
        -not $name.StartsWith('MSys', [System.StringComparison]::OrdinalIgnoreCase) -and
        -not $name.StartsWith('USys', [System.StringComparison]::OrdinalIgnoreCase) -and
        -not $name.StartsWith('_OA_', [System.StringComparison]::OrdinalIgnoreCase)) {
        $tableNames.Add($name)
      }
    }
  } else {
    $catalog = $connection.OpenSchema(20) # adSchemaTables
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
  }

  foreach ($tableName in $tableNames) {
    $escapedTable = $tableName.Replace(']', ']]')
    $columns = New-Object System.Collections.Generic.List[object]
    if ($useAccessAutomation) {
      $recordset = $daoDatabase.OpenRecordset("SELECT * FROM [$escapedTable]", 4)
      foreach ($field in $recordset.Fields) {
        $columns.Add(@{ name = [string]$field.Name; adoType = 0; daoType = [int]$field.Type; size = [int]$field.Size; required = [bool]$field.Required; isAutoNumber = (($field.Attributes -band 16) -ne 0) })
      }
    } else {
      $recordset = New-Object -ComObject ADODB.Recordset
      $recordset.Open("SELECT * FROM [$escapedTable]", $connection, 0, 1)
      foreach ($field in $recordset.Fields) {
        $columns.Add(@{ name = [string]$field.Name; adoType = [int]$field.Type; size = [int]$field.DefinedSize })
      }
    }
    $rows = New-Object System.Collections.Generic.List[object]
    while (-not $recordset.EOF) {
      $values = New-Object System.Collections.Generic.List[object]
      foreach ($field in $recordset.Fields) {
        $value = if ($useAccessAutomation) { $field.Value } else { $field.Value }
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
  $daoEngine = $null
  if ($null -eq $daoDatabase) {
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
  }
  if ($null -ne $daoDatabase) {
    try {
      foreach ($tableDef in $daoDatabase.TableDefs) {
        $sourceTable = $resultTables | Where-Object { [string]$_.name -eq [string]$tableDef.Name } | Select-Object -First 1
        if ($null -eq $sourceTable) { continue }
        $primaryFields = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
        foreach ($index in $tableDef.Indexes) {
          $indexFieldNames = @($index.Fields | ForEach-Object { [string]$_.Name })
          if ([bool]$index.Primary) {
            foreach ($indexField in $index.Fields) { [void]$primaryFields.Add([string]$indexField.Name) }
          } elseif ($indexFieldNames.Count -eq 1) {
            $indexedColumn = $sourceTable.columns | Where-Object { [string]$_.name -eq $indexFieldNames[0] } | Select-Object -First 1
            if ($null -ne $indexedColumn) {
              $setting = if ([bool]$index.Unique) { 'Yes (No Duplicates)' } else { 'Yes (Duplicates OK)' }
              if ($indexedColumn.indexed -ne 'Yes (No Duplicates)') { $indexedColumn.indexed = $setting }
            }
          }
        }
        foreach ($column in $sourceTable.columns) {
          $daoField = $tableDef.Fields.Item([string]$column.name)
          $column.isPrimary = $primaryFields.Contains([string]$column.name)
          $column.isAutoNumber = (($daoField.Attributes -band 16) -ne 0)
          $column.required = [bool]$daoField.Required
          $column.daoType = [int]$daoField.Type
          foreach ($propertyName in @('DefaultValue', 'ValidationRule')) {
            try { $column[$propertyName.Substring(0, 1).ToLowerInvariant() + $propertyName.Substring(1)] = ([string]$daoField.Properties.Item($propertyName).Value).TrimEnd([char]0) } catch {}
          }
        }
      }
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
    }
    try {
      foreach ($relation in $daoDatabase.Relations) {
        $primaryTable = [string]$relation.Table
        $foreignTable = [string]$relation.ForeignTable
        # Access maintains internal navigation-pane relations in user databases.
        # They are not part of the user's schema and must not enter the import summary.
        if (-not $tableNames.Contains($primaryTable) -or -not $tableNames.Contains($foreignTable)) { continue }
        $primaryFields = New-Object System.Collections.Generic.List[string]
        $foreignFields = New-Object System.Collections.Generic.List[string]
        foreach ($relationField in $relation.Fields) {
          $primaryFields.Add([string]$relationField.Name)
          $foreignFields.Add([string]$relationField.ForeignName)
        }
        $attributes = [int]$relation.Attributes
        if ($primaryFields.Count -gt 0 -and $primaryFields.Count -eq $foreignFields.Count) {
          $resultRelationships.Add(@{
            name = [string]$relation.Name
            fromTable = $foreignTable
            fromFields = @($foreignFields.ToArray())
            toTable = $primaryTable
            toFields = @($primaryFields.ToArray())
            enforceRi = (($attributes -band 2) -eq 0)
            cascadeUpdates = (($attributes -band 256) -ne 0)
            cascadeDeletes = (($attributes -band 4096) -ne 0)
            unique = (($attributes -band 1) -ne 0)
          })
        }
      }
    } catch {
      $queryWarnings.Add("Access tables and queries were read, but saved relationships could not be enumerated: $($_.Exception.Message)")
    } finally {
      try { $daoDatabase.Close() } catch {}
    }
  } else {
    $queryWarnings.Add('Access tables were read, but saved query definitions could not be read because DAO is unavailable. Install the Microsoft Access Database Engine matching the app architecture.')
  }

  $payload = @{ provider = $chosenProvider; tables = @($resultTables.ToArray()); queries = @($resultQueries.ToArray()); relationships = @($resultRelationships.ToArray()); warnings = @($queryWarnings.ToArray()) } | ConvertTo-Json -Depth 8 -Compress
  [System.IO.File]::WriteAllText($OutputPath, $payload, (New-Object System.Text.UTF8Encoding -ArgumentList $false))
} finally {
  if ($connection.State -ne 0) { $connection.Close() }
  [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($connection)
  if ($useAccessAutomation -and $null -ne $accessApp) {
    try { $accessApp.CloseCurrentDatabase() } catch {}
    try { $accessApp.Quit() } catch {}
    [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($accessApp)
  }
}
