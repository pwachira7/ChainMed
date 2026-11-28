import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
const host = "127.0.0.1",
  port = 28545;
await new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", () =>
    reject(
      new Error(
        "Test port 28545 is occupied. Stop the separate test node first; existing services were left untouched.",
      ),
    ),
  );
  server.listen(port, host, () => server.close(resolve));
});
fs.mkdirSync(".local", { recursive: true });
const fd = fs.openSync(".local/test-local-chain.log", "w", 0o600);
const chain = spawn(
  process.execPath,
  [
    "../node_modules/hardhat/internal/cli/cli.js",
    "node",
    "--hostname",
    host,
    "--port",
    String(port),
  ],
  { cwd:"blockchain", stdio: ["ignore", fd, fd] },
);
fs.closeSync(fd);
let closing = false;
function close() {
  if (!closing) {
    closing = true;
    chain.kill("SIGTERM");
  }
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (chain.exitCode !== null)
      throw new Error(
        "Isolated test node exited; see .local/test-local-chain.log",
      );
    try {
      const r = await fetch(`http://${host}:${port}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_chainId",
          params: [],
        }),
      });
      const data = await r.json();
      if (data.result === "0x7a69") {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!ready) throw new Error("Isolated test node did not become ready");
  const tests = spawn(
    process.execPath,
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "--outputFile.json=.local/improvement-vitest-results.json",
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        RPC_URL: `http://${host}:${port}`,
        WEB_ORIGIN: process.env.WEB_ORIGIN || "http://localhost:5273",
        CHAINMED_UPLOAD_DIR: process.cwd() + "/.local/test-uploads",
      },
    },
  );
  const code = await new Promise((resolve) => tests.once("exit", resolve));
  process.exitCode = code ?? 1;
} finally {
  close();
}
