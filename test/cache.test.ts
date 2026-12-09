import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { readAuditCache, readCache, writeAuditCache, writeCache } from "../src/cache.ts"
import type { AuditSnapshot, Snapshot } from "../src/model.ts"

function snapshot(): Snapshot {
  return {
    schema: 1,
    generatedAt: 1_795_000_000_000,
    activeWorkspaceId: "w1",
    workspaces: [],
    errors: [],
  }
}

test("grava e lê o retrato", () => {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-cache-"))
  const path = join(dir, "snapshot.json")
  writeCache(path, snapshot())
  const loaded = readCache(path)
  assert.equal(loaded?.schema, 1)
  assert.equal(loaded?.generatedAt, 1_795_000_000_000)
})

test("arquivo corrompido ou de outra versão vira null", () => {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-cache-"))
  const broken = join(dir, "broken.json")
  writeFileSync(broken, "{ nope")
  assert.equal(readCache(broken), null)

  const other = join(dir, "v2.json")
  writeFileSync(other, JSON.stringify({ schema: 2, workspaces: [] }))
  assert.equal(readCache(other), null)

  assert.equal(readCache(join(dir, "missing.json")), null)
})

test("cache com estrutura quebrada é descartado, não quebra a tela", () => {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-cache-"))
  const nullWorkspace = join(dir, "null-workspace.json")
  writeFileSync(
    nullWorkspace,
    JSON.stringify({ schema: 1, generatedAt: 1, activeWorkspaceId: null, workspaces: [null], errors: [] }),
  )
  assert.equal(readCache(nullWorkspace), null)

  const brokenTab = join(dir, "broken-tab.json")
  writeFileSync(
    brokenTab,
    JSON.stringify({
      schema: 1,
      generatedAt: 1,
      activeWorkspaceId: null,
      workspaces: [{ id: "w1", label: "a", number: 1, focused: false, agentStatus: "idle", tabs: [null] }],
      errors: [],
    }),
  )
  assert.equal(readCache(brokenTab), null)

  const brokenRepo = join(dir, "broken-repo.json")
  writeFileSync(
    brokenRepo,
    JSON.stringify({
      schema: 1,
      generatedAt: 1,
      activeWorkspaceId: null,
      workspaces: [
        {
          id: "w1",
          label: "a",
          number: 1,
          focused: false,
          agentStatus: "idle",
          tabs: [{ id: "t1", label: "t", number: 1, workspaceId: "w1", cwd: "/w", repo: { root: 1 }, agents: [] }],
        },
      ],
      errors: [],
    }),
  )
  assert.equal(readCache(brokenRepo), null)
})

test("cache de auditoria com host quebrado é descartado", () => {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-cache-"))
  const broken = join(dir, "audit-broken.json")
  writeFileSync(broken, JSON.stringify({ schema: 1, generatedAt: 1, hosts: [null], errors: [] }))
  assert.equal(readAuditCache(broken), null)

  const path = join(dir, "audit.json")
  const snapshot: AuditSnapshot = {
    schema: 1,
    generatedAt: 1,
    hosts: [
      {
        name: "ursoc",
        tags: ["personal"],
        servers: 3,
        high: 0,
        medium: 0,
        low: 0,
        note: "limpo",
        findings: [],
        error: "",
        policy: null,
      },
    ],
    errors: [],
  }
  writeAuditCache(path, snapshot)
  assert.equal(readAuditCache(path)?.hosts[0]?.name, "ursoc")
})

test("gravações simultâneas no mesmo cache não se atropelam", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-cache-"))
  const path = join(dir, "snapshot.json")
  const writer = join(dir, "writer.mjs")
  const module = join(import.meta.dirname, "..", "src", "cache.ts")
  writeFileSync(
    writer,
    `import { writeCache } from ${JSON.stringify(module)}
const path = process.argv[2]
for (let index = 0; index < 200; index++) {
  writeCache(path, { schema: 1, generatedAt: Date.now(), activeWorkspaceId: null, workspaces: [], errors: [] })
}
`,
  )

  await Promise.all(
    Array.from(
      { length: 6 },
      () =>
        new Promise<void>((resolve, reject) => {
          execFile("node", [writer, path], (error) => (error === null ? resolve() : reject(error)))
        }),
    ),
  )

  assert.equal(readCache(path)?.schema, 1)
  assert.deepEqual(readdirSync(dir).filter((name) => name.endsWith(".tmp")), [])
})
