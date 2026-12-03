param(
  [Parameter(Mandatory = $true, Position = 0)]
  [string]$CsvPath,
  [string]$OutputPath = (Join-Path $PSScriptRoot "..\data\lckc-2026.js"),
  [string]$PlayerOutputPath = (Join-Path $PSScriptRoot "..\data\oe-2026-champions.js")
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $CsvPath -PathType Leaf)) {
  throw "CSV file not found: $CsvPath"
}

$supportedLeagues = @(
  "LCKC", "LCK", "KeSPA Cup", "LPL",
  "EWC", "FST", "MSI", "WLDs", "Worlds", "World Championship", "WSCI"
)
$oeRows = @(Import-Csv -LiteralPath $CsvPath | Where-Object {
  $_.year -eq "2026" -and $_.league -in $supportedLeagues
})

if (-not $oeRows.Count) {
  throw "The CSV does not contain 2026 Oracle's Elixir rows for the supported leagues."
}

$teamRows = @($oeRows | Where-Object { $_.position -eq "team" })
if (-not $teamRows.Count) {
  throw "The CSV does not contain 2026 team rows for the supported leagues."
}

function Get-DraftFields {
  param(
    [Parameter(Mandatory = $true)]$Row,
    [Parameter(Mandatory = $true)][string]$Prefix
  )

  $values = for ($index = 1; $index -le 5; $index += 1) {
    $value = $Row.("$Prefix$index")
    if ([string]::IsNullOrWhiteSpace($value)) { $null } else { $value }
  }
  return ,@($values)
}

function Get-Number {
  param([object]$Value)

  $number = 0.0
  if ([double]::TryParse([string]$Value, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$number)) {
    return $number
  }
  return 0.0
}

function Get-OptionalNumber {
  param(
    [object]$Value,
    [string]$FieldName = "objective field"
  )

  if ([string]::IsNullOrWhiteSpace([string]$Value)) { return $null }
  $number = 0.0
  if ([double]::TryParse([string]$Value, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$number) -and -not [double]::IsNaN($number) -and -not [double]::IsInfinity($number)) {
    return $number
  }
  throw "Invalid Oracle's Elixir value for $($FieldName): '$Value'."
}

function Get-LeagueLabel {
  param([string]$League, [string]$Date)

  if ($League -eq "LCKC") { return "LCK CL" }
  if ($League -eq "KeSPA Cup") { return "LCK" }
  if ($League -in @("WLDs", "Worlds", "World Championship")) {
    $dateOnly = if ($Date.Length -ge 10) { $Date.Substring(0, 10) } else { "" }
    if ($dateOnly -ge "2026-10-15" -and $dateOnly -le "2026-10-18") { return "WORLDS Play-In" }
    return "WORLDS"
  }
  return $League
}

$matches = foreach ($group in ($teamRows | Group-Object { "$($_.league)|$($_.gameid)" })) {
  $blueRows = @($group.Group | Where-Object { $_.side -eq "Blue" })
  $redRows = @($group.Group | Where-Object { $_.side -eq "Red" })
  if ($group.Group.Count -ne 2 -or $blueRows.Count -ne 1 -or $redRows.Count -ne 1) {
    throw "Expected exactly one Blue and one Red team row for game $($group.Name); found $($group.Group.Count) team rows."
  }

  $blue = $blueRows[0]
  $red = $redRows[0]
  if ($blue.firstPick -notin @("0", "1") -or $red.firstPick -notin @("0", "1") -or $blue.firstPick -eq $red.firstPick) {
    throw "Invalid first-pick values for game $($group.Name)."
  }

  $blueWon = if ($blue.result -eq "1") { $true } elseif ($blue.result -eq "0") { $false } else { $null }
  [pscustomobject]@{
    id = $blue.gameid
    date = $blue.date.Substring(0, 10)
    time = $blue.date
    game = [int]$blue.game
    patch = $blue.patch
    league = Get-LeagueLabel $blue.league $blue.date
    blue = $blue.teamname
    red = $red.teamname
    blueFirst = $blue.firstPick -eq "1"
    blueWon = $blueWon
    blueBans = Get-DraftFields $blue "ban"
    redBans = Get-DraftFields $red "ban"
    bluePicks = Get-DraftFields $blue "pick"
    redPicks = Get-DraftFields $red "pick"
    blueObjectives = [pscustomobject]@{
      voidGrubs = Get-OptionalNumber $blue.void_grubs "Blue void_grubs"
      heralds = Get-OptionalNumber $blue.heralds "Blue heralds"
      dragons = Get-OptionalNumber $blue.dragons "Blue dragons"
      firstBaron = Get-OptionalNumber $blue.firstbaron "Blue firstbaron"
      firstDragon = Get-OptionalNumber $blue.firstdragon "Blue firstdragon"
    }
    redObjectives = [pscustomobject]@{
      voidGrubs = Get-OptionalNumber $red.void_grubs "Red void_grubs"
      heralds = Get-OptionalNumber $red.heralds "Red heralds"
      dragons = Get-OptionalNumber $red.dragons "Red dragons"
      firstBaron = Get-OptionalNumber $red.firstbaron "Red firstbaron"
      firstDragon = Get-OptionalNumber $red.firstdragon "Red firstdragon"
    }
  }
}

$positions = @("top", "jng", "mid", "bot", "sup")
$playerRows = @($oeRows | Where-Object {
  $_.position -in $positions -and -not [string]::IsNullOrWhiteSpace($_.champion)
})
if (-not $playerRows.Count) {
  throw "The CSV does not contain 2026 player champion rows for the supported leagues."
}
if (@($playerRows | Where-Object { [string]::IsNullOrWhiteSpace($_.playername) }).Count) {
  throw "The CSV does not contain playername values for every player champion row."
}

$playersBySidePosition = @{}
$teamFirstPickByGameSide = @{}
foreach ($teamRow in $oeRows | Where-Object { $_.position -eq "team" }) {
  if ($teamRow.firstPick -in @("0", "1")) {
    $teamFirstPickByGameSide["$($teamRow.league)|$($teamRow.gameid)|$($teamRow.side)"] = $teamRow.firstPick -eq "1"
  }
}
foreach ($row in $playerRows) {
  $key = "$($row.league)|$($row.gameid)|$($row.side)|$($row.position)"
  $playersBySidePosition[$key] = $row.champion
}

$playerData = foreach ($row in $playerRows) {
  $oppositeSide = if ($row.side -eq "Blue") { "Red" } else { "Blue" }
  $opponentKey = "$($row.league)|$($row.gameid)|$oppositeSide|$($row.position)"
  $teamKey = "$($row.league)|$($row.gameid)|$($row.side)"
  $hasPickRole = $teamFirstPickByGameSide.ContainsKey($teamKey)
  [pscustomobject]@{
    id = $row.gameid
    date = if ($row.date.Length -ge 10) { $row.date.Substring(0, 10) } else { $row.date }
    league = Get-LeagueLabel $row.league $row.date
    patch = $row.patch
    game = [int]$row.game
    team = $row.teamname
    player = $row.playername
    side = $row.side.ToUpperInvariant()
    position = $row.position
    champion = $row.champion
    opponentChampion = $playersBySidePosition[$opponentKey]
    pickRole = if ($hasPickRole) { if ($teamFirstPickByGameSide[$teamKey]) { "FIRST" } else { "SECOND" } } else { $null }
    won = $row.result -eq "1"
    kills = Get-Number $row.kills
    deaths = Get-Number $row.deaths
    assists = Get-Number $row.assists
    dpm = Get-Number $row.dpm
    gpm = Get-Number $row.'earned gpm'
    gd15 = Get-Number $row.golddiffat15
    csd15 = Get-Number $row.csdiffat15
    xpd15 = Get-Number $row.xpdiffat15
  }
}

$json = ConvertTo-Json -InputObject @($matches) -Depth 4 -Compress
$output = [System.IO.Path]::GetFullPath($OutputPath)
[System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($output)) | Out-Null
[System.IO.File]::WriteAllText($output, "window.LCKC2026_DATA = $json;", (New-Object System.Text.UTF8Encoding($false)))

$playerJson = ConvertTo-Json -InputObject @($playerData) -Depth 3 -Compress
$playerOutput = [System.IO.Path]::GetFullPath($PlayerOutputPath)
[System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($playerOutput)) | Out-Null
[System.IO.File]::WriteAllText($playerOutput, "window.LCKC2026_PLAYER_DATA = $playerJson;", (New-Object System.Text.UTF8Encoding($false)))

$teams = @($matches | ForEach-Object { $_.blue; $_.red } | Sort-Object -Unique)
Write-Output "Exported $(@($matches).Count) supported-league matches with $($teams.Count) teams to $output"
Write-Output "Exported $(@($playerData).Count) player champion rows to $playerOutput"
