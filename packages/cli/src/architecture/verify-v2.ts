import { mkdir } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { digestOf } from "@harness/core"
import { CheckpointFailure, runVerificationTask, VerificationFailure, type CheckpointPort, type VerificationAttempt } from "@harness/core/architecture-docs/session"
import { verifyViewsV2 } from "@harness/core/architecture-docs/verify-v2-engine"
import type { ModelGatewayPort, ModelUsage } from "@harness/protocol"

import { ensureRootEnvLoaded, loadRuntimeConfig } from "../config"
import { cardsContentDigest, checkVerifyV2Cache, createBuildManifest, verifyV2CacheConfig, type CachePolicy } from "./cache"
import { fileCheckpoints } from "./checkpoint"
import { coverageOf } from "./facts"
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
import { render } from "./render"
import {
  ArchitectureExecutionError,
  createCacheHitTelemetry,
  createTelemetryTracker,
  type ArchitectureRunTelemetry,
} from "./telemetry"
import { editTask, finalTask, inventory, judgeTask, system, validate } from "./verification-v2"
import { readCards } from "./views"

export interface VerifyV2CliDeps {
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

export async function runArchitectureVerifyV2(
  rawArgs: string[] = process.argv.slice(2),
  deps: VerifyV2CliDeps = {},
): Promise<{ cacheHit: boolean, telemetry: ArchitectureRunTelemetry }> {
  const args = rawArgs[0] === "--" ? rawArgs.slice(1) : rawArgs
  const { values } = parseArgs({
    args,
    options: {
      cards: { type: "string" },
      input: { type: "string" },
      out: { type: "string" },
      reviewer: { type: "string" },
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

  const { lines, code, settings, base, publicationConfig, config } = verifyV2CacheConfig(
    cards,
    parentDigest,
    verifySettingsInput(env, rawEnv, reviewer),
  )

  const cachePolicy: CachePolicy = values["no-cache"] ? "disabled" : "enabled"
  const checkpointPolicy: CachePolicy = values["no-checkpoint"] ? "disabled" : "enabled"
  const configDigest = digestOf(config)

  if (await directoryExists(out)) {
    if (cachePolicy === "disabled") {
      throw new Error("Output directory already exists while --no-cache is active. Choose another directory")
    }
    const saved = (await readJsonFile(join(out, "config.json"), "config.json")) as {
      config?: unknown
      digest?: string
    }
    const result = await readJsonFile(join(out, "architecture.json"), "architecture.json")
    const savedMarkdown = await readTextFile(join(out, "architecture.md"), "architecture.md")
    checkVerifyV2Cache(config, { manifest: saved, result, markdown: savedMarkdown }, cards)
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
    const model = phase === "edit" ? settings.model : settings.reviewer
    const task = phase === "edit" ? editTask : phase === "judge" ? judgeTask : finalTask
    const source = phase === "publish" ? code.replace(/^L\d+ /gm, "") : code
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
          config: phase === "publish" ? publicationConfig : base,
          context: settings.context,
          output: settings.output,
          temperature: settings.temperature,
          maxRepairs: settings.maxRepairs,
          onAttempt: (record) => {
            tracker.recordLiveAttempt(record)
            if (!deps.silent) console.log(record.phase, record.step, record.retry, record.finish, record.usage.totalTokens)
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
    const { revised, audit, publication, supplemental, pending } = await verifyViewsV2(views, cards, lines, settings, ask)
    attempts.sort((a, b) => a.step - b.step || a.retry - b.retry)
    const sum = (key: "promptTokens" | "completionTokens" | "totalTokens" | "costUsd") => attempts.reduce((s, a) => s + a.usage[key], 0)
    const usage = {
      promptTokens: sum("promptTokens"),
      completionTokens: sum("completionTokens"),
      totalTokens: sum("totalTokens"),
      costUsd: attempts.some((a) => a.usage.pricing === "unpriced") ? null : sum("costUsd"),
    }
    const telemetry = tracker.snapshot("completed", "completed")
    const result = {
      views: revised,
      extracted,
      coverage: coverageOf(extracted, revised),
      audit,
      publication,
      supplemental,
      pending,
      attempts,
      usage,
      telemetry,
    }
    const rendered =
      render(revised, cards, extracted) + (pending.length ? "\n## Chờ xác minh\n\n" + pending.join(", ") + "\n" : "")
    const manifest = createBuildManifest(config, result, rendered, { cachePolicy, checkpointPolicy })

    await atomicWriteDirectory(out, ".verify-", {
      "architecture.md": rendered,
      "architecture.json": JSON.stringify(result, null, 2) + "\n",
      "config.json": JSON.stringify(manifest, null, 2) + "\n",
    })

    if (!deps.silent) console.log("Completed", rows.length, usage)
    return { cacheHit: false, telemetry }
  } catch (error) {
    if (error instanceof ArchitectureExecutionError) throw error
    const message = error instanceof Error ? error.message : "Verification failed"
    throw new ArchitectureExecutionError(message, tracker.snapshot("failed", mapVerificationStopReason(error, message)))
  }
}

if (import.meta.main) {
  runArchitectureVerifyV2().catch((error) => {
    const msg = sanitizeCliErrorMessage(
      error,
      /^(Expected |Invalid JSON|Provider |Verification failed|Context exceeded|Input digest|Output |Duplicate claim|Checkpoint (?:mismatch|read failed|write failed))/,
      "Verification failed. Check files and configuration.",
    )
    console.error(msg)
    process.exitCode = 1
  })
}
