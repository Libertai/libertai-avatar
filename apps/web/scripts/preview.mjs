// One local preview command. Shut down the pair if either service exits.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const env = { ...process.env, NEXT_PUBLIC_API_BASE_URL: "/avatar-api" };
const build = spawnSync(process.execPath, [next, "build", "apps/web"], { env, stdio: "inherit" });
if (build.status !== 0) process.exit(build.status ?? 1);

const python = existsSync(".venv/bin/python") ? ".venv/bin/python" : "python3";
const api = spawn(python, ["-m", "uvicorn", "apps.api.main:app", "--host", "127.0.0.1", "--port", "8173"], {
  stdio: "inherit",
  env: { ...process.env, CORS_ALLOW_ORIGINS: "http://127.0.0.1:3275,http://localhost:3275" }
});
const web = spawn(process.execPath, [next, "start", "apps/web", "--hostname", "127.0.0.1", "--port", "3275"], {
  env,
  stdio: "inherit"
});
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const service of [web, api]) {
    if (service.exitCode === null && service.signalCode === null) service.kill();
  }
}
for (const service of [web, api]) {
  service.once("error", (error) => {
    console.error(error);
    stop(1);
  });
  service.once("exit", (code) => stop(code ?? 1));
}
process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));
