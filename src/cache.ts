/** Cache curto do último retrato, para o popup abrir com conteúdo antes da coleta. */
import { randomBytes } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import type { AuditSnapshot, Snapshot } from "./model.ts"

function writeAtomically(path: string, contents: string): void {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`
  try {
    writeFileSync(temporary, contents)
    renameSync(temporary, path)
  } catch (error) {
    try {
      unlinkSync(temporary)
    } catch {
      // O temporário já pode ter sido movido; o erro original é o que importa.
    }
    throw error
  }
}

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
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"))
    return isSnapshot(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function writeCache(path: string, snapshot: Snapshot): void {
  writeAtomically(path, JSON.stringify(snapshot))
}

export function readAuditCache(path: string): AuditSnapshot | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"))
    return isAuditSnapshot(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function writeAuditCache(path: string, snapshot: AuditSnapshot): void {
  writeAtomically(path, JSON.stringify(snapshot))
}

const AGENT_STATES = new Set(["working", "idle", "blocked", "done", "unknown"])
const SEVERITIES = new Set(["info", "low", "medium", "high"])

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function isString(value: unknown): value is string {
  return typeof value === "string"
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

function isAgent(value: unknown): boolean {
  if (!isObject(value)) return false
  return isString(value["kind"]) && isString(value["name"]) && isString(value["state"]) && AGENT_STATES.has(value["state"])
}

function isRepo(value: unknown): boolean {
  if (value === null) return true
  if (!isObject(value)) return false
  return (
    isString(value["path"]) &&
    isString(value["root"]) &&
    (value["branch"] === null || isString(value["branch"])) &&
    typeof value["detached"] === "boolean" &&
    isNumber(value["ahead"]) &&
    isNumber(value["behind"]) &&
    isNumber(value["staged"]) &&
    isNumber(value["modified"]) &&
    isNumber(value["untracked"]) &&
    isNumber(value["conflicts"]) &&
    (value["lastCommitAt"] === null || isNumber(value["lastCommitAt"])) &&
    isString(value["lastSubject"]) &&
    typeof value["worktree"] === "boolean" &&
    isString(value["commonDir"])
  )
}

function isTab(value: unknown): boolean {
  if (!isObject(value)) return false
  return (
    isString(value["id"]) &&
    isString(value["label"]) &&
    isNumber(value["number"]) &&
    isString(value["workspaceId"]) &&
    isString(value["cwd"]) &&
    isRepo(value["repo"]) &&
    Array.isArray(value["agents"]) &&
    value["agents"].every(isAgent)
  )
}

function isWorkspace(value: unknown): boolean {
  if (!isObject(value)) return false
  return (
    isString(value["id"]) &&
    isString(value["label"]) &&
    isNumber(value["number"]) &&
    typeof value["focused"] === "boolean" &&
    isString(value["agentStatus"]) &&
    AGENT_STATES.has(value["agentStatus"]) &&
    Array.isArray(value["tabs"]) &&
    value["tabs"].every(isTab)
  )
}

export function isSnapshot(value: unknown): value is Snapshot {
  if (!isObject(value)) return false
  return (
    value["schema"] === 1 &&
    isNumber(value["generatedAt"]) &&
    (value["activeWorkspaceId"] === null || isString(value["activeWorkspaceId"])) &&
    Array.isArray(value["errors"]) &&
    value["errors"].every(isString) &&
    Array.isArray(value["workspaces"]) &&
    value["workspaces"].every(isWorkspace)
  )
}

function isFinding(value: unknown): boolean {
  if (!isObject(value)) return false
  return (
    isString(value["severity"]) &&
    SEVERITIES.has(value["severity"]) &&
    isString(value["code"]) &&
    isString(value["server"]) &&
    isString(value["detail"])
  )
}

function isPolicy(value: unknown): boolean {
  if (value === null) return true
  if (!isObject(value)) return false
  return (
    typeof value["compliant"] === "boolean" &&
    isNumber(value["high"]) &&
    Array.isArray(value["findings"]) &&
    value["findings"].every(
      (item) => isObject(item) && isString(item["code"]) && isString(item["harness"]) && isString(item["server"]),
    )
  )
}

function isHost(value: unknown): boolean {
  if (!isObject(value)) return false
  return (
    isString(value["name"]) &&
    Array.isArray(value["tags"]) &&
    value["tags"].every(isString) &&
    isNumber(value["servers"]) &&
    isNumber(value["high"]) &&
    isNumber(value["medium"]) &&
    isNumber(value["low"]) &&
    isString(value["note"]) &&
    Array.isArray(value["findings"]) &&
    value["findings"].every(isFinding) &&
    isString(value["error"]) &&
    isPolicy(value["policy"])
  )
}

export function isAuditSnapshot(value: unknown): value is AuditSnapshot {
  if (!isObject(value)) return false
  return (
    value["schema"] === 1 &&
    isNumber(value["generatedAt"]) &&
    Array.isArray(value["errors"]) &&
    value["errors"].every(isString) &&
    Array.isArray(value["hosts"]) &&
    value["hosts"].every(isHost)
  )
}
