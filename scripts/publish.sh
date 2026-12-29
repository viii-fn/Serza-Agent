#!/usr/bin/env bash
# Build Serza Agent as a self-contained single-file binary (no .NET or Node required on the target machine).
#
# Usage:
#   ./scripts/publish.sh                       # builds linux-x64 into dist/linux-x64/ + dist/serza-agent-linux-x64.tar.gz
#   ./scripts/publish.sh linux-x64 win-x64 osx-arm64
#
# The dashboard static export (Next.js) is built once and embedded into the assembly as SerzaWeb/*,
# so the produced executable serves both the local dashboard (127.0.0.1:5097) and MCP (/mcp on :5096).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ "$#" -eq 0 ]; then
  set -- linux-x64
fi

for tool in dotnet node tar; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "error: '$tool' is required on PATH to build Serza Agent." >&2
    exit 1
  fi
done

if [ ! -d "$REPO_ROOT/frontend/node_modules/next" ]; then
  if command -v pnpm >/dev/null 2>&1; then
    PNPM_CMD=(pnpm)
  elif command -v corepack >/dev/null 2>&1; then
    # corepack resolves the pinned packageManager version in frontend/package.json
    PNPM_CMD=(corepack pnpm)
  else
    echo "error: frontend/node_modules is missing and neither 'pnpm' nor 'corepack' is on PATH." >&2
    exit 1
  fi
  echo "==> Installing frontend dependencies (pnpm install --prefer-offline)"
  (cd "$REPO_ROOT/frontend" && "${PNPM_CMD[@]}" install --prefer-offline)
fi

echo "==> Building dashboard static export (frontend/out)"
node "$REPO_ROOT/scripts/build-frontend-export.mjs"
if [ ! -f "$REPO_ROOT/frontend/out/index.html" ]; then
  echo "error: dashboard export did not produce frontend/out/index.html" >&2
  exit 1
fi

STAGE_ROOT="$(mktemp -d)"
trap 'rm -rf "$STAGE_ROOT"' EXIT

echo
echo "==> Publishing RIDs: $*"

for rid in "$@"; do
  if [[ ! "$rid" =~ ^[A-Za-z0-9._-]+$ ]]; then
    echo "error: invalid RID '$rid'" >&2
    exit 1
  fi

  stage="$STAGE_ROOT/$rid"
  dest="$REPO_ROOT/dist/$rid"
  bin_name="SerzaAgent"
  case "$rid" in
    win-*) bin_name="SerzaAgent.exe" ;;
  esac

  echo
  echo "==> [$rid] dotnet publish (self-contained single file)"
  dotnet publish "$REPO_ROOT/backend/SerzaAgent.csproj" \
    -c Release \
    -r "$rid" \
    --self-contained true \
    -p:PublishSingleFile=true \
    -p:IncludeNativeLibrariesForSelfExtract=true \
    -p:EnableCompressionInSingleFile=true \
    -p:DebugType=none \
    -p:DebugSymbols=false \
    --nologo \
    -o "$stage"

  if [ ! -f "$stage/$bin_name" ]; then
    echo "error: expected binary '$stage/$bin_name' not found after publish" >&2
    exit 1
  fi

  # Keep dist/<rid>/ clean: just the runnable binary, no side-by-side DLLs, PDBs, or manifests.
  rm -rf "$dest"
  mkdir -p "$dest"
  cp "$stage/$bin_name" "$dest/$bin_name"
  chmod +x "$dest/$bin_name"

  archive="$REPO_ROOT/dist/serza-agent-$rid.tar.gz"
  tar -czf "$archive" -C "$dest" "$bin_name"

  size="$(du -h "$dest/$bin_name" | cut -f1)"
  echo "==> [$rid] Binary : $dest/$bin_name ($size)"
  echo "==> [$rid] Archive: $archive"
done

echo
echo "Done. Run a binary directly, for example:"
echo "  ./dist/linux-x64/SerzaAgent"
echo "Then open http://127.0.0.1:5097/ (or let it open your browser automatically)."
