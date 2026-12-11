// Retakes the README screenshots in docs/screenshots/ from the running app.
// Run: `npm run screenshots` (see scripts/screenshots/README.md).
//
// 1. prepares a local demo database (refuses anything but localhost)
// 2. starts a fake Supabase Auth, the Express API and `next dev` on spare ports
// 3. seeds fictional users, a program, logs, meals and body weight
// 4. signs in by cookie as each role and screenshots the screens below
// 5. shrinks the PNGs into docs/screenshots/

import { execSync, spawn } from "node:child_process"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import sharp from "sharp"

import { createSession, DEMO_USERS, startFakeAuth } from "./fake-auth.mjs"
import { apiClient, buildCalendar, seedDatabase, seedThroughApi, TIME_ZONE } from "./seed.mjs"

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const backendDir = join(root, "backend")
const outDir = join(root, "docs", "screenshots")

const { values: args } = parseArgs({
  options: {
    help: { type: "boolean", short: "h" },
    locale: { type: "string", default: "vi" },
    only: { type: "string" },
    reset: { type: "boolean", default: false },
  },
})

if (args.help) {
  console.log(`Usage: npm run screenshots -- [--reset] [--locale vi|en] [--only name,name]

  --reset    drop and recreate the demo database first (needed on reruns)
  --locale   UI language of the screenshots (default vi)
  --only     retake only these files, e.g. --only mobile-dashboard,admin-dashboard

Env: SCREENSHOT_DATABASE_URL (default postgresql://postgres:postgres@127.0.0.1:5432/yeahbuddy_screenshots)`)
  process.exit(0)
}
if (!["vi", "en"].includes(args.locale)) throw new Error("--locale must be vi or en")

const DATABASE_URL = process.env.SCREENSHOT_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/yeahbuddy_screenshots"
const PORTS = { api: 4010, auth: 54329, web: 3010 }
const AUTH_URL = `http://127.0.0.1:${PORTS.auth}`
const API_URL = `http://localhost:${PORTS.api}`
const WEB_URL = `http://localhost:${PORTS.web}`
/** @supabase/ssr names its cookie after the first label of the Supabase host. */
const AUTH_COOKIE = `sb-${new URL(AUTH_URL).hostname.split(".")[0]}-auth-token`

// name, role, form factor, path ({todayWorkout} / {program} are filled in after seeding)
const SHOTS = [
  ["mobile-dashboard", "trainee", "mobile", "/dashboard"],
  ["mobile-workout", "trainee", "mobile", "/workout"],
  ["mobile-meals", "trainee", "mobile", "/meals"],
  ["mobile-progress", "trainee", "mobile", "/progress"],
  ["mobile-schedule", "trainee", "mobile", "/schedule"],
  ["trainee-dashboard", "trainee", "desktop", "/dashboard"],
  ["trainee-progress", "trainee", "desktop", "/progress"],
  ["trainee-meals", "trainee", "desktop", "/meals"],
  ["coach-dashboard", "coach", "desktop", "/coach"],
  ["coach-trainee-detail", "coach", "desktop", `/coach/trainees/${DEMO_USERS.trainee.id}`],
  ["coach-program-builder", "coach", "desktop", "/coach/programs/{program}"],
  ["coach-exercise-library", "coach", "desktop", "/coach/exercises"],
  ["admin-dashboard", "admin", "desktop", "/admin"],
  // Last: opening a session leaves an in-progress draft that the other screens would show.
  ["mobile-workout-session", "trainee", "mobile", "/workout/{todayWorkout}/start"],
]

function assertLocalDatabase(url) {
  const { hostname, pathname } = new URL(url)
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname)) {
    throw new Error(`Refusing to seed demo data into ${hostname}: SCREENSHOT_DATABASE_URL must point at a local database.`)
  }
  return pathname.slice(1)
}

function loadPlaywright() {
  for (const base of [root, execSync("npm root -g").toString().trim()]) {
    try {
      return createRequire(join(base, "noop.js"))("playwright")
    } catch {
      // try the next location
    }
  }
  throw new Error("Playwright is not installed: run `npm i -g playwright && npx playwright install chromium`.")
}

const children = []
function start(name, command, commandArgs, options) {
  const child = spawn(command, commandArgs, { detached: true, stdio: ["ignore", "pipe", "pipe"], ...options })
  let log = ""
  child.stdout.on("data", (chunk) => (log += chunk))
  child.stderr.on("data", (chunk) => (log += chunk))
  child.on("exit", (code) => {
    if (code && !stopping) console.error(`\n[${name}] exited with ${code}:\n${log.slice(-3000)}`)
  })
  children.push(child)
  return child
}

let stopping = false
function stopAll() {
  stopping = true
  for (const child of children) {
    try {
      process.kill(-child.pid, "SIGTERM")
    } catch {
      // already gone
    }
  }
}
process.on("SIGINT", () => {
  stopAll()
  process.exit(130)
})

async function waitFor(url, label, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.status < 500) return
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error(`${label} did not start on ${url}`)
}

function run(command, env) {
  try {
    execSync(command, { cwd: backendDir, env: { ...process.env, ...env }, stdio: "pipe" })
  } catch (error) {
    throw new Error(`${command} failed:\n${error.stdout ?? ""}${error.stderr ?? ""}`)
  }
}

async function prepareDatabase() {
  const dbEnv = { DATABASE_URL, DIRECT_URL: DATABASE_URL }
  console.log(`→ database ${assertLocalDatabase(DATABASE_URL)}`)
  // `migrate reset` creates the database when it does not exist yet.
  run(args.reset ? "npx prisma migrate reset --force --skip-seed --skip-generate" : "npx prisma migrate deploy", dbEnv)
  const { PrismaClient } = createRequire(join(backendDir, "package.json"))("@prisma/client")
  const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } })

  // The migrations lag schema.prisma in places (columns with no migration yet).
  // `db push` stops at the first statement it cannot run (a generated column),
  // so apply the diff one statement at a time and skip what fails.
  const diff = execSync(`npx prisma migrate diff --from-url "${DATABASE_URL}" --to-schema-datamodel prisma/schema.prisma --script`, {
    cwd: backendDir,
    env: { ...process.env, ...dbEnv },
  }).toString()
  const statements = diff
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n")
    .split(/;\s*\n/)
    .map((statement) => statement.trim())
    .filter(Boolean)
  for (const statement of statements) {
    await prisma.$executeRawUnsafe(statement).catch((error) => {
      console.warn(`  ! skipped schema drift statement: ${statement.split("\n")[0]} (${error.meta?.message ?? error.message})`)
    })
  }
  if (statements.length) console.log(`  applied ${statements.length} statement(s) where schema.prisma is ahead of the migrations`)

  run("npm run --silent seed:foods > /dev/null", dbEnv)
  return prisma
}

async function startServers() {
  console.log(`→ fake auth ${AUTH_URL}`)
  const auth = await startFakeAuth(PORTS.auth)

  console.log(`→ API ${API_URL}`)
  start("api", "npx", ["tsx", "src/index.ts"], {
    cwd: backendDir,
    env: {
      ...process.env,
      // Explicit values win over backend/.env, so no real service is reached.
      AGENT_ENABLED: "false", AGENT_WORKER_ENABLED: "false", AI_PROVIDER: "", ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "",
      DATABASE_URL, DIRECT_URL: DATABASE_URL, DEV_DB_SSH_TUNNEL: "", FRONTEND_URL: WEB_URL,
      HUAWEI_CLIENT_ID: "", HUAWEI_HEALTH_SYNC_ENABLED: "false", N8N_LOGS_WEBHOOK_URL: "", NODE_ENV: "development",
      NOTIFICATION_SCHEDULER_ENABLED: "false", PORT: String(PORTS.api), SMTP_HOST: "",
      SUPABASE_ANON_KEY: "demo-anon", SUPABASE_SERVICE_ROLE_KEY: "demo-service-role", SUPABASE_URL: AUTH_URL,
      TZ: TIME_ZONE, VAPID_PRIVATE_KEY: "", VAPID_PUBLIC_KEY: "", VOLUME_LEARNING_ENABLED: "false",
    },
  })
  await waitFor(`${API_URL}/api/health`, "API")

  console.log(`→ web ${WEB_URL}`)
  start("web", "npx", ["next", "dev", "-p", String(PORTS.web)], {
    cwd: root,
    env: {
      ...process.env,
      NEXT_PUBLIC_API_URL: API_URL, NEXT_PUBLIC_APP_URL: WEB_URL, NEXT_PUBLIC_GA_MEASUREMENT_ID: "",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "demo-anon", NEXT_PUBLIC_SUPABASE_URL: AUTH_URL,
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "", NEXT_TELEMETRY_DISABLED: "1", TZ: TIME_ZONE,
    },
  })
  await waitFor(WEB_URL, "Next.js")
  return auth
}

async function shoot(shots, rawDir) {
  const { chromium, devices } = loadPlaywright()
  const browser = await chromium.launch()
  try {
    for (const [name, role, form, path] of shots) {
      const context = await browser.newContext({
        ...(form === "mobile" ? { ...devices["iPhone 13"], deviceScaleFactor: 2 } : { deviceScaleFactor: 1, viewport: { height: 900, width: 1440 } }),
        colorScheme: "light",
        locale: args.locale === "vi" ? "vi-VN" : "en-US",
        timezoneId: TIME_ZONE,
      })
      const cookie = `base64-${Buffer.from(JSON.stringify(createSession(DEMO_USERS[role]))).toString("base64url")}`
      await context.addCookies([
        { domain: "localhost", name: AUTH_COOKIE, path: "/", value: cookie },
        { domain: "localhost", name: "yeahbuddy-locale", path: "/", value: args.locale },
      ])
      // Product tours would cover the screen; report them as already seen.
      await context.addInitScript(() => {
        const getItem = Storage.prototype.getItem
        Storage.prototype.getItem = function (key) {
          return String(key).startsWith("yb_product_tour") ? "done" : getItem.call(this, key)
        }
      })
      const page = await context.newPage()
      await page.goto(`${WEB_URL}${path}`, { timeout: 180_000, waitUntil: "networkidle" })
      await page.waitForTimeout(2500)
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" })
      if (new URL(page.url()).pathname !== path.split("?")[0]) console.warn(`  ! ${name}: redirected to ${page.url()}`)
      await page.screenshot({ path: join(rawDir, `${name}.png`) })
      await context.close()
      console.log(`  ✓ ${name}`)
    }
  } finally {
    await browser.close()
  }
}

/** Mobile shots are taken at 2× and stored at 1.5× (585 px wide); all become palette PNGs. */
async function optimize(names, rawDir) {
  await mkdir(outDir, { recursive: true })
  for (const name of names) {
    let image = sharp(join(rawDir, `${name}.png`))
    if (name.startsWith("mobile-")) image = image.resize({ width: 585 })
    await image.png({ compressionLevel: 9, effort: 10, palette: true, quality: 90 }).toFile(join(outDir, `${name}.png`))
  }
}

async function main() {
  const only = args.only ? new Set(args.only.split(",").map((name) => name.trim())) : null
  const unknown = only && [...only].filter((name) => !SHOTS.some((shot) => shot[0] === name))
  if (unknown?.length) throw new Error(`Unknown screenshot(s): ${unknown.join(", ")}`)

  // `next dev` rewrites next-env.d.ts; put it back afterwards.
  const nextEnvPath = join(root, "next-env.d.ts")
  const nextEnv = await readFile(nextEnvPath, "utf8").catch(() => null)
  const rawDir = join(tmpdir(), `yeahbuddy-screenshots-${process.pid}`)
  await mkdir(rawDir, { recursive: true })

  const prisma = await prepareDatabase()
  let auth
  try {
    if (await prisma.user.count()) {
      throw new Error("The demo database already has users. Rerun with --reset to start from a clean one.")
    }
    const calendar = buildCalendar()
    console.log(`→ seeding (today ${calendar.today.toISOString().slice(0, 10)}, week 1 from ${calendar.start.toISOString().slice(0, 10)})`)
    const { programId } = await seedDatabase(prisma, calendar)

    auth = await startServers()
    const { todayWorkoutId } = await seedThroughApi({ api: apiClient(API_URL), calendar, prisma })

    const shots = SHOTS.filter(([name]) => !only || only.has(name)).map(([name, role, form, path]) => [
      name, role, form, path.replace("{program}", programId).replace("{todayWorkout}", todayWorkoutId ?? ""),
    ])
    console.log(`→ screenshots (${args.locale})`)
    await shoot(shots, rawDir)
    await optimize(shots.map(([name]) => name), rawDir)
    await prisma.workoutSessionDraft.deleteMany()
    console.log(`✓ ${shots.length} file(s) in docs/screenshots/`)
  } finally {
    await prisma.$disconnect()
    auth?.close()
    stopAll()
    await rm(rawDir, { force: true, recursive: true })
    if (nextEnv !== null) await writeFile(nextEnvPath, nextEnv)
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  stopAll()
  process.exit(1)
})
