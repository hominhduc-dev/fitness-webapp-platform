import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from "@modelcontextprotocol/sdk/types.js"
import type { AIToolDefinition } from "../lib/ai/types"
import { allowedTools, getTool } from "../agent/tools/registry"
import { requireActor, resolveSubject } from "../agent/security"
import { AppError } from "../services/errors"
import { logger } from "../lib/logger"

const MAX_OUTPUT_CHARS = 12_000

/**
 * Decides which registry tools an external MCP client may see and call.
 * Draft tools need a running AgentRun (approvals are keyed by runId), so they cannot work here yet.
 */
export function isExposedOverMcp(_definition: AIToolDefinition): boolean {
  // TODO(human)
  return false
}

const fail = (code: string, message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ code, message }) }] })

async function callTool(actorId: string, name: string, rawArgs: unknown): Promise<CallToolResult> {
  const actor = await requireActor(actorId)
  const visible = (await allowedTools(actorId)).find(tool => tool.name === name)
  const tool = getTool(name)
  if (!visible || !tool || !isExposedOverMcp(visible)) return fail("UNKNOWN_TOOL", "Tool không tồn tại hoặc không được mở qua MCP.")
  const parsed = tool.schema.safeParse(rawArgs ?? {})
  if (!parsed.success) return fail("INVALID_ARGUMENTS", parsed.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join("; "))
  const args = parsed.data as Record<string, unknown>
  // Same guard as executeRegisteredTool, minus trackSubject (there is no AgentRun to record subjects on).
  if (actor.role === "trainee" && args.subjectId && args.subjectId !== actor.id) return fail("FORBIDDEN", "Không có quyền truy cập học viên này.")
  if (typeof args.subjectId === "string") await resolveSubject(actor.id, args.subjectId)
  try {
    const result = await Promise.race([
      tool.execute({ actorId, runId: "mcp" }, args, `mcp-${Date.now()}`),
      new Promise((_, reject) => setTimeout(() => reject(new AppError("Tool chạy quá thời gian.", { code: "TOOL_TIMEOUT", status: 504 })), tool.timeoutMs)),
    ])
    const text = JSON.stringify(result)
    if (text.length > MAX_OUTPUT_CHARS) return fail("OUTPUT_TOO_LARGE", "Kết quả quá lớn, hãy thu hẹp tham số (days, limit).")
    return { content: [{ type: "text", text }] }
  } catch (error) {
    if (error instanceof AppError && error.status < 500) return fail(error.code ?? "ERROR", error.message)
    logger.error("mcp tool failed", { tool: name, error })
    return fail("INTERNAL", "Tool gặp lỗi.")
  }
}

/** A fresh server per request: the endpoint is stateless and each request carries its own actor. */
export function createMcpServer(actorId: string) {
  const server = new Server({ name: "fitness-app", version: "0.1.0" }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: (await allowedTools(actorId)).filter(isExposedOverMcp).map(tool => ({
      name: tool.name, description: tool.description, inputSchema: tool.parameters as { type: "object"; [key: string]: unknown },
    })),
  }))
  server.setRequestHandler(CallToolRequestSchema, request => callTool(actorId, request.params.name, request.params.arguments))
  return server
}
