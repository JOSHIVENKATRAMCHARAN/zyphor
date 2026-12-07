import { spawnSync } from "node:child_process";

const npmCli = process.env.npm_execpath;

if (!npmCli) {
  throw new Error("The Vercel build script must run through npm.");
}

function runScript(name) {
  const result = spawnSync(process.execPath, [npmCli, "run", name], { stdio: "inherit" });

  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (process.env.VERCEL_ENV === "production") {
  runScript("migrate:deploy");
}

runScript("build");
