import { mkdir } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { digestOf } from "@harness/core"
import { reportV3 } from "@harness/core/architecture-docs/report-v3"
import { CheckpointFailure, runVerificationTask, VerificationFailure, type CheckpointPort, type VerificationAttempt } from "@harness/core/architecture-docs/session"
import { crossCheckCaptions, verifyViewsV3 } from "@harness/core/architecture-docs/verify-v3-engine"
import type { ModelGatewayPort } from "@harness/protocol"

import { ensureRootEnvLoaded, loadRuntimeConfig } from "../config"
import { cardsContentDigest, checkVerifyV3Cache, createBuildManifest, verifyV3CacheConfig, type CachePolicy } from "./cache"
import { fileCheckpoints } from "./checkpoint"
import {
  architectureEnv,
  atomicWriteDirectory,
  createModelGateway,
  directoryExists,
  loadVerifiedParentArtifact,
  mapVerificationStopReason,
  readJsonFile,
  readTextFile,
  sanitizeCliErrorMessage,
  verifySettingsInput,
} from "./io"
import {
  ArchitectureExecutionError,
  createCacheHitTelemetry,
  createTelemetryTracker,
  type ArchitectureRunTelemetry,
} from "./telemetry"
import { inventory, system, validate } from "./verification-v2"
import { captionTask, captionVote, arbitration, choose, originalCheck, proofread, reconcile } from "./verification-v3"
import { readCards } from "./views"

export interface VerifyV3CliDeps {
  env?: Record<string, string | undefined>
  gateway?: ModelGatewayPort
  silent?: boolean
  checkpoint?: CheckpointPort
}

const noopCheckpoint: CheckpointPort = {
  async read() {
    return undefined
  },
  async write() {},
}

export async function runArchitectureVerifyV3(
  rawArgs: string[] = process.argv.slice(2),
  deps: VerifyV3CliDeps = {},
): Promise<{ cacheHit: boolean, telemetry: ArchitectureRunTelemetry }> {
  const args = rawArgs[0] === "--" ? rawArgs.slice(1) : rawArgs
  const { values } = parseArgs({
    args,
    options: {
      cards: { type: "string" },
      input: { type: "string" },
      out: { type: "string" },
      reviewer: { type: "string" },
      "cross-check": { type: "boolean" },
      "cross-check-model": { type: "string" },
      "no-cache": { type: "boolean" },
      "no-checkpoint": { type: "boolean" },
    },
  })
  if (!deps.env) ensureRootEnvLoaded()
  const rawEnv = architectureEnv(deps.env ?? process.env)
  const reviewer = (values.reviewer ?? rawEnv.ARCHITECTURE_REVIEWER)?.trim()
  if (!values.cards || !values.input || !values.out || !reviewer) {
    throw new Error("Expected --cards FILE --input DIR --out DIR and --reviewer MODEL or ARCHITECTURE_REVIEWER")
  }
  const out = resolve(values.out)
  const cards = readCards(await readJsonFile(values.cards, "cards.json"))
  const { views, extracted, parentDigest } = await loadVerifiedParentArtifact(values.input, cards)
  const contentDigest = cardsContentDigest(cards)

  validate(views, cards.cards.length)
  const rows = inventory(views)

  const env = loadRuntimeConfig(rawEnv)

  const { lines, code, scope, settings, modelConfig, scopeConfig, lockedConfig, config: baseConfig } = verifyV3CacheConfig(
    cards,
    parentDigest,
    verifySettingsInput(env, rawEnv, reviewer),
  )

  const captionModel = (values["cross-check-model"] ?? settings.reviewer).trim()
  if (values["cross-check-model"] !== undefined && (!values["cross-check"] || !captionModel)) {
    throw new Error("Expected --cross-check with a non-empty --cross-check-model")
  }
  const config = values["cross-check"]
    ? { ...baseConfig, captionCheck: { version: 2, batchSize: 4, model: captionModel, digest: digestOf({ captionTask, captionVote }) } }
    : baseConfig
  const cachePolicy: CachePolicy = values["no-cache"] ? "disabled" : "enabled"
  const checkpointPolicy: CachePolicy = values["no-checkpoint"] ? "disabled" : "enabled"
  const configDigest = digestOf(config)

  if (await directoryExists(out)) {
    if (cachePolicy === "disabled") {
      throw new Error("Output directory already exists while --no-cache is active. Choose another directory")
    }
    const saved = (await readJsonFile(join(out, "config.json"), "config.json")) as {
      format?: string
      config?: unknown
      digest?: string
      attempts?: unknown
    }
    const markdown = await readTextFile(join(out, "architecture.md"), "architecture.md")
    const result =
      saved.format === "architecture-docs-v3"
        ? await readJsonFile(join(out, "architecture.json"), "architecture.json")
        : null
    checkVerifyV3Cache(config, { manifest: saved, markdown, result }, cards)
    if (!deps.silent) console.log("Cache hit, 0 model calls")
    return {
      cacheHit: true,
      telemetry: createCacheHitTelemetry({
        inputDigest: contentDigest,
        configDigest,
        model: settings.model,
        reviewerModel: settings.reviewer,
        provider: settings.provider,
      }),
    }
  }

  const gateway = deps.gateway ?? createModelGateway(env, { timeoutMs: settings.timeoutMs, reasoningEffort: settings.effort })
  const runId = crypto.randomUUID()
  let checkpoint: CheckpointPort = deps.checkpoint ?? noopCheckpoint
  if (!deps.checkpoint && checkpointPolicy === "enabled") {
    const cache = out + ".partial"
    await mkdir(cache, { recursive: true, mode: 0o700 })
    checkpoint = fileCheckpoints(cache, runId)
  }

  const attempts: VerificationAttempt[] = []
  const tracker = createTelemetryTracker({
    runId,
    inputDigest: contentDigest,
    configDigest,
    model: settings.model,
    reviewerModel: settings.reviewer,
    provider: settings.provider,
  })

  async function ask<T>(phase: string, step: number, data: unknown, parse: (x: unknown) => T): Promise<T> {
    const reviewCaptions = phase === "captions" || phase === "caption-vote"
    const model = reviewCaptions ? captionModel : phase === "edit" || phase === "original" ? settings.model : settings.reviewer
    const tasks: Record<string, string> = {
      conflict: reconcile, original: originalCheck, arbitrate: arbitration, choose,
      captions: captionTask, "caption-vote": captionVote,
    }
    const task = tasks[phase] ?? proofread
    const source = reviewCaptions || ["conflict", "arbitrate", "original"].includes(phase) ? scope : code
    const phaseConfig = { conflict: baseConfig, original: lockedConfig, arbitrate: scopeConfig } as Record<string, unknown>
    try {
      const { answer, records, fromCheckpoint } = await runVerificationTask(
        {
          gateway,
          checkpoint,
          runId,
          model,
          task,
          source,
          system,
          config: reviewCaptions ? config : phaseConfig[phase] ?? modelConfig,
          context: settings.context,
          output: settings.output,
          temperature: settings.temperature,
          maxRepairs: settings.maxRepairs,
          onAttempt: (record) => {
            tracker.recordLiveAttempt(record)
            if (!deps.silent) console.log(record.phase, record.step, record.retry, record.finish, record.usage.totalTokens)
          },
          onValidationError: (message) => {
            if (!deps.silent) console.log("Format check", message)
          },
        },
        phase,
        step,
        data,
        parse,
      )
      attempts.push(...records)
      if (fromCheckpoint) tracker.recordCheckpointHit(records)
      for (const r of records) tracker.pushAttempt(r, fromCheckpoint)
      return answer
    } catch (error) {
      if (error instanceof VerificationFailure || error instanceof CheckpointFailure) {
        attempts.push(...error.records)
        for (const r of error.records) tracker.pushAttempt(r)
      }
      throw error
    }
  }

  try {
    const initial = await verifyViewsV3(rows, lines, settings, ask)
    const checked = values["cross-check"]
      ? await crossCheckCaptions(initial, lines, 4, ask, 6 * rows.length, rows)
      : initial
    const { markdown, result } = reportV3(views, cards, extracted, checked, attempts)
    const telemetry = tracker.snapshot("completed", "completed")
    const resultWithTelemetry = { ...result, telemetry }
    const manifest = {
      format: "architecture-docs-v3",
      ...createBuildManifest(config, resultWithTelemetry, markdown, { cachePolicy, checkpointPolicy }),
    }

    await atomicWriteDirectory(out, ".verify-", {
      "architecture.md": markdown,
      "architecture.json": JSON.stringify(resultWithTelemetry, null, 2) + "\n",
      "config.json": JSON.stringify(manifest, null, 2) + "\n",
    })

    if (!deps.silent) console.log("Completed", checked.length, "pending", checked.filter((r) => r.pick === "pending").length)
    return { cacheHit: false, telemetry }
  } catch (error) {
    if (error instanceof ArchitectureExecutionError) throw error
    const message = error instanceof Error ? error.message : "Verification failed"
    throw new ArchitectureExecutionError(message, tracker.snapshot("failed", mapVerificationStopReason(error, message)))
  }
}

if (import.meta.main) {
  runArchitectureVerifyV3().catch((error) => {
    const msg = sanitizeCliErrorMessage(
      error,
      /^(Expected |Invalid JSON|Provider |Verification failed|Context exceeded|Input digest|Output |Duplicate claim|Checkpoint (?:mismatch|read failed|write failed))/,
      "Verification failed. Check files and configuration.",
    )
    console.error(msg)
    process.exitCode = 1
  })
}
