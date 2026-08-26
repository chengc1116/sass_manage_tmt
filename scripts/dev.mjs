import { spawn } from "node:child_process";

const children = [
  spawn(process.execPath, ["--watch", "api/server.mjs"], { stdio: "inherit" }),
  spawn("npm", ["run", "dev:web"], { stdio: "inherit" }),
];

function stop() {
  children.forEach((child) => child.kill("SIGTERM"));
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("exit", stop);

await Promise.race(
  children.map(
    (child) => new Promise((resolve) => child.once("exit", resolve)),
  ),
);
stop();
