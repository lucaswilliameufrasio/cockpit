/** Cache curto do último retrato, para o popup abrir com conteúdo antes da coleta. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import type { AuditSnapshot, Snapshot } from "./model.ts"

export function defaultCachePath(): string {
  const base = process.env.XDG_STATE_HOME ?? join(process.env.HOME ?? "", ".local", "state")
  return process.env.COCKPIT_CACHE ?? join(base, "cockpit", "snapshot.json")
}

export function defaultAuditCachePath(): string {
  const base = process.env.XDG_STATE_HOME ?? join(process.env.HOME ?? "", ".local", "state")
  return process.env.COCKPIT_AUDIT_CACHE ?? join(base, "cockpit", "audit.json")
}

export function readCache(path: string): Snapshot | null {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Snapshot
    if (parsed.schema !== 1 || !Array.isArray(parsed.workspaces)) return null
    return parsed
  } catch {
    return null
  }
}

export function writeCache(path: string, snapshot: Snapshot): void {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.tmp`
  writeFileSync(temporary, JSON.stringify(snapshot))
  renameSync(temporary, path)
}

export function readAuditCache(path: string): AuditSnapshot | null {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as AuditSnapshot
    if (parsed.schema !== 1 || !Array.isArray(parsed.hosts)) return null
    return parsed
  } catch {
    return null
  }
}

export function writeAuditCache(path: string, snapshot: AuditSnapshot): void {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.tmp`
  writeFileSync(temporary, JSON.stringify(snapshot))
  renameSync(temporary, path)
}
