# Serza Agent

Let **Claude** reach devices on your **Tailscale** tailnet through an MCP server, with **a unique key per device** and **per-device access restrictions** managed from a local web dashboard.

Serza Agent ships as **one self-contained binary per OS/architecture** (C# / .NET 10 ASP.NET Core with the Next.js dashboard compiled into it). People who download it need **neither .NET nor Node.js installed** — download, extract, run, and the dashboard opens in your browser.

## How it works

```
Claude (claude.ai / Desktop)
   │  HTTPS to https://<tunnel-host>/mcp  (Authorization: Bearer <MCP_API_KEY>)
   ▼
Public tunnel (localhost.run / pinggy — forwards ONLY port 5096)
   │
   ▼
Serza Agent binary (one process on your PC)
   ├── http://localhost:5096/mcp     Streamable HTTP MCP (API key auth, never redirects)
   ├── http://localhost:5096/health  Open health check for tunnels
   └── http://127.0.0.1:5097/        Dashboard UI + /api/* (loopback ONLY — 404 on port 5096)
            │
            ▼
   Per-device key + access policy check ──► Tailscale tailnet device (tailscale ping / tailscale ssh)
```

Two network boundaries keep this safe to expose through a tunnel:

- **Port `5096` (MCP only):** serves `/mcp` and `/health`. Requests for `/` or `/api/*` on port 5096 get `404`. Every `/mcp` request requires the connector API key.
- **Port `5097` (dashboard only):** bound to `127.0.0.1` and additionally guarded so `/api/*` and the UI only respond on this port. **Never tunnel or forward port `5097`** — the built-in tunnel controls only ever forward port `5096`.

## 1. Download and run the binary

Grab the archive for your platform (from your self-hosted download page, release mirror, or a build made with [`scripts/publish.sh`](#building-a-single-binary)):

| Platform | Archive | Executable inside |
| --- | --- | --- |
| Linux x64 | `serza-agent-linux-x64.tar.gz` | `SerzaAgent` |
| Linux ARM64 (e.g. Raspberry Pi) | `serza-agent-linux-arm64.tar.gz` | `SerzaAgent` |
| Windows x64 | `serza-agent-win-x64.tar.gz` | `SerzaAgent.exe` |
| macOS Apple Silicon | `serza-agent-osx-arm64.tar.gz` | `SerzaAgent` |
| macOS Intel | `serza-agent-osx-x64.tar.gz` | `SerzaAgent` |

Extract and run it:

```bash
# Linux / macOS
tar -xzf serza-agent-linux-x64.tar.gz
./SerzaAgent
```

```powershell
# Windows PowerShell (Windows 10+ ships tar)
tar -xzf serza-agent-win-x64.tar.gz
.\SerzaAgent.exe
```

What happens on startup:

- Listens on `http://localhost:5096` (`/mcp`, `/health`) and `http://127.0.0.1:5097` (dashboard + API).
- Prints the dashboard URL, connector API key, and Claude setup steps in the terminal.
- Opens `http://127.0.0.1:5097/` in your default browser automatically when run in an interactive terminal (disable with `SERZA_NO_BROWSER=1`).
- First start takes a few seconds (~5s) while the compressed single-file runtime initializes. Press **Ctrl+C** to stop — child tunnel processes are cleaned up with it.

Notes by platform:

- **Connector API key:** If you don't set `MCP_API_KEY`, a fresh random key is generated each time the binary starts (shown in the dashboard and console). To keep one fixed connector key across restarts — so Claude never needs re-configuring — set `MCP_API_KEY` before launching.
- **macOS Gatekeeper:** Self-built binaries are unsigned. On macOS, either right-click → **Open** once or run `xattr -d com.apple.quarantine SerzaAgent`.
- **Where your keys and settings live** (created automatically on first run):

  | Launch context | Data directory |
  | --- | --- |
  | Downloaded binary outside a source checkout (Linux) | `~/.config/SerzaAgent` (or `$XDG_CONFIG_HOME/SerzaAgent`) |
  | Downloaded binary outside a source checkout (macOS) | `~/Library/Application Support/SerzaAgent` |
  | Downloaded binary outside a source checkout (Windows) | `%AppData%\SerzaAgent` |
  | Run from a source checkout (`backend/` or repo root) | `backend/data/` (gitignored) |
  | Explicit override | `SERZA_DATA_DIR` env var (or config key `Serza:DataDirectory`) |

  Files in that directory:
  - `devices.json` — device keys, per-device access policies, custom/demo devices, online overrides.
  - `settings.json` — server preferences such as the MCP on/paused switch (persisted across restarts).

  The exact active directory is shown in the dashboard footer and `/api/status` (`dataDirectory`).

## 2. Dashboard controls (`http://127.0.0.1:5097/`)

Everything is controlled from the local dashboard — you don't need to edit JSON files or run helper scripts.

### Device cards — per-device keys & restrictions
- **Access level** per device:
  - `Blocked` — Claude gets denied for everything on this device.
  - `Restricted` *(default)* — `list_tailnet_devices` and `ping_tailnet_device` allowed; `run_command_on_device` denied.
  - `Full` — `ping_tailnet_device` and `run_command_on_device` allowed.
- **Unique device key** (`srza_<32 hex chars>`) per device: **Show / Copy / Rotate**. Rotating immediately invalidates the old key.
- **Require key** switch: when on, Claude must pass that exact device's `deviceKey` on device tool calls. When off, only the access level applies. Keys are **never** returned by MCP tools and never written to the activity log — only to the loopback admin API.
- **Demo devices & simulator:** On a first run where Tailscale isn't logged in, three demo devices (`demo-macbook`, `demo-raspberrypi`, `demo-android`) are seeded so you can test keys, rotation, policies, and Claude prompts immediately. You can add/remove demo devices and toggle simulated online status. Demo ping/command outputs are simulated (`simulated: true`) and never execute on your machine.

### MCP switch — pause or resume Claude access
Flip **MCP on / MCP paused** in the Claude MCP Connector panel:
- While paused, `/mcp` returns **`503 mcp_paused`** (Claude stops working immediately), while the local dashboard on `5097` keeps working normally.
- The choice persists in `settings.json` across binary restarts.

### Public tunnel — Start/Stop from the browser
- Choose **localhost.run** (recommended, free, no account) or **Pinggy** (free tunnels expire after 60 minutes and show a browser splash on plain HTTP GETs).
- Click **Start public tunnel**: Serza spawns a supervised SSH reverse tunnel to `localhost:5096` **only**, captures the public `https://…` URL from its output, and displays the ready-to-paste **public `/mcp` URL** with **Copy URL** and **Copy key** buttons.
- Click **Stop tunnel** (or quit Serza) to kill the SSH session and its process tree.
- Expand **Show tunnel logs** to see raw SSH output or connection errors. Failed or dropped tunnels surface `lastError` in the UI and do not silently reconnect with a different hostname (free tunnel subdomains change on restart — re-paste into Claude if you restart a tunnel).
- Prefer your own terminal or VPN? You can still run the manual tunnel command shown in the setup guide, or use ngrok / a named Cloudflare Tunnel / Tailscale Funnel pointing at port `5096`.
- **Avoid Cloudflare Quick Tunnels (`trycloudflare.com`)** — they buffer/break MCP's SSE stream.

### Connect Tailscale — join your tailnet from the UI
- Shows live Tailscale status (`NeedsLogin`, `Running`, etc.).
- Click **Connect Tailscale** to start `tailscale login` in the background:
  - If a browser sign-in URL is produced, an **Open Tailscale sign-in page** link appears inline — open it to log in, and the dashboard updates automatically.
  - On Linux, if non-root `tailscale login` is denied by `tailscaled` permissions, the dashboard never prompts for a password. Instead it shows the exact one-time command to run in your own terminal:
    ```bash
    sudo tailscale set --operator=<your-username>
    ```
    Run that once (grants your user permission to control `tailscaled`), then click **Connect Tailscale** again.
- You can also always use classic `sudo tailscale up` in a terminal.
- Once logged in, real tailnet peers appear automatically with their own generated key and `Restricted` + `Require key` defaults.

### Test as Claude — try exact MCP tools from the UI
The **Test as Claude** panel runs the **exact same C# MCP tool methods** Claude calls (not mock logic), with the same access-level and `deviceKey` checks:
- Presets (**List devices**, **Ping (empty key)**, **Ping with real key**, **Run whoami (with key)**), tool picker, target device dropdown with live policy preview, **Use key** / **Clear** helpers, command / timeout / SSH options.
- Shows a clear verdict badge (`Allowed & succeeded`, `Denied by policy / key (allowed: false)`, etc.), duration, and the exact JSON payload Claude receives.
- Entries appear in **Live Activity** with source `ui-test` (violet badge), distinct from Claude's `mcp` calls, and admin changes show as `UI`. Test-as-Claude works even while the public `/mcp` transport is paused, so you can safely verify rules before letting Claude in.

## 3. Connect Claude (custom connector)

Claude's custom connectors connect from Anthropic's cloud (even for Claude Desktop), so `/mcp` needs a public HTTPS URL that forwards to port `5096`.

1. Click **Start public tunnel** in the dashboard (or run the manual `ssh` command). Copy the public URL shown in the green box — it already ends in `/mcp`:
   ```
   https://<id>.app.lhr.life/mcp
   ```
2. In Claude go to **Customize → Connectors → Add → Add custom connector**:
   - **Remote MCP server URL:** `https://<id>.app.lhr.life/mcp` (include `/mcp`; never use a URL that redirects `/mcp` — redirects drop auth headers).
   - **Sign-in method:** **API key** → Send as **Authorization: Bearer** → paste the **Connector API key** from the dashboard (without `Bearer `).
   - If the API key option is hidden: choose **No sign-in** → Request headers → add `authorization` with value `Bearer <connector API key>` (a `x-api-key: <key>` header also works).
3. Enable the connector in a chat (`+` → Connectors) and try:
   - `Use ping to check if my PC is reachable.`
   - `Use list_tailnet_devices to show my devices and their access levels.`
   - `Ping demo-macbook.` — if **Require key** is on, Claude will ask you for that device's key; copy it from its card in the dashboard.
   - `Run hostname on demo-macbook with deviceKey <key>.` — denied unless that device is `Full`.

Watch **Live Activity** in the dashboard to see Claude's calls get allowed or denied in real time.

## MCP tools exposed to Claude

| Tool | What it does | Policy rules |
| --- | --- | --- |
| `ping` | Connectivity check (`"pong"`), verifies the connector itself | Always allowed (no device key) |
| `list_tailnet_devices` | Lists devices with online status, `accessLevel`, `requireKey`, `keyHint` (last 4 chars), and allowed actions | Never includes full device keys |
| `ping_tailnet_device` | Pings a device (`tailscale ping` on real devices; simulated on demo devices) | Requires `Restricted` or `Full` (not `Blocked`); `deviceKey` required when `requireKey=true` |
| `run_command_on_device` | Runs a shell command via SSH (`tailscale ssh` by default) on a tailnet device | Requires `Full` access **and** `deviceKey` when `requireKey=true` |

Target IPs/hostnames are always resolved from the backend's known tailnet device list — Claude cannot pass arbitrary IP addresses to bypass policy.

## Configuration reference

Environment variables (or .NET config keys) for advanced users:

| Variable / config key | Default | Purpose |
| --- | --- | --- |
| `MCP_API_KEY` / `Mcp:ApiKey` | random per session | Fixed connector API key for `/mcp` (`Authorization: Bearer` or `X-API-Key`) |
| `ASPNETCORE_URLS` | `http://localhost:5096` | Bind URL(s) for `/mcp` and `/health` (admin port is always added separately on `127.0.0.1`) |
| `Serza:AdminPort` / `Serza__AdminPort` | `5097` | Loopback dashboard + admin API port |
| `SERZA_DATA_DIR` / `Serza:DataDirectory` | see table above | Directory for `devices.json` and `settings.json` |
| `SERZA_NO_BROWSER` | unset | Set to `1` or `true` to skip auto-opening the browser (for headless servers/SSH) |
| `TAILSCALE_BIN` / `Tailscale:BinaryPath` | `tailscale` on `PATH` | Explicit path to the Tailscale CLI |

## Building from source

### Prerequisites (developers only)

- **.NET 10 SDK** (`dotnet --version` → `10.x`)
- **Node.js 20+** and **pnpm** (for building the dashboard). `frontend/package.json` pins `packageManager` to `pnpm@10.34.10`, so Corepack (`corepack pnpm …`) runs that exact version. Tip on **NixOS**: `pnpm` 12+ standalone native binaries don't run unpatched; pnpm 10 runs as a plain Node script via `corepack pnpm` (or from nixpkgs).
- Runtime requirements on the machine running Serza for real tailnet use:
  - **Tailscale** CLI + `tailscaled` (`tailscale version`) for real peers (`sudo tailscale up`)
  - **OpenSSH client** (`ssh`) for public `localhost.run`/`pinggy` tunnels and remote shell commands

### Run in dev mode (hot reload)

```bash
# Terminal 1 — backend on :5096 (MCP) and 127.0.0.1:5097 (admin API)
dotnet run --project backend --launch-profile http

# Terminal 2 — Next.js dev server on http://localhost:3000 (proxies /api/* to 127.0.0.1:5097)
cd frontend
pnpm install   # or: corepack pnpm install
pnpm dev       # or: corepack pnpm dev
```

Open **http://localhost:3000** for frontend development (set `BACKEND_URL` in `frontend/` to point rewrites at a non-default admin port). Or skip Next.js entirely and open `http://127.0.0.1:5097/` — `dotnet run` serves the embedded export from `frontend/out` when present.

## Building a single binary

`scripts/publish.sh` builds the Next.js static export, embeds it into the C# assembly, and publishes a self-contained single-file executable (with bundled, compressed native runtime libraries) into `dist/`.

```bash
# Build for the default RID (linux-x64)
./scripts/publish.sh

# Or build several RIDs in one go (cross-compilation supported on Linux hosts)
./scripts/publish.sh linux-x64 linux-arm64 win-x64 osx-arm64 osx-x64
```

Outputs:

- `dist/<rid>/SerzaAgent` (or `SerzaAgent.exe` for `win-*`) — **the standalone binary, self-contained with the UI embedded**
- `dist/serza-agent-<rid>.tar.gz` — archive containing just that binary, ready to upload to a release or download page

Under the hood each RID runs:

```bash
dotnet publish backend -c Release -r <rid> --self-contained true \
  -p:PublishSingleFile=true \
  -p:IncludeNativeLibrariesForSelfExtract=true \
  -p:EnableCompressionInSingleFile=true
```

### Checks

```bash
dotnet build backend

cd frontend
pnpm lint
pnpm build:export   # static export build (runs TypeScript checks)
```

## Repository layout

- `backend/` — ASP.NET Core (.NET 10) server: MCP Streamable HTTP `/mcp`, `/health`, loopback admin API `/api/*`, embedded dashboard middleware (`EmbeddedDashboard`), `ServerControlService` (MCP switch, supervised tunnels, Tailscale login), `DeviceStore` (keys, policies, persistence), `TailscaleTools`.
- `frontend/` — Next.js 16 (React 19, Tailwind CSS v4) dashboard using pnpm. Uses `rewrites()` to proxy `/api/*` in dev (`pnpm dev`), and `output: "export"` when `NEXT_OUTPUT_EXPORT=1` (`pnpm build:export`) for embedding.
- `scripts/build-frontend-export.mjs` — builds the static dashboard export into `frontend/out`.
- `scripts/publish.sh` — builds and packages self-contained single-file binaries per RID.
