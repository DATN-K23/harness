import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

/** Reviewed build facts per contest. A contest without an entry ships its libraries. */
export interface CardRepoConfig {
  /** Scope folders, where a monorepo also ships unrelated packages. */
  roots?: string[]
  /** By project id (`.` for the project at the snapshot root). `lock` is the folder with package.json and bun.lock. */
  projects?: Record<string, { lock?: string; remappings?: string[] }>
}

const configDir = new URL("../../../../../config", import.meta.url).pathname

export const loadCardConfig = (dir = configDir): Record<string, CardRepoConfig> => {
  const path = join(dir, "audit-card-deps.json")
  if (!existsSync(path)) return {}
  const { contests } = JSON.parse(readFileSync(path, "utf8")) as { contests: Record<string, CardRepoConfig> }
  for (const { projects } of Object.values(contests)) for (const project of Object.values(projects ?? {}))
    if (project.lock !== undefined) project.lock = join(dir, "audit-card-deps", project.lock)
  return contests
}
