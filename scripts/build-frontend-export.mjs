import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const frontendDir = path.join(repoRoot, "frontend");
const nextBin = path.join(frontendDir, "node_modules", "next", "dist", "bin", "next");

const result = spawnSync(process.execPath, [nextBin, "build"], {
  cwd: frontendDir,
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_OUTPUT_EXPORT: "1",
    NEXT_TELEMETRY_DISABLED: "1",
  },
});

if (result.error) {
  console.error("Failed to run Next.js build:", result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
