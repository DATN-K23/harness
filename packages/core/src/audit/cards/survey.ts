/**
 * Builds cards for every contest of a dataset. No model call; only `src/` is read, never `finding/`.
 * Prints one JSON line per contest and a summary. Exit code 1 when any contest failed or was not reached.
 *
 *   bun run --cwd packages/core cards:survey -- <contest-dataset> <snapshot-store> [--only <slug-part>] [--out <dir>]
 */
import { parseArgs } from "node:util"
import { loadCardConfig } from "./repo-config"
import { runCardSurvey } from "./survey-run"
import { cardToolchainDir } from "./toolchain"

const { values, positionals: [dataset, store] } = parseArgs({ allowPositionals: true, options: { only: { type: "string" }, out: { type: "string" } } })
if (!dataset || !store) throw new Error("usage: cards:survey -- <contest-dataset> <snapshot-store> [--only <slug-part>] [--out <dir>]")
const stop = new AbortController()
process.once("SIGINT", () => stop.abort())
const summary = await runCardSurvey({
  dataset, store, ...values, toolchainDir: cardToolchainDir(), config: loadCardConfig(), signal: stop.signal,
  onResult: (result) => console.log(JSON.stringify(result)),
})
const { total, succeeded, failed, pending, incompleteScope } = summary
console.log(JSON.stringify({ summary: { total, succeeded: succeeded.length, failed: failed.length, pending: pending.length, incompleteScope: incompleteScope.length } }))
if (failed.length > 0 || pending.length > 0) process.exitCode = 1
