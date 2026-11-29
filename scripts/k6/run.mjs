import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..", "..");
const localBinary = process.platform === "win32"
  ? resolve(root, ".runtime/k6/k6-v2.4.0-windows-amd64/k6.exe")
  : resolve(root, ".runtime/k6/k6-v2.4.0-linux-amd64/k6");
const binary = process.env.K6_BINARY || (existsSync(localBinary) ? localBinary : "k6");
const child = spawn(binary, ["run", ...process.argv.slice(2)], { stdio: "inherit" });

child.on("error", (error) => {
  console.error(`Unable to start k6 at ${binary}. Install k6 or set K6_BINARY. ${error.message}`);
  process.exitCode = 1;
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
