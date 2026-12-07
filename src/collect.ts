import { readRepo } from "./git.ts"
import { readHerdr } from "./herdr.ts"
import type { RepoState, Snapshot } from "./model.ts"

async function mapLimit<T>(items: readonly T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let index = 0
  const workers: Promise<void>[] = []
  const count = Math.min(limit, items.length)
  for (let worker = 0; worker < count; worker++) {
    workers.push(
      (async () => {
        while (true) {
          const at = index++
          if (at >= items.length) return
          await run(items[at] as T)
        }
      })(),
    )
  }
  await Promise.all(workers)
}

/** Lê o Herdr e mede o git de cada diretório distinto usado por uma tab. */
export async function collect(now: number = Date.now()): Promise<Snapshot> {
  const herdr = await readHerdr()
  const errors = [...herdr.errors]

  const cwds = new Set<string>()
  for (const workspace of herdr.workspaces) {
    for (const tab of workspace.tabs) {
      if (tab.cwd !== "") cwds.add(tab.cwd)
    }
  }

  const repos = new Map<string, RepoState | null>()
  await mapLimit([...cwds], 16, async (cwd) => {
    const outcome = await readRepo(cwd)
    if (outcome.error !== "") errors.push(outcome.error)
    repos.set(cwd, outcome.repo)
  })

  for (const workspace of herdr.workspaces) {
    for (const tab of workspace.tabs) {
      tab.repo = repos.get(tab.cwd) ?? null
    }
  }

  return {
    schema: 1,
    generatedAt: now,
    activeWorkspaceId: herdr.activeWorkspaceId,
    workspaces: herdr.workspaces,
    errors,
  }
}
