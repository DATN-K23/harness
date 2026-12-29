import { rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { CheckpointPort } from "@harness/core/architecture-docs/session"

export function fileCheckpoints(directory: string, runId: string): CheckpointPort {
  return {
    async read(key) {
      if (!/^[A-Za-z0-9_-]+$/.test(key)) throw new Error("Checkpoint mismatch")
      const file = Bun.file(join(directory, key + ".json"))
      if (!(await file.exists())) return undefined
      try {
        return await file.json()
      } catch {
        throw new Error("Checkpoint mismatch")
      }
    },
    async write(key, value) {
      if (!/^[A-Za-z0-9_-]+$/.test(key)) throw new Error("Checkpoint mismatch")
      const path = join(directory, key + ".json")
      const temp = `${path}.${runId}.${crypto.randomUUID()}`
      try {
        await writeFile(temp, JSON.stringify(value), { mode: 0o600 })
        await rename(temp, path)
      } catch (err) {
        await rm(temp, { force: true }).catch(() => {})
        throw err
      }
    },
  }
}
