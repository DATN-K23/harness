import { rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { CheckpointPort } from "@harness/core/architecture-docs/session"

export function fileCheckpoints(directory: string, runId: string): CheckpointPort {
  return {
    async read(key) {
      const file = Bun.file(join(directory, key + ".json"))
      return await file.exists() ? await file.json() : undefined
    },
    async write(key, value) {
      const path = join(directory, key + ".json")
      const temp = path + "." + runId
      await writeFile(temp, JSON.stringify(value), { mode: 0o600 })
      await rename(temp, path)
    },
  }
}
