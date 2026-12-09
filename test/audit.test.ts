import assert from "node:assert/strict"
import { test } from "node:test"
import { createTestApp } from "tui"

import { createCockpit } from "../src/app.ts"
import { parseAuditPanel } from "../src/audit.ts"
import type { AuditSnapshot, Snapshot } from "../src/model.ts"

const now = Date.now()

const snapshot: Snapshot = {
  schema: 1,
  generatedAt: now,
  activeWorkspaceId: null,
  workspaces: [],
  errors: [],
}

const audit: AuditSnapshot = {
  schema: 1,
  generatedAt: now,
  hosts: [
    {
      name: "ursoc",
      tags: ["personal"],
      servers: 31,
      high: 2,
      medium: 0,
      low: 1,
      note: "literal-secret (ai-memory)",
      findings: [
        { severity: "high", code: "literal-secret", server: "ai-memory", detail: "header Authorization em texto puro" },
        { severity: "low", code: "http-remote", server: "ai-memory", detail: "tailnet sem TLS" },
      ],
      error: "",
      policy: { compliant: false, high: 2, findings: [{ code: "forbidden", harness: "opencode", server: "jira" }] },
    },
    {
      name: "mac-mini-work",
      tags: ["company"],
      servers: 22,
      high: 8,
      medium: 0,
      low: 0,
      note: "risky-combo (chrome-devtools)",
      findings: [
        { severity: "high", code: "unpinned", server: "aws", detail: "uvx sem ==versão" },
      ],
      error: "",
      policy: { compliant: true, high: 0, findings: [] },
    },
  ],
  errors: [],
}

test("parseAuditPanel: mapeia hosts, contagens e erro", () => {
  const parsed = parseAuditPanel([
    {
      host: { name: "ursoc", tags: ["personal"] },
      report: { summary: { servers: 31, high: 2, medium: 0, low: 1 }, findings: [{ severity: "high", code: "x", server: "s", detail: "d" }] },
      error: "",
      policy: { compliant: false, high: 1, findings: [{ code: "forbidden", harness: "opencode", server: "jira" }] },
    },
    { host: { name: "mac", tags: ["company"] }, report: null, error: "ignorado", policy: null },
  ], now)
  assert.equal(parsed.hosts.length, 2)
  assert.equal(parsed.hosts[0]?.high, 2)
  assert.match(parsed.hosts[0]?.note ?? "", /x \(s\)/)
  assert.equal(parsed.hosts[0]?.policy?.compliant, false)
  assert.equal(parsed.hosts[1]?.servers, 0)
  assert.equal(parsed.hosts[1]?.policy, null)
  assert.match(parsed.errors.join(" "), /mac: ignorado/)
})

test("erros globais da auditoria aparecem em vez de lista vazia", () => {
  const broken: AuditSnapshot = {
    schema: 1,
    generatedAt: now,
    hosts: [],
    errors: ["mcp-audit panel: falhou ao falar com o host"],
  }
  const app = createTestApp({
    ...createCockpit({
      load: () => snapshot,
      initial: snapshot,
      initialAudit: broken,
      loadAudit: () => broken,
      onQuit: () => {},
    }),
    columns: 120,
    rows: 20,
  })
  app.settle()
  app.press("ctrl+m")
  app.settle()
  const screen = app.screen().join("\n")
  assert.match(screen, /a auditoria falhou/)
  assert.match(screen, /mcp-audit panel/)
  assert.doesNotMatch(screen, /nenhum host no hosts\.toml/)
})

test("tui: ctrl+m mostra hosts e enter abre achados", () => {
  const app = createTestApp({
    ...createCockpit({
      load: () => snapshot,
      initial: snapshot,
      initialAudit: audit,
      loadAudit: () => audit,
      onQuit: () => {},
    }),
    columns: 120,
    rows: 30,
  })
  app.settle()
  assert.ok(app.screen().join("\n").includes("workspace"))

  app.press("ctrl+m")
  app.settle()
  const mcp = app.screen().join("\n")
  assert.ok(mcp.includes("mcp"))
  assert.ok(mcp.includes("ursoc"))
  assert.ok(mcp.includes("mac-mini-work"))
  assert.ok(mcp.includes("8 high") || mcp.includes("!8"))

  app.press("enter")
  app.settle()
  const detail = app.screen().join("\n")
  assert.ok(detail.includes("tags: personal"))
  assert.ok(detail.includes("literal-secret"))

  app.press("escape")
  app.settle()
  app.press("ctrl+m")
  app.settle()
  assert.ok(app.screen().join("\n").includes("workspace"))
})
