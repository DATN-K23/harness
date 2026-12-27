import type { CardsFile } from "@harness/protocol"
import { digestOf } from "../util/digest"
import { editTask, finalTask, judgeTask, lineIndex, system } from "./verification-v2"
import { arbitration, choose, originalCheck, proofread, reconcile, scopeCode } from "./verification-v3"

export type CachePolicy = "enabled" | "disabled"

export interface BuildSnapshotSettings {
  maxGraphs: number
  rounds: number
  maxRepairs: number
  temperature: number
  version: number
  promptDigest: string
  model: string
  provider: string
  endpointDigest: string
  context: number
  output: number
  timeoutMs: number
  outputField: "max_tokens" | "max_completion_tokens"
  effort: string | null
  inputPrice: number | null
  outputPrice: number | null
  slither?: boolean
  extractionVersion?: number
  verifyEvidence?: boolean
  reviewVersion?: number
  cachePolicy?: CachePolicy
  checkpointPolicy?: CachePolicy
}

export function cardsContentDigest(cards: CardsFile): string {
  const { runId: _ignoredRunId, ...contentWithoutRunId } = cards
  return digestOf(contentWithoutRunId)
}

export function buildCacheConfig(cards: CardsFile, settings: BuildSnapshotSettings) {
  const { cachePolicy: _cp, checkpointPolicy: _ckp, ...affectingOutput } = settings
  return {
    settings: affectingOutput,
    cardsDigest: cardsContentDigest(cards),
    contentDigest: cardsContentDigest(cards),
    cardCount: cards.cards.length,
    snapshotId: cards.snapshotId,
    repo: cards.repo,
    extractionMethod: cards.method,
    schemaVersion: cards.schemaVersion,
    mergeVersion: 1,
  }
}

export type BuildCacheConfig = ReturnType<typeof buildCacheConfig>

export function createBuildManifest(config: BuildCacheConfig, result: unknown, markdown: string, policies?: {
  cachePolicy?: CachePolicy
  checkpointPolicy?: CachePolicy
}) {
  return {
    config,
    ...(policies ? { policies } : {}),
    digest: digestOf({ result, markdown }),
  }
}

function isLegacyBuildConfigMatch(cardsDigestWithRunId: string, current: BuildCacheConfig, storedConfig: unknown): boolean {
  if (!storedConfig || typeof storedConfig !== "object") return false
  const stored = storedConfig as { settings?: Record<string, unknown>, cardsDigest?: string, cardCount?: number }
  if (!stored.settings || stored.cardsDigest !== cardsDigestWithRunId || stored.cardCount !== current.cardCount) {
    return false
  }
  if (stored.settings.version !== 1) return false
  const legacyExpected = { ...current.settings, version: 1 }
  return digestOf(legacyExpected) === digestOf(stored.settings)
}

export function checkBuildCache(
  expectedConfig: BuildCacheConfig,
  stored: { manifest: { config?: unknown, digest?: string }, result: unknown, markdown: string },
  cards?: CardsFile,
): { status: "hit", legacy?: true } {
  const contentMatches = digestOf({ result: stored.result, markdown: stored.markdown }) === stored.manifest.digest
  if (!contentMatches) {
    throw new Error("Output differs from cached configuration or content. Choose a new directory.")
  }
  if (digestOf(expectedConfig) === digestOf(stored.manifest.config)) {
    return { status: "hit" }
  }
  // Allow reading existing Fjord V1 artifacts written with settings.version = 1 and full cardsDigest.
  if (cards && isLegacyBuildConfigMatch(digestOf(cards), expectedConfig, stored.manifest.config)) {
    return { status: "hit", legacy: true }
  }
  throw new Error("Output differs from cached configuration or content. Choose a new directory.")
}

export interface VerifySettingsInput {
  provider: string
  endpointDigest: string
  model: string
  reviewer: string
  temperature?: number
  effort?: "low" | "none" | "minimal" | "medium" | "high" | "xhigh" | "max"
  output?: number
  context: number
  timeoutMs?: number
  batchSize?: number
  concurrency?: number
  maxRepairs?: number
  outputField: "max_tokens" | "max_completion_tokens"
}

export function verifyV2CacheConfig(cards: CardsFile, parentDigest: string, input: VerifySettingsInput) {
  const lines = lineIndex(cards)
  const code = lines.map(({ card, code }, i) =>
    (lines[i - 1]?.card === card ? "" : "C" + card + " " + cards.cards[card - 1].id + "\n") +
    "L" + (i + 1) + " " + code).join("\n")
  const settings = {
    reviewVersion: 2,
    provider: input.provider,
    endpointDigest: input.endpointDigest,
    model: input.model,
    reviewer: input.reviewer,
    temperature: input.temperature ?? 0,
    effort: input.effort ?? ("low" as const),
    output: input.output ?? 8192,
    context: input.context,
    timeoutMs: input.timeoutMs ?? 120000,
    batchSize: input.batchSize ?? 8,
    concurrency: input.concurrency ?? 3,
    maxRepairs: input.maxRepairs ?? 2,
    promptDigest: digestOf({ system, editTask, judgeTask }),
    codeDigest: digestOf(code),
    outputField: input.outputField,
  }
  const cardsDigest = digestOf(cards)
  const base = { settings, cardsDigest, cardCount: cards.cards.length, parentDigest }
  const publicationConfig = { ...base, publication: { promptDigest: digestOf(finalTask), version: 1 } }
  const config = { ...publicationConfig, splitOnFailure: true, declarationRefs: 2 }
  return { lines, code, settings, base, publicationConfig, config }
}

export function checkVerifyV2Cache(
  expectedConfig: ReturnType<typeof verifyV2CacheConfig>["config"],
  stored: { manifest: { config?: unknown, digest?: string }, result: unknown, markdown: string },
): { status: "hit" } {
  if (
    digestOf(expectedConfig) !== digestOf(stored.manifest.config) ||
    digestOf({ result: stored.result, markdown: stored.markdown }) !== stored.manifest.digest
  ) {
    throw new Error("Output mismatch. Choose another directory")
  }
  return { status: "hit" }
}

export function verifyV3CacheConfig(cards: CardsFile, parentDigest: string, input: VerifySettingsInput) {
  const lines = lineIndex(cards)
  const code = lines.map(({ card, code }, i) =>
    (lines[i - 1]?.card === card ? "" : "C" + card + " " + cards.cards[card - 1].id + "\n") +
    "L" + (i + 1) + " " + code).join("\n")
  const settings = {
    reviewVersion: 3,
    provider: input.provider,
    endpointDigest: input.endpointDigest,
    model: input.model,
    reviewer: input.reviewer,
    temperature: input.temperature ?? 0,
    effort: input.effort ?? ("low" as const),
    output: input.output ?? 8192,
    context: input.context,
    timeoutMs: input.timeoutMs ?? 120000,
    batchSize: input.batchSize ?? 8,
    concurrency: input.concurrency ?? 3,
    maxRepairs: input.maxRepairs ?? 2,
    promptDigest: digestOf({ system, proofread, choose }),
    codeDigest: digestOf(code),
    outputField: input.outputField,
  }
  const cardsDigest = digestOf(cards)
  const modelConfig = { settings, cardsDigest, cardCount: cards.cards.length, parentDigest }
  const scope = scopeCode(cards.cards, lines)
  const scopeConfig = {
    ...modelConfig,
    glossaryVersion: 1,
    declarationRefs: 2,
    arbitration: {
      promptDigest: digestOf(arbitration),
      scopeDigest: digestOf(scope),
      version: 1,
    },
  }
  const lockedConfig = { ...scopeConfig, preserve: digestOf(originalCheck), modifierDefinitions: 1 }
  const config = { ...lockedConfig, crossView: digestOf(reconcile) }
  return { lines, code, scope, settings, modelConfig, scopeConfig, lockedConfig, config }
}

export function checkVerifyV3Cache(
  expectedConfig: ReturnType<typeof verifyV3CacheConfig>["config"],
  stored: {
    manifest: { format?: string, config?: unknown, digest?: string, attempts?: unknown }
    markdown: string
    result: unknown | null
  },
): { status: "hit" } {
  const digest = stored.result
    ? digestOf({ result: stored.result, markdown: stored.markdown })
    : digestOf({ config: expectedConfig, markdown: stored.markdown, attempts: stored.manifest.attempts })
  if (digestOf(expectedConfig) !== digestOf(stored.manifest.config) || digest !== stored.manifest.digest) {
    throw new Error("Output mismatch. Choose another directory")
  }
  return { status: "hit" }
}
