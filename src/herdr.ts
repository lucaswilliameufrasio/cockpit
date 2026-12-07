/** Lê o estado ao vivo do Herdr pela CLI e o transforma em workspaces e tabs. */
import { execFile } from "node:child_process"

import type { AgentInfo, AgentState, TabState, WorkspaceState } from "./model.ts"

const MAX_BUFFER = 32 * 1024 * 1024

function bin(): string {
  return process.env.HERDR_BIN ?? "herdr"
}

function call(args: string[]): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    execFile(bin(), args, { maxBuffer: MAX_BUFFER, timeout: 15_000 }, (error, stdout) => {
      if (error) {
        reject(new Error(`${bin()} ${args.join(" ")}: ${error.message}`))
        return
      }
      try {
        resolve(JSON.parse(stdout) as Record<string, unknown>)
      } catch {
        reject(new Error(`${bin()} ${args.join(" ")} não devolveu JSON`))
      }
    })
  })
}

interface RawWorkspace {
  workspace_id: string
  label: string
  number: number
  focused: boolean
  agent_status?: string
}

interface RawTab {
  tab_id: string
  label: string
  number: number
  workspace_id: string
}

interface RawPane {
  pane_id: string
  tab_id: string
  cwd?: string
  foreground_cwd?: string
  agent?: string
  agent_status?: string
  name?: string
}

function asResult(value: Record<string, unknown>): Record<string, unknown> {
  const result = value["result"]
  return (result ?? {}) as Record<string, unknown>
}

function agentState(raw: string | undefined): AgentState {
  if (raw === "working" || raw === "idle" || raw === "blocked" || raw === "done") return raw
  return "unknown"
}

function pickCwd(panes: RawPane[]): string {
  const counts = new Map<string, number>()
  for (const pane of panes) {
    const cwd = pane.foreground_cwd ?? pane.cwd ?? ""
    if (cwd === "") continue
    counts.set(cwd, (counts.get(cwd) ?? 0) + 1)
  }
  let best = ""
  let bestCount = 0
  for (const [cwd, count] of counts) {
    if (count > bestCount) {
      best = cwd
      bestCount = count
    }
  }
  return best
}

function agentsOf(panes: RawPane[]): AgentInfo[] {
  const agents: AgentInfo[] = []
  for (const pane of panes) {
    if (!pane.agent) continue
    agents.push({
      kind: pane.agent,
      name: pane.name ?? "",
      state: agentState(pane.agent_status),
    })
  }
  return agents
}

export interface HerdrRead {
  workspaces: WorkspaceState[]
  activeWorkspaceId: string | null
  errors: string[]
}

export async function readHerdr(): Promise<HerdrRead> {
  const errors: string[] = []
  const activeWorkspaceId =
    process.env.HERDR_ACTIVE_WORKSPACE_ID ?? process.env.HERDR_WORKSPACE_ID ?? null

  const list = asResult(await call(["workspace", "list"]))
  const rawWorkspaces = (list["workspaces"] ?? []) as RawWorkspace[]

  const workspaces = await Promise.all(
    rawWorkspaces.map(async (workspace) => {
      let tabs: RawTab[] = []
      let panes: RawPane[] = []
      const [tabOutcome, paneOutcome] = await Promise.allSettled([
        call(["tab", "list", "--workspace", workspace.workspace_id]),
        call(["pane", "list", "--workspace", workspace.workspace_id]),
      ])
      if (tabOutcome.status === "fulfilled") {
        tabs = (asResult(tabOutcome.value)["tabs"] ?? []) as RawTab[]
      } else {
        errors.push(tabOutcome.reason instanceof Error ? tabOutcome.reason.message : String(tabOutcome.reason))
      }
      if (paneOutcome.status === "fulfilled") {
        panes = (asResult(paneOutcome.value)["panes"] ?? []) as RawPane[]
      } else {
        errors.push(paneOutcome.reason instanceof Error ? paneOutcome.reason.message : String(paneOutcome.reason))
      }

      const panesByTab = new Map<string, RawPane[]>()
      for (const pane of panes) {
        const list = panesByTab.get(pane.tab_id) ?? []
        list.push(pane)
        panesByTab.set(pane.tab_id, list)
      }

      const tabStates: TabState[] = tabs.map((tab) => {
        const tabPanes = panesByTab.get(tab.tab_id) ?? []
        const state: TabState = {
          id: tab.tab_id,
          label: tab.label,
          number: tab.number,
          workspaceId: workspace.workspace_id,
          cwd: pickCwd(tabPanes),
          repo: null,
          agents: agentsOf(tabPanes),
        }
        return state
      })

      const state: WorkspaceState = {
        id: workspace.workspace_id,
        label: workspace.label,
        number: workspace.number,
        focused: workspace.focused,
        agentStatus: agentState(workspace.agent_status),
        tabs: tabStates,
      }
      return state
    }),
  )

  return { workspaces, activeWorkspaceId, errors }
}
