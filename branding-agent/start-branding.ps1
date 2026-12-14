# Start the branding renderer agent + a Cloudflare quick tunnel, and point
# DM Motor Group at the tunnel URL (ai_secrets.branding_agent_url).
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File branding-agent\start-branding.ps1
# Requires: Node 18+, ffmpeg on PATH. Keeps running in background processes
# started by this script until this PC restarts or they are stopped.
$ErrorActionPreference = 'Stop'
$agentDir = $PSScriptRoot
$dmRoot = Split-Path $agentDir -Parent
$dataDir = Join-Path $agentDir 'data'
New-Item -ItemType Directory -Path $dataDir -Force | Out-Null

# --- read DM local env (Supabase URL + service key) ---
$envMap = @{}
Get-Content (Join-Path $dmRoot '.env.local') | ForEach-Object {
  if ($_ -match '^\s*([^#=]+)=(.*)$') { $envMap[$matches[1].Trim()] = $matches[2].Trim().Trim('"').Trim("'") }
}
$sbUrl = $envMap['SUPABASE_URL'].TrimEnd('/')
$sbKey = $envMap['SUPABASE_SERVICE_KEY']
$headers = @{ apikey = $sbKey; Authorization = "Bearer $sbKey"; 'Content-Type' = 'application/json' }

# --- branding secret from ai_secrets (same value the Worker sends) ---
$secRows = Invoke-RestMethod -Uri "$sbUrl/rest/v1/ai_secrets?select=value&key=eq.branding_agent_secret" -Headers $headers -TimeoutSec 30
$secret = $secRows[0].value
if (-not $secret) { throw 'branding_agent_secret not found in ai_secrets - set it in Admin > YouTube Automation first.' }

# --- start agent if not listening ---
$listening = Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
  $env:BRANDING_SECRET = $secret
  $env:SUPABASE_URL = $sbUrl
  $env:SUPABASE_SERVICE_KEY = $sbKey
  $env:PORT = '8787'
  Start-Process -FilePath 'node' -ArgumentList 'agent.mjs' -WorkingDirectory $agentDir `
    -RedirectStandardOutput (Join-Path $dataDir 'agent.log') -RedirectStandardError (Join-Path $dataDir 'agent.err.log') -WindowStyle Hidden
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 1
    if (Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue) { break }
  }
  if (-not (Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue)) {
    Get-Content (Join-Path $dataDir 'agent.err.log') -Tail 15
    throw 'agent did not start - see data\agent.err.log'
  }
  echo 'agent started on :8787'
} else {
  echo 'agent already listening on :8787'
}
try { $h = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/health' -TimeoutSec 10; echo "local /health ok" } catch { echo "local /health check: $($_.Exception.Message)" }

# --- cloudflared (download into data\ if missing) ---
$cf = Join-Path $dataDir 'cloudflared.exe'
if (-not (Test-Path $cf)) {
  $tmpCf = 'C:\Users\HP\AppData\Local\Temp\opencode\cloudflared.exe'
  if (Test-Path $tmpCf) { Copy-Item $tmpCf $cf } else {
    echo 'downloading cloudflared...'
    Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile $cf
  }
}

# --- start quick tunnel ---
$tunnelLog = Join-Path $dataDir 'tunnel.log'
Start-Process -FilePath $cf -ArgumentList 'tunnel', '--protocol', 'http2', '--url', 'http://localhost:8787' `
  -RedirectStandardOutput $tunnelLog -RedirectStandardError (Join-Path $dataDir 'tunnel.err.log') -WindowStyle Hidden
$tunnelUrl = $null
for ($i = 0; $i -lt 45; $i++) {
  Start-Sleep -Seconds 2
  $logText = (Get-Content $tunnelLog -Raw -ErrorAction SilentlyContinue) + (Get-Content (Join-Path $dataDir 'tunnel.err.log') -Raw -ErrorAction SilentlyContinue)
  if ($logText -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $tunnelUrl = $Matches[0]; break }
}
if (-not $tunnelUrl) { throw "tunnel URL not found in data\tunnel.log - check cloudflared output" }
echo "tunnel: $tunnelUrl"

# --- point DM at the tunnel ---
$body = ConvertTo-Json @(@{ key = 'branding_agent_url'; value = $tunnelUrl })
Invoke-RestMethod -Method Post -Uri "$sbUrl/rest/v1/ai_secrets?on_conflict=key" -Headers ($headers + @{ Prefer = 'resolution=merge-duplicates,return=minimal' }) -Body $body -TimeoutSec 30 | Out-Null
echo 'ai_secrets.branding_agent_url updated. Branding agent ready.'
