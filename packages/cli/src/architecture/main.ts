import { mkdir } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { digestOf } from "@harness/core"
import type { ModelGatewayPort } from "@harness/protocol"

import { ensureRootEnvLoaded, loadRuntimeConfig } from "../config"
import { build, defaults, slitherPromptDigest, verifiedDigest } from "./build"
import { buildCacheConfig, checkBuildCache, createBuildManifest, type CachePolicy } from "./cache"
import { fileCheckpoints } from "./checkpoint"
import { architectureEnv, atomicWriteDirectory, createModelGateway, directoryExists, readJsonFile, readTextFile, sanitizeCliErrorMessage } from "./io"
import { render } from "./render"
import { createCacheHitTelemetry, type ArchitectureRunTelemetry } from "./telemetry"
import { readCards } from "./views"

export interface ArchitectureBuildCliDeps {
  env?: Record<string, string | undefined>
  gateway?: ModelGatewayPort
  silent?: boolean
}

export async function runArchitectureBuild(
  rawArgs: string[] = process.argv.slice(2),
  deps: ArchitectureBuildCliDeps = {},
): Promise<{ cacheHit: boolean, telemetry: ArchitectureRunTelemetry }> {
  const args = rawArgs[0] === "--" ? rawArgs.slice(1) : rawArgs
  const { values } = parseArgs({
    args,
    options: {
      "verify-evidence": { type: "boolean" },
      slither: { type: "boolean" },
      "no-cache": { type: "boolean" },
      "no-checkpoint": { type: "boolean" },
      cards: { type: "string" },
      out: { type: "string" },
      rounds: { type: "string" },
      "max-graphs": { type: "string" },
    },
  })
  if (!values.cards || !values.out) throw new Error("Expected --cards FILE --out DIRECTORY")
  const dir = resolve(values.out)
  const cards = readCards(await readJsonFile(values.cards, "cards.json"))

  if (!deps.env) ensureRootEnvLoaded()
  const rawEnv = architectureEnv(deps.env ?? process.env)
  const env = loadRuntimeConfig(rawEnv)

  const cachePolicy: CachePolicy = values["no-cache"] ? "disabled" : "enabled"
  const checkpointPolicy: CachePolicy = values["no-checkpoint"] ? "disabled" : "enabled"

  const settings = {
    ...defaults,
    ...(values.slither ? { slither: true, extractionVersion: 1, promptDigest: slitherPromptDigest } : {}),
    model: env.modelName,
    context: env.modelMaxContextTokens ?? 32000,
    output: env.modelMaxOutputTokens,
    ...(values["verify-evidence"]
      ? { verifyEvidence: true, reviewVersion: 1, promptDigest: verifiedDigest(!!values.slither) }
      : {}),
    rounds: Number(values.rounds ?? defaults.rounds),
    maxGraphs: Number(values["max-graphs"] ?? defaults.maxGraphs),
    timeoutMs: env.modelTimeoutMs,
    outputField: env.modelOutputTokensField,
    effort: env.modelReasoningEffort ?? null,
    endpointDigest: digestOf(env.modelBaseUrl ?? "default"),
    provider: env.providerName,
    inputPrice: env.modelInputCostPerMTok ?? null,
    outputPrice: env.modelOutputCostPerMTok ?? null,
    cachePolicy,
    checkpointPolicy,
  }

  for (const n of [settings.rounds, settings.maxGraphs]) {
    if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error("Expected a limit between 1 and 4")
  }

  const cacheConfig = buildCacheConfig(cards, settings)
  const configDigest = digestOf(cacheConfig)

  if (await directoryExists(dir)) {
    if (cachePolicy === "disabled") {
      throw new Error("Output directory already exists while --no-cache is active. Choose a new directory.")
    }
    const storedManifest = (await readJsonFile(join(dir, "config.json"), "config.json")) as {
      config?: unknown
      digest?: string
    }
    const result = await readJsonFile(join(dir, "architecture.json"), "architecture.json")
    const markdown = await readTextFile(join(dir, "architecture.md"), "architecture.md")
    checkBuildCache(cacheConfig, { manifest: storedManifest, result, markdown }, cards)
    if (!deps.silent) console.log("Cache hit, 0 model calls")
    return {
      cacheHit: true,
      telemetry: createCacheHitTelemetry({
        inputDigest: cacheConfig.contentDigest,
        configDigest,
        model: settings.model,
        provider: settings.provider,
      }),
    }
  }

  const runId = crypto.randomUUID()
  let checkpoint = undefined
  if (checkpointPolicy === "enabled") {
    const partialDir = dir + ".partial"
    await mkdir(partialDir, { recursive: true, mode: 0o700 })
    checkpoint = fileCheckpoints(partialDir, runId)
  }

  const baseGateway = deps.gateway ?? createModelGateway(env)
  const result = await build(
    cards,
    settings,
    {
      async executeAttempt(request, signal) {
        if (!deps.silent) console.log("Model call", request.stepIndex + 1)
        const response = await baseGateway.executeAttempt(request, signal)
        if (!deps.silent && settings.verifyEvidence) {
          console.log(response.finishReason, response.usage.completionTokens, "output tokens")
        }
        return response
      },
    },
    { checkpoint, runId, configDigest },
  )

  const markdown = render(result.views, cards, result.extracted)
  const manifest = createBuildManifest(cacheConfig, result, markdown, { cachePolicy, checkpointPolicy })

  await atomicWriteDirectory(dir, ".architecture-", {
    "architecture.json": JSON.stringify(result, null, 2) + "\n",
    "architecture.md": markdown,
    "config.json": JSON.stringify(manifest, null, 2) + "\n",
  })

  if (!deps.silent) console.log(result.usage)
  return { cacheHit: false, telemetry: result.telemetry }
}

if (import.meta.main) {
  runArchitectureBuild().catch((error) => {
    const msg = sanitizeCliErrorMessage(
      error,
      /^(Expected |Invalid JSON|Slither metadata|Output |Provider failure|Estimated context|Invalid cards|Checkpoint (?:mismatch|read failed|write failed)|discovery:|[A-Za-z0-9]+\/(?:\d+|review):)/,
      "Cannot build architecture documentation. Check the input, configuration and output directory.",
    )
    console.error(msg)
    process.exitCode = 1
  })
}
