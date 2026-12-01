// `npm run dev:backend`: starts the backend, first opening the SSH tunnel to
// the self-hosted database when backend/.env asks for one.
//
// backend/.env opts in with DEV_DB_SSH_TUNNEL=<user@host> while DATABASE_URL
// points at 127.0.0.1:<port> (scripts/supabase-switch/local-env.sh vps sets
// both). The tunnel forwards that port to DEV_DB_SSH_REMOTE on the host
// (default 127.0.0.1:5432, the Supabase pooler) and closes with the backend.
// An already-open tunnel on the port is reused, and watched like our own: see
// `checkTunnel`.
import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import net from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

/** How often the forwarded port is probed. A localhost connect costs nothing. */
const TUNNEL_CHECK_INTERVAL_MS = 5_000

function readEnv(file) {
  const env = {}
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (match) env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2")
  }
  return env
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port })
    socket.setTimeout(1000)
    socket.once("connect", () => (socket.destroy(), resolve(true)))
    socket.once("error", () => resolve(false))
    socket.once("timeout", () => (socket.destroy(), resolve(false)))
  })
}

async function waitForPort(port, tunnel, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (tunnel.exitCode !== null) throw new Error(`ssh exited with code ${tunnel.exitCode}`)
    if (await portOpen(port)) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`tunnel port ${port} did not open within ${timeoutMs / 1000}s`)
}

/** `null` when this environment wants no tunnel at all. */
function tunnelConfig(env) {
  const target = env.DEV_DB_SSH_TUNNEL
  if (!target) return null

  let url
  try {
    url = new URL(env.DATABASE_URL ?? "")
  } catch {
    return null
  }
  if (!["127.0.0.1", "localhost"].includes(url.hostname)) return null

  return {
    port: Number(url.port || 5432),
    remote: env.DEV_DB_SSH_REMOTE || "127.0.0.1:5432",
    target,
  }
}

function spawnTunnel({ port, remote, target }) {
  console.log(`[dev-backend] opening SSH tunnel :${port} -> ${target} ${remote}`)
  return spawn(
    "ssh",
    ["-N", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30", "-L", `${port}:${remote}`, target],
    { stdio: "inherit" },
  )
}

async function openTunnel(config) {
  if (await portOpen(config.port)) {
    console.log(`[dev-backend] reusing the tunnel already open on :${config.port}`)
    return null
  }

  const tunnel = spawnTunnel(config)
  await waitForPort(config.port, tunnel)
  console.log("[dev-backend] tunnel ready")
  return tunnel
}

const env = readEnv(path.join(root, "backend", ".env"))
const config = tunnelConfig(env)
let tunnel = null

if (config) {
  try {
    tunnel = await openTunnel(config)
  } catch (error) {
    console.error(`[dev-backend] ${error.message}. Is the VPS reachable over SSH with your key?`)
    process.exit(1)
  }
}

const backend = spawn("npm", ["--prefix", "backend", "run", "dev"], { cwd: root, stdio: "inherit", shell: true })
let monitor = null

function stop(code) {
  if (monitor) clearInterval(monitor)
  monitor = null
  tunnel?.kill()
  process.exit(code ?? 0)
}

function watchTunnel() {
  monitor = setInterval(() => void checkTunnel(), TUNNEL_CHECK_INTERVAL_MS)
}

/**
 * Watch the forwarded port, not just the ssh process we spawned.
 *
 * A tunnel that was already open belongs to someone else — another dev shell, a
 * one-off script — so its death is invisible from here. That is how the backend
 * ended up answering every request with a 500 against a dead port while looking
 * perfectly healthy: nothing was watching the only thing that mattered.
 *
 * One reopen attempt per outage, because the common cause is the other owner
 * exiting and we can simply take over. If that fails the database is genuinely
 * unreachable, and a backend that cannot read it should stop rather than serve
 * errors quietly.
 */
async function checkTunnel() {
  if (await portOpen(config.port)) return

  console.error(`[dev-backend] tunnel port ${config.port} is down; reopening`)
  clearInterval(monitor)
  monitor = null

  try {
    tunnel?.kill()
    tunnel = spawnTunnel(config)
    await waitForPort(config.port, tunnel)
    console.log("[dev-backend] tunnel restored")
    watchTunnel()
  } catch (error) {
    console.error(`[dev-backend] ${error.message}; stopping the backend`)
    backend.kill()
    stop(1)
  }
}

if (config) watchTunnel()

backend.on("exit", (code) => stop(code))
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    backend.kill(signal)
    stop(0)
  })
}
