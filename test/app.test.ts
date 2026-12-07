import assert from "node:assert/strict"
import { test } from "node:test"

import { createTestApp } from "tui"

import { createCockpit } from "../src/app.ts"
import type { RepoState, Snapshot, TabState, WorkspaceState } from "../src/model.ts"

const NOW = 1_795_000_000_000

function repo(overrides: Partial<RepoState> = {}): RepoState {
  return {
    path: "/home/u/projects/acme/app",
    root: "/home/u/projects/acme",
    branch: "main",
    detached: false,
    ahead: 1,
    behind: 0,
    staged: 0,
    modified: 2,
    untracked: 1,
    conflicts: 0,
    lastCommitAt: NOW - 7_200_000,
    lastSubject: "feat: painel de PRs",
    worktree: false,
    commonDir: "/home/u/projects/acme/.git",
    ...overrides,
  }
}

function tab(overrides: Partial<TabState> = {}): TabState {
  return {
    id: "w4:t1",
    label: "backoffice",
    number: 1,
    workspaceId: "w4",
    cwd: "/home/u/projects/acme/app",
    repo: repo(),
    agents: [{ kind: "claude", name: "restore-8", state: "working" }],
    ...overrides,
  }
}

function workspace(overrides: Partial<WorkspaceState> = {}): WorkspaceState {
  return {
    id: "w4",
    label: "acme",
    number: 1,
    focused: true,
    agentStatus: "working",
    tabs: [
      tab(),
      tab({ id: "w4:t2", label: "web", number: 2, repo: repo({ branch: "release", modified: 0, untracked: 0, ahead: 0 }) }),
    ],
    ...overrides,
  }
}

function snapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    schema: 1,
    generatedAt: NOW,
    activeWorkspaceId: "w4",
    workspaces: [
      workspace(),
      workspace({
        id: "w5",
        label: "fun",
        number: 2,
        focused: false,
        tabs: [tab({ id: "w5:t1", label: "game", workspaceId: "w5", repo: repo({ root: "/home/u/projects/farm-game", branch: "dev" }) })],
      }),
    ],
    errors: [],
    ...overrides,
  }
}

function appWith(load: () => Snapshot) {
  return createTestApp({
    ...createCockpit({ load, now: () => NOW, refreshMs: 60_000, onQuit: () => {} }),
    columns: 120,
    rows: 24,
  })
}

test("mostra as tabs do workspace ativo", () => {
  const app = appWith(() => snapshot())
  app.settle()
  const screen = app.screen().join("\n")
  assert.match(screen, /cockpit · herdr/)
  assert.match(screen, /workspace: acme/)
  assert.match(screen, /backoffice/)
  assert.match(screen, /2 tabs · 1 sujos · 0 atrás/)
  assert.doesNotMatch(screen, /farm-game/)
})

test("ctrl+a alterna para todas as workspaces", () => {
  const app = appWith(() => snapshot())
  app.settle()
  app.press("ctrl+a")
  app.settle()
  const screen = app.screen().join("\n")
  assert.match(screen, /workspace: todas/)
  assert.match(screen, /farm-game/)
  assert.match(screen, /3 tabs/)
})

test("enter abre os detalhes do repositório e dos agentes", () => {
  const app = appWith(() => snapshot())
  app.settle()
  app.press("enter")
  app.settle()
  const screen = app.screen().join("\n")
  assert.match(screen, /mudanças/)
  assert.match(screen, /feat: painel de PRs/)
  assert.match(screen, /restore-8/)
  assert.match(screen, /trabalhando/)
})

test("o filtro reduz a lista", () => {
  const app = appWith(() => snapshot())
  app.settle()
  app.press("/")
  app.settle()
  app.type("web")
  app.settle()
  const screen = app.screen().join("\n")
  assert.match(screen, /web/)
  assert.doesNotMatch(screen, /backoffice/)
})

test("erro de leitura aparece em vez de tela vazia", () => {
  const app = appWith(() => {
    throw new Error("herdr workspace list: command not found")
  })
  app.settle()
  const screen = app.screen().join("\n")
  assert.match(screen, /command not found/)
})

test("avisa quando há diretório fora de repositório git", () => {
  const app = appWith(() =>
    snapshot({ errors: ["2 diretório(s) sem repositório git legível"] }),
  )
  app.settle()
  assert.match(app.screen().join("\n"), /avisos: 1/)
})

test("cache recente pinta na hora, sem coletar", () => {
  let calls = 0
  const app = createTestApp({
    ...createCockpit({
      initial: snapshot(),
      load: () => {
        calls++
        return snapshot()
      },
      now: () => NOW,
      onQuit: () => {},
    }),
    columns: 120,
    rows: 20,
  })
  app.settle()
  const screen = app.screen().join("\n")
  assert.match(screen, /backoffice/)
  assert.match(screen, /cache/)
  assert.equal(calls, 0)
})

test("cache velho dispara a coleta na primeira pintura", () => {
  let calls = 0
  const stale = snapshot({ generatedAt: NOW - 120_000 })
  const app = createTestApp({
    ...createCockpit({
      initial: stale,
      load: () => {
        calls++
        return snapshot()
      },
      now: () => NOW,
      onQuit: () => {},
    }),
    columns: 120,
    rows: 20,
  })
  app.settle()
  assert.equal(calls, 1)
  assert.doesNotMatch(app.screen().join("\n"), /cache/)
})
