import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { checkGraphs, digestOf } from "@harness/core"
import { createGraphHandoff } from "@harness/core/architecture-docs/graphs"
import type { View } from "@harness/core/architecture-docs/views"

import { describeConfigMismatch, verifyArtifactManifestCards, type CachePolicy } from "./cache"
import { atomicWriteDirectory, directoryExists, readJsonFile, readTextFile, sanitizeCliErrorMessage } from "./io"
import { readCards } from "./views"

export interface ArchitectureExportDeps {
  silent?: boolean
}

export async function runArchitectureExport(
  rawArgs: string[] = process.argv.slice(2),
  deps: ArchitectureExportDeps = {},
) {
  const args = rawArgs[0] === "--" ? rawArgs.slice(1) : rawArgs
  const { values } = parseArgs({
    args,
    options: {
      cards: { type: "string" },
      input: { type: "string" },
      out: { type: "string" },
      "no-cache": { type: "boolean" },
    },
  })
  if (!values.cards || !values.input || !values.out) throw new Error("Expected --cards FILE --input DIR --out DIR")
  const inputDir = resolve(values.input)
  const out = resolve(values.out)
  if (out === inputDir) {
    throw new Error("Output directory must differ from --input. Choose a new directory.")
  }

  const rawCards = await readJsonFile(resolve(values.cards), "cards.json")
  const cards = readCards(rawCards)
  const manifestRaw = await readJsonFile(join(inputDir, "config.json"), "config.json")
  if (!manifestRaw || typeof manifestRaw !== "object") throw new Error("Invalid JSON in config.json")
  const manifest = manifestRaw as { config?: { settings?: unknown }, digest?: string }
  if (!manifest.config || typeof manifest.config !== "object" || !manifest.config.settings ||
      typeof manifest.config.settings !== "object" || Array.isArray(manifest.config.settings)) {
    throw new Error("Missing graph build settings in input/config.json")
  }
  const resultRaw = await readJsonFile(join(inputDir, "architecture.json"), "architecture.json")
  if (!resultRaw || typeof resultRaw !== "object" || !Array.isArray((resultRaw as { views?: unknown }).views)) {
    throw new Error("Invalid JSON in architecture.json")
  }
  const markdown = await readTextFile(join(inputDir, "architecture.md"), "architecture.md")
  if (!verifyArtifactManifestCards(manifest.config, cards) ||
      manifest.digest !== digestOf({ result: resultRaw, markdown })) {
    throw new Error("Architecture or cards digest mismatch")
  }

  const result = resultRaw as {
    views: View[]
    usage?: unknown
    attempts?: unknown
    telemetry?: unknown
  }
  const handoff = createGraphHandoff(cards, result, manifest.config.settings as Record<string, unknown>)
  const cachePolicy: CachePolicy = values["no-cache"] ? "disabled" : "enabled"

  if (await directoryExists(out)) {
    if (cachePolicy === "disabled") {
      throw new Error("Output directory already exists while --no-cache is active. Choose a new directory")
    }
    const storedCardsRaw = await readJsonFile(join(out, "cards.json"), "cards.json")
    const storedCards = readCards(storedCardsRaw)
    const storedGraphs = await readJsonFile(join(out, "graphs.json"), "graphs.json")
    const storedConfigRaw = await readJsonFile(join(out, "config.json"), "config.json")
    if (!storedConfigRaw || typeof storedConfigRaw !== "object") {
      throw new Error("Invalid JSON in config.json")
    }
    const stored = storedConfigRaw as { digest?: unknown, [key: string]: unknown }
    const { digest: storedDigest, ...storedBase } = stored
    const { digest: expectedDigest, ...expectedBase } = handoff.manifest
    const reasons = describeConfigMismatch(expectedBase, storedBase)
    const contentMatches = storedDigest === expectedDigest &&
      storedDigest === digestOf({ cards: storedCards, graphs: storedGraphs, ...storedBase })
    if (!contentMatches) reasons.push("content (cards.json / graphs.json / config.json digest)")
    if (reasons.length) {
      throw new Error(
        `Output differs from cached graph handoff configuration or content (${reasons.slice(0, 8).join("; ")}). Choose a new directory.`,
      )
    }
    let coverage
    try {
      coverage = checkGraphs(storedCards, storedGraphs)
    } catch {
      throw new Error("Output differs from cached graph handoff: invalid cards.json or graphs.json. Choose a new directory.")
    }
    if (!deps.silent) console.log("Cache hit, 0 model calls")
    return { cacheHit: true, graphs: handoff.graphs.graphs.length, nodes: coverage.total.nodes, coverage }
  }

  await atomicWriteDirectory(out, ".graph-handoff-", {
    "cards.json": JSON.stringify(rawCards, null, 2) + "\n",
    "graphs.json": JSON.stringify(handoff.graphs, null, 2) + "\n",
    "config.json": JSON.stringify(handoff.manifest, null, 2) + "\n",
    "coverage.json": JSON.stringify(handoff.coverage, null, 2) + "\n",
  })
  if (!deps.silent) console.log(`Exported ${handoff.graphs.graphs.length} graphs`)
  return {
    cacheHit: false,
    graphs: handoff.graphs.graphs.length,
    nodes: handoff.coverage.total.nodes,
    coverage: handoff.coverage,
  }
}

if (import.meta.main) {
  runArchitectureExport().catch((error) => {
    const msg = sanitizeCliErrorMessage(
      error,
      /^(Expected |Invalid (JSON|cards|graphs|artifact)|Mismatched |Missing |Output |Architecture or cards)/,
      "Cannot export graph handoff artifact. Check the input files, configuration and output directory.",
    )
    console.error(msg)
    process.exitCode = 1
  })
}
