/** O retrato que a tela desenha: workspaces do Herdr, com as tabs e o git de cada uma. */

export type AgentState = "working" | "idle" | "blocked" | "done" | "unknown"

export interface AgentInfo {
  kind: string
  name: string
  state: AgentState
}

export interface RepoState {
  /** Caminho do pane, que pode ser um subdiretório do repositório. */
  path: string
  /** Topo do repositório. */
  root: string
  branch: string | null
  detached: boolean
  ahead: number
  behind: number
  staged: number
  modified: number
  untracked: number
  conflicts: number
  lastCommitAt: number | null
  lastSubject: string
  /** Checkout ligado por `git worktree`. */
  worktree: boolean
  commonDir: string
}

export interface TabState {
  id: string
  label: string
  number: number
  workspaceId: string
  cwd: string
  repo: RepoState | null
  agents: AgentInfo[]
}

export interface WorkspaceState {
  id: string
  label: string
  number: number
  focused: boolean
  agentStatus: AgentState
  tabs: TabState[]
}

export interface Snapshot {
  schema: 1
  generatedAt: number
  activeWorkspaceId: string | null
  workspaces: WorkspaceState[]
  errors: string[]
}

export type AuditSeverity = "info" | "low" | "medium" | "high"

export interface AuditFinding {
  severity: AuditSeverity
  code: string
  server: string
  detail: string
}

/** Um host auditado pelo `mcp-audit panel`: contagens, achados e política. */
export interface AuditPolicyState {
  compliant: boolean
  high: number
  findings: Array<{ code: string; harness: string; server: string }>
}

export interface AuditHost {
  name: string
  tags: string[]
  servers: number
  high: number
  medium: number
  low: number
  note: string
  findings: AuditFinding[]
  error: string
  policy: AuditPolicyState | null
}

export interface AuditSnapshot {
  schema: 1
  generatedAt: number
  hosts: AuditHost[]
  errors: string[]
}

export function dirtyCount(repo: RepoState): number {
  return repo.staged + repo.modified + repo.untracked + repo.conflicts
}

export function repoName(path: string): string {
  const parts = path.split("/").filter((part) => part !== "")
  return parts[parts.length - 1] ?? path
}

export function agentGlyph(state: AgentState): string {
  if (state === "working") return "◐"
  if (state === "blocked") return "✋"
  if (state === "done") return "✓"
  if (state === "idle") return "●"
  return "·"
}

export function agentLabel(state: AgentState): string {
  if (state === "working") return "trabalhando"
  if (state === "blocked") return "esperando"
  if (state === "done") return "concluído"
  if (state === "idle") return "ocioso"
  return "desconhecido"
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function span(ms: number): string {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s`
  const minutes = Math.round(ms / 60_000)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.round(hours / 24)}d`
}

export function relTime(at: number | null, now: number): string {
  if (at === null) return "—"
  const delta = at - now
  const abs = Math.abs(delta)
  if (abs < 20_000) return "agora"
  return delta > 0 ? `em ${span(abs)}` : `há ${span(abs)}`
}

export function clock(at: number, now: number): string {
  const date = new Date(at)
  const today = new Date(now)
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  if (sameDay) return time
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)} ${time}`
}

/** "↑2↓1" quando há algo a sincronizar, "—" quando está em dia. */
export function abLabel(repo: RepoState | null): string {
  if (repo === null) return "—"
  if (repo.ahead === 0 && repo.behind === 0) return "—"
  const parts: string[] = []
  if (repo.ahead > 0) parts.push(`↑${repo.ahead}`)
  if (repo.behind > 0) parts.push(`↓${repo.behind}`)
  return parts.join(" ")
}

export function branchLabel(repo: RepoState | null): string {
  if (repo === null) return "—"
  if (repo.detached) return "(detached)"
  return repo.branch ?? "—"
}

export function tabMatches(tab: TabState, workspace: WorkspaceState, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (needle === "") return true
  const fields = [
    workspace.label,
    tab.label,
    tab.cwd,
    tab.repo?.root ?? "",
    tab.repo?.branch ?? "",
    tab.agents.map((agent) => `${agent.kind} ${agent.name} ${agent.state}`).join(" "),
  ]
  return fields.some((field) => field.toLowerCase().includes(needle))
}

export function sortWorkspaces(workspaces: readonly WorkspaceState[]): WorkspaceState[] {
  return workspaces.slice().sort((left, right) => left.number - right.number)
}

export function sortTabs(tabs: readonly TabState[]): TabState[] {
  return tabs.slice().sort((left, right) => left.number - right.number)
}

export function scopeTabs(
  snapshot: Snapshot,
  scope: "workspace" | "all",
  query: string,
): Array<{ workspace: WorkspaceState; tab: TabState }> {
  const rows: Array<{ workspace: WorkspaceState; tab: TabState }> = []
  for (const workspace of sortWorkspaces(snapshot.workspaces)) {
    if (scope === "workspace" && workspace.id !== snapshot.activeWorkspaceId) continue
    for (const tab of sortTabs(workspace.tabs)) {
      if (tabMatches(tab, workspace, query)) rows.push({ workspace, tab })
    }
  }
  return rows
}

export function summarize(
  snapshot: Snapshot,
  scope: "workspace" | "all",
): { tabs: number; dirty: number; behind: number; agents: number } {
  let tabs = 0
  let dirty = 0
  let behind = 0
  let agents = 0
  for (const workspace of snapshot.workspaces) {
    if (scope === "workspace" && workspace.id !== snapshot.activeWorkspaceId) continue
    for (const tab of workspace.tabs) {
      tabs++
      if (tab.agents.length > 0) agents++
      if (tab.repo !== null && dirtyCount(tab.repo) > 0) dirty++
      if (tab.repo !== null && tab.repo.behind > 0) behind++
    }
  }
  return { tabs, dirty, behind, agents }
}

export function activeWorkspaceName(snapshot: Snapshot): string {
  const found = snapshot.workspaces.find((workspace) => workspace.id === snapshot.activeWorkspaceId)
  return found?.label ?? "?"
}
