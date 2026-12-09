/** Tools de leitura do cockpit: tabs do Herdr com o estado do git de cada uma. */
import { defaultCachePath, readCache, writeCache } from "./cache.ts"
import { readAudit } from "./audit.ts"
import { collect } from "./collect.ts"
import type { McpTool } from "./mcp.ts"
import { dirtyCount, type Snapshot, type TabState, type WorkspaceState } from "./model.ts"

const TTL = 30_000

function tabView(workspace: WorkspaceState, tab: TabState): Record<string, unknown> {
  return {
    workspace: { id: workspace.id, label: workspace.label, number: workspace.number },
    tab: { id: tab.id, label: tab.label, number: tab.number, cwd: tab.cwd },
    repo:
      tab.repo === null
        ? null
        : {
            root: tab.repo.root,
            branch: tab.repo.branch,
            detached: tab.repo.detached,
            ahead: tab.repo.ahead,
            behind: tab.repo.behind,
            dirty: dirtyCount(tab.repo),
            staged: tab.repo.staged,
            modified: tab.repo.modified,
            untracked: tab.repo.untracked,
            conflicts: tab.repo.conflicts,
            worktree: tab.repo.worktree,
            lastCommitAt:
              tab.repo.lastCommitAt === null ? null : new Date(tab.repo.lastCommitAt).toISOString(),
            lastSubject: tab.repo.lastSubject,
          },
    agents: tab.agents.map((agent) => ({ kind: agent.kind, name: agent.name, state: agent.state })),
  }
}

async function freshSnapshot(): Promise<Snapshot> {
  const path = defaultCachePath()
  const cached = readCache(path)
  const now = Date.now()
  if (cached !== null && now - cached.generatedAt <= TTL) return cached
  const snapshot = await collect(now)
  writeCache(path, snapshot)
  return snapshot
}

function flatten(snapshot: Snapshot): Array<{ workspace: WorkspaceState; tab: TabState }> {
  const rows: Array<{ workspace: WorkspaceState; tab: TabState }> = []
  for (const workspace of snapshot.workspaces) {
    for (const tab of workspace.tabs) rows.push({ workspace, tab })
  }
  return rows
}

export function cockpitTools(): McpTool[] {
  return [
    {
      name: "list_tabs",
      description:
        "Lista as tabs do Herdr com repositório, branch, sujeira e agentes. Coleta na hora se o cache estiver velho.",
      readOnly: true,
      inputSchema: {
        type: "object",
        properties: {
          workspace: { type: "string", description: "id (`w4`) ou nome da workspace" },
          onlyDirty: { type: "boolean", description: "só tabs com mudanças ou atrás do remoto" },
        },
        additionalProperties: false,
      },
      run: async (args) => {
        const snapshot = await freshSnapshot()
        const workspace = typeof args["workspace"] === "string" ? args["workspace"].toLowerCase() : ""
        const onlyDirty = args["onlyDirty"] === true
        const rows = flatten(snapshot).filter(({ workspace: found, tab }) => {
          if (workspace !== "" && found.id.toLowerCase() !== workspace && found.label.toLowerCase() !== workspace) {
            return false
          }
          if (!onlyDirty) return true
          if (tab.repo === null) return false
          return dirtyCount(tab.repo) > 0 || tab.repo.behind > 0
        })
        return {
          generatedAt: new Date(snapshot.generatedAt).toISOString(),
          activeWorkspaceId: snapshot.activeWorkspaceId,
          count: rows.length,
          tabs: rows.map(({ workspace: found, tab }) => tabView(found, tab)),
          partial: snapshot.errors.length > 0,
          errors: snapshot.errors,
        }
      },
    },
    {
      name: "get_tab",
      description: "Devolve uma tab do Herdr pelo id, com o repositório e os agentes.",
      readOnly: true,
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "id da tab, como `w4:t1`" } },
        required: ["id"],
        additionalProperties: false,
      },
      run: async (args) => {
        const id = typeof args["id"] === "string" ? args["id"] : ""
        const snapshot = await freshSnapshot()
        const found = flatten(snapshot).find((entry) => entry.tab.id === id)
        if (found === undefined) throw new Error(`tab "${id}" não encontrada`)
        return {
          ...tabView(found.workspace, found.tab),
          partial: snapshot.errors.length > 0,
          errors: snapshot.errors,
        }
      },
    },
    {
      name: "mcp_audit",
      description:
        "Inventário e achados dos MCP servers por máquina, lidos pelo mcp-audit. Read-only; consulta na hora.",
      readOnly: true,
      inputSchema: {
        type: "object",
        properties: { host: { type: "string", description: "nome (parcial) do host" } },
        additionalProperties: false,
      },
      run: async (args) => {
        const snapshot = await readAudit()
        const host = typeof args["host"] === "string" ? args["host"].toLowerCase() : ""
        const hosts = snapshot.hosts.filter((entry) => host === "" || entry.name.toLowerCase().includes(host))
        return {
          generatedAt: new Date(snapshot.generatedAt).toISOString(),
          count: hosts.length,
          hosts,
          errors: snapshot.errors,
        }
      },
    },
  ]
}
