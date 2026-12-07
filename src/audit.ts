/** Lê o `mcp-audit panel --json` e transforma em hosts para a tela. */
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import type { AuditFinding, AuditHost, AuditPolicyState, AuditSnapshot } from "./model.ts"

const MAX_BUFFER = 8 * 1024 * 1024
const TIMEOUT = 90_000

function bin(): string {
  return process.env.MCP_AUDIT_BIN ?? "mcp-audit"
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function policyOf(value: unknown): AuditPolicyState | null {
  const raw = asObject(value)
  if (raw === null) return null
  return {
    compliant: raw["compliant"] === true,
    high: Number(raw["high"] ?? 0),
    findings: asArray(raw["findings"]).map((item) => {
      const finding = asObject(item) ?? {}
      return { code: String(finding["code"] ?? ""), harness: String(finding["harness"] ?? ""), server: String(finding["server"] ?? "") }
    }),
  }
}

function findingOf(value: unknown): AuditFinding | null {
  const raw = asObject(value)
  if (raw === null) return null
  const severity = raw["severity"]
  if (severity !== "high" && severity !== "medium" && severity !== "low" && severity !== "info") return null
  return {
    severity,
    code: String(raw["code"] ?? ""),
    server: String(raw["server"] ?? ""),
    detail: String(raw["detail"] ?? ""),
  }
}

/** O JSON do painel é uma lista de `{ host, report, error }`. */
export function parseAuditPanel(value: unknown, now: number = Date.now()): AuditSnapshot {
  const errors: string[] = []
  const hosts: AuditHost[] = []

  for (const entry of asArray(value)) {
    const row = asObject(entry)
    if (row === null) continue
    const host = asObject(row["host"])
    if (host === null) continue
    const name = String(host["name"] ?? host["ssh"] ?? "?")
    const tags = asArray(host["tags"]).map((tag) => String(tag))
    const error = String(row["error"] ?? "")
    if (error !== "") errors.push(`${name}: ${error}`)

    const policy = policyOf(row["policy"])
    const report = asObject(row["report"])
    if (report === null) {
      hosts.push({ name, tags, servers: 0, high: 0, medium: 0, low: 0, note: error, findings: [], error, policy })
      continue
    }

    const summary = asObject(report["summary"]) ?? {}
    const findings = asArray(report["findings"]).map(findingOf).filter((item): item is AuditFinding => item !== null)
    const firstHigh = findings.find((item) => item.severity === "high")
    const note = firstHigh === undefined ? (findings.length > 0 ? `${findings.length} achados` : "limpo") : `${firstHigh.code} (${firstHigh.server})`
    hosts.push({
      name,
      tags,
      servers: Number(summary["servers"] ?? 0),
      high: Number(summary["high"] ?? 0),
      medium: Number(summary["medium"] ?? 0),
      low: Number(summary["low"] ?? 0),
      note,
      findings,
      error,
      policy,
    })
  }

  return { schema: 1, generatedAt: now, hosts, errors }
}

export function readAudit(now: number = Date.now()): Promise<AuditSnapshot> {
  const includeCompany = process.env.MCP_AUDIT_COMPANY !== "0"
  const policyPath = process.env.MCP_AUDIT_POLICY ?? join(homedir(), ".config", "mcp-audit", "policy.toml")
  const args = [
    "panel", "--json",
    ...(includeCompany ? ["--include-company"] : []),
    ...(existsSync(policyPath) ? ["--policy", policyPath] : []),
  ]
  return new Promise((resolve) => {
    execFile(bin(), args, { maxBuffer: MAX_BUFFER, timeout: TIMEOUT }, (error, stdout) => {
      // `panel` sai com 1 quando há achado high: o JSON continua válido.
      const code = (error as { code?: unknown } | null)?.code
      if (error !== null && code !== 1) {
        resolve({ schema: 1, generatedAt: now, hosts: [], errors: [`${bin()} panel: ${error.message}`] })
        return
      }
      try {
        resolve(parseAuditPanel(JSON.parse(stdout) as unknown, now))
      } catch {
        resolve({ schema: 1, generatedAt: now, hosts: [], errors: [`${bin()} panel não devolveu JSON`] })
      }
    })
  })
}
