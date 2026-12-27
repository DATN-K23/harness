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

export function createBuildManifest<T = BuildCacheConfig>(config: T, result: unknown, markdown: string, policies?: {
  cachePolicy?: CachePolicy
  checkpointPolicy?: CachePolicy
}) {
  return {
    config,
    ...(policies ? { policies } : {}),
    digest: digestOf({ result, markdown }),
  }
}

const SENSITIVE_OR_HASH_FIELD = /(?:digest|key|secret|token|password|auth|credential|url|endpoint)/i

function formatSafeDiffValue(key: string, value: unknown): string {
  if (SENSITIVE_OR_HASH_FIELD.test(key)) return "<redacted-or-digest>"
  if (value === null || value === undefined) return String(value)
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (typeof value === "string") return value.length <= 64 ? JSON.stringify(value) : `<string:${value.length}>`
  return Array.isArray(value) ? `<array:${value.length}>` : "<object>"
}

export function describeConfigMismatch(expected: unknown, actual: unknown, prefix = ""): string[] {
  if (expected === actual) return []
  if (
    expected &&
    actual &&
    typeof expected === "object" &&
    typeof actual === "object" &&
    !Array.isArray(expected) &&
    !Array.isArray(actual)
  ) {
    const expObj = expected as Record<string, unknown>
    const actObj = actual as Record<string, unknown>
    const keys = [...new Set([...Object.keys(expObj), ...Object.keys(actObj)])].sort()
    const diffs: string[] = []
    for (const key of keys) {
      const path = prefix ? `${prefix}.${key}` : key
      if (!(key in actObj)) {
        diffs.push(`${path} (missing in cached config)`)
        continue
      }
      if (!(key in expObj)) {
        diffs.push(`${path} (unexpected in cached config)`)
        continue
      }
      diffs.push(...describeConfigMismatch(expObj[key], actObj[key], path))
    }
    return diffs
  }
  const field = prefix || "config"
  if (digestOf(expected) === digestOf(actual)) return []
  if (SENSITIVE_OR_HASH_FIELD.test(field)) return [`${field} (changed)`]
  return [`${field} (expected ${formatSafeDiffValue(field, expected)}, cached ${formatSafeDiffValue(field, actual)})`]
}

export function verifyArtifactManifestCards(manifestConfig: unknown, cards: CardsFile): boolean {
  if (!manifestConfig || typeof manifestConfig !== "object") return false
  const cfg = manifestConfig as Record<string, unknown>
  const contentDigest = cardsContentDigest(cards)
  const fullDigest = digestOf(cards)
  const cardsMatch = cfg.cardsDigest === fullDigest || cfg.cardsDigest === contentDigest
  if (!cardsMatch) return false
  if (cfg.contentDigest !== undefined && cfg.contentDigest !== contentDigest) return false
  if (cfg.cardCount !== undefined && cfg.cardCount !== cards.cards.length) return false
  if (cfg.snapshotId !== undefined && cfg.snapshotId !== cards.snapshotId) return false
  if (cfg.repo !== undefined && cfg.repo !== cards.repo) return false
  if (cfg.extractionMethod !== undefined && cfg.extractionMethod !== cards.method) return false
  if (cfg.schemaVersion !== undefined && cfg.schemaVersion !== cards.schemaVersion) return false
  return true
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
  if (contentMatches && digestOf(expectedConfig) === digestOf(stored.manifest.config)) {
    return { status: "hit" }
  }
  // Allow reading existing Fjord V1 artifacts written with settings.version = 1 and full cardsDigest.
  if (contentMatches && cards && isLegacyBuildConfigMatch(digestOf(cards), expectedConfig, stored.manifest.config)) {
    return { status: "hit", legacy: true }
  }
  const storedObj = stored.manifest.config as { settings?: { version?: unknown }, contentDigest?: unknown } | undefined
  const compareTarget =
    cards && storedObj && storedObj.contentDigest === undefined && storedObj.settings?.version === 1
      ? {
          settings: { ...expectedConfig.settings, version: 1 },
          cardsDigest: digestOf(cards),
          cardCount: expectedConfig.cardCount,
        }
      : expectedConfig
  const reasons = describeConfigMismatch(compareTarget, stored.manifest.config)
  if (!contentMatches) reasons.push("content (architecture.json / architecture.md digest)")
  const detail = reasons.length ? ` (${reasons.slice(0, 8).join("; ")})` : ""
  throw new Error(`Output differs from cached configuration or content${detail}. Choose a new directory.`)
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
  const contentDigest = cardsContentDigest(cards)
  const base = {
    settings,
    cardsDigest: contentDigest,
    contentDigest,
    cardCount: cards.cards.length,
    snapshotId: cards.snapshotId,
    repo: cards.repo,
    extractionMethod: cards.method,
    schemaVersion: cards.schemaVersion,
    parentDigest,
  }
  const publicationConfig = { ...base, publication: { promptDigest: digestOf(finalTask), version: 1 } }
  const config = { ...publicationConfig, splitOnFailure: true, declarationRefs: 2 }
  return { lines, code, settings, base, publicationConfig, config }
}

function toLegacyVerifyConfig<T extends { cardsDigest: string }>(config: T, cards: CardsFile) {
  const {
    contentDigest: _cd,
    snapshotId: _s,
    repo: _r,
    extractionMethod: _em,
    schemaVersion: _sv,
    ...rest
  } = config as T & {
    contentDigest?: unknown
    snapshotId?: unknown
    repo?: unknown
    extractionMethod?: unknown
    schemaVersion?: unknown
  }
  return { ...rest, cardsDigest: digestOf(cards) }
}

function isLegacyStoredVerifyConfig(storedConfig: unknown): boolean {
  if (!storedConfig || typeof storedConfig !== "object") return false
  return !("contentDigest" in storedConfig)
}

export function checkVerifyV2Cache(
  expectedConfig: ReturnType<typeof verifyV2CacheConfig>["config"],
  stored: { manifest: { config?: unknown, digest?: string }, result: unknown, markdown: string },
  cards?: CardsFile,
): { status: "hit", legacy?: true } {
  const contentMatches = digestOf({ result: stored.result, markdown: stored.markdown }) === stored.manifest.digest
  if (contentMatches && digestOf(expectedConfig) === digestOf(stored.manifest.config)) {
    return { status: "hit" }
  }
  const legacyCompare = cards && isLegacyStoredVerifyConfig(stored.manifest.config)
    ? toLegacyVerifyConfig(expectedConfig, cards)
    : null
  if (contentMatches && legacyCompare && digestOf(legacyCompare) === digestOf(stored.manifest.config)) {
    return { status: "hit", legacy: true }
  }
  const reasons = describeConfigMismatch(legacyCompare ?? expectedConfig, stored.manifest.config)
  if (!contentMatches) reasons.push("content (architecture.json / architecture.md digest)")
  const detail = reasons.length ? ` (${reasons.slice(0, 8).join("; ")})` : ""
  throw new Error(`Output mismatch${detail}. Choose another directory`)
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
  const contentDigest = cardsContentDigest(cards)
  const modelConfig = {
    settings,
    cardsDigest: contentDigest,
    contentDigest,
    cardCount: cards.cards.length,
    snapshotId: cards.snapshotId,
    repo: cards.repo,
    extractionMethod: cards.method,
    schemaVersion: cards.schemaVersion,
    parentDigest,
  }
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
  cards?: CardsFile,
): { status: "hit", legacy?: true } {
  const legacyCompare = cards && isLegacyStoredVerifyConfig(stored.manifest.config)
    ? toLegacyVerifyConfig(expectedConfig, cards)
    : null
  const configForLegacyDigest = legacyCompare ?? expectedConfig
  const digest = stored.result
    ? digestOf({ result: stored.result, markdown: stored.markdown })
    : digestOf({ config: configForLegacyDigest, markdown: stored.markdown, attempts: stored.manifest.attempts })
  const contentMatches = digest === stored.manifest.digest

  if (contentMatches && digestOf(expectedConfig) === digestOf(stored.manifest.config)) {
    return { status: "hit" }
  }
  if (contentMatches && legacyCompare && digestOf(legacyCompare) === digestOf(stored.manifest.config)) {
    return { status: "hit", legacy: true }
  }
  const reasons = describeConfigMismatch(legacyCompare ?? expectedConfig, stored.manifest.config)
  if (!contentMatches) reasons.push("content (architecture.json / architecture.md digest)")
  const detail = reasons.length ? ` (${reasons.slice(0, 8).join("; ")})` : ""
  throw new Error(`Output mismatch${detail}. Choose another directory`)
}
