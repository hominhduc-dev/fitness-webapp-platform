// A stand-in for Supabase Auth (GoTrue), only for `npm run screenshots`.
//
// It answers the handful of endpoints the app calls: the backend verifies a
// token with GET /auth/v1/user, the browser client may refresh a session with
// POST /auth/v1/token. Tokens are HS256 JWTs signed with a fixed local secret,
// valid for the demo users below and nobody else. Never point a real
// deployment at it.

import crypto from "node:crypto"
import http from "node:http"

const SECRET = "yeahbuddy-local-screenshots-only"
const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60

/** Demo accounts. Ids are fixed so the seed and the tokens agree. */
export const DEMO_USERS = {
  trainee: { id: "11111111-1111-4111-8111-111111111111", email: "an.nguyen@demo.yeahbuddy.fit", name: "Nguyễn Văn An", role: "trainee" },
  coach: { id: "22222222-2222-4222-8222-222222222222", email: "coach.khoa@demo.yeahbuddy.fit", name: "Trần Minh Khoa", role: "coach" },
  admin: { id: "33333333-3333-4333-8333-333333333333", email: "admin@demo.yeahbuddy.fit", name: "Quản trị viên", role: "admin" },
  ha: { id: "44444444-4444-4444-8444-444444444441", email: "ha.le@demo.yeahbuddy.fit", name: "Lê Thu Hà", role: "trainee" },
  bao: { id: "44444444-4444-4444-8444-444444444442", email: "bao.pham@demo.yeahbuddy.fit", name: "Phạm Quốc Bảo", role: "trainee" },
  chau: { id: "44444444-4444-4444-8444-444444444443", email: "chau.do@demo.yeahbuddy.fit", name: "Đỗ Minh Châu", role: "trainee" },
  long: { id: "44444444-4444-4444-8444-444444444444", email: "long.vo@demo.yeahbuddy.fit", name: "Võ Hoàng Long", role: "trainee" },
}

const usersById = new Map(Object.values(DEMO_USERS).map((user) => [user.id, user]))
const base64Url = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url")
const hmac = (data) => crypto.createHmac("sha256", SECRET).update(data).digest("base64url")

export function signAccessToken(user) {
  const now = Math.floor(Date.now() / 1000)
  const header = base64Url({ alg: "HS256", typ: "JWT" })
  const payload = base64Url({
    aal: "aal1",
    app_metadata: { provider: "email" },
    aud: "authenticated",
    email: user.email,
    exp: now + TOKEN_TTL_SECONDS,
    iat: now,
    role: "authenticated",
    session_id: crypto.randomUUID(),
    sub: user.id,
    user_metadata: { name: user.name, role: user.role },
  })
  return `${header}.${payload}.${hmac(`${header}.${payload}`)}`
}

function verifyAccessToken(token) {
  const [header, payload, signature] = (token ?? "").split(".")
  if (!signature || hmac(`${header}.${payload}`) !== signature) return null
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString())
  return claims.exp > Date.now() / 1000 ? claims : null
}

function toAuthUser(user) {
  const created = "2026-01-01T00:00:00Z"
  return {
    app_metadata: { provider: "email", providers: ["email"] },
    aud: "authenticated",
    confirmed_at: created,
    created_at: created,
    email: user.email,
    email_confirmed_at: created,
    id: user.id,
    identities: [],
    role: "authenticated",
    updated_at: created,
    user_metadata: { name: user.name, role: user.role },
  }
}

/** A Supabase session object, as @supabase/ssr stores it in the auth cookie. */
export function createSession(user) {
  return {
    access_token: signAccessToken(user),
    expires_at: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
    expires_in: TOKEN_TTL_SECONDS,
    refresh_token: `demo-refresh-${user.id}`,
    token_type: "bearer",
    user: toAuthUser(user),
  }
}

export function startFakeAuth(port) {
  const server = http.createServer((req, res) => {
    let body = ""
    req.on("data", (chunk) => (body += chunk))
    req.on("end", () => {
      const { pathname } = new URL(req.url ?? "/", "http://localhost")
      const send = (status, json) => {
        res.writeHead(status, {
          "access-control-allow-headers": "*",
          "access-control-allow-origin": "*",
          "content-type": "application/json",
        })
        res.end(json === undefined ? "" : JSON.stringify(json))
      }

      if (req.method === "OPTIONS") return send(204)
      if (pathname.endsWith("/.well-known/jwks.json")) return send(200, { keys: [] })
      if (pathname === "/auth/v1/logout") return send(204)

      if (pathname === "/auth/v1/user") {
        const claims = verifyAccessToken(req.headers.authorization?.replace(/^Bearer /i, ""))
        const user = claims && usersById.get(claims.sub)
        return user ? send(200, toAuthUser(user)) : send(401, { code: 401, msg: "invalid JWT" })
      }

      if (pathname === "/auth/v1/token") {
        const input = body ? JSON.parse(body) : {}
        const user = input.refresh_token
          ? usersById.get(String(input.refresh_token).replace("demo-refresh-", ""))
          : Object.values(DEMO_USERS).find((candidate) => candidate.email === input.email)
        return user ? send(200, createSession(user)) : send(400, { error: "invalid_grant" })
      }

      send(404, { msg: `fake auth does not serve ${req.method} ${pathname}` })
    })
  })

  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", () => resolve(server))
  })
}
