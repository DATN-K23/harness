import { randomUUID } from "node:crypto"
import { lstat, mkdir, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import type { BundlesFile } from "@harness/protocol"

export const resolveBundleDirectory = (runId: string, runsDir = "runs"): string => {
  // The artifact schema accepts any nonempty run ID. On disk it must be one safe path component.
  if (/[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(runId)) throw new Error("B2 runId must be a safe directory name")
  return resolve(runsDir, runId)
}

export const writeBundlesFile = async (
  directory: string,
  artifact: BundlesFile,
  signal?: AbortSignal,
): Promise<void> => {
  signal?.throwIfAborted()
  for (const path of [dirname(directory), directory]) {
    await mkdir(path, { recursive: true })
    if (!(await lstat(path)).isDirectory()) throw new Error("B2 output directory must not be a symbolic link")
  }

  // Publish in one rename so readers never see a partially written bundle.
  const temporary = join(directory, ".bundles-" + randomUUID() + ".tmp")
  try {
    await writeFile(temporary, JSON.stringify(artifact, null, 2) + "\n", { flag: "wx", mode: 0o600, signal })
    signal?.throwIfAborted()
    await rename(temporary, join(directory, "bundles.json"))
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}
