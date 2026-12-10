# Large Pami - Caspit extension auto-update (0.1.7, sources 0.1.34). Runs from Windows Task Scheduler (installed by install-auto-update.cmd).
# 1. Finds the newest version. Primary source (0.1.34): the small file latest.json in the fixed release caspit-ext-latest
#    (a github.com download - not the rate-limited GitHub API): { v, version, tag, asset, sha256 }.
#    Fallback only if latest.json fails: the GitHub API list of releases caspit-ext-v<x.y.z>, with an ETag cache (a 304 does not
#    count against the limit) and a 1-hour pause after a 403/429. Cache and pause are kept in upd-api.json next to upd.json.
#    When latest.json says "nothing newer", the API is also asked at most once every 6 hours (a stale pointer never blocks updates).
# 2. Newer than the installed manifest.json? Downloads caspit-extension-<x.y.z>.zip from the versioned release, checks its SHA-256
#    (from latest.json, or the digest GitHub publishes for the asset), checks that the extension key (= extension id) is unchanged and the version matches.
# 3. Writes upd.json "copying", copies the new files over the extension folder (never deletes; manifest.json last), writes upd.json last:
#    { v, at, ok, ver (version on disk), err, fails (failures in a row) }. err names the failed source, e.g. "latest-404 api-403".
# The extension reads upd.json, reloads itself when it is safe, and reports the status to the server (alerts to the manager).
# This script is part of the extension folder, so a new version of the extension also brings the new script (next run).
# Never touches anything outside the extension folder and a temp folder; refuses a drive root or a known user folder. ASCII only (Windows PowerShell 5.1).
param([Parameter(Mandatory = $true)][string]$Target)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Repo = 'nati59029-a11y/large-pami-android'
$Agent = 'large-pami-caspit-updater'
$UpdFile = Join-Path $Target 'upd.json'
$ApiFile = Join-Path $Target 'upd-api.json'
$LatestUrl = "https://github.com/$Repo/releases/download/caspit-ext-latest/latest.json"
$UrlRe = '^https://github\.com/nati59029-a11y/large-pami-android/releases/download/'
$cur = $null

function Read-Json([string]$p) { return (Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json) }
function Write-Upd([bool]$ok, [string]$ver, [string]$err, [bool]$copying = $false) {
  $fails = 0
  if (-not $ok) {
    try { $fails = [int](Read-Json $UpdFile).fails } catch { $fails = 0 }
    if (-not $copying) { $fails = $fails + 1 }
  }
  $o = [ordered]@{ v = 1; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); ok = $ok; ver = $ver; err = $err; fails = $fails }
  $tmp = $UpdFile + '.tmp'
  [IO.File]::WriteAllText($tmp, ($o | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))
  Move-Item -LiteralPath $tmp -Destination $UpdFile -Force
}
# HTTP status of a failed web request ('404', '403', ...), or 'net' (no answer: DNS, timeout, TLS)
function Get-Code($e) {
  $c = 0
  try { $c = [int]$e.Exception.Response.StatusCode } catch { $c = 0 }
  if ($c -gt 0) { return [string]$c }
  return 'net'
}
# a found version, checked the same way whatever the source: x.y.z, 64 hex sha256, url only from this repo's releases
function New-Found([string]$s, [string]$sha, [string]$url) {
  if ($s -notmatch '^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$') { throw 'bad-version' }
  $v = New-Object Version ([int]$Matches[1]), ([int]$Matches[2]), ([int]$Matches[3])
  $n = '{0}.{1}.{2}' -f $v.Major, $v.Minor, $v.Build
  if ($n -ne $s) { throw 'bad-version' }
  if ($sha -notmatch '^[0-9a-f]{64}$') { throw 'no-digest' }
  if ($url -notmatch $UrlRe) { throw 'bad-url' }
  return @{ V = $v; S = $n; Sha = $sha; Url = $url }
}
# primary: latest.json of the fixed release caspit-ext-latest (written by the release job on main). Errors: latest-<code> / latest-bad
function Get-FromLatest {
  $f = Join-Path ([IO.Path]::GetTempPath()) ('lp-caspit-latest-' + [Guid]::NewGuid().ToString('N') + '.json')
  try {
    try { Invoke-WebRequest -Uri $LatestUrl -OutFile $f -Headers @{ 'User-Agent' = $Agent } -UseBasicParsing -TimeoutSec 60 }
    catch { throw ('latest-' + (Get-Code $_)) }
    try { $j = Read-Json $f } catch { throw 'latest-bad' }
  } finally {
    Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue
  }
  $s = [string]$j.version
  if ([string]$j.tag -ne ('caspit-ext-v' + $s) -or [string]$j.asset -ne ('caspit-extension-' + $s + '.zip')) { throw 'latest-bad' }
  try { return (New-Found $s ([string]$j.sha256) ("https://github.com/$Repo/releases/download/caspit-ext-v$s/caspit-extension-$s.zip")) }
  catch { throw 'latest-bad' }
}
function Read-ApiState { try { return (Read-Json $ApiFile) } catch { return $null } }
# upd-api.json: { until (pause after 403/429), chk (last API request, ms), etag + the result it stands for (s, sha, url) }
function Write-ApiState([int64]$until, [int64]$chk, [string]$etag, [string]$s, [string]$sha, [string]$url) {
  $o = [ordered]@{ v = 1; until = $until; chk = $chk; etag = $etag; s = $s; sha = $sha; url = $url }
  $tmp = $ApiFile + '.tmp'
  [IO.File]::WriteAllText($tmp, ($o | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))
  Move-Item -LiteralPath $tmp -Destination $ApiFile -Force
}
# fallback: the GitHub API (unauthenticated, 60 requests an hour per IP). Errors: api-wait (paused after 403/429), api-<code>
function Get-FromApi {
  $st = Read-ApiState
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $pe = ''; $ps = ''; $psha = ''; $purl = ''
  if ($null -ne $st) { $pe = [string]$st.etag; $ps = [string]$st.s; $psha = [string]$st.sha; $purl = [string]$st.url }
  $until = 0
  if ($null -ne $st) { try { $until = [int64]$st.until } catch { $until = 0 } }
  if ($until -gt $now -and $until -le ($now + 3600000)) { throw 'api-wait' }
  $h = @{ 'User-Agent' = $Agent; 'Accept' = 'application/vnd.github+json' }
  $useTag = ($pe -match '^(W/)?"[\w.-]{1,100}"$' -and $ps -ne '')
  if ($useTag) { $h['If-None-Match'] = $pe }
  try {
    $resp = Invoke-WebRequest -Uri "https://api.github.com/repos/$Repo/releases?per_page=50" -Headers $h -UseBasicParsing -TimeoutSec 60
  } catch {
    $c = Get-Code $_
    if ($c -eq '304' -and $useTag) {
      try { $found = New-Found $ps $psha $purl } catch { throw 'api-cache-bad' }
      try { Write-ApiState 0 $now $pe $ps $psha $purl } catch { }
      return $found
    }
    $u = 0
    if ($c -eq '403' -or $c -eq '429') { $u = $now + 3600000 }
    try { Write-ApiState $u $now $pe $ps $psha $purl } catch { }
    throw ('api-' + $c)
  }
  $rels = [string]$resp.Content | ConvertFrom-Json
  $best = $null; $bestV = $null
  foreach ($r in @($rels)) {
    if ($r.draft -or $r.prerelease) { continue }
    if ([string]$r.tag_name -match '^caspit-ext-v(\d{1,4})\.(\d{1,4})\.(\d{1,4})$') {
      $v = New-Object Version ([int]$Matches[1]), ([int]$Matches[2]), ([int]$Matches[3])
      if ($null -eq $bestV -or $v -gt $bestV) { $bestV = $v; $best = $r }
    }
  }
  if ($null -eq $best) { throw 'no-release' }
  $verS = '{0}.{1}.{2}' -f $bestV.Major, $bestV.Minor, $bestV.Build
  $asset = @($best.assets | Where-Object { $_.name -eq ('caspit-extension-' + $verS + '.zip') })[0]
  if ($null -eq $asset) { throw 'no-asset' }
  if ([string]$asset.digest -notmatch '^sha256:([0-9a-f]{64})$') { throw 'no-digest' }
  $found = New-Found $verS $Matches[1] ([string]$asset.browser_download_url)
  $et = ''
  try { $et = [string]$resp.Headers['ETag'] } catch { $et = '' }
  try { Write-ApiState 0 $now $et $found.S $found.Sha $found.Url } catch { }
  return $found
}

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  # safety: never a drive root or a known user / system folder (the extension must live in its own folder)
  $full = [IO.Path]::GetFullPath($Target).TrimEnd('\')
  $deny = @([Environment]::GetFolderPath('UserProfile'), [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('MyDocuments'),
    [Environment]::GetFolderPath('Windows'), [Environment]::GetFolderPath('ProgramFiles'), (Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads')) |
    Where-Object { $_ } | ForEach-Object { $_.TrimEnd('\') }
  if ($full.Length -le 3 -or ($deny -contains $full)) { throw 'unsafe-folder' }
  $mf = Join-Path $Target 'manifest.json'
  if (-not (Test-Path -LiteralPath $mf)) { throw 'no-manifest' }
  $cur = Read-Json $mf
  if ([string]$cur.version -notmatch '^\d{1,4}\.\d{1,4}\.\d{1,4}$') { throw 'bad-local-version' }
  $curV = [Version][string]$cur.version
  $found = $null; $lerr = ''
  try { $found = Get-FromLatest } catch { $lerr = [string]$_.Exception.Message }
  if ($null -eq $found) {
    try { $found = Get-FromApi } catch { throw ($lerr + ' ' + [string]$_.Exception.Message) }
  } elseif ($found.V -le $curV) {
    # latest.json says "nothing newer": a pointer the release job failed to update must not block updates forever,
    # so also ask the API, at most once every 6 hours (and never during the 403/429 pause). An API error here is ignored
    # (the run stays ok); a newer version from the API goes through all the checks below.
    $chk = 0; $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $st = Read-ApiState
    if ($null -ne $st) { try { $chk = [int64]$st.chk } catch { $chk = 0 } }
    if ($chk -gt $now -or $chk -le ($now - 21600000)) {
      try { $af = Get-FromApi; if ($af.V -gt $found.V) { $found = $af } } catch { }
    }
  }
  $bestV = $found.V
  if ($bestV -le $curV) { Write-Upd $true ([string]$cur.version) ''; exit 0 }
  $verS = $found.S
  $want = $found.Sha
  $url = $found.Url
  if ($url -notmatch $UrlRe) { throw 'bad-url' }
  $work = Join-Path ([IO.Path]::GetTempPath()) ('lp-caspit-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $work | Out-Null
  try {
    $zip = Join-Path $work 'ext.zip'
    $x = Join-Path $work 'x'
    Invoke-WebRequest -Uri $url -OutFile $zip -Headers @{ 'User-Agent' = $Agent } -UseBasicParsing -TimeoutSec 300
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $want) { throw 'bad-hash' }
    Expand-Archive -LiteralPath $zip -DestinationPath $x
    $nm = Read-Json (Join-Path $x 'manifest.json')
    if ([string]$nm.key -ne [string]$cur.key -or [string]$nm.version -ne $verS) { throw 'bad-manifest' }
    # mark "copying" first (ver = ''): the extension never reloads while upd.json does not confirm the version on disk
    Write-Upd $false '' 'copying' $true
    # copy only - never delete anything in the folder (no /MIR); /XJ = do not follow junctions; manifest.json last.
    # robocopy exit code 0-7 = success, 8+ = failure
    $null = robocopy $x $Target /E /XJ /XF manifest.json upd.json upd.json.tmp upd-api.json upd-api.json.tmp /R:3 /W:5 /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) { throw ('copy-failed-' + $LASTEXITCODE) }
    Copy-Item -LiteralPath (Join-Path $x 'manifest.json') -Destination $mf -Force
  } finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
  }
  Write-Upd $true $verS ''
  exit 0
} catch {
  $msg = ([string]$_.Exception.Message) -replace '[^\w .:/()-]', ''
  if ($msg.Length -gt 120) { $msg = $msg.Substring(0, 120) }
  $v = ''
  if ($null -ne $cur) { $v = [string]$cur.version }
  try { Write-Upd $false $v $msg } catch { }
  exit 1
}
