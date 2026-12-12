# DM Motor Group — Branding Renderer Agent

Renders the branded copy of every YouTube-bound car video before upload:
premium intro card (DM logo + "Luxury Cars. Exceptional Choices.") →
vehicle video with subtle top-right logo watermark + dmmotorgroup.com →
outro card (slogan + "Discover Your Next Vehicle at DM Motor Group.").
Portrait/square sources are formatted for YouTube Shorts (1080×1920),
landscape for standard YouTube (1920×1080).

Cloudflare Workers cannot transcode video, so this agent runs on a machine
with **ffmpeg** (your PC left on, or any small server/VPS). The website
(Admin → YouTube Automation → Video branding) sends jobs here and waits for
the finished file; while branding is ON, nothing is ever published raw.

## Run

Requirements: Node 18+, `ffmpeg` and `ffprobe` on PATH
(Windows: `winget install Gyan.FFmpeg`; macOS: `brew install ffmpeg`;
Debian/Ubuntu: `sudo apt install ffmpeg`).

```powershell
$env:BRANDING_SECRET = "choose-a-long-random-secret"
$env:SUPABASE_URL = "https://YOUR-PROJECT.supabase.co"          # optional but recommended
$env:SUPABASE_SERVICE_KEY = "your-service-role-key"             # optional
node branding-agent/agent.mjs
```

- With Supabase env vars, branded MP4s are uploaded to the public
  `vehicle-media` bucket and that URL is handed back (persistent).
- Without them, files are served from this machine at
  `/files/<unguessable-token>.mp4` (Range supported) and cleaned up after
  24h — the website uploads to YouTube immediately after, so they are not
  needed afterwards.

Then in **Admin → YouTube Automation → Video branding**, paste the agent
URL (e.g. `http://192.168.1.50:8787` on your LAN, or a public HTTPS URL)
and the same secret, Save, and tap **Test renderer connection**.
The secret is stored server-side only and never shown in the dashboard.

## Manual CLI render (testing)

```powershell
node branding-agent/agent.mjs --render in.mp4 out.mp4
node branding-agent/agent.mjs --render in.mp4 out.mp4 --shorts --intro 2.5 --outro 3 --no-watermark
```

## Notes

- The agent copies a system font (Georgia/Arial on Windows,
  DejaVu/Liberation on Linux) into `branding-agent/data/fonts/` and
  references it relatively — required because absolute Windows paths break
  ffmpeg filter parsing. `data/` is gitignored.
- Jobs are held in memory; restarting the agent drops queued jobs (the
  website simply reports a failed render and you retry).
- Keep the secret private and the port firewalled/VPN-only where possible;
  anyone with the secret can ask the agent to render arbitrary URLs.
