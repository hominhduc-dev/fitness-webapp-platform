import { Router } from "express"
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { asyncHandler } from "../middleware/validate"
import { aiLimiter } from "../middleware/rate-limit"
import { requireCurrentProfile } from "../services/auth.service"
import { AppError } from "../services/errors"
import { createMcpServer } from "../mcp/server"
import { getAccessToken } from "./route.utils"

const mcpRouter = Router()

mcpRouter.post("/", aiLimiter, asyncHandler(async (req, res) => {
  if (process.env.MCP_ENABLED !== "true") throw new AppError("MCP chưa được bật.", { code: "MCP_DISABLED", status: 503 })
  const { profile } = await requireCurrentProfile(getAccessToken(req))
  const server = createMcpServer(profile.id)
  // Stateless + JSON responses: no session map to keep, and it survives compression() and restarts.
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  res.on("close", () => { void transport.close(); void server.close() })
  await server.connect(transport)
  await transport.handleRequest(req, res, req.body)
}))

// Stateless mode has no server-initiated stream or session to delete.
mcpRouter.all("/", (_req, res) => { res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }) })

export { mcpRouter }
