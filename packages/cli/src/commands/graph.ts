import { resolve } from "node:path"
import { parseArgs } from "node:util"

import { checkGraphs } from "@harness/core"
import type { ModelGatewayPort } from "@harness/protocol"

import { runArchitectureGraphify } from "../architecture/graphify"
import { architectureEnv, readJsonFile, sanitizeCliErrorMessage } from "../architecture/io"
import { runArchitectureExport } from "../architecture/export"
import { runArchitectureBuild } from "../architecture/main"
import { runArchitectureVerifyV2 } from "../architecture/verify-v2"
import { runArchitectureVerifyV3 } from "../architecture/verify-v3"
import { loadRuntimeConfig } from "../config"
import type { RunCliDependencies } from "../index"

const help = `Usage: bun run cli:graph -- <action> [options]

Read-only protocol validation
  check --cards FILE --graphs FILE

Standalone architecture documentation
  build --cards FILE --out DIR [--slither] [--verify-evidence] [--rounds N] [--max-graphs N]
  verify-v2 --cards FILE --input DIR --out DIR [--reviewer MODEL]
  verify-v3 --cards FILE --input DIR --out DIR [--reviewer MODEL] [--cross-check] [--cross-check-model MODEL]
  graphify --cards FILE --dir DIR
  export --cards FILE --input DIR --out DIR [--no-cache]
    Writes protocol cards.json, graphs.json, config.json and coverage.json for B1/B2

Verification uses ARCHITECTURE_REVIEWER when --reviewer is omitted.`

type Dependencies = RunCliDependencies & Required<Pick<RunCliDependencies, "stdout" | "stderr">>

export async function executeGraphCommand(raw: string[], deps: Dependencies): Promise<number> {
  const [action, ...args] = raw[0] === "--" ? raw.slice(1) : raw
  if (!action || raw.includes("--help") || raw.includes("-h")) {
    deps.stdout(help)
    return 0
  }
  const cwd = deps.cwd ?? process.cwd()
  const env = deps.env ?? process.env
  try {
    if (action === "check") {
      const { values } = parseArgs({ args, options: { cards: { type: "string" }, graphs: { type: "string" } } })
      if (!values.cards || !values.graphs) throw new Error("Expected --cards FILE --graphs FILE")
      const cards = await readJsonFile(resolve(cwd, values.cards), "cards.json")
      const graphs = await readJsonFile(resolve(cwd, values.graphs), "graphs.json")
      deps.stdout(JSON.stringify(checkGraphs(cards, graphs), null, 2))
      return 0
    }

    const paths = new Set(["--cards", "--input", "--out", "--dir"])
    const localArgs = args.map((arg, i) => {
      if (paths.has(args[i - 1]) && arg && !arg.startsWith("-")) return resolve(cwd, arg)
      const pos = arg.indexOf("=")
      if (pos > 0 && paths.has(arg.slice(0, pos)) && arg.length > pos + 1) {
        return arg.slice(0, pos + 1) + resolve(cwd, arg.slice(pos + 1))
      }
      return arg
    })
    if (action === "graphify") {
      const result = await runArchitectureGraphify(localArgs, { silent: true })
      deps.stdout(`Graphify exported ${result.nodes} nodes and ${result.links} links`)
      return 0
    }
    if (action === "export") {
      const result = await runArchitectureExport(localArgs, { silent: true })
      deps.stdout(
        result.cacheHit
          ? "Cache hit, 0 model calls"
          : `Exported ${result.graphs} graphs, ${result.nodes} nodes, ${result.coverage.total.cardsReferenced}/${result.coverage.total.cardsAvailable} cards referenced`,
      )
      return 0
    }
    const handlers = { build: runArchitectureBuild, "verify-v2": runArchitectureVerifyV2, "verify-v3": runArchitectureVerifyV3 }
    if (action !== "build" && action !== "verify-v2" && action !== "verify-v3") {
      deps.stderr(help)
      return 1
    }
    const factory = deps.gatewayFactory
    let instance: ModelGatewayPort | undefined
    const gateway: ModelGatewayPort | undefined = factory && {
      executeAttempt(request) {
        instance ??= factory(loadRuntimeConfig(architectureEnv(env)))
        return instance.executeAttempt(request)
      },
    }
    const result = await handlers[action](localArgs, { env: deps.env, silent: true, gateway })
    deps.stdout(result.cacheHit ? "Cache hit, 0 model calls" : `Completed, ${result.telemetry.totalModelCalls} model calls`)
    return 0
  } catch (error) {
    deps.stderr(sanitizeCliErrorMessage(error,
      /^(Expected |Invalid (JSON|cards|graphs|artifact)|Empty |Missing |Mismatched repo|Unsupported legacy|Output |Architecture or cards|Provider |Checkpoint |Graphify |Install graphifyy|Verification failed)/,
      "Graph command failed. Check options, files and configuration with graph --help.",
      [env.MODEL_API_KEY, env.OPENCODE_GO_API_KEY].filter((key): key is string => !!key),
    ))
    return 1
  }
}
