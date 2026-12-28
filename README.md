# Serza Agent

Let Claude reach devices on your Tailscale tailnet through an MCP server, with **a unique key per device** and **per-device access restrictions** managed from a local **Next.js dashboard**.

## Layout

- `backend/` — ASP.NET Core (.NET 10) Streamable HTTP MCP server + loopback-only admin REST API.
- `frontend/` — Next.js 16 (React 19, Tailwind CSS v4) dashboard ("tryout UI").

## Security model

Two separate concerns protect access, plus network separation on the backend:

| Layer | What it is | Where it lives |
| --- | --- | --- |
| **Connector API key** (`MCP_API_KEY`) | Authenticates Claude's connection to `/mcp` (sent as `Authorization: Bearer <key>` or `X-API-Key`). If `MCP_API_KEY` is unset, a random session key is generated per backend run and printed on startup. | Sent only to `/mcp` over the public tunnel |
| **Per-device keys** (`srza_<32 hex>`) | A unique key generated for each tailnet/demo device. When **Require key** is on, Claude must pass that device's `deviceKey` on every tool call for that device. Rotatable from the UI. | Stored in `backend/data/devices.json` (gitignored); never returned by MCP tools or written to the activity log |
| **Access levels** | `Blocked` (no access), `Restricted` (status/ping only — default), `Full` (ping + remote shell over SSH). | Per-device toggle in the dashboard |

**Port separation (important):**

- **Port `5096`** (`http://localhost:5096`): public-facing MCP endpoint `/mcp` and open `/health`.
- **Port `5097`** (`http://127.0.0.1:5097`): admin REST API `/api/*` (device keys, policies, rotation). Bound to loopback only **and** guarded so requests arriving on port `5096` get `404` for `/api/*`. Next.js proxies browser `/api/*` calls from the server side to `127.0.0.1:5097`.

> **Never tunnel or forward port `5097`.** Only expose port `5096` through a public tunnel.

## Prerequisites

- **.NET 10 SDK** (`dotnet --version` → `10.x`).
- **Node.js 20+** and npm (on NixOS, make sure `node` is on `PATH` or prefix commands with your nodejs store path).
- **Tailscale** CLI/daemon for real tailnet devices (`tailscale status`). Optional for trying the UI — demo devices are provided automatically.

## Running locally

### 1. Start the backend (MCP server + admin API)

```bash
# Optional but recommended for a fixed connector key across restarts:
export MCP_API_KEY="choose-a-long-random-connector-secret"

dotnet run --project backend --launch-profile http
```

The console prints the MCP URL, connector API key, and ready-to-copy tunnel and Claude connector instructions.

Configuration knobs (env vars or `appsettings.json`):

| Variable / key | Default | Purpose |
| --- | --- | --- |
| `MCP_API_KEY` / `Mcp:ApiKey` | random per session | Connector API key required on `/mcp` |
| `ASPNETCORE_URLS` | `http://localhost:5096` | MCP bind URL(s); admin API is always added on loopback `5097` |
| `Serza:AdminPort` | `5097` | Loopback admin API port |
| `TAILSCALE_BIN` / `Tailscale:BinaryPath` | `tailscale` on `PATH` (falls back to `/run/current-system/sw/bin/tailscale`) | Explicit Tailscale CLI path |
| `SERZA_DATA_DIR` | `backend/data` | Where `devices.json` (device keys & policies) is stored |

### 2. Start the Next.js dashboard

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:3000**. To point the dashboard at a non-default backend admin address, set `BACKEND_URL` (default `http://127.0.0.1:5097`) for the Next.js server.

### 3. Connect Tailscale (for real devices)

Check `tailscale status`. If it shows `NeedsLogin`, run:

```bash
sudo tailscale up
```

Open the login URL it prints, finish sign-in, then click **Refresh** in the dashboard. Real tailnet peers appear automatically with a generated unique key and default policy `Restricted` + `Require key = on`.

> **Demo devices:** On a fresh install where Tailscale is not logged in, three demo devices (`demo-macbook`, `demo-raspberrypi`, `demo-android`) are seeded automatically so you can try keys, rotation, policies, and MCP calls immediately. Their ping/command outputs are simulated (`simulated: true` — never executed on your local machine). You can add/remove demo devices and toggle their simulated online status from the UI.

## Connecting Claude (custom connector)

Claude's custom connectors connect from Anthropic's cloud (even for Claude Desktop), so the local MCP server needs a public HTTPS URL that forwards to **port `5096`**.

1. In a third terminal, expose **only port 5096**:

   ```bash
   ssh -T -o StrictHostKeyChecking=accept-new -R 80:localhost:5096 nokey@localhost.run
   ```

   Copy the `https://<id>.app.lhr.life` URL it prints. (Alternatives: Pinggy `ssh -T -p 443 -R0:localhost:5096 a.pinggy.io` for non-browser use with a 60-min limit, ngrok, or a named Cloudflare Tunnel. Avoid Cloudflare Quick Tunnels — they don't support SSE.)

2. In Claude go to **Customize → Connectors → Add → Add custom connector**:
   - **Remote MCP server URL:** `https://<id>.app.lhr.life/mcp` (keep `/mcp`, and never use a tunnel that redirects `/mcp` — redirects drop auth headers)
   - **Sign-in method:** **API key** → Send as **Authorization: Bearer** → paste the **Connector API key** shown in the dashboard (or printed in the backend console).
   - If the API-key option is hidden: choose **No sign-in** → Request headers → header `x-api-key` with value `<connector API key>`.

3. Enable the connector in a chat (`+` → Connectors) and try:
   - `Use ping to check if my PC is reachable.`
   - `List my tailnet devices and their access levels.`
   - `Ping demo-macbook` — if **Require key** is on, Claude will ask you for that device's key (copy it from its card in the dashboard).
   - `Run hostname on demo-macbook with deviceKey <key>` — denied unless the device is set to **Full**.

Allowed and denied calls appear in the dashboard's **Live Activity** feed (keys are never logged there).

## MCP tools exposed to Claude

- `ping` — connectivity check (`"pong"`).
- `list_tailnet_devices` — lists known devices with online status, access level, `requireKey`, `keyHint` (last 4 chars only), and allowed actions. Never returns full keys.
- `ping_tailnet_device` — checks reachability (`tailscale ping` for real devices) if policy allows and device key (if required) matches.
- `run_command_on_device` — runs a shell command remotely via `tailscale ssh` on the target device's known Tailscale IP, only when access level is `Full` and the device key (if required) matches.

Target IPs are always resolved from the backend's known device list — Claude cannot pass arbitrary host addresses.

## Building & checks

```bash
dotnet build backend

cd frontend
npm run lint
npm run build
```
