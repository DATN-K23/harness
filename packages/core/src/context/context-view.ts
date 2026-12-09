import type { ContextItem, ContextPolicy, ModelAttemptRequest, ObservedPrompt, PrepareResult, TokenUsage } from "@harness/protocol"
import { estimateTokens } from "./token-estimator"

/**
 * The context window every provider is judged with (docs/tv2-context-research-and-plan.md, D1): the smallest window
 * among the commercial models considered (200k), counted with o200k. A model's own limit is only a safety check.
 */
export const SharedContextWindowTokens = 200_000

/** The instruction sent with the items a compaction summarizes. */
export const CompactionSummaryPrompt = "Summarize these context items, keeping every finding and file reference."

/** Counts the tokens of a text; each engine passes its own (characters over four, or the o200k tokenizer). */
export type CountTokens = (text: string) => number

type Transformation = NonNullable<PrepareResult["transformations"]>[number]

const countItems = (items: readonly ContextItem[], count: CountTokens) =>
  items.reduce((total, item) => total + count(item.content), 0)

const maskNote = (item: ContextItem) => {
  const meta = item.toolMeta
  const range = meta?.lineRange === undefined ? "" : ` lines ${meta.lineRange[0]}-${meta.lineRange[1]}`
  const where = meta?.filePath === undefined ? "" : ` for ${meta.filePath}${range}`
  const lines = item.content.split("\n").length
  return `[earlier ${meta?.toolName ?? "tool"} result${where} hidden to save context (${lines} lines); call the tool again if you need it]`
}

/**
 * With `enableObsMasking`, every unpinned tool result behind the newest `recentWindowTokens` of context is replaced by
 * a one-line note naming what it held. The history itself is unchanged: each request derives its view from it again.
 */
export const maskOldToolResults = (
  items: readonly ContextItem[],
  policy: ContextPolicy,
  count: CountTokens = estimateTokens,
): ContextItem[] => {
  if (!policy.flags.enableObsMasking) return [...items]
  let newer = 0
  return items
    .toReversed()
    .map((item) => {
      const old = newer >= policy.recentWindowTokens
      newer += count(item.content)
      if (!old || item.isPinned || item.type !== "tool_result") return item
      const content = maskNote(item)
      return content.length < item.content.length ? { ...item, content } : item
    })
    .toReversed()
}

/** Why an overflow reduction hid a tool result; each is reported as the transformation of the same name. */
export type ReductionAction = "superseded" | "dropped_empty" | "masked"

const readRange = (item: ContextItem) =>
  item.type === "tool_result" && item.toolMeta?.toolName === "read_file" && item.toolMeta.isError !== true &&
  item.toolMeta.filePath !== undefined && item.toolMeta.lineRange !== undefined
    ? { filePath: item.toolMeta.filePath, from: item.toolMeta.lineRange[0], to: item.toolMeta.lineRange[1] }
    : undefined

/** A failed call, or a search that found nothing: hiding it loses nothing the model can use. */
const isEmptyResult = (item: ContextItem) =>
  item.toolMeta?.isError === true ||
  (item.toolMeta?.toolName === "grep" && item.content.startsWith("No matches for")) ||
  (item.toolMeta?.toolName === "glob" && item.content.startsWith("No files match"))

const reductionNote = (item: ContextItem, action: ReductionAction) => {
  const tool = item.toolMeta?.toolName ?? "tool"
  if (action === "masked") return maskNote(item)
  if (action === "superseded") {
    const range = readRange(item)
    const where = range === undefined ? "" : ` for ${range.filePath} lines ${range.from}-${range.to}`
    return `[earlier ${tool} result${where} hidden: a later read in this conversation covers these lines]`
  }
  return item.toolMeta?.isError === true ? `[earlier failed ${tool} call hidden]` : `[earlier ${tool} result with no matches hidden]`
}

/**
 * Overflow-only reduction (`ContextPolicy.reductionTarget`). A request goes unchanged while its estimate stays within
 * the threshold. Past it, in one batch: tool results a later read covers (`enableSupersedeReads`), failed calls
 * (`enableDropEmpty`), then the oldest tool results (`enableObsMasking`) are hidden behind a one-line note until the
 * estimate is within the target. Pinned items and the newest `recentWindowTokens` are never hidden, and a result is
 * hidden whole, never cut: a half-read function can lose exactly the guard that decides a claim.
 *
 * The decision is a function of the history alone, so a worker that takes a run over prepares exactly what the first
 * one sent: the steps are replayed in order (the items of turns up to each step), each hiding what it must on top of
 * what earlier steps hid. What one step hid therefore stays hidden, and the request changes only when it passes the
 * threshold again, which keeps the prefix a provider caches stable in between. The history itself is unchanged.
 *
 * Each step's estimate is the local count of its items plus `overhead` (the rest of the request: tool definitions,
 * message framing). With `observedPrompts`, the provider's real prompt count of the latest earlier step anchors it:
 * the estimate becomes that real count plus what the local count says changed since, as the calibrated estimate does.
 * Those counts are persisted with each attempt, so a takeover anchors on the same figures. A history a compaction
 * rewrote no longer matches the requests those counts describe, so it is counted locally.
 */
export const reduceOnOverflow = (input: {
  items: readonly ContextItem[]
  policy: ContextPolicy
  count: CountTokens
  /** Tokens of the request beyond its items' contents. */
  overhead: number
  threshold: number
  target: number
  observedPrompts?: readonly ObservedPrompt[]
}): { view: ContextItem[]; actions: Map<string, ReductionAction> } => {
  const { items, policy } = input
  const rewritten = items.some((item) => item.type === "compaction_summary")
  const observed = rewritten ? [] : [...(input.observedPrompts ?? [])].sort((a, b) => a.stepIndex - b.stepIndex)
  /** Local size of the request each replayed step sent, by the last turn it held. */
  const sent: Array<{ turn: number; local: number }> = []
  /** Real minus local count for the request of the step that last reported one before step `step`. */
  const correctionFor = (step: number) => {
    const anchor = observed.filter((entry) => entry.stepIndex < step).at(-1)
    if (anchor === undefined) return 0
    // The request of step s holds the items of the turns before s.
    const local = sent.filter((entry) => entry.turn < anchor.stepIndex).at(-1)?.local
    return local === undefined ? 0 : anchor.promptTokens - local
  }
  const actions = new Map<string, ReductionAction>()
  const sizes = new Map<string, number>()
  const sizeOf = (item: ContextItem) => {
    const known = sizes.get(item.id)
    if (known !== undefined) return known
    const size = input.count(item.content)
    sizes.set(item.id, size)
    return size
  }
  const noteSizes = new Map<string, number>()
  const saving = (item: ContextItem, action: ReductionAction) => {
    const key = `${action}:${item.id}`
    if (!noteSizes.has(key)) noteSizes.set(key, input.count(reductionNote(item, action)))
    return sizeOf(item) - noteSizes.get(key)!
  }
  const hiddenSize = (item: ContextItem) => {
    const action = actions.get(item.id)
    return action === undefined ? sizeOf(item) : sizeOf(item) - saving(item, action)
  }
  const localSize = (prefix: readonly ContextItem[]) => input.overhead + prefix.reduce((total, item) => total + hiddenSize(item), 0)
  const reduceStep = (prefix: readonly ContextItem[], step: number) => {
    let estimate = localSize(prefix) + correctionFor(step)
    if (estimate <= input.threshold) return
    const recent = new Set<string>()
    let recentTokens = 0
    for (const item of prefix.toReversed()) {
      if (recentTokens >= policy.recentWindowTokens) break
      recent.add(item.id)
      recentTokens += sizeOf(item)
    }
    const hideable = prefix
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.type === "tool_result" && !item.isPinned && !recent.has(item.id) && !actions.has(item.id))
    const superseded = (item: ContextItem, index: number) => {
      const range = readRange(item)
      if (range === undefined) return false
      return prefix.slice(index + 1).some((later) => {
        const other = readRange(later)
        return other !== undefined && other.filePath === range.filePath && other.from <= range.from && other.to >= range.to
      })
    }
    const hide = (item: ContextItem, action: ReductionAction) => {
      const saved = saving(item, action)
      if (saved <= 0) return
      actions.set(item.id, action)
      estimate -= saved
    }
    // Results that carry nothing the model can still use go first, all of them; the oldest only until the target.
    const rest: ContextItem[] = []
    for (const { item, index } of hideable) {
      if (policy.flags.enableSupersedeReads && superseded(item, index)) hide(item, "superseded")
      else if (policy.flags.enableDropEmpty && isEmptyResult(item)) hide(item, "dropped_empty")
      else rest.push(item)
    }
    if (!policy.flags.enableObsMasking) return
    for (const item of rest) {
      if (estimate <= input.target) break
      hide(item, "masked")
    }
  }
  // Replay each step's request: the items of every turn up to it, in history order (step t + 1 sends turns 0..t).
  const turns = [...new Set(items.map((item) => item.turn))].sort((a, b) => a - b)
  for (const turn of turns) {
    const prefix = items.filter((item) => item.turn <= turn)
    reduceStep(prefix, turn + 1)
    sent.push({ turn, local: localSize(prefix) })
  }
  return {
    view: items.map((item) => {
      const action = actions.get(item.id)
      return action === undefined ? item : { ...item, content: reductionNote(item, action) }
    }),
    actions,
  }
}

/** Reports each hidden item once, as a transformation, not on every later step that still hides it. */
export class MaskReport {
  private readonly reported = new Set<string>()

  constructor(private readonly count: CountTokens) {}

  newlyMasked(
    history: readonly ContextItem[],
    view: readonly ContextItem[],
    actions?: ReadonlyMap<string, ReductionAction>,
  ): Transformation[] {
    return view.flatMap((item, index) => {
      const original = history[index]!
      if (item === original || this.reported.has(item.id)) return []
      this.reported.add(item.id)
      return [{
        action: actions?.get(item.id) ?? ("masked" as const),
        targetItemId: item.id,
        tokensBefore: this.count(original.content),
        tokensAfter: this.count(item.content),
        replacementNote: item.content,
      }]
    })
  }
}

/** What a ready request held, so the provider's real prompt count for it can anchor the next estimate. */
interface SentShape {
  itemIds: string[]
  /** Tokens of each item as sent, so a later change to it (masking) can be added to the real count. */
  itemTokens: number[]
  toolTokens: number
}

/**
 * The `calibrated` estimate: the provider's real prompt count of the last request plus a local count of what changed
 * since (items appended, earlier items now sent shorter, the difference in tool definitions). Undefined without a real
 * count, or when the items no longer extend that request (a compaction replaced some), so the engine falls back to its
 * own count. The real count also holds any prompt a router adds; only the first request, counted locally, misses it.
 * (9router's cx/* route adds the Codex CLI prompt, ~2,500 tokens, only to requests without a system message, which a
 * Judge request always has; measured 2026-11-21.)
 */
export class PromptCalibration {
  /** The last ready request, waiting for its real usage in `record`. */
  private pending: SentShape | undefined
  /** The latest request whose real prompt count the provider reported. */
  private anchor: (SentShape & { promptTokens: number }) | undefined

  constructor(private readonly count: CountTokens) {}

  /** Tokens of the tool definitions a request sends; a request with tools disabled sends none. */
  private toolTokens(request: ModelAttemptRequest | undefined) {
    return request?.tools === undefined || request.toolsDisabled === true ? 0 : this.count(JSON.stringify(request.tools))
  }

  /** A new `prepare` starts: a request that never reached the provider leaves nothing to anchor. */
  begin() {
    this.pending = undefined
  }

  estimate(view: readonly ContextItem[], request: ModelAttemptRequest | undefined): number | undefined {
    const anchor = this.anchor
    if (anchor === undefined || anchor.itemIds.length > view.length) return undefined
    if (anchor.itemIds.some((id, index) => view[index]?.id !== id)) return undefined
    const changed = anchor.itemTokens.reduce((sum, tokens, index) => sum + this.count(view[index]!.content) - tokens, 0)
    const appended = countItems(view.slice(anchor.itemIds.length), this.count)
    return Math.max(0, anchor.promptTokens + changed + appended + this.toolTokens(request) - anchor.toolTokens)
  }

  /** The engine returned `ready` for this view; its real usage arrives in `record`. */
  sent(view: readonly ContextItem[], request: ModelAttemptRequest | undefined) {
    this.pending = {
      itemIds: view.map((item) => item.id),
      itemTokens: view.map((item) => this.count(item.content)),
      toolTokens: this.toolTokens(request),
    }
  }

  /**
   * Anchors on the real usage. Usage of a compaction call has no pending shape (its prepare was not ready), so it never
   * becomes the anchor. Without the sent request, what the runner adds after `prepare` stays in the anchor and the next
   * estimate runs a few hundred tokens high.
   */
  record(usage: TokenUsage | null, sent: ModelAttemptRequest | undefined) {
    if (this.pending !== undefined && usage !== null && usage.promptTokens > 0) {
      const prepared = new Set(this.pending.itemIds)
      // Items the runner added after `prepare` (a forced step's instruction) are in the real count but not in the
      // history the next request extends, so they leave the anchor; its tools are the ones really sent.
      const added = sent === undefined ? 0 : countItems(sent.items.filter((item) => !prepared.has(item.id)), this.count)
      this.anchor = {
        ...this.pending,
        toolTokens: sent === undefined ? this.pending.toolTokens : this.toolTokens(sent),
        promptTokens: Math.max(0, usage.promptTokens - added),
      }
    }
    this.pending = undefined
  }
}

/**
 * The items an LLM compaction should summarize, or none when it cannot help: unpinned items behind the newest
 * `recentWindowTokens`, with each tool call and its result taken together or not at all (the recent window can split a
 * pair, and a result left without its call is history no provider request can carry). None either when even an empty
 * summary would leave the request over the threshold (a window too small for `recentWindowTokens`).
 */
export const selectItemsToSummarize = (input: {
  history: readonly ContextItem[]
  view: readonly ContextItem[]
  policy: ContextPolicy
  estimate: number
  threshold: number
  count: CountTokens
}): ContextItem[] => {
  const recent = new Set<string>()
  let recentTokens = 0
  for (const item of input.history.toReversed()) {
    if (recentTokens >= input.policy.recentWindowTokens) break
    recent.add(item.id)
    recentTokens += input.count(item.content)
  }
  const older = input.history.filter((item) => !item.isPinned && !recent.has(item.id))
  const candidates = new Set(older.map((item) => item.id))
  const split = new Set(
    input.history
      .filter((item) => item.toolMeta !== undefined && !candidates.has(item.id))
      .map((item) => item.toolMeta!.callId),
  )
  const chosen = older.filter((item) => item.toolMeta === undefined || !split.has(item.toolMeta.callId))
  const ids = new Set(chosen.map((item) => item.id))
  const freed = countItems(input.view.filter((item) => ids.has(item.id)), input.count)
  return chosen.length > 0 && input.estimate - freed <= input.threshold ? chosen : []
}
