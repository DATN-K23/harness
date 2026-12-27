import { runVerificationTask, VerificationFailure } from "@harness/core/architecture-docs/session"
import { fileCheckpoints } from "./checkpoint"
import { reportV3 } from "@harness/core/architecture-docs/report-v3"
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { digestOf } from "@harness/core"
import { RealModelGateway } from "@harness/llm"
import type { ModelUsage } from "@harness/protocol"

import { ensureRootEnvLoaded, loadRuntimeConfig } from "../config"
import { extract } from "./facts"
import { readCards, type View } from "./views"
import { inventory, lineIndex, system, validate } from "./verification-v2"
import { proofread, choose, scopeCode, arbitration, originalCheck, reconcile } from "./verification-v3"
import { verifyViewsV3 } from "@harness/core/architecture-docs/verify-v3-engine"

type Attempt = { phase: string, step: number, retry: number, model: string, latencyMs: number, usage: ModelUsage, finish: string }

async function main() {
  const { values } = parseArgs({ options: {
    cards: { type: "string" }, input: { type: "string" }, out: { type: "string" }, reviewer: { type: "string" },
  } })
  if (!values.cards || !values.input || !values.out || !values.reviewer) {
    throw new Error("Expected --cards FILE --input DIR --out DIR --reviewer MODEL")
  }
  const out = resolve(values.out)
  const cards = readCards(await Bun.file(values.cards).json())
  const input = await Bun.file(join(values.input, "architecture.json")).json()
  const originalMarkdown = await Bun.file(join(values.input, "architecture.md")).text()
  const parent = await Bun.file(join(values.input, "config.json")).json()
  const cardsDigest = digestOf(cards)
  const extracted = extract(cards)
  if (parent.config.cardsDigest !== cardsDigest || digestOf({ result: input, markdown: originalMarkdown }) !== parent.digest ||
      digestOf(input.extracted) !== digestOf(extracted)) throw new Error("Input digest mismatch")
  const views: View[] = input.views
  validate(views, cards.cards.length)
  const rows = inventory(views)
  const lines = lineIndex(cards)
  const code = lines.map(({ card, code }, i) =>
    (lines[i-1]?.card === card ? "" : "C" + card + " " + cards.cards[card-1].id + "\n") +
    "L" + (i+1) + " " + code).join("\n")
  ensureRootEnvLoaded()
  const env = loadRuntimeConfig({ ...process.env, PROVIDER_NAME: process.env.ARCHITECTURE_PROVIDER ?? process.env.PROVIDER_NAME })
  const settings = {
    reviewVersion: 3, provider: env.providerName, endpointDigest: digestOf(env.modelBaseUrl ?? "default"),
    model: env.modelName, reviewer: values.reviewer, temperature: 0, effort: "low" as const,
    output: 8192, context: env.modelMaxContextTokens ?? 32000, timeoutMs: 120000,
    batchSize: 8, concurrency: 3, maxRepairs: 2, promptDigest: digestOf({ system, proofread, choose }),
    codeDigest: digestOf(code), outputField: env.modelOutputTokensField,
  }
  const modelConfig = { settings, cardsDigest, cardCount: cards.cards.length, parentDigest: parent.digest }
  const scope = scopeCode(cards.cards, lines)
  const scopeConfig = {
    ...modelConfig, glossaryVersion: 1, declarationRefs: 2, arbitration: {
      promptDigest: digestOf(arbitration), scopeDigest: digestOf(scope), version: 1,
    },
  }
  const lockedConfig = { ...scopeConfig, preserve: digestOf(originalCheck), modifierDefinitions: 1 }
  const config = { ...lockedConfig, crossView: digestOf(reconcile) }
  if (await stat(out).catch(e => { if (e.code !== "ENOENT") throw e })) {
    const saved = await Bun.file(join(out, "config.json")).json()
    const markdown = await Bun.file(join(out, "architecture.md")).text()
    const result = saved.format === "architecture-docs-v3" ? await Bun.file(join(out, "architecture.json")).json() : null
    const digest = result ? digestOf({ result, markdown }) : digestOf({ config, markdown, attempts: saved.attempts })
    if (digestOf(config) !== digestOf(saved.config) || digest !== saved.digest) {
      throw new Error("Output mismatch. Choose another directory")
    }
    console.log("Cache hit, 0 model calls")
    return
  }
  const gateway = new RealModelGateway({
    apiKey: env.modelApiKey, baseURL: env.modelBaseUrl, timeoutMs: settings.timeoutMs,
    outputTokensField: env.modelOutputTokensField, reasoningEffort: settings.effort,
  })
  const runId = crypto.randomUUID()
  const cache = out + ".partial"
  await mkdir(cache, { recursive: true, mode: 0o700 })
  const attempts: Attempt[] = []
  const checkpoint = fileCheckpoints(cache, runId)
  async function ask<T>(phase: string, step: number, data: unknown, parse: (x: unknown) => T): Promise<T> {
    const model = phase === "edit" || phase === "original" ? settings.model : settings.reviewer
    const task = phase === "conflict" ? reconcile : phase === "original" ? originalCheck : phase === "arbitrate" ? arbitration : phase === "choose" ? choose : proofread
    const source = ["conflict", "arbitrate", "original"].includes(phase) ? scope : code
    try {
      const { answer, records } = await runVerificationTask({
      gateway, checkpoint, runId, model, task, source, system,
      config: phase === "conflict" ? config : phase === "original" ? lockedConfig : phase === "arbitrate" ? scopeConfig : modelConfig,
      context: settings.context, output: settings.output, temperature: settings.temperature, maxRepairs: settings.maxRepairs,
        onAttempt: record => console.log(record.phase, record.step, record.retry, record.finish, record.usage.totalTokens),
        onValidationError: message => console.log("Format check", message),
      }, phase, step, data, parse)
      attempts.push(...records)
      return answer
    } catch (error) {
      if (error instanceof VerificationFailure) attempts.push(...error.records)
      throw error
    }
  }
  const checked = await verifyViewsV3(rows, lines, settings, ask)
  const { markdown, result } = reportV3(views, cards, extracted, checked, attempts)
  const manifest = { format: "architecture-docs-v3", config, digest: digestOf({ result, markdown }) }
  const temp = await mkdtemp(join(dirname(out), ".verify-"))
  try {
    await writeFile(join(temp, "architecture.md"), markdown)
    await writeFile(join(temp, "architecture.json"), JSON.stringify(result, null, 2) + "\n")
    await writeFile(join(temp, "config.json"), JSON.stringify(manifest, null, 2) + "\n")
    await rename(temp, out)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
  console.log("Completed", checked.length, "pending", checked.filter(r => r.pick === "pending").length)
}
if (import.meta.main) main().catch(error => {
  const message = error instanceof Error ? error.message : ""
  console.error(/^(Expected --|Provider |Verification failed|Context exceeded|Input digest|Output mismatch|Duplicate claim)/.test(message)
    ? message : "Verification failed. Check files and configuration.")
  process.exitCode = 1
})
