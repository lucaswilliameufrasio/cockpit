#!/usr/bin/env node
import { runApp } from "tui"

import { createCockpit } from "./app.ts"
import { readAudit } from "./audit.ts"
import {
  defaultAuditCachePath,
  defaultCachePath,
  readAuditCache,
  readCache,
  writeAuditCache,
  writeCache,
} from "./cache.ts"
import { collect } from "./collect.ts"
import { serveMcp } from "./mcp.ts"
import { cockpitTools } from "./tools.ts"

import { VERSION } from "./version.ts"

const HELP = `cockpit — painel do popup do Herdr

uso:
  cockpit               abre a TUI
  cockpit mcp           servidor MCP (stdio, somente leitura)
  cockpit --version     mostra a versão
  cockpit --help        mostra esta ajuda`

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(HELP)
  process.exit(0)
}

if (process.argv.includes("--version") || process.argv.includes("-v")) {
  console.log(`cockpit ${VERSION}`)
  process.exit(0)
}

if (process.argv[2] === "mcp") {
  serveMcp("cockpit", "0.1.0", cockpitTools())
} else {
  const cachePath = defaultCachePath()
  const auditCachePath = defaultAuditCachePath()

  runApp(
    createCockpit({
      initial: readCache(cachePath),
      load: async () => {
        const snapshot = await collect()
        writeCache(cachePath, snapshot)
        return snapshot
      },
      refreshMs: 15_000,
      initialAudit: readAuditCache(auditCachePath),
      loadAudit: async () => {
        const snapshot = await readAudit()
        writeAuditCache(auditCachePath, snapshot)
        return snapshot
      },
      auditRefreshMs: 120_000,
    }),
  )
}
