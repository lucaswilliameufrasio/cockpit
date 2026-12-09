import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { readRepo } from "../src/git.ts"

function repoDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-git-"))
  execFileSync("git", ["init", "-q"], { cwd: dir })
  writeFileSync(join(dir, "a.txt"), "hi\n")
  execFileSync("git", ["add", "a.txt"], { cwd: dir })
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"], { cwd: dir })
  return dir
}

test("lê um repositório limpo", async () => {
  const outcome = await readRepo(repoDir())
  assert.equal(outcome.error, "")
  assert.equal(outcome.repo?.modified, 0)
  assert.notEqual(outcome.repo?.branch, null)
})

test("git status que falha vira erro, não repositório limpo", async () => {
  const dir = repoDir()
  writeFileSync(join(dir, ".git", "index"), "garbage")

  const outcome = await readRepo(dir)

  assert.equal(outcome.repo, null)
  assert.match(outcome.error, /git status falhou/)
})

test("diretório sem repositório não é erro", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-git-"))
  const outcome = await readRepo(dir)
  assert.equal(outcome.repo, null)
  assert.equal(outcome.error, "")
})

test("arquivo com o nome do separador antigo não quebra o status", async () => {
  const dir = repoDir()
  writeFileSync(join(dir, "---COCKPIT-LOG---"), "x\n")

  const outcome = await readRepo(dir)

  assert.equal(outcome.repo?.untracked, 1)
  assert.equal(outcome.repo?.lastSubject, "init")
})

test("assunto de commit com o separador antigo não quebra o log", async () => {
  const dir = repoDir()
  writeFileSync(join(dir, "b.txt"), "b\n")
  execFileSync("git", ["add", "b.txt"], { cwd: dir })
  execFileSync(
    "git",
    ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "---COCKPIT-DIRS---"],
    { cwd: dir },
  )

  const outcome = await readRepo(dir)

  assert.equal(outcome.repo?.lastSubject, "---COCKPIT-DIRS---")
  assert.equal(outcome.repo?.worktree, false)
})
