/**
 * A tela: tabs do Herdr agrupadas por workspace, cada uma com o estado do git
 * do seu diretório. Roda dentro de um popup do Herdr.
 */
import {
  type AppOptions,
  type Frame,
  Input,
  type Key,
  matchesShortcut,
  type Rect,
  type StyleInput,
  Table,
  type TableColumn,
  type TableRow,
  text,
} from "tui"

import {
  abLabel,
  activeWorkspaceName,
  agentGlyph,
  agentLabel,
  type AuditHost,
  type AuditSnapshot,
  branchLabel,
  clock,
  dirtyCount,
  relTime,
  repoName,
  type Snapshot,
  scopeTabs,
  sortWorkspaces,
  summarize,
  type TabState,
  type WorkspaceState,
} from "./model.ts"

export interface CockpitOptions {
  load: () => Snapshot | Promise<Snapshot>
  /** Retrato anterior, para a primeira pintura não esperar a coleta. */
  initial?: Snapshot | null
  refreshMs?: number
  now?: () => number
  onQuit?: () => void
  /** Auditoria de MCP: carregada só quando a tela `mcp` é aberta. */
  loadAudit?: () => AuditSnapshot | Promise<AuditSnapshot>
  initialAudit?: AuditSnapshot | null
  auditRefreshMs?: number
}

type Mode = "list" | "filter" | "detail"
type Scope = "workspace" | "all"
type View = "tabs" | "audit"

const GLYPH_WIDTH = 2
const WORKSPACE_WIDTH = 14
const REPO_WIDTH = 20
const BRANCH_WIDTH = 20
const DIRTY_WIDTH = 5
const AB_WIDTH = 7
const LAST_WIDTH = 7

function pad(value: string, size: number): string {
  return value.length >= size ? value : value + " ".repeat(size - value.length)
}

function clip(value: string, size: number): string {
  return value.length <= size ? value : `${value.slice(0, Math.max(0, size - 1))}…`
}

function isThenable<T>(value: unknown): value is Promise<T> {
  return typeof (value as { then?: unknown } | null)?.then === "function"
}

export function createCockpit(options: CockpitOptions): AppOptions {
  const refreshMs = options.refreshMs ?? 15_000
  const now = options.now ?? (() => Date.now())
  const onQuit = options.onQuit ?? (() => process.exit(0))

  let snapshot: Snapshot | null = options.initial ?? null
  let loadError = ""
  let loading = false
  let loadedAt = snapshot?.generatedAt ?? 0
  let fromCache = snapshot !== null
  let loadStarted = false
  let loadGeneration = 0

  let mode: Mode = "list"
  let scope: Scope = "workspace"
  let view: View = "tabs"
  let query = ""
  let cursor: string | null = null
  let detailId: string | null = null

  let audit: AuditSnapshot | null = options.initialAudit ?? null
  let auditError = ""
  let auditLoading = false
  let auditLoadedAt = audit?.generatedAt ?? 0
  let auditRetryAt = 0
  let auditCursor: string | null = null
  let auditGeneration = 0

  let navigate: ((key: Key) => boolean) | null = null
  let auditNavigate: ((key: Key) => boolean) | null = null

  function apply(next: Snapshot, frame: Frame): void {
    snapshot = next
    loadError = ""
    loadedAt = now()
    loading = false
    fromCache = false
    if (snapshot.activeWorkspaceId === null) scope = "all"
    frame.redraw()
  }

  function fail(error: unknown, frame: Frame): void {
    loadError = error instanceof Error ? error.message : String(error)
    loadedAt = now()
    loading = false
    frame.redraw()
  }

  function ensureLoad(frame: Frame): void {
    if (loading) return
    if (loadStarted && snapshot !== null && now() - loadedAt < refreshMs) return
    loadStarted = true
    loading = true
    const generation = ++loadGeneration
    let result: Snapshot | Promise<Snapshot>
    try {
      result = options.load()
    } catch (error) {
      fail(error, frame)
      return
    }
    if (isThenable(result)) {
      result.then(
        (next) => {
          if (generation === loadGeneration) apply(next, frame)
        },
        (error) => {
          if (generation === loadGeneration) fail(error, frame)
        },
      )
      return
    }
    apply(result, frame)
  }

  function refresh(frame: Frame): void {
    loadedAt = 0
    loading = false
    ensureLoad(frame)
  }

  function applyAudit(next: AuditSnapshot, frame: Frame): void {
    audit = next
    auditError = ""
    auditRetryAt = 0
    auditLoading = false
    auditLoadedAt = now()
    if (auditCursor !== null && !next.hosts.some((host) => host.name === auditCursor)) auditCursor = null
    frame.redraw()
  }

  function failAudit(reason: unknown, frame: Frame): void {
    auditError = reason instanceof Error ? reason.message : String(reason)
    auditRetryAt = now() + (options.auditRefreshMs ?? 120_000)
    auditLoading = false
    auditLoadedAt = now()
    frame.redraw()
  }

  function ensureAudit(frame: Frame): void {
    if (auditLoading) return
    if (auditError !== "" && now() < auditRetryAt) return
    if (audit !== null && now() - auditLoadedAt < (options.auditRefreshMs ?? 120_000) && auditError === "") return
    auditLoading = true
    const generation = ++auditGeneration
    if (options.loadAudit === undefined) {
      auditLoading = false
      auditError = "sem loader de auditoria"
      auditRetryAt = now() + (options.auditRefreshMs ?? 120_000)
      return
    }
    let result: AuditSnapshot | Promise<AuditSnapshot>
    try {
      result = options.loadAudit()
    } catch (error) {
      failAudit(error, frame)
      return
    }
    if (isThenable(result)) {
      result.then(
        (next) => {
          if (generation === auditGeneration) applyAudit(next, frame)
        },
        (error) => {
          if (generation === auditGeneration) failAudit(error, frame)
        },
      )
      return
    }
    applyAudit(result, frame)
  }

  function refreshAudit(frame: Frame): void {
    auditLoadedAt = 0
    auditLoading = false
    auditError = ""
    auditRetryAt = 0
    ensureAudit(frame)
  }

  function rows(): Array<{ workspace: WorkspaceState; tab: TabState }> {
    if (snapshot === null) return []
    return scopeTabs(snapshot, scope, query)
  }

  function openDetail(id: string | null): void {
    if (id === null) return
    detailId = id
    mode = "detail"
  }

  function findTab(id: string | null): { workspace: WorkspaceState; tab: TabState } | null {
    if (snapshot === null || id === null) return null
    for (const workspace of snapshot.workspaces) {
      const tab = workspace.tabs.find((candidate) => candidate.id === id)
      if (tab) return { workspace, tab }
    }
    return null
  }

  function drawSegments(
    frame: Frame,
    segments: Array<{ text: string; style: StyleInput }>,
    left: number,
    right: number,
  ): void {
    let cursor = right
    for (let index = segments.length - 1; index >= 0; index--) {
      const segment = segments[index]
      if (!segment) continue
      const at = cursor - segment.text.length
      if (at <= left + 1) break
      text(frame, at, 0, segment.text, segment.style, frame.rect)
      cursor = at - 3
    }
  }

  function drawHeader(frame: Frame): void {
    const right = frame.rect.columns - 2
    let x = text(frame, 1, 0, "cockpit", frame.theme.heading, frame.rect)
    x = text(frame, x, 0, " · herdr", frame.theme.muted, frame.rect)

    if (view === "audit") {
      x = text(frame, x + 2, 0, "mcp", frame.theme.muted, frame.rect)
      if (frame.rect.columns >= 100) {
        x = text(frame, x + 1, 0, "(ctrl+m: tabs)", frame.theme.muted, frame.rect)
      }
      const hosts = audit?.hosts ?? []
      const high = hosts.reduce((sum, host) => sum + host.high, 0)
      const servers = hosts.reduce((sum, host) => sum + host.servers, 0)
      const outside = hosts.filter((host) => host.policy !== null && !host.policy.compliant).length
      const segments: Array<{ text: string; style: StyleInput }> = [
        {
          text: auditLoading ? "lendo…" : audit === null ? "sem cache" : `${hosts.length} hosts`,
          style: frame.theme.muted,
        },
        {
          text: `${outside} fora · ${high} high · ${servers} servers`,
          style: outside > 0 || high > 0 ? frame.theme.destructive : frame.theme.muted,
        },
      ]
      drawSegments(frame, segments, x, right)
      return
    }

    if (snapshot === null) {
      if (loading) text(frame, x + 2, 0, "lendo herdr e git…", frame.theme.muted, frame.rect)
      return
    }

    const name = scope === "all" ? "todas" : activeWorkspaceName(snapshot)
    x = text(frame, x + 2, 0, `workspace: ${name}`, frame.theme.muted, frame.rect)
    if (frame.rect.columns >= 100) {
      x = text(frame, x + 1, 0, scope === "all" ? "(ctrl+a: atual)" : "(ctrl+a: todas)", frame.theme.muted, frame.rect)
    }

    const counts = summarize(snapshot, scope)
    const segments: Array<{ text: string; style: StyleInput }> = [
      {
        text: loading ? "lendo…" : `${fromCache ? "cache " : ""}${relTime(snapshot.generatedAt, now())}`,
        style: frame.theme.muted,
      },
      {
        text: `${counts.tabs} tabs · ${counts.dirty} sujos · ${counts.behind} atrás`,
        style: counts.dirty > 0 ? frame.theme.destructive : frame.theme.muted,
      },
    ]
    drawSegments(frame, segments, x, right)
  }

  function drawFilter(frame: Frame): void {
    const rect: Rect = { x: 1, y: 1, columns: frame.rect.columns - 2, rows: 1 }
    Input.Root(
      frame,
      {
        id: "filtro",
        label: "Filtro",
        value: query,
        placeholder: "filtrar por workspace, tab, repo, branch, agente…",
        onValueChange: (value) => {
          query = value
        },
        onSubmit: () => {
          mode = "list"
        },
      },
      (root) => Input.Field(root, rect),
    )
    const field = frame.focusables.find((focusable) => focusable.id.startsWith("filtro/"))
    if (field) frame.focused = field.id
  }

  function drawList(frame: Frame, list: Array<{ workspace: WorkspaceState; tab: TabState }>, rect: Rect): void {
    if (list.length === 0) {
      text(frame, 2, 2, "Nenhuma tab casa com o filtro.", frame.theme.muted)
      return
    }

    if (cursor === null || !list.some((entry) => entry.tab.id === cursor)) {
      cursor = list[0]?.tab.id ?? null
    }

    const narrow = frame.rect.columns < 110
    const columns: TableColumn[] = [{ label: "", width: GLYPH_WIDTH }]
    if (scope === "all") columns.push({ label: "workspace", width: WORKSPACE_WIDTH })
    columns.push({ label: "tab" })
    columns.push({ label: "repo", width: REPO_WIDTH })
    columns.push({ label: "branch", width: narrow ? 14 : BRANCH_WIDTH })
    columns.push({ label: "sujo", width: DIRTY_WIDTH, align: "right" })
    columns.push({ label: "↑↓", width: AB_WIDTH, align: "right" })
    columns.push({ label: "último", width: LAST_WIDTH, align: "right" })

    const tableRows: TableRow[] = list.map(({ workspace, tab }) => {
      const repo = tab.repo
      const cells: string[] = [agentGlyph(tab.agents[0]?.state ?? "unknown")]
      if (scope === "all") cells.push(clip(workspace.label, WORKSPACE_WIDTH - 1))
      cells.push(clip(tab.label, Math.max(10, frame.rect.columns - 70)))
      cells.push(clip(repo === null ? "—" : repoName(repo.root), REPO_WIDTH - 1))
      cells.push(clip(branchLabel(repo), narrow ? 13 : BRANCH_WIDTH - 1))
      const dirty = repo === null ? 0 : dirtyCount(repo)
      cells.push(dirty === 0 ? "—" : String(dirty))
      cells.push(abLabel(repo))
      cells.push(repo === null ? "—" : relTime(repo.lastCommitAt, now()))
      return { value: tab.id, cells }
    })

    Table.Root(
      frame,
      {
        id: "tabs",
        label: "Tabs",
        columns,
        rows: tableRows,
        value: "",
        highlighted: cursor ?? undefined,
        loop: false,
        onHighlight: (value) => {
          cursor = value
        },
        onValueChange: (value) => {
          frame.redraw()
          openDetail(value)
        },
      },
      (root) => {
        navigate = root.api.navigate
        Table.Content(root, rect)
      },
    )
  }

  function drawDetail(frame: Frame, workspace: WorkspaceState, tab: TabState, rect: Rect): void {
    const widths = 12
    let y = rect.y
    const field = (name: string, value: string): void => {
      text(frame, rect.x, y, pad(name, widths), frame.theme.muted, rect)
      text(frame, rect.x + widths, y, value, undefined, rect)
      y++
    }

    text(frame, rect.x, y, tab.label, frame.theme.heading, rect)
    y++
    text(frame, rect.x, y, "─".repeat(Math.max(0, rect.columns)), frame.theme.muted, rect)
    y += 2

    field("workspace", `${workspace.label} · tab ${tab.number}`)
    field("cwd", tab.cwd === "" ? "—" : tab.cwd)

    const repo = tab.repo
    if (repo === null) {
      y++
      text(frame, rect.x, y, "Diretório sem repositório git legível.", frame.theme.destructive, rect)
    } else {
      field("repo", repo.root)
      field("branch", `${branchLabel(repo)}${repo.worktree ? " · worktree" : ""}`)
      field("sincronia", `${abLabel(repo)}${repo.ahead === 0 && repo.behind === 0 ? "" : ` (ahead ${repo.ahead}, behind ${repo.behind})`}`)
      field(
        "mudanças",
        `${repo.staged} staged · ${repo.modified} modified · ${repo.untracked} untracked · ${repo.conflicts} conflitos`,
      )
      field("checkout", repo.worktree ? `ligado (comum em ${repo.commonDir})` : "principal")
      field(
        "último",
        repo.lastCommitAt === null
          ? "—"
          : `${relTime(repo.lastCommitAt, now())} · ${clock(repo.lastCommitAt, now())} · ${repo.lastSubject}`,
      )
    }

    y++
    text(frame, rect.x, y, "agentes", frame.theme.muted, rect)
    y++
    if (tab.agents.length === 0) {
      text(frame, rect.x, y, "nenhum", frame.theme.muted, rect)
      y++
    } else {
      for (const agent of tab.agents) {
        const name = agent.name === "" ? agent.kind : `${agent.kind} · ${agent.name}`
        text(frame, rect.x, y, `${agentGlyph(agent.state)} ${name}`, undefined, rect)
        text(frame, rect.x + 40, y, agentLabel(agent.state), frame.theme.muted, rect)
        y++
      }
    }

    if (snapshot !== null && snapshot.errors.length > 0) {
      y++
      text(frame, rect.x, y, "avisos", frame.theme.muted, rect)
      y++
      for (const error of snapshot.errors.slice(0, 3)) {
        text(frame, rect.x, y, clip(error, rect.columns), frame.theme.destructive, rect)
        y++
      }
    }
  }

  function auditHosts(): AuditHost[] {
    return audit?.hosts ?? []
  }

  function findAuditHost(name: string | null): AuditHost | null {
    if (name === null) return null
    return auditHosts().find((host) => host.name === name) ?? null
  }

  function drawAuditList(frame: Frame, rect: Rect): void {
    if (audit === null) {
      text(frame, rect.x, rect.y + 1, auditLoading ? "lendo hosts por ssh…" : "sem dados de auditoria.", frame.theme.muted, rect)
      return
    }
    const hosts = auditHosts()
    if (hosts.length === 0) {
      if (audit.errors.length > 0) {
        text(frame, rect.x, rect.y + 1, "a auditoria falhou:", frame.theme.destructive, rect)
        let y = rect.y + 2
        for (const error of audit.errors.slice(0, 5)) {
          if (y >= rect.y + rect.rows) break
          text(frame, rect.x, y, clip(error, rect.columns), frame.theme.destructive, rect)
          y++
        }
        return
      }
      text(frame, rect.x, rect.y + 1, "nenhum host no hosts.toml.", frame.theme.muted, rect)
      return
    }
    if (auditCursor === null || !hosts.some((host) => host.name === auditCursor)) {
      auditCursor = hosts[0]?.name ?? null
    }

    const narrow = frame.rect.columns < 100
    const columns: TableColumn[] = [
      { label: "host", width: 18 },
      { label: "servers", width: 8, align: "right" },
      { label: "high", width: 5, align: "right" },
      { label: "med", width: 5, align: "right" },
      { label: "low", width: 5, align: "right" },
      { label: "pol", width: 4 },
      { label: narrow ? "nota" : "nota / erro" },
    ]
    const rows: TableRow[] = hosts.map((host) => ({
      value: host.name,
      cells: [
        clip(host.name, 17),
        String(host.servers),
        host.high > 0 ? `!${host.high}` : "—",
        host.medium > 0 ? String(host.medium) : "—",
        host.low > 0 ? String(host.low) : "—",
        host.policy === null ? "—" : host.policy.compliant ? "ok" : `!${host.policy.high}`,
        host.error !== "" ? host.error : host.note,
      ],
    }))

    Table.Root(
      frame,
      {
        id: "audit-hosts",
        label: "Hosts",
        columns,
        rows,
        value: "",
        highlighted: auditCursor ?? undefined,
        loop: false,
        onHighlight: (value) => {
          auditCursor = value
        },
        onValueChange: () => {
          mode = "detail"
          frame.redraw()
        },
      },
      (root) => {
        auditNavigate = root.api.navigate
        Table.Content(root, rect)
      },
    )
  }

  function drawAuditDetail(frame: Frame, host: AuditHost, rect: Rect): void {
    let y = rect.y
    text(frame, rect.x, y, host.name, frame.theme.heading, rect)
    y++
    text(frame, rect.x, y, `${host.servers} servers · ${host.high} high · ${host.medium} medium · ${host.low} low`, frame.theme.muted, rect)
    y += 2
    if (host.tags.length > 0) {
      text(frame, rect.x, y, `tags: ${host.tags.join(", ")}`, frame.theme.muted, rect)
      y++
    }
    if (host.error !== "") {
      text(frame, rect.x, y, host.error, frame.theme.destructive, rect)
      y++
    }
    if (host.policy !== null) {
      const style = host.policy.compliant ? frame.theme.muted : frame.theme.destructive
      text(frame, rect.x, y, host.policy.compliant ? "política: conforme" : `política: não conforme (${host.policy.high} high)`, style, rect)
      y++
      if (!host.policy.compliant) {
        for (const item of host.policy.findings.slice(0, 4)) {
          if (y >= rect.y + rect.rows) break
          text(frame, rect.x + 2, y, `${item.code} ${item.harness}/${item.server}`, style, rect)
          y++
        }
      }
    }
    y++
    if (host.findings.length === 0) {
      text(frame, rect.x, y, "nenhum achado.", frame.theme.muted, rect)
      return
    }
    const limit = rect.y + rect.rows
    for (const item of host.findings) {
      if (y >= limit) break
      const glyph = item.severity === "high" ? "!!" : item.severity === "medium" ? "! " : "· "
      const style = item.severity === "high" ? frame.theme.destructive : item.severity === "medium" ? frame.theme.heading : frame.theme.muted
      text(frame, rect.x, y, `${glyph} ${item.code}`, style, rect)
      text(frame, rect.x + 18, y, clip(`${item.server} · ${item.detail}`, Math.max(0, rect.columns - 18)), undefined, rect)
      y++
    }
  }

  function drawFooter(frame: Frame): void {
    const y = frame.rect.rows - 1
    const hint = (key: string, what: string, x: number): number => {
      const next = text(frame, x, y, key, frame.theme.muted)
      return text(frame, next, y, ` ${what}  `, frame.theme.muted)
    }
    let x = 1
    if (view === "audit") {
      if (mode === "detail") {
        x = hint("esc", "voltar", x)
        x = hint("ctrl+r", "recarregar", x)
        x = hint("ctrl+c", "sair", x)
      } else {
        x = hint("↑↓", "escolher", x)
        x = hint("enter", "detalhes", x)
        x = hint("ctrl+m", "tabs", x)
        x = hint("ctrl+r", "recarregar", x)
        x = hint("ctrl+c", "sair", x)
      }
    } else if (mode === "detail") {
      x = hint("esc", "voltar", x)
      x = hint("ctrl+r", "recarregar", x)
      x = hint("ctrl+c", "sair", x)
    } else if (mode === "filter") {
      x = hint("enter", "aplicar", x)
      x = hint("esc", "limpar", x)
      x = hint("↑↓", "escolher", x)
    } else {
      x = hint("↑↓", "escolher", x)
      x = hint("enter", "detalhes", x)
      x = hint("/", "filtrar", x)
      x = hint("ctrl+a", scope === "all" ? "só esta" : "todas", x)
      x = hint("ctrl+m", "mcp", x)
      x = hint("ctrl+r", "recarregar", x)
      x = hint("ctrl+c", "sair", x)
    }

    if (view !== "tabs") return
    const workspaces = snapshot === null ? sortWorkspaces([]) : sortWorkspaces(snapshot.workspaces)
    const busy = workspaces.filter((workspace) => workspace.agentStatus === "working").length
    const label = busy > 0 ? `${busy} trabalhando` : ""
    if (label !== "") text(frame, frame.rect.columns - label.length - 1, y, label, frame.theme.primary)
  }

  return {
    fps: 1,
    view: (frame) => {
      if (view === "audit") ensureAudit(frame)
      else ensureLoad(frame)

      const list = rows()
      drawHeader(frame)

      if (view === "audit") {
        if (auditError !== "") {
          text(frame, 1, 1, `erro: ${auditError}`, frame.theme.destructive, frame.rect)
        }
        const rect: Rect = { x: 1, y: 2, columns: frame.rect.columns - 2, rows: frame.rect.rows - 3 }
        if (mode === "detail") {
          const host = findAuditHost(auditCursor)
          if (host === null) {
            mode = "list"
          } else {
            drawAuditDetail(frame, host, rect)
          }
        }
        if (mode !== "detail") drawAuditList(frame, rect)
        drawFooter(frame)
        return
      }

      if (mode === "filter") {
        drawFilter(frame)
      } else if (loadError !== "") {
        text(frame, 1, 1, `erro: ${loadError}`, frame.theme.destructive, frame.rect)
      } else if (snapshot === null) {
        text(frame, 1, 1, "Sem dados ainda. O Herdr precisa estar rodando.", frame.theme.muted)
      } else if (snapshot.errors.length > 0) {
        text(frame, 1, 1, `avisos: ${snapshot.errors.length} (enter numa tab para ver)`, frame.theme.destructive, frame.rect)
      }

      if (mode === "detail") {
        const found = findTab(detailId)
        if (found === null) {
          mode = "list"
        } else {
          drawDetail(frame, found.workspace, found.tab, {
            x: 1,
            y: 2,
            columns: frame.rect.columns - 2,
            rows: frame.rect.rows - 3,
          })
        }
      }
      if (mode !== "detail") {
        drawList(frame, list, {
          x: 1,
          y: 2,
          columns: frame.rect.columns - 2,
          rows: frame.rect.rows - 3,
        })
      }

      drawFooter(frame)
    },

    keys: (key, frame) => {
      if (matchesShortcut(key, "ctrl+c")) {
        onQuit()
        return true
      }

      if (matchesShortcut(key, "ctrl+m")) {
        view = view === "tabs" ? "audit" : "tabs"
        mode = "list"
        frame.redraw()
        return true
      }

      if (view === "audit") {
        if (mode === "detail") {
          if (matchesShortcut(key, "escape") || matchesShortcut(key, "enter")) {
            mode = "list"
            frame.redraw()
            return true
          }
          if (matchesShortcut(key, "ctrl+r")) {
            refreshAudit(frame)
            return true
          }
          return false
        }
        if (matchesShortcut(key, "enter")) {
          mode = "detail"
          frame.redraw()
          return true
        }
        if (matchesShortcut(key, "ctrl+r")) {
          refreshAudit(frame)
          return true
        }
        if (matchesShortcut(key, "up") || matchesShortcut(key, "down")) {
          return auditNavigate?.(key) ?? false
        }
        return false
      }

      if (mode === "detail") {
        if (matchesShortcut(key, "escape") || matchesShortcut(key, "enter")) {
          mode = "list"
          return true
        }
        if (matchesShortcut(key, "ctrl+r")) {
          refresh(frame)
          return true
        }
        return false
      }

      if (mode === "filter") {
        if (matchesShortcut(key, "escape") || matchesShortcut(key, "enter")) {
          mode = "list"
          return true
        }
        if (matchesShortcut(key, "up") || matchesShortcut(key, "down")) {
          return navigate?.(key) ?? false
        }
        return false
      }

      if (matchesShortcut(key, "enter")) {
        openDetail(cursor)
        return true
      }
      if (matchesShortcut(key, "/")) {
        mode = "filter"
        return true
      }
      if (matchesShortcut(key, "ctrl+a")) {
        scope = scope === "all" ? "workspace" : "all"
        cursor = null
        return true
      }
      if (matchesShortcut(key, "ctrl+r")) {
        refresh(frame)
        return true
      }
      if (matchesShortcut(key, "up") || matchesShortcut(key, "down")) {
        return navigate?.(key) ?? false
      }
      return false
    },
  }
}
