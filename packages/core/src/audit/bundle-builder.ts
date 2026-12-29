import {
  AuditSchemaVersion,
  BundleCardSchema,
  BundlesFileSchema,
  CardsFileSchema,
  GraphsFileSchema,
  GoalsFileSchema,
  checkAuditArtifactLinks,
  type Bundle,
  type BundlesFile,
  type CardId,
  type CardsFile,
  type GraphsFile,
  type Goal,
  type GoalsFile,
  type ModelGatewayPort,
} from "@harness/protocol"
import { parseJsonObject } from "../util/json-object"
import { resolveBundleDirectory, writeBundlesFile } from "./bundle-file"

const rankedNodeIdsFrom = (value: Record<string, unknown>): string[] | undefined => {
  if (Object.keys(value).length !== 1 || !Array.isArray(value.rankedNodeIds)) return undefined
  if (!value.rankedNodeIds.every((nodeId) => typeof nodeId === "string" && nodeId.trim().length > 0)) return undefined
  return value.rankedNodeIds as string[]
}

type AuditCard = CardsFile["cards"][number]
type BundleReason = Bundle["cards"][number]["why"][number]

export interface BundleBuilderOptions {
  tokenBudget?: number
  rrfK?: number
  maxStateCardsPerVariable?: number
  maxStateDegree?: number
  maxOutputTokens?: number
}

export interface BundleBuilderDeps {
  gateway: ModelGatewayPort
  profileId: string
  model: string
  /** Parent of per-run output directories. Defaults to ./runs in the caller's working directory. */
  runsDir?: string
  options?: BundleBuilderOptions
}

export interface GraphRankDiagnostic {
  goalId: string
  graphName: string
  status: "succeeded" | "provider_error" | "invalid_response"
  rejectedNodeCount: number
}

export interface BundleBudgetOmission {
  goalId: string
  cardId: CardId
  reason: "token_budget"
}

export interface BundleBuilderDiagnostics {
  graphRanks: GraphRankDiagnostic[]
  budgetOmissions: BundleBudgetOmission[]
}

export interface BundleBuilderResult {
  artifact: BundlesFile
  diagnostics: BundleBuilderDiagnostics
}

export class BundleBudgetError extends Error {
  constructor(readonly goalId: string, readonly cardId: CardId, readonly tokenBudget: number) {
    super(`B2 cannot fit required focus card ${cardId} and its required context within ${tokenBudget} tokens`)
    this.name = "BundleBudgetError"
  }
}

interface GraphRankResult {
  graphName: string
  status: GraphRankDiagnostic["status"]
  nodeIds: string[]
  rejectedNodeCount: number
}

interface CardCandidate {
  score: number
}

interface GoalAssemblyResult {
  bundle: Bundle
  diagnostics: BundleBuilderDiagnostics
}

const Defaults = {
  tokenBudget: 4_096,
  rrfK: 1,
  maxStateCardsPerVariable: 5,
  maxStateDegree: 12,
  maxOutputTokens: 4_096,
} as const

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)]

const reasonOrder: Record<BundleReason["source"], number> = {
  focus: 0,
  graph: 1,
  state: 2,
  modifier: 3,
  header: 4,
}

const reasonKey = (reason: BundleReason): string => JSON.stringify(reason)

const compareReasons = (left: BundleReason, right: BundleReason): number => {
  const bySource = reasonOrder[left.source] - reasonOrder[right.source]
  return bySource || reasonKey(left).localeCompare(reasonKey(right))
}

const addReason = (reasons: Map<CardId, Map<string, BundleReason>>, id: CardId, reason: BundleReason): void => {
  const cardReasons = reasons.get(id) ?? new Map<string, BundleReason>()
  cardReasons.set(reasonKey(reason), reason)
  reasons.set(id, cardReasons)
}

const getGraphsForGoal = (goal: Goal, graphs: GraphsFile) => {
  const selectedNames = goal.graphNames.length === 0 ? undefined : new Set(goal.graphNames)
  return graphs.graphs.filter((graph) => selectedNames === undefined || selectedNames.has(graph.name))
}

const buildGraphNodeRankingRequest = (
  goal: Goal,
  graph: GraphsFile["graphs"][number],
  runId: string,
  profileId: string,
  stepIndex: number,
  maxOutputTokens: number,
) => ({
  runId,
  stepIndex,
  attemptIndex: 1,
  profileId,
  toolsDisabled: true,
  temperature: 0,
  maxOutputTokens,
  items: [
    {
      id: `b2-system-${goal.id}-${graph.name}`,
      turn: 0,
      type: "system_prompt" as const,
      isPinned: true,
      content: [
        "You rank existing code nodes for a bounded source context.",
        "Use only node IDs present in the supplied graph. Do not invent IDs or return scores.",
        "Rank the most useful nodes first. Return strict JSON only in this shape: {\"rankedNodeIds\":[\"node-id\"]}.",
        "Return an empty rankedNodeIds array when no node is relevant.",
      ].join("\n"),
    },
    {
      id: `b2-user-${goal.id}-${graph.name}`,
      turn: 0,
      type: "candidate_finding" as const,
      isPinned: true,
      content: JSON.stringify({
        goal: {
          id: goal.id,
          question: goal.question,
          steps: goal.steps.filter((step) => goal.targetSteps.includes(step.n)),
          focusCardIds: goal.focusCardIds,
        },
        graph: {
          name: graph.name,
          focus: graph.focus,
          nodes: graph.nodes,
          edges: graph.edges,
        },
      }),
    },
  ],
})

const rankGraphNodes = async (
  goal: Goal,
  graph: GraphsFile["graphs"][number],
  runId: string,
  stepIndex: number,
  deps: BundleBuilderDeps,
  maxOutputTokens: number,
  signal?: AbortSignal,
): Promise<GraphRankResult> => {
  const graphNodeIds = new Set(graph.nodes.map((node) => node.id))
  try {
    // Build and send the ranking request to the model gateway
    signal?.throwIfAborted()
    const request = buildGraphNodeRankingRequest(goal, graph, runId, deps.profileId, stepIndex, maxOutputTokens)
    const response = await deps.gateway.executeAttempt(request, signal)
    signal?.throwIfAborted()

    // Validate the response and extract ranked node IDs
    if (
      response === null ||
      response === undefined ||
      response.error ||
      response.content === undefined ||
      response.content === null
    ) {
      return { graphName: graph.name, status: "provider_error", nodeIds: [], rejectedNodeCount: 0 }
    }

    const parsed = parseJsonObject(response.content)
    const rankedNodeIds = parsed === undefined ? undefined : rankedNodeIdsFrom(parsed)
    if (rankedNodeIds === undefined) {
      return { graphName: graph.name, status: "invalid_response", nodeIds: [], rejectedNodeCount: 0 }
    }

    // Filter out any node IDs that are not present in the graph or are duplicates
    const seen = new Set<string>()
    let rejectedNodeCount = 0
    const nodeIds: string[] = []
    for (const id of rankedNodeIds) {
      if (!graphNodeIds.has(id) || seen.has(id)) {
        rejectedNodeCount += 1
        continue
      }
      seen.add(id)
      nodeIds.push(id)
    }
    return { graphName: graph.name, status: "succeeded", nodeIds, rejectedNodeCount }
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error
    return { graphName: graph.name, status: "provider_error", nodeIds: [], rejectedNodeCount: 0 }
  }
}

const validateOptions = (options: Required<BundleBuilderOptions>): void => {
  if (!Number.isSafeInteger(options.tokenBudget) || options.tokenBudget < 1) {
    throw new RangeError("tokenBudget must be a positive safe integer")
  }
  if (!Number.isFinite(options.rrfK) || options.rrfK < 0) throw new RangeError("rrfK must be finite and nonnegative")
  if (!Number.isSafeInteger(options.maxStateCardsPerVariable) || options.maxStateCardsPerVariable < 1) {
    throw new RangeError("maxStateCardsPerVariable must be a positive safe integer")
  }
  if (!Number.isSafeInteger(options.maxStateDegree) || options.maxStateDegree < 1) {
    throw new RangeError("maxStateDegree must be a positive safe integer")
  }
  if (!Number.isSafeInteger(options.maxOutputTokens) || options.maxOutputTokens < 1) {
    throw new RangeError("maxOutputTokens must be a positive safe integer")
  }
}

const ensureArtifactInputs = (input: { cards: unknown; graphs: unknown; goals: unknown }) => {
  const cards = CardsFileSchema.parse(input.cards)
  const graphs = GraphsFileSchema.parse(input.graphs)
  const goals = GoalsFileSchema.parse(input.goals)
  if (cards.repo !== graphs.repo || cards.repo !== goals.repo) {
    throw new Error("B2 inputs refer to different repositories")
  }
  const issues = checkAuditArtifactLinks({ cards, graphs, goals })
  if (issues.length > 0) {
    throw new Error(`B2 input links are invalid: ${issues.map((issue) => `${issue.file}.${issue.path}: ${issue.message}`).join("; ")}`)
  }
  return { cards, graphs, goals }
}

/** @internal Candidate scores stay in memory and out of the bundle artifact. */
export const buildCandidates = (
  goal: Goal,
  graphs: GraphsFile["graphs"],
  rankResults: GraphRankResult[],
  cardsById: Map<CardId, AuditCard>,
  rrfK: number,
) => {
  // Map graph names to their corresponding graph objects for quick lookup
  const graphByName = new Map(graphs.map((graph) => [graph.name, graph]))
  const successful = rankResults.filter((result) => result.status === "succeeded")
  const eligibleByCard = new Map<CardId, Set<string>>()
  for (const result of successful) {
    const graph = graphByName.get(result.graphName)!
    for (const node of graph.nodes) {
      for (const cardId of node.cardIds) {
        const eligible = eligibleByCard.get(cardId) ?? new Set<string>()
        eligible.add(graph.name)
        eligibleByCard.set(cardId, eligible)
      }
    }
  }

  // Build candidate scores based on graph rankings and focus cards
  const candidateById = new Map<CardId, CardCandidate>()
  const reasons = new Map<CardId, Map<string, BundleReason>>()
  for (const result of successful) {
    const graph = graphByName.get(result.graphName)!
    const rankByCard = new Map<CardId, { nodeId: string; rank: number }>()
    result.nodeIds.forEach((nodeId, index) => {
      const node = graph.nodes.find((entry) => entry.id === nodeId)!
      for (const cardId of node.cardIds) {
        const prior = rankByCard.get(cardId)
        if (!prior || index + 1 < prior.rank) rankByCard.set(cardId, { nodeId, rank: index + 1 })
      }
    })

    // Scoring: 1 / (rrfK + rank) / eligibleCount
    for (const [cardId, vote] of rankByCard) {
      const eligibleCount = eligibleByCard.get(cardId)?.size ?? 0
      if (eligibleCount === 0) continue
      const candidate = candidateById.get(cardId) ?? { score: 0 }
      candidate.score += 1 / (rrfK + vote.rank) / eligibleCount
      candidateById.set(cardId, candidate)
      addReason(reasons, cardId, { source: "graph", graph: graph.name, nodeId: vote.nodeId, rank: vote.rank })
    }
  }

  // Add scores for focus cards, which are always included in the bundle
  for (const cardId of unique(goal.focusCardIds)) {
    if (!cardsById.has(cardId)) continue
    const candidate = candidateById.get(cardId) ?? { score: 0 }
    candidate.score += 1 / (rrfK + 1)
    candidateById.set(cardId, candidate)
    addReason(reasons, cardId, { source: "focus" })
  }
  return { candidateById, reasons }
}

/** @internal */
export const addStatePivots = (
  candidateById: Map<CardId, CardCandidate>,
  reasons: Map<CardId, Map<string, BundleReason>>,
  cards: AuditCard[],
  options: Required<Pick<BundleBuilderOptions, "maxStateCardsPerVariable" | "maxStateDegree">>,
): void => {
  const cardById = new Map(cards.map((card) => [card.id, card]))
  const seeds = [...candidateById.entries()]
    .map(([id, candidate]) => ({ id, candidate, card: cardById.get(id)! }))
    .filter(({ card }) => card.kind === "function")
  const touchedStates = unique(seeds.flatMap(({ card }) => [...card.readsState, ...card.writesState])).sort()

  for (const stateVar of touchedStates) {
    const related = cards
      .filter((card) => card.kind === "function" && (card.readsState.includes(stateVar) || card.writesState.includes(stateVar)))
      .sort((left, right) => left.id.localeCompare(right.id))
    if (related.length > options.maxStateDegree) continue

    const seedIds = new Set(seeds.filter(({ card }) => card.readsState.includes(stateVar) || card.writesState.includes(stateVar)).map(({ id }) => id))
    for (const card of related.filter((entry) => seedIds.has(entry.id))) {
      if (card.writesState.includes(stateVar)) addReason(reasons, card.id, { source: "state", stateVar, role: "writer" })
      if (card.readsState.includes(stateVar)) addReason(reasons, card.id, { source: "state", stateVar, role: "reader" })
    }

    const capacity = Math.max(0, options.maxStateCardsPerVariable - seedIds.size)
    if (capacity === 0) continue
    const seedScore = Math.max(0, ...[...seedIds].map((id) => candidateById.get(id)?.score ?? 0))
    const degreeFactor = 1 / Math.sqrt(Math.max(1, related.length))
    const writers = related.filter((card) => card.writesState.includes(stateVar) && !seedIds.has(card.id))
    const readers = related.filter((card) => card.readsState.includes(stateVar) && !seedIds.has(card.id))
    const orderedPivots = unique([
      ...writers.sort((left, right) => (candidateById.get(right.id)?.score ?? 0) - (candidateById.get(left.id)?.score ?? 0) || left.id.localeCompare(right.id)),
      ...readers.sort((left, right) => (candidateById.get(right.id)?.score ?? 0) - (candidateById.get(left.id)?.score ?? 0) || left.id.localeCompare(right.id)),
    ])
    for (const card of orderedPivots.slice(0, capacity)) {
      const role = card.writesState.includes(stateVar) ? "writer" : "reader"
      const pivotScore = seedScore * (role === "writer" ? 1 : 0.7) * degreeFactor
      const candidate = candidateById.get(card.id) ?? { score: 0 }
      candidate.score = Math.max(candidate.score, pivotScore)
      candidateById.set(card.id, candidate)
      addReason(reasons, card.id, { source: "state", stateVar, role })
    }
  }

  for (const [functionId, candidate] of candidateById) {
    const card = cardById.get(functionId)
    if (!card || card.kind !== "function") continue
    const stateReasons = [...(reasons.get(functionId)?.values() ?? [])].filter((reason) => reason.source === "state")
    for (const modifierId of card.modifiers) {
      addReason(reasons, modifierId, { source: "modifier" })
      for (const stateReason of stateReasons) {
        if (stateReason.source === "state") {
          addReason(reasons, modifierId, { source: "state", stateVar: stateReason.stateVar, role: "guard" })
        }
      }
      const modifier = candidateById.get(modifierId) ?? { score: 0 }
      modifier.score = Math.max(modifier.score, candidate.score)
      candidateById.set(modifierId, modifier)
    }
  }
}

const buildGoalBundle = (
  goal: Goal,
  cardsFile: CardsFile,
  graphs: GraphsFile["graphs"],
  rankResults: GraphRankResult[],
  options: Required<BundleBuilderOptions>,
): GoalAssemblyResult => {
  const cardsById = new Map(cardsFile.cards.map((card) => [card.id, card]))
  const { candidateById, reasons } = buildCandidates(goal, graphs, rankResults, cardsById, options.rrfK)
  addStatePivots(candidateById, reasons, cardsFile.cards, options)

  const headersByContract = new Map<string, AuditCard>()
  const contractKey = (card: AuditCard) => `${card.file}:${card.contract}`
  for (const card of cardsFile.cards) if (card.kind === "header") headersByContract.set(contractKey(card), card)
  const dependenciesFor = (cardId: CardId): CardId[] => {
    const card = cardsById.get(cardId)
    if (!card) throw new Error(`B2 candidate card is missing: ${cardId}`)
    if (card.kind === "header") return [cardId]
    const header = headersByContract.get(contractKey(card))
    if (!header) throw new Error(`B2 requires a header card for selected contract ${card.contract}`)
    const dependencies = [cardId, ...(card.kind === "function" ? card.modifiers : []), header.id]
    for (const modifierId of card.kind === "function" ? card.modifiers : []) {
      addReason(reasons, modifierId, { source: "modifier" })
    }
    addReason(reasons, header.id, { source: "header" })
    return unique(dependencies)
  }

  // A graph's first node may also be considered in the score-ordered pass.
  const budgetOmissions = new Map<CardId, BundleBudgetOmission>()
  const selectedIds = new Set<CardId>()
  const selectedOrder: CardId[] = []
  let tokenEstimate = 0

  const include = (cardId: CardId, required: boolean): boolean => {
    const group = dependenciesFor(cardId)
    const pending = group.filter((id) => !selectedIds.has(id))
    const groupTokens = pending.reduce((sum, id) => sum + cardsById.get(id)!.tokenEstimate, 0)
    if (tokenEstimate + groupTokens > options.tokenBudget) {
      if (required) throw new BundleBudgetError(goal.id, cardId, options.tokenBudget)
      budgetOmissions.set(cardId, { goalId: goal.id, cardId, reason: "token_budget" })
      return false
    }
    for (const id of pending) {
      if (!reasons.has(id) || reasons.get(id)!.size === 0) {
        const card = cardsById.get(id)!
        addReason(reasons, id, { source: card.kind === "header" ? "header" : "modifier" })
      }
      selectedIds.add(id)
      selectedOrder.push(id)
      tokenEstimate += cardsById.get(id)!.tokenEstimate
    }
    return true
  }

  for (const cardId of unique(goal.focusCardIds)) include(cardId, true)

  const graphByName = new Map(graphs.map((graph) => [graph.name, graph]))
  for (const result of rankResults.filter((entry) => entry.status === "succeeded")) {
    const graph = graphByName.get(result.graphName)!
    const firstNodeId = result.nodeIds[0]
    if (!firstNodeId) continue
    const firstNode = graph.nodes.find((node) => node.id === firstNodeId)!
    for (const cardId of [...firstNode.cardIds].sort()) include(cardId, false)
  }

  const sortedCandidates = [...candidateById.entries()]
    .filter(([id]) => !selectedIds.has(id))
    .map(([id, candidate]) => ({ id, candidate }))
    .sort((left, right) => right.candidate.score - left.candidate.score || left.id.localeCompare(right.id))
  for (const entry of sortedCandidates) include(entry.id, false)

  const bundledCards = selectedOrder.map((id) => ({
    id,
    why: [...(reasons.get(id)?.values() ?? [])].sort(compareReasons),
  }))
  const parsedCards = bundledCards.map((card) => BundleCardSchema.parse(card))
  const stateRows = new Map<string, { writers: Set<CardId>; readers: Set<CardId>; guards: Set<CardId> }>()
  for (const id of selectedOrder) {
    const card = cardsById.get(id)!
    if (card.kind !== "function") continue
    const states = unique([...card.readsState, ...card.writesState]).sort()
    for (const stateVar of states) {
      const row = stateRows.get(stateVar) ?? { writers: new Set<CardId>(), readers: new Set<CardId>(), guards: new Set<CardId>() }
      if (card.writesState.includes(stateVar)) row.writers.add(card.id)
      if (card.readsState.includes(stateVar)) row.readers.add(card.id)
      for (const modifierId of card.modifiers) if (selectedIds.has(modifierId)) row.guards.add(modifierId)
      stateRows.set(stateVar, row)
    }
  }
  const bundle: Bundle = {
    goalId: goal.id,
    cards: parsedCards,
    stateTable: [...stateRows.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([stateVar, row]) => ({
        stateVar,
        writers: [...row.writers].sort(),
        readers: [...row.readers].sort(),
        guards: [...row.guards].sort(),
      })),
    tokenEstimate,
    tokenBudget: options.tokenBudget,
  }
  return {
    bundle: BundlesFileSchema.shape.bundles.element.parse(bundle),
    diagnostics: { graphRanks: [], budgetOmissions: [...budgetOmissions.values()] },
  }
}

/** Builds and saves the validated B2 artifact to runs/<runId>/bundles.json. */
export const buildAuditBundles = async (
  input: { cards: unknown; graphs: unknown; goals: unknown },
  deps: BundleBuilderDeps,
  signal?: AbortSignal,
): Promise<BundleBuilderResult> => {
  // Validate required dependencies
  if (!deps.profileId.trim() || !deps.model.trim()) throw new Error("B2 model profile and model name are required")
  const artifacts = ensureArtifactInputs(input)
  const directory = resolveBundleDirectory(artifacts.cards.runId, deps.runsDir)
  const options: Required<BundleBuilderOptions> = { ...Defaults, ...deps.options }
  validateOptions(options)

  // Initialization
  const graphRanks: GraphRankDiagnostic[] = []
  const budgetOmissions: BundleBudgetOmission[] = []
  const bundles: Bundle[] = []
  let stepIndex = 1

  // Rank each goal's graphs and assemble bundles
  for (const goal of artifacts.goals.goals) {
    // Rank every selected graph independently.
    signal?.throwIfAborted()
    const graphs = getGraphsForGoal(goal, artifacts.graphs)
    const results = await Promise.all(
      graphs.map((graph) => rankGraphNodes(goal, graph, artifacts.goals.runId, stepIndex++, deps, options.maxOutputTokens, signal)),
    )
    graphRanks.push(...results.map(({ graphName, status, rejectedNodeCount }) => ({
      goalId: goal.id,
      graphName,
      status,
      rejectedNodeCount,
    })))

    // RRF + IVF scoring and State Pivoting
    const assembled = buildGoalBundle(goal, artifacts.cards, graphs, results, options)
    bundles.push(assembled.bundle)
    budgetOmissions.push(...assembled.diagnostics.budgetOmissions)
  }

  const graphRankFailureCount = graphRanks.filter((rank) => rank.status !== "succeeded").length
  const artifact = BundlesFileSchema.parse({
    schemaVersion: AuditSchemaVersion,
    runId: artifacts.cards.runId,
    snapshotId: artifacts.cards.snapshotId,
    repo: artifacts.cards.repo,
    producer: {
      stage: "gather",
      model: deps.model,
      flags: {
        tokenBudget: options.tokenBudget,
        rrfK: options.rrfK,
        maxStateCardsPerVariable: options.maxStateCardsPerVariable,
        maxStateDegree: options.maxStateDegree,
        maxOutputTokens: options.maxOutputTokens,
        graphRankFailureCount,
      },
    },
    bundles,
  })
  const issues = checkAuditArtifactLinks({ ...artifacts, bundles: artifact })
  if (issues.length > 0) {
    throw new Error(`B2 output links are invalid: ${issues.map((issue) => `${issue.file}.${issue.path}: ${issue.message}`).join("; ")}`)
  }

  await writeBundlesFile(directory, artifact, signal)
  return { artifact, diagnostics: { graphRanks, budgetOmissions } }
}
