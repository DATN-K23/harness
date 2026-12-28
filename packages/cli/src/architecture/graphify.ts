import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { digestOf } from "@harness/core"
import { project, withInspector } from "@harness/core/architecture-docs/graphify"
import { verifyArtifactManifestCards } from "./cache"
import { directoryExists, readJsonFile, readTextFile, sanitizeCliErrorMessage } from "./io"
import { readCards, type View } from "./views"

export { project, withInspector }

export interface GraphifyCliOptions {
  silent?: boolean
  which?: (cmd: string) => string | null
  spawn?: (
    cmd: string[],
    opts: { cwd: string, env: Record<string, string | undefined> },
  ) => { exited: Promise<number> }
}

export async function runArchitectureGraphify(
  rawArgs: string[] = process.argv.slice(2),
  options: GraphifyCliOptions = {},
) {
  const args = rawArgs[0] === "--" ? rawArgs.slice(1) : rawArgs
  const { values } = parseArgs({ args, options: { dir: { type: "string" }, cards: { type: "string" } } })
  if (!values.dir || !values.cards) throw new Error("Expected --dir DIRECTORY --cards FILE")
  const dir = resolve(values.dir)
  const cards = readCards(await readJsonFile(values.cards, "cards.json"))
  const manifestRaw = await readJsonFile(join(dir, "config.json"), "config.json")
  if (!manifestRaw || typeof manifestRaw !== "object") {
    throw new Error("Invalid JSON in config.json")
  }
  const manifest = manifestRaw as {
    format?: unknown
    config?: { settings?: { reviewVersion?: unknown }, cardsDigest?: string, contentDigest?: string }
    digest?: string
  }
  const markdown = await readTextFile(join(dir, "architecture.md"), "architecture.md")
  const architectureJsonPath = join(dir, "architecture.json")
  if (!(await Bun.file(architectureJsonPath).exists())) {
    const isLegacyV3 =
      manifest.format !== "architecture-docs-v3" &&
      (manifest.config?.settings?.reviewVersion === 3 || markdown.includes("# Verification V3"))
    if (isLegacyV3) {
      throw new Error(
        "Unsupported legacy V3 artifact without architecture.json: cannot reconstruct view names, focuses, or extracted links without fabricating data. Re-run architecture:verify-v3 into a new directory to export Graphify.",
      )
    }
    throw new Error("Expected architecture.json at missing path")
  }
  const resultRaw = await readJsonFile(architectureJsonPath, "architecture.json")
  if (!resultRaw || typeof resultRaw !== "object" || !Array.isArray((resultRaw as { views?: unknown }).views)) {
    throw new Error("Invalid JSON in architecture.json")
  }
  const result = resultRaw as {
    views: View[]
    extracted?: Parameters<typeof project>[2]
  }
  if (!verifyArtifactManifestCards(manifest.config, cards) || manifest.digest !== digestOf({ result, markdown })) {
    throw new Error("Architecture or cards digest mismatch")
  }
  const { graph, labels, coverage } = project(result.views, cards, result.extracted)
  const binary = (options.which ?? Bun.which)("graphify")
  if (!binary) throw new Error("Install graphifyy with uv tool install graphifyy")
  const temp = await mkdtemp(join(dir, ".graphify-"))
  try {
    const target = join(temp, "graphify-out")
    await mkdir(target)
    await writeFile(join(target, "graph.json"), JSON.stringify(graph, null, 2) + "\n")
    await writeFile(join(target, "labels.json"), JSON.stringify(labels, null, 2) + "\n")
    await writeFile(join(target, "coverage.md"), coverage)
    const spawnFn =
      options.spawn ??
      ((cmd, opts) =>
        Bun.spawn(cmd, {
          cwd: opts.cwd,
          env: opts.env,
          stdout: "inherit",
          stderr: "inherit",
        }))
    const child = spawnFn([binary, "export", "html", "--labels", "graphify-out/labels.json"], {
      cwd: temp,
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
    })
    if ((await child.exited) !== 0 || !(await Bun.file(join(target, "graph.html")).exists())) {
      throw new Error("Graphify failed to render the document")
    }
    const page = join(target, "graph.html")
    await writeFile(page, withInspector(await Bun.file(page).text(), graph.nodes, cards))
    const out = join(dir, "graphify-out")
    const backup = join(temp, "backup-out")
    const hadExisting = await directoryExists(out)
    if (hadExisting) {
      await rename(out, backup)
    }
    try {
      await rename(target, out)
    } catch (err) {
      if (hadExisting) {
        await rename(backup, out).catch(() => {})
      }
      throw err
    }
    if (!options.silent) console.log(`Graphify exported ${graph.nodes.length} nodes and ${graph.links.length} links`)
    return { nodes: graph.nodes.length, links: graph.links.length }
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  runArchitectureGraphify().catch((error) => {
    const msg = sanitizeCliErrorMessage(
      error,
      /^(Expected |Invalid JSON|Unsupported |Architecture or cards|Graphify failed|Install graphifyy)/,
      "Could not export Graphify. Check the input files, references and output permissions.",
    )
    console.error(msg)
    process.exitCode = 1
  })
}
