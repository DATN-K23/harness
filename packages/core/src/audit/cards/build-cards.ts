/**
 * Writes cards.json for one snapshot. No model call.
 *
 *   bun run --cwd packages/core cards:build -- --store <snapshot-dir> --snapshot <id> --repo <contest> --run-id <id> --out <file>
 *     [--scope <file> [--scope-digest sha256:<hex>]] [--no-text-fallback]
 *
 * --scope replaces the snapshot's scope.txt. The file must list .sol paths only and may not come from an answer folder (R2).
 */
import * as fs from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { parseArgs } from "node:util"
import { buildCards } from "./card-builder"
import { loadCardConfig } from "./repo-config"
import { cardToolchainDir } from "./toolchain"

const { values } = parseArgs({ options: {
  store: { type: "string" }, snapshot: { type: "string" }, repo: { type: "string" }, "run-id": { type: "string" },
  out: { type: "string" }, scope: { type: "string" }, "scope-digest": { type: "string" }, "no-text-fallback": { type: "boolean" },
} })
const need = (key: "store" | "snapshot" | "repo" | "run-id" | "out") => {
  const value = values[key]
  if (!value) throw new Error(`cards:build needs --${key}`)
  return value
}
if (values["scope-digest"] && !values.scope) throw new Error("--scope-digest needs --scope")
const out = resolve(need("out"))
const { artifact, coverage, projects } = await buildCards({
  storageDir: resolve(need("store")), snapshotId: need("snapshot"), repo: need("repo"), runId: need("run-id"),
  toolchainDir: cardToolchainDir(), config: loadCardConfig()[need("repo")], textFallback: !values["no-text-fallback"],
  scopeFile: values.scope, scopeFileDigest: values["scope-digest"],
})
await fs.mkdir(dirname(out), { recursive: true })
await fs.writeFile(out, JSON.stringify(artifact, null, 2) + "\n")
console.log(JSON.stringify({ out, method: artifact.method, cards: artifact.cards.length, coverage, projects, warnings: artifact.warnings }, null, 2))
