import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { writeCache } from "../src/cache.ts"
import type { Snapshot } from "../src/model.ts"
import { cockpitTools } from "../src/tools.ts"

function snapshot(errors: string[]): Snapshot {
  return {
    schema: 1,
    generatedAt: Date.now(),
    activeWorkspaceId: "w1",
    workspaces: [
      {
        id: "w1",
        label: "acme",
        number: 1,
        focused: true,
        agentStatus: "idle",
        tabs: [
          {
            id: "w1:t1",
            label: "backoffice",
            number: 1,
            workspaceId: "w1",
            cwd: "/tmp/acme",
            repo: null,
            agents: [],
          },
        ],
      },
    ],
    errors,
  }
}

async function runTool(
  name: string,
  args: Record<string, unknown>,
  errors: string[],
): Promise<Record<string, unknown>> {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-tools-"))
  const path = join(dir, "snapshot.json")
  writeCache(path, snapshot(errors))
  const previous = process.env.COCKPIT_CACHE
  process.env.COCKPIT_CACHE = path
  try {
    const tool = cockpitTools().find((candidate) => candidate.name === name)
    assert.ok(tool !== undefined)
    return (await tool.run(args)) as Record<string, unknown>
  } finally {
    if (previous === undefined) delete process.env.COCKPIT_CACHE
    else process.env.COCKPIT_CACHE = previous
  }
}

test("list_tabs inclui erros da coleta e marca resposta parcial", async () => {
  const result = await runTool("list_tabs", {}, ["git status falhou em /tmp/acme: boom"])
  assert.equal(result["partial"], true)
  assert.deepEqual(result["errors"], ["git status falhou em /tmp/acme: boom"])
  assert.equal(result["count"], 1)
})

test("list_tabs sem erros não é parcial", async () => {
  const result = await runTool("list_tabs", {}, [])
  assert.equal(result["partial"], false)
  assert.deepEqual(result["errors"], [])
})

test("get_tab também informa coleta parcial", async () => {
  const result = await runTool("get_tab", { id: "w1:t1" }, ["diretório inacessível: /tmp/acme"])
  assert.equal(result["partial"], true)
  assert.deepEqual(result["errors"], ["diretório inacessível: /tmp/acme"])
})
