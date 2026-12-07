import assert from "node:assert/strict"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { readCache, writeCache } from "../src/cache.ts"
import type { Snapshot } from "../src/model.ts"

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
