$ErrorActionPreference = 'Stop'
$mironaRepo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
$mironaProject = Join-Path $mironaRepo '.local'
$mironaSupabase = Join-Path $mironaProject 'supabase'
if (Test-Path -LiteralPath (Join-Path $mironaSupabase '.temp/project-ref')) {
  throw 'The local workdir is linked. Prepare a separate, unlinked workdir before continuing.'
}
foreach ($mironaDir in @($mironaSupabase, (Join-Path $mironaSupabase 'migrations'), (Join-Path $mironaSupabase 'functions/mirona-auth'), (Join-Path $mironaSupabase 'functions/mirona-video'))) {
  New-Item -ItemType Directory -Path $mironaDir -Force | Out-Null
}
$mironaFiles = [ordered]@{ 'backend/supabase/config.toml' = 'config.toml' }
$mironaSourceRoot = Join-Path $mironaRepo 'backend/supabase'
foreach ($migration in Get-ChildItem -LiteralPath (Join-Path $mironaSourceRoot 'migrations') -File -Filter '*.sql') {
  $mironaFiles['backend/supabase/migrations/' + $migration.Name] = 'migrations/' + $migration.Name
}
foreach ($functionDir in Get-ChildItem -LiteralPath (Join-Path $mironaSourceRoot 'functions') -Directory) {
  New-Item -ItemType Directory -Path (Join-Path $mironaSupabase ('functions/' + $functionDir.Name)) -Force | Out-Null
  foreach ($file in Get-ChildItem -LiteralPath $functionDir.FullName -File) {
    $relative = 'functions/' + $functionDir.Name + '/' + $file.Name
    $mironaFiles['backend/supabase/' + $relative] = $relative
  }
}
foreach ($mironaRelative in $mironaFiles.Keys) {
  $mironaSource = Join-Path $mironaRepo $mironaRelative
  $mironaTarget = Join-Path $mironaSupabase $mironaFiles[$mironaRelative]
  if ($mironaFiles[$mironaRelative].StartsWith('migrations/') -and (Test-Path -LiteralPath $mironaTarget)) {
    if ((Get-FileHash -LiteralPath $mironaSource).Hash -ne (Get-FileHash -LiteralPath $mironaTarget).Hash) {
      throw "Migration copy has changed at $mironaTarget. Review its history before continuing."
    }
  } else {
    Copy-Item -LiteralPath $mironaSource -Destination $mironaTarget
  }
}
$mironaMarkerPath = Join-Path $mironaSupabase 'migrations/20261202000500_local_marker.sql'
$mironaMarker = "insert into mirona_v2.environment(name) values ('local');"
if (!(Test-Path -LiteralPath $mironaMarkerPath)) {
  Set-Content -LiteralPath $mironaMarkerPath -Encoding ascii -Value $mironaMarker
} elseif ((Get-Content -Raw -LiteralPath $mironaMarkerPath).Trim() -cne $mironaMarker) {
  throw 'The existing environment marker migration differs from the local marker.'
}
Write-Output $mironaProject
