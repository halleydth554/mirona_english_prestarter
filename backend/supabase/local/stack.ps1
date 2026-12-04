param(
  [ValidateSet('Start','Status','Stop','Seed','Migrate','ImportReview','Verify')][string]$Action='Start',
  [string]$Distro='Ubuntu-24.04'
)
$ErrorActionPreference='Stop'
$mironaRepo=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
$mironaRoot=Join-Path $mironaRepo '.local'
$mironaApi='http://127.0.0.1:45431'
$mironaOrigin='http://127.0.0.1:4282'
$mironaPorts=@('45431','45432','45433','45434')

foreach ($mironaLink in @('supabase/.temp/project-ref','supabase/.link.json')) {
  if (Test-Path -LiteralPath (Join-Path $mironaRoot $mironaLink)) { throw 'Use an unlinked local workdir.' }
}
if ($Action -in @('Start','Migrate','ImportReview')) { & (Join-Path $PSScriptRoot 'prepare.ps1') | Out-Null }
$mironaWslRoot=wsl -d $Distro --exec wslpath -a ($mironaRoot.Replace('\','/'))
if ($LASTEXITCODE -ne 0 -or $mironaWslRoot -notmatch '^/mnt/') { throw 'Could not resolve the local workdir in WSL.' }
$mironaLinuxProfile=wsl -d $Distro --exec printenv HOME
if ($LASTEXITCODE -ne 0 -or $mironaLinuxProfile -notmatch '^/home/') { throw 'Run the WSL workflow under a regular Linux user.' }
$mironaLinuxState="$mironaLinuxProfile/.local/state/mirona-english-v2-standalone-supabase"
if ($Action -ne 'Stop') {
  $mironaNetworking=wsl -d $Distro --exec wslinfo --networking-mode
  if ($LASTEXITCODE -ne 0 -or $mironaNetworking.Trim() -ne 'nat') {
    throw 'This local workflow uses WSL2 NAT with localhost forwarding.'
  }
}
$mironaCli="$mironaWslRoot/linux-cli/package/bin/supabase"
if ($Action -eq 'Start' -and !(Test-Path -LiteralPath (Join-Path $mironaRoot 'linux-cli/package/bin/supabase'))) {
  New-Item -ItemType Directory -Force -Path (Join-Path $mironaRoot 'linux-cli') | Out-Null
  wsl -d $Distro --exec curl --fail --silent --show-error --location https://registry.npmjs.org/@supabase/cli-linux-x64/-/cli-linux-x64-3.5.0.tgz -o "$mironaWslRoot/linux-cli/cli.tgz"
  if ($LASTEXITCODE -ne 0) { throw 'Could not download the pinned Linux CLI.' }
  wsl -d $Distro --exec tar -xzf "$mironaWslRoot/linux-cli/cli.tgz" -C "$mironaWslRoot/linux-cli" package/bin/supabase
  if ($LASTEXITCODE -ne 0) { throw 'Could not extract the pinned Linux CLI.' }
}
function Invoke-MironaCli([string[]]$Arguments) {
  $ErrorActionPreference='Continue'
  $mironaResponse=wsl -d $Distro --exec env SUPABASE_EXPERIMENTAL_STACK=1 DO_NOT_TRACK=1 SUPABASE_STACK=mirona-english-v2 "SUPABASE_HOME=$mironaLinuxState" $mironaCli --workdir $mironaWslRoot @Arguments --output-format json 2>&1
  if ($LASTEXITCODE -ne 0) {
    $mironaDetail=($mironaResponse | ForEach-Object {
      [string]$_ -replace '(https?://[^?\s"]+)\?[^\s"]+','$1?[redacted]' -replace 'eyJ[A-Za-z0-9_.-]+','[jwt]' -replace 'sb_(secret|publishable)_[A-Za-z0-9_-]+','[key]' -replace 'postgres(ql)?://\S+','[db connection]'
    } | Select-Object -Last 6) -join [Environment]::NewLine
    throw "Supabase stack $($Arguments[0]) failed. $mironaDetail"
  }
  return ($mironaResponse | Where-Object { $_ -is [string] }) -join [Environment]::NewLine
}

if ($Action -eq 'Stop') {
  Invoke-MironaCli @('stack','stop') | Out-Null
  Write-Output 'Mirona Supabase Local stopped. Local database data was retained.'
  return
}
if ($Action -eq 'Start') {
  $dockerAvailable=$false
  if (Get-Command docker.exe -ErrorAction SilentlyContinue) {
    try {
      $null = docker.exe version --format '{{.Server.Version}}' 2>$null
      $dockerAvailable=$LASTEXITCODE -eq 0
    } catch { $dockerAvailable=$false }
  }
  if ($dockerAvailable) { Write-Output 'Docker is available. Using WSL native for the verified loopback configuration.' }
  else { Write-Output 'Docker is unavailable. Using the WSL native local runtime.' }
  $mironaWebFile=Join-Path $mironaRepo 'frontend/auth-config.json'
  if (Test-Path -LiteralPath $mironaWebFile) {
    $mironaPrevious=Get-Content -Raw -LiteralPath $mironaWebFile | ConvertFrom-Json
    if ($mironaPrevious.environment -ne 'local' -or $mironaPrevious.url -notin @($mironaApi,'http://localhost:45431')) {
      throw 'The existing auth-config.json points to another environment.'
    }
  }
  Invoke-MironaCli @('stack','start','--runtime','native') | Out-Null
}
for ($mironaAttempt=0; $mironaAttempt -lt 15; $mironaAttempt++) {
  $mironaListeners=@(netstat -ano | ForEach-Object {
    if ($_ -match '^\s*TCP\s+(\S+):(\d+)\s+\S+\s+LISTENING\s+\d+' -and $Matches[2] -in $mironaPorts) {
      [pscustomobject]@{ Address=$Matches[1]; Port=$Matches[2] }
    }
  })
  if ($mironaListeners | Where-Object Address -notin @('127.0.0.1','[::1]')) {
    Invoke-MironaCli @('stack','stop') | Out-Null
    throw 'Supabase listener was not loopback. The local stack was stopped.'
  }
  if (@($mironaListeners.Port | Sort-Object -Unique).Count -eq $mironaPorts.Length) { break }
  Start-Sleep -Seconds 1
}
if (@($mironaListeners.Port | Sort-Object -Unique).Count -ne $mironaPorts.Length) {
  throw 'The Windows loopback ports are not all listening.'
}

$mironaStatus=Invoke-MironaCli @('stack','status','--env')
$mironaRuntime=$mironaStatus | ConvertFrom-Json
if ($mironaRuntime.API_URL -ne $mironaApi -or $mironaRuntime.PUBLISHABLE_KEY -notmatch '^sb_publishable_[A-Za-z0-9_-]+$') {
  throw 'Unexpected local API URL or publishable key.'
}
$mironaMarker=Invoke-RestMethod "$mironaApi/rest/v1/rpc/environment" -Method Post -Headers @{
  apikey=$mironaRuntime.PUBLISHABLE_KEY; 'Content-Profile'='mirona_api'
} -ContentType 'application/json' -Body '{}' -TimeoutSec 15 -MaximumRedirection 0
if ($mironaMarker -ne 'local') { throw 'The API does not identify as Mirona Local.' }

if ($Action -eq 'Start') {
  @{ environment='local'; url=$mironaApi; publishableKey=$mironaRuntime.PUBLISHABLE_KEY; webOrigin=$mironaOrigin } |
    ConvertTo-Json | Set-Content -LiteralPath $mironaWebFile -Encoding ascii
}
if ($Action -eq 'Seed') {
  $mironaStatus | node --experimental-websocket (Join-Path $PSScriptRoot 'seed-test-data.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Synthetic local seed failed.' }
}
if ($Action -in @('Start','Migrate','ImportReview')) {
  Invoke-MironaCli @('migration','up') | Out-Null
}
if ($Action -eq 'ImportReview') {
  $mironaStatus | node (Join-Path $PSScriptRoot 'import-local-review.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Local review import failed.' }
}
if ($Action -eq 'Verify') {
  $env:MIRONA_LOCAL_DB_URL=$mironaRuntime.DB_URL
  try {
    node --experimental-websocket (Join-Path $PSScriptRoot '../tests/local-http.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Real local HTTP acceptance checks failed.' }
  } finally {
    Remove-Item Env:MIRONA_LOCAL_DB_URL
  }
}
Write-Output "API $mironaApi | Studio http://127.0.0.1:45433 | PostgreSQL 127.0.0.1:45432 | Mailpit http://127.0.0.1:45434"
$mironaListeners | Sort-Object Port | Format-Table -AutoSize
