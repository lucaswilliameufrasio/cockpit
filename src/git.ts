/** Mede um repositório com um único shell: status, último commit e a forma do .git. */
import { execFile } from "node:child_process"

import type { RepoState } from "./model.ts"

const SCRIPT = `
cd -- "$1" 2>/dev/null || exit 3
root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 4
printf 'ROOT\\t%s\\n' "$root"
status=$(git status --porcelain=v2 --branch --untracked-files=normal 2>&1) || { printf '%s\\n' "$status" >&2; exit 5; }
printf '%s\\n' "$status"
printf '%s\\n' '---COCKPIT-LOG---'
git log -1 --format='%ct%x09%s' 2>/dev/null
printf '%s\\n' '---COCKPIT-DIRS---'
git rev-parse --git-dir --git-common-dir 2>/dev/null
`

export interface RepoRead {
  repo: RepoState | null
  /** Só para falhas de verdade; um diretório que não é repositório é `{ repo: null }`. */
  error: string
}

export function readRepo(cwd: string): Promise<RepoRead> {
  return new Promise((resolve) => {
    execFile(
      "sh",
      ["-c", SCRIPT, "sh", cwd],
      { timeout: 15_000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const code = (error as { code?: number }).code
          if (code === 3) {
            resolve({ repo: null, error: `diretório inacessível: ${cwd}` })
            return
          }
          if (code === 4) {
            resolve({ repo: null, error: "" })
            return
          }
          if (code === 5) {
            const detail = stderr.trim()
            resolve({ repo: null, error: `git status falhou em ${cwd}${detail === "" ? "" : `: ${detail}`}` })
            return
          }
          resolve({ repo: null, error: `git falhou em ${cwd}: ${error.message}` })
          return
        }
        resolve({ repo: parseRepo(cwd, stdout), error: "" })
      },
    )
  })
}

export function parseRepo(cwd: string, output: string): RepoState | null {
  const [statusPart = "", rest = ""] = output.split("---COCKPIT-LOG---")
  const [logPart = "", dirsPart = ""] = rest.split("---COCKPIT-DIRS---")

  const lines = statusPart.split("\n")
  const rootLine = lines.find((line) => line.startsWith("ROOT\t"))
  if (!rootLine) return null
  const root = rootLine.slice("ROOT\t".length).trim()
  if (root === "") return null

  let branch: string | null = null
  let detached = false
  let ahead = 0
  let behind = 0
  let staged = 0
  let modified = 0
  let untracked = 0
  let conflicts = 0

  for (const line of lines) {
    if (line.startsWith("# branch.head ")) {
      const head = line.slice("# branch.head ".length).trim()
      if (head === "(detached)") detached = true
      else branch = head
      continue
    }
    if (line.startsWith("# branch.ab ")) {
      const match = /\+(\d+)\s+-(\d+)/.exec(line)
      if (match) {
        ahead = Number(match[1])
        behind = Number(match[2])
      }
      continue
    }
    if (line.startsWith("1 ") || line.startsWith("2 ")) {
      const xy = line.split(" ")[1] ?? ".."
      if (xy[0] !== undefined && xy[0] !== ".") staged++
      if (xy[1] !== undefined && xy[1] !== ".") modified++
      continue
    }
    if (line.startsWith("u ")) {
      conflicts++
      continue
    }
    if (line.startsWith("? ")) {
      untracked++
    }
  }

  let lastCommitAt: number | null = null
  let lastSubject = ""
  const logLine = logPart.trim()
  if (logLine !== "") {
    const tab = logLine.indexOf("\t")
    const seconds = Number(tab >= 0 ? logLine.slice(0, tab) : logLine)
    if (Number.isFinite(seconds) && seconds > 0) lastCommitAt = seconds * 1000
    lastSubject = tab >= 0 ? logLine.slice(tab + 1) : ""
  }

  const dirs = dirsPart
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
  const gitDir = dirs[0] ?? ""
  const commonDir = dirs[1] ?? gitDir

  return {
    path: cwd,
    root,
    branch,
    detached,
    ahead,
    behind,
    staged,
    modified,
    untracked,
    conflicts,
    lastCommitAt,
    lastSubject,
    worktree: gitDir !== "" && commonDir !== "" && gitDir !== commonDir,
    commonDir,
  }
}
