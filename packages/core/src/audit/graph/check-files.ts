import { parseArgs } from "node:util"

import { checkGraphs } from "./graph-check"

async function readJson(path: string, option: string): Promise<unknown> {
  try {
    return await Bun.file(path).json()
  } catch {
    throw new Error(`Cannot read JSON for --${option}`)
  }
}

function paths() {
  const args = process.argv.slice(2)
  if (args[0] === "--") args.shift()
  try {
    return parseArgs({ args, options: { cards: { type: "string" }, graphs: { type: "string" } } }).values
  } catch {
    return {}
  }
}

if (import.meta.main) {
  const { cards, graphs } = paths()
  try {
    if (!cards || !graphs) throw new Error("Usage: graphs:check --cards <cards.json> --graphs <graphs.json>")
    const report = checkGraphs(await readJson(cards, "cards"), await readJson(graphs, "graphs"))
    console.log(JSON.stringify(report, null, 2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Graph check failed")
    process.exitCode = 1
  }
}
