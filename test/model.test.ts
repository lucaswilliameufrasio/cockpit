import assert from "node:assert/strict"
import { test } from "node:test"

import {
  abLabel,
  branchLabel,
  dirtyCount,
  type RepoState,
  relTime,
  repoName,
  scopeTabs,
  summarize,
  type Snapshot,
  type TabState,
  type WorkspaceState,
} from "../src/model.ts"

const NOW = 1_795_000_000_000

function repo(overrides: Partial<RepoState> = {}): RepoState {
  return {
    path: "/home/u/projects/app",
    root: "/home/u/projects/app",
    branch: "main",
    detached: false,
    ahead: 0,
    behind: 0,
    staged: 0,
    modified: 0,
    untracked: 0,
    conflicts: 0,
    lastCommitAt: NOW - 3_600_000,
    lastSubject: "feat: algo",
    worktree: false,
    commonDir: "/home/u/projects/app/.git",
    ...overrides,
  }
}

function tab(overrides: Partial<TabState> = {}): TabState {
  return {
    id: "w1:t1",
    label: "api",
    number: 1,
    workspaceId: "w1",
    cwd: "/home/u/projects/app",
    repo: repo(),
    agents: [],
    ...overrides,
  }
}

function workspace(overrides: Partial<WorkspaceState> = {}): WorkspaceState {
  return {
    id: "w1",
    label: "acme",
    number: 1,
    focused: true,
    agentStatus: "idle",
    tabs: [tab()],
    ...overrides,
  }
}

function snapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    schema: 1,
    generatedAt: NOW,
    activeWorkspaceId: "w1",
    workspaces: [workspace()],
    errors: [],
    ...overrides,
  }
}

test("dirtyCount soma staged, modified, untracked e conflitos", () => {
  assert.equal(dirtyCount(repo({ staged: 1, modified: 2, untracked: 3, conflicts: 4 })), 10)
  assert.equal(dirtyCount(repo()), 0)
})

test("abLabel mostra só o que existe", () => {
  assert.equal(abLabel(null), "—")
  assert.equal(abLabel(repo()), "—")
  assert.equal(abLabel(repo({ ahead: 2 })), "↑2")
  assert.equal(abLabel(repo({ behind: 1 })), "↓1")
  assert.equal(abLabel(repo({ ahead: 2, behind: 3 })), "↑2 ↓3")
})

test("branchLabel trata detached e ausência de repo", () => {
  assert.equal(branchLabel(repo()), "main")
  assert.equal(branchLabel(repo({ detached: true })), "(detached)")
  assert.equal(branchLabel(null), "—")
})

test("repoName pega o último segmento", () => {
  assert.equal(repoName("/home/u/projects/app"), "app")
  assert.equal(repoName("/home/u/git-worktrees/app-x/"), "app-x")
})

test("scopeTabs filtra pelo workspace ativo e pela busca", () => {
  const snap = snapshot({
    workspaces: [
      workspace({ tabs: [tab({ id: "a", label: "api" }), tab({ id: "b", label: "web" })] }),
      workspace({ id: "w2", label: "fun", number: 2, tabs: [tab({ id: "c", label: "game" })] }),
    ],
  })
  assert.deepEqual(
    scopeTabs(snap, "workspace", "").map((row) => row.tab.id),
    ["a", "b"],
  )
  assert.deepEqual(
    scopeTabs(snap, "all", "").map((row) => row.tab.id),
    ["a", "b", "c"],
  )
  assert.deepEqual(
    scopeTabs(snap, "all", "game").map((row) => row.tab.id),
    ["c"],
  )
})

test("summarize conta tabs, sujas, atrasadas e com agente", () => {
  const snap = snapshot({
    workspaces: [
      workspace({
        tabs: [
          tab({ id: "a", repo: repo({ modified: 1 }), agents: [{ kind: "claude", name: "", state: "working" }] }),
          tab({ id: "b", repo: repo({ behind: 2 }) }),
          tab({ id: "c", repo: null }),
        ],
      }),
    ],
  })
  assert.deepEqual(summarize(snap, "workspace"), { tabs: 3, dirty: 1, behind: 1, agents: 1 })
})

test("relTime fala em passado e futuro", () => {
  assert.equal(relTime(null, NOW), "—")
  assert.equal(relTime(NOW - 3 * 86_400_000, NOW), "há 3d")
  assert.equal(relTime(NOW + 120_000, NOW), "em 2m")
})
