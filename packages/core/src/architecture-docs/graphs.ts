import {
  GraphsFileSchema,
  checkAuditArtifactLinks,
  type CardsFile,
  type GraphsFile,
} from "@harness/protocol"

import { checkGraphs } from "../audit/graph/graph-check"
import { digestOf } from "../util/digest"
import { cardsContentDigest } from "./cache"
import type { View } from "./views"

type Scalar = string | number | boolean | null

export type GraphHandoffSettings = Record<string, unknown>

export interface GraphHandoffResult {
  views: View[]
  usage?: unknown
  attempts?: unknown
  telemetry?: unknown
}

export interface GraphHandoffConfig {
  artifactSchemaVersion: 1
  producer: Producer
  settings: Record<string, Scalar>
  limits: Record<string, Scalar>
  generation: Record<string, Scalar>
  prompt: { version: number | null, digest: string | null }
  mergeVersion: 1
  extractionMethod: CardsFile["method"]
  inputDigest: string
  cardsDigest: string
  cardCount: number
  snapshotId: string
  repo: string
  telemetry: {
    status: "completed" | "failed"
    stopReason: string
    totalModelCalls: number
    retryCount: number
    usage: { promptTokens: number, completionTokens: number, totalTokens: number, costUsd: number | null }
    views: Array<Record<string, Scalar | Array<Record<string, Scalar>>>>
  }
}

const SettingsKeys = [
  "maxGraphs",
  "rounds",
  "maxRepairs",
  "temperature",
  "version",
  "reviewVersion",
  "extractionVersion",
  "promptDigest",
  "model",
  "provider",
  "endpointDigest",
  "context",
  "output",
  "timeoutMs",
  "outputField",
  "effort",
  "inputPrice",
  "outputPrice",
  "slither",
  "verifyEvidence",
  "reviewer",
] as const

const FlagKeys = [
  "maxGraphs",
  "rounds",
  "maxRepairs",
  "temperature",
  "version",
  "reviewVersion",
  "extractionVersion",
  "promptDigest",
  "provider",
  "endpointDigest",
  "effort",
  "slither",
  "verifyEvidence",
  "reviewer",
] as const

const LimitKeys = ["maxGraphs", "rounds", "maxRepairs", "context", "output", "timeoutMs"] as const
const GenerationKeys = [
  "model",
  "provider",
  "endpointDigest",
  "temperature",
  "effort",
  "output",
  "outputField",
  "inputPrice",
  "outputPrice",
] as const

const RoundKeys = [
  "round",
  "nodesBefore",
  "nodesAfter",
  "edgesBefore",
  "edgesAfter",
  "isolatedBefore",
  "isolatedAfter",
  "addedComponents",
  "addedRelationships",
  "duplicateUpdates",
] as const

type SanitizedSettings = Partial<Record<(typeof SettingsKeys)[number], Scalar>>
type Producer = GraphsFile["producer"]

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function isScalar(value: unknown): value is Scalar {
  return value === null || typeof value === "string" || typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
}

function compareText(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}

function sanitizeSettings(raw: GraphHandoffSettings | undefined): SanitizedSettings {
  const out: SanitizedSettings = {}
  if (!isRecord(raw)) return out
  for (const key of SettingsKeys) {
    if (isScalar(raw[key])) out[key] = raw[key] as Scalar
  }
  return out
}

function pick(source: object, keys: readonly string[]) {
  const out: Record<string, Scalar> = {}
  const values = source as Record<string, unknown>
  for (const key of keys) {
    const value = values[key]
    if (isScalar(value)) out[key] = value
  }
  return out
}

function graphProducer(cards: CardsFile, settings: SanitizedSettings): Producer {
  const model = typeof settings.model === "string" && settings.model ? settings.model : undefined
  return {
    stage: "graph",
    ...(model ? { model } : {}),
    flags: {
      ...pick(settings, FlagKeys),
      slither: settings.slither === true,
      verifyEvidence: settings.verifyEvidence === true,
      mergeVersion: 1,
      extractionMethod: cards.method,
    },
  }
}

function sourceCardIds(cards: CardsFile, sources: number[], path: string): string[] {
  const ids = new Set<string>()
  sources.forEach((source, index) => {
    if (!Number.isInteger(source) || source < 1 || source > cards.cards.length) {
      throw new Error(`Invalid graphs.json at ${path}.${index}`)
    }
    ids.add(cards.cards[source - 1]!.id)
  })
  return [...ids].sort(compareText)
}

function toProtocolGraph(cards: CardsFile, view: View, graphIndex: number) {
  const nodes = view.components
    .map((component, nodeIndex) => ({
      id: component.id,
      type: "component",
      title: component.title,
      cardIds: sourceCardIds(cards, component.sources, `graphs.${graphIndex}.nodes.${nodeIndex}.cardIds`),
    }))
    .sort((a, b) => compareText(a.id, b.id))
  const edges = view.links
    .map((link, edgeIndex) => ({
      from: link.from,
      to: link.to,
      type: link.relation,
      cardIds: sourceCardIds(cards, link.sources, `graphs.${graphIndex}.edges.${edgeIndex}.cardIds`),
    }))
    .sort((a, b) => compareText(a.from, b.from) || compareText(a.to, b.to) || compareText(a.type, b.type))
  return { name: view.name, focus: view.focus, nodes, edges }
}

export function exportGraphs(
  cards: CardsFile,
  views: View[],
  settings: GraphHandoffSettings = {},
): GraphsFile {
  const sanitized = sanitizeSettings(settings)
  const parsed = GraphsFileSchema.safeParse({
    schemaVersion: 1,
    runId: cards.runId,
    snapshotId: cards.snapshotId,
    repo: cards.repo,
    producer: graphProducer(cards, sanitized),
    graphs: views.map((view, index) => toProtocolGraph(cards, view, index)),
  })
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path.join(".") || "graphs"
    throw new Error(`Invalid graphs.json at ${path}`)
  }
  const [issue] = checkAuditArtifactLinks({ cards, graphs: parsed.data })
  if (issue) throw new Error(`Invalid graphs.json at ${issue.path}`)
  checkGraphs(cards, parsed.data)
  return parsed.data
}

function usageOf(raw: unknown) {
  const usage = isRecord(raw) ? raw : {}
  const number = (key: "promptTokens" | "completionTokens" | "totalTokens") =>
    typeof usage[key] === "number" && Number.isFinite(usage[key]) ? usage[key] : 0
  return {
    promptTokens: number("promptTokens"),
    completionTokens: number("completionTokens"),
    totalTokens: number("totalTokens"),
    costUsd: typeof usage.costUsd === "number" && Number.isFinite(usage.costUsd) ? usage.costUsd : null,
  }
}

function roundOfAttempts(result: GraphHandoffResult, viewName: string): number {
  if (!Array.isArray(result.attempts)) return 0
  let maxRound = 0
  const prefix = viewName + "/"
  for (const attempt of result.attempts) {
    if (!isRecord(attempt) || typeof attempt.phase !== "string" || !attempt.phase.startsWith(prefix)) continue
    const round = Number(attempt.phase.slice(prefix.length))
    if (Number.isInteger(round) && round > maxRound) maxRound = round
  }
  return maxRound
}

function viewTelemetryOf(result: GraphHandoffResult) {
  const telemetry = isRecord(result.telemetry) ? result.telemetry : undefined
  const saved = Array.isArray(telemetry?.views) ? telemetry.views.filter(isRecord) : []
  if (saved.length) {
    return saved.map((view) => ({
      name: typeof view.name === "string" ? view.name : "",
      roundsExecuted: typeof view.roundsExecuted === "number" && Number.isFinite(view.roundsExecuted) ? view.roundsExecuted : 0,
      stopReason: typeof view.stopReason === "string" ? view.stopReason : "completed",
      ...(Array.isArray(view.rounds)
        ? { rounds: view.rounds.filter(isRecord).map((round) => pick(round, RoundKeys)) }
        : {}),
    }))
  }
  return result.views.map((view) => ({
    name: view.name,
    roundsExecuted: roundOfAttempts(result, view.name),
    stopReason: "completed",
  }))
}

function telemetryOf(result: GraphHandoffResult) {
  const telemetry = isRecord(result.telemetry) ? result.telemetry : undefined
  const attempts = Array.isArray(result.attempts) ? result.attempts : []
  const retries = attempts.filter((attempt) => isRecord(attempt) && typeof attempt.retry === "number" && attempt.retry > 0).length
  return {
    status: telemetry?.status === "failed" ? "failed" as const : "completed" as const,
    stopReason: typeof telemetry?.stopReason === "string" ? telemetry.stopReason : "completed",
    totalModelCalls: typeof telemetry?.totalModelCalls === "number" && Number.isFinite(telemetry.totalModelCalls)
      ? telemetry.totalModelCalls
      : attempts.length,
    retryCount: typeof telemetry?.retryCount === "number" && Number.isFinite(telemetry.retryCount)
      ? telemetry.retryCount
      : retries,
    usage: usageOf(telemetry?.totalUsage ?? result.usage),
    views: viewTelemetryOf(result),
  }
}

export function createGraphHandoff(
  cards: CardsFile,
  result: GraphHandoffResult,
  settings: GraphHandoffSettings = {},
) {
  const sanitized = sanitizeSettings(settings)
  const graphs = exportGraphs(cards, result.views, settings)
  const promptVersion = typeof sanitized.reviewVersion === "number"
    ? sanitized.reviewVersion
    : typeof sanitized.version === "number" ? sanitized.version : null
  const config: GraphHandoffConfig = {
    artifactSchemaVersion: 1,
    producer: graphs.producer,
    settings: { ...sanitized } as Record<string, Scalar>,
    limits: pick(sanitized, LimitKeys),
    generation: pick(sanitized, GenerationKeys),
    prompt: {
      version: promptVersion,
      digest: typeof sanitized.promptDigest === "string" ? sanitized.promptDigest : null,
    },
    mergeVersion: 1,
    extractionMethod: cards.method,
    inputDigest: cardsContentDigest(cards),
    cardsDigest: digestOf(cards),
    cardCount: cards.cards.length,
    snapshotId: cards.snapshotId,
    repo: cards.repo,
    telemetry: telemetryOf(result),
  }
  const base = {
    runId: cards.runId,
    snapshotId: cards.snapshotId,
    repo: cards.repo,
    graph: config,
  }
  const manifest = { ...base, digest: digestOf({ cards, graphs, ...base }) }
  const coverage = checkGraphs(cards, graphs)
  return { graphs, manifest, coverage }
}

export type GraphHandoff = ReturnType<typeof createGraphHandoff>
