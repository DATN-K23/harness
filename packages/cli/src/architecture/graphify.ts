import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { digestOf } from "@harness/core"
import { readCards } from "./views"
import { project, withInspector } from "@harness/core/architecture-docs/graphify"

export { project, withInspector }

async function main() {
  const { values } = parseArgs({ options: { dir: { type: "string" }, cards: { type: "string" } } })
  if (!values.dir || !values.cards) throw new Error("Expected --dir DIRECTORY --cards FILE")
  const dir = resolve(values.dir)
  const cards = readCards(await Bun.file(values.cards).json())
  const manifest = await Bun.file(join(dir, "config.json")).json()
  const result = await Bun.file(join(dir, "architecture.json")).json()
  const markdown = await Bun.file(join(dir, "architecture.md")).text()
  if (manifest.config.cardsDigest !== digestOf(cards) || manifest.digest !== digestOf({ result, markdown })) {
    throw new Error("Architecture or cards digest mismatch")
  }
  const { graph, labels, coverage } = project(result.views, cards, result.extracted)
  const binary = Bun.which("graphify")
  if (!binary) throw new Error("Install graphifyy with uv tool install graphifyy")
  const temp = await mkdtemp(join(dir, ".graphify-"))
  try {
    const target = join(temp, "graphify-out")
    await mkdir(target)
    await writeFile(join(target, "graph.json"), JSON.stringify(graph, null, 2) + "\n")
    await writeFile(join(target, "labels.json"), JSON.stringify(labels, null, 2) + "\n")
    await writeFile(join(target, "coverage.md"), coverage)
    const child = Bun.spawn([binary, "export", "html", "--labels", "graphify-out/labels.json"], {
      cwd: temp, env: { PATH: process.env.PATH, HOME: process.env.HOME }, stdout: "inherit", stderr: "inherit",
    })
    if (await child.exited !== 0 || !(await Bun.file(join(target, "graph.html")).exists())) {
      throw new Error("Graphify failed to render the document")
    }
    const page = join(target, "graph.html")
    await writeFile(page, withInspector(await Bun.file(page).text(), graph.nodes, cards))
    const out = join(dir, "graphify-out")
    await mkdir(out, { recursive: true })
    for (const file of ["graph.json", "labels.json", "coverage.md", "graph.html"]) {
      await rename(join(target, file), join(out, file))
    }
    console.log(`Graphify exported ${graph.nodes.length} nodes and ${graph.links.length} links`)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  main().catch(error => {
    const message = error instanceof Error ? error.message : ""
    console.error(/^(Expected --|Architecture or cards|Graphify failed|Install graphifyy)/.test(message)
      ? message : "Could not export Graphify. Check the input files, references and output permissions.")
    process.exitCode = 1
  })
}
