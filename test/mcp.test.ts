import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"

test("resposta grande sobrevive ao fim do stdin", { timeout: 20_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-mcp-"))
  const server = join(dir, "server.mjs")
  const module = join(import.meta.dirname, "..", "src", "mcp.ts")
  const size = 4 * 1024 * 1024
  writeFileSync(
    server,
    `import { serveMcp } from ${JSON.stringify(module)}
serveMcp("test", "0.0.0", [
  { name: "big", description: "", inputSchema: {}, readOnly: true, run: () => "x".repeat(${size}) },
])
`,
  )

  const child = spawn(process.execPath, [server], { stdio: ["pipe", "pipe", "pipe"] })
  const chunks: Buffer[] = []
  child.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })}\n`,
  )
  child.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "big", arguments: {} } })}\n`,
  )
  child.stdin.end()

  // Cliente lento: o pipe enche antes de o pai começar a ler.
  await sleep(200)
  for await (const chunk of child.stdout) chunks.push(chunk as Buffer)
  const code = await new Promise<number | null>((resolve) => child.on("close", resolve))

  assert.equal(code, 0)
  const lines = Buffer.concat(chunks).toString("utf8").trim().split("\n")
  const response = JSON.parse(lines.at(-1) ?? "{}") as {
    id: number
    result: { content: Array<{ text: string }> }
  }
  assert.equal(response.id, 2)
  assert.equal(response.result.content[0]?.text.length, size)
})
