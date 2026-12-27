import { mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { digestOf } from "@harness/core"
import { RealModelGateway } from "@harness/llm"

import { ensureRootEnvLoaded, loadRuntimeConfig } from "../config"
import { build, defaults, slitherPromptDigest, verifiedDigest } from "./build"
import { readCards } from "./views"
import { render } from "./render"

async function main() {
  const { values } = parseArgs({ options: {
    "verify-evidence": { type: "boolean" },
    slither: { type: "boolean" }, cards: { type: "string" }, out: { type: "string" }, rounds: { type: "string" }, "max-graphs": { type: "string" },
  } })
  if (!values.cards || !values.out) throw new Error("Expected --cards FILE --out DIRECTORY")
  const dir = resolve(values.out)
  const cards = readCards(await Bun.file(values.cards).json())
  ensureRootEnvLoaded()
  const env = loadRuntimeConfig({ ...process.env, PROVIDER_NAME: process.env.ARCHITECTURE_PROVIDER ?? process.env.PROVIDER_NAME })
  const settings = {
    ...defaults, ...(values.slither ? { slither: true, extractionVersion: 1, promptDigest: slitherPromptDigest } : {}), model: env.modelName, context: env.modelMaxContextTokens ?? 32000, output: env.modelMaxOutputTokens,
    ...(values["verify-evidence"] ? { verifyEvidence: true, reviewVersion: 1, promptDigest: verifiedDigest(!!values.slither) } : {}),
    rounds: Number(values.rounds ?? defaults.rounds), maxGraphs: Number(values["max-graphs"] ?? defaults.maxGraphs),
    timeoutMs: env.modelTimeoutMs, outputField: env.modelOutputTokensField, effort: env.modelReasoningEffort ?? null,
    endpointDigest: digestOf(env.modelBaseUrl ?? "default"), provider: env.providerName,
    inputPrice: env.modelInputCostPerMTok ?? null, outputPrice: env.modelOutputCostPerMTok ?? null,
  }
  for (const n of [settings.rounds, settings.maxGraphs]) {
    if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error("Expected a limit between 1 and 4")
  }
  const config = { settings, cardsDigest: digestOf(cards), cardCount: cards.cards.length }
  const exists = await stat(dir).catch((error) => {
    if (error.code !== "ENOENT") throw error
    return null
  })
  if (exists) {
    const stored = await Bun.file(join(dir, "config.json")).json()
    const result = await Bun.file(join(dir, "architecture.json")).json()
    const markdown = await Bun.file(join(dir, "architecture.md")).text()
    if (digestOf(config) !== digestOf(stored.config) || digestOf({ result, markdown }) !== stored.digest) {
      throw new Error("Output differs from cached configuration or content. Choose a new directory.")
    }
    console.log("Cache hit, 0 model calls")
    return
  }
  const gateway = new RealModelGateway({
    apiKey: env.modelApiKey, model: env.modelName, baseURL: env.modelBaseUrl, timeoutMs: env.modelTimeoutMs,
    outputTokensField: env.modelOutputTokensField, reasoningEffort: env.modelReasoningEffort,
    inputCostPerMTok: env.modelInputCostPerMTok, outputCostPerMTok: env.modelOutputCostPerMTok,
  })
  const result = await build(cards, settings, {
    async executeAttempt(request) {
      console.log("Model call", request.stepIndex + 1)
      const response = await gateway.executeAttempt(request)
      if (settings.verifyEvidence) console.log(response.finishReason, response.usage.completionTokens, "output tokens")
      return response
    },
  })
  const markdown = render(result.views, cards, result.extracted)
  const manifest = { config, digest: digestOf({ result, markdown }) }
  await mkdir(dirname(dir), { recursive: true })
  const temp = await mkdtemp(join(dirname(dir), ".architecture-"))
  try {
    await writeFile(join(temp, "architecture.json"), JSON.stringify(result, null, 2) + "\n")
    await writeFile(join(temp, "architecture.md"), markdown)
    await writeFile(join(temp, "config.json"), JSON.stringify(manifest, null, 2) + "\n")
    await rename(temp, dir)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
  console.log(result.usage)
}

if (import.meta.main) {
  main().catch(error => {
    const message = error instanceof Error ? error.message : ""
    console.error(/^(Expected |Slither metadata|Output differs|Provider failure|Estimated context|Invalid cards|discovery:|[A-Za-z0-9]+\/(?:\d+|review):)/.test(message)
      ? message : "Cannot build architecture documentation. Check the input, configuration and output directory.")
    process.exitCode = 1
  })
}
