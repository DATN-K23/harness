import { describe, expect, test } from "bun:test"
import type { ContextItem, ContextPolicy, ModelLimits, RunBudget } from "@harness/protocol"
import { ProductionContextEngine } from "../../src/context/context-engine"
import { createO200kTokenizer } from "../../src/context/o200k-tokenizer"
import { PrepareResultSchema } from "@harness/protocol"

const policy: ContextPolicy = {
  policyVersion: "sprint-6-v1", windowLimitTokens: 16384, outputReserveTokens: 4096,
  compactionThreshold: 0.8, safetyMarginFactor: 1.2, recentWindowTokens: 4096,
  toolOutputMaxTokens: 100, toolOutputMaxLines: 100, maxCompactions: 0,
  flags: { enableToolTruncation: true, enableObsMasking: false, enableSupersedeReads: false,
    enableDropEmpty: false, enableLlmCompaction: false, enableSessionNote: false },
}
const limits: ModelLimits = { maxContextTokens: 32768, maxOutputTokens: 8192, safetyMarginFactor: 1.2 }
const budget: RunBudget = { totalTokensUsed: 10, totalTokenLimit: 20000, compactionsCount: 0, costUsd: 0 }
const item = (id: string, content: string, isPinned = false): ContextItem => ({ id, turn: 0, type: "system_prompt", isPinned, content })

describe("ProductionContextEngine", () => {
  const engine = new ProductionContextEngine(createO200kTokenizer())
  const requestFor = (items: ContextItem[]) => ({ runId: "run", stepIndex: 1, attemptIndex: 1, profileId: "model", items })

  test("prepares unchanged evidence with o200k allocation and stable content/request digests", async () => {
    const items = [item("instructions", "Inspect this contract", true)]
    const result = await engine.prepare({ items, request: requestFor(items), policy, modelLimits: limits, budget })
    expect(result.status).toBe("ready")
    if (result.status !== "ready") return
    expect(result.preparedItems).toEqual(items)
    expect(result.telemetry.tokenizer).toBe("o200k_base")
    expect(result.telemetry.requestDigest).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(result.telemetry.estimatedInputTokens).toBeGreaterThan(0)
    expect((await engine.prepare({ items, request: requestFor(items), policy, modelLimits: limits, budget })).telemetry.requestDigest)
      .toBe(result.telemetry.requestDigest)
    const differentItems = [item("instructions", "Different text", true)]
    expect((await engine.prepare({ items: differentItems, request: requestFor(differentItems), policy, modelLimits: limits, budget })).telemetry.requestDigest)
      .not.toBe(result.telemetry.requestDigest)
  })

  test("rejects an explicit output cap larger than the shared reserve before sending", async () => {
    const items = [item("safe", "ok")]
    const result = await engine.prepare({ items, request: { ...requestFor(items), maxOutputTokens: 4097 }, policy, modelLimits: { ...limits, maxOutputTokens: 8192 }, budget })
    expect(result.status).toBe("stop")
  })

  test("smaller explicit output cap becomes the effective reserve", async () => {
    const items = [item("small", "ok")]
    const result = await engine.prepare({ items, request: { ...requestFor(items), maxOutputTokens: 16 }, policy, modelLimits: limits, budget })
    expect(result.status).toBe("ready")
    expect(result.telemetry.outputReserveTokens).toBe(16)
  })

  test("rejects malformed runtime profiles before allocating context", async () => {
    const items = [item("safe", "ok")]
    const invalidInputs = [
      { policy: { ...policy, safetyMarginFactor: Number.NaN } },
      { policy: { ...policy, outputReserveTokens: -1 } },
      { policy: { ...policy, windowLimitTokens: 0 } },
      { modelLimits: { ...limits, maxOutputTokens: 0 } },
      { modelLimits: { ...limits, maxContextTokens: 10, maxOutputTokens: 20 } },
      { budget: { ...budget, totalTokenLimit: 0 } },
    ]
    for (const invalid of invalidInputs) {
      const result = await engine.prepare({ items, request: requestFor(items), policy, modelLimits: limits, budget, ...invalid } as never)
      expect(result.status).toBe("stop")
      expect(PrepareResultSchema.safeParse(result).success).toBe(true)
    }
  })

  test("rejects output caps beyond the model limit and reserves the exact smaller request cap", async () => {
    const items = [item("small", "ok")]
    const tooLarge = await engine.prepare({ items, request: { ...requestFor(items), maxOutputTokens: 9 }, policy: { ...policy, outputReserveTokens: 16 }, modelLimits: { ...limits, maxOutputTokens: 8 }, budget })
    expect(tooLarge.status).toBe("stop")
    const smaller = await engine.prepare({ items, request: { ...requestFor(items), maxOutputTokens: 4 }, policy: { ...policy, outputReserveTokens: 16 }, modelLimits: limits, budget })
    expect(smaller.telemetry.outputReserveTokens).toBe(4)
  })

  test("fails closed when pinned content plus reserved output cannot fit", async () => {
    const tinyPolicy = { ...policy, windowLimitTokens: 20, outputReserveTokens: 10 }
    const items = [item("pinned", "x".repeat(200), true)]
    const result = await engine.prepare({ items, request: requestFor(items), policy: tinyPolicy, modelLimits: limits, budget })
    expect(result.status).toBe("stop")
    if (result.status === "stop") expect(result.stopReason).toBe("context_budget")
  })

  test("uses the effective model window instead of rejecting its smaller hard context limit", async () => {
    const modelLimits = { ...limits, maxContextTokens: 10_000 }
    const roomyPolicy = { ...policy, windowLimitTokens: 16_384 }
    const smallItems = [item("small", "ok")]
    const ready = await engine.prepare({ items: smallItems, request: requestFor(smallItems), policy: roomyPolicy, modelLimits, budget })
    expect(ready.status).toBe("ready")

    const nearCapacity = [item("large", "x".repeat(5_000))]
    const estimate = createO200kTokenizer().count(JSON.stringify(nearCapacity))
    const oneOverLimits = { ...modelLimits, maxContextTokens: estimate + Math.ceil(estimate * 0.2) + 4095 }
    const stopped = await engine.prepare({ items: nearCapacity, request: requestFor(nearCapacity), policy: roomyPolicy, modelLimits: oneOverLimits, budget })
    expect(stopped.status).toBe("stop")
  })

  test("accepts a request exactly at effective context capacity", async () => {
    const items = [item("exact", "ok")]
    const tokenizer = createO200kTokenizer()
    const estimate = tokenizer.count(JSON.stringify(requestFor(items)))
    const safety = Math.ceil(estimate * 0.2)
    const outputReserveTokens = 10
    const exactWindow = estimate + safety + outputReserveTokens
    const result = await engine.prepare({
      items,
      request: requestFor(items),
      policy: { ...policy, windowLimitTokens: exactWindow, outputReserveTokens },
      modelLimits: { ...limits, maxContextTokens: exactWindow, maxOutputTokens: outputReserveTokens },
      budget: { ...budget, totalTokenLimit: exactWindow + budget.totalTokensUsed },
    })
    expect(result.status).toBe("ready")
  })

  test("enforces the line bound even when token capacity remains", async () => {
    const result = await engine.shapeToolResult({ content: "a\nb\nc", toolName: "read_file", policy: { ...policy, toolOutputMaxTokens: 200, toolOutputMaxLines: 2 } })
    expect(result.isTruncated).toBe(true)
    expect(result.content.split("\n").filter((line) => !line.startsWith("[truncated")).length).toBeLessThanOrEqual(2)
    expect(createO200kTokenizer().count(result.content)).toBeLessThanOrEqual(200)
    expect(result.shownLines).toBe(2)
  })

  test("never exceeds the output token cap when continuation text cannot fit", async () => {
    const tinyPolicy = { ...policy, toolOutputMaxTokens: 1, toolOutputMaxLines: 10 }
    const result = await engine.shapeToolResult({ content: "an exceptionally long first line", toolName: "read_file", policy: tinyPolicy })
    expect(createO200kTokenizer().count(result.content)).toBeLessThanOrEqual(1)
    expect(result.continuationNote).toContain("truncated read_file output")
    expect(result.shownLines).toBe(0)
  })

  test("includes continuation text inside the token cap when it can fit", async () => {
    const tokenizer = createO200kTokenizer()
    const cap = tokenizer.count("[truncated read_file output: showing 1 of 2 lines; continue with a narrower read]")
    const result = await engine.shapeToolResult({ content: "a\nb", toolName: "read_file", policy: { ...policy, toolOutputMaxTokens: cap, toolOutputMaxLines: 1 } })
    expect(tokenizer.count(result.content)).toBeLessThanOrEqual(cap)
    expect(result.continuationNote).toContain("truncated read_file output")
  })

  test("keeps content unchanged when truncation is disabled", async () => {
    const content = "first\nsecond\nthird"
    const result = await engine.shapeToolResult({ content, toolName: "read_file", policy: { ...policy, flags: { ...policy.flags, enableToolTruncation: false }, toolOutputMaxLines: 1, toolOutputMaxTokens: 1 } })
    expect(result.content).toBe(content)
    expect(result.isTruncated).toBe(false)
  })

  test("records provider usage without retaining state and keeps usage delta signed", async () => {
    const result = await engine.record({ actualUsage: { promptTokens: 9, completionTokens: 4, totalTokens: 13 }, modelLimits: limits, budget })
    expect(result.totalTokensUsed).toBe(23)
    expect(result.tokenDelta).toBe(9)
    expect((await engine.record({ actualUsage: { promptTokens: 9, completionTokens: 4, totalTokens: 13 }, modelLimits: limits, budget })).tokenDelta)
      .toBe(9)
  })

  test("shapes sanitized tool output to a contiguous line prefix with continuation metadata", async () => {
    const result = await engine.shapeToolResult({ content: "line 1\nline 2\nline 3", toolName: "read_file", policy: { ...policy, toolOutputMaxTokens: 1 } })
    expect(result.isTruncated).toBe(true)
    expect(result.continuationNote).toContain("truncated read_file output")
  })

  test("read_file continuation identifies safe relative path and next line", async () => {
    const tokenizer = createO200kTokenizer()
    const marker = "[truncated read_file output: showing 1 of 3 lines; read contracts/Vault.sol from line 2]"
    const result = await engine.shapeToolResult({ content: "a\nb\nc", toolName: "read_file", path: "contracts/Vault.sol", lineRange: [1, 3], policy: { ...policy, toolOutputMaxTokens: tokenizer.count(marker) + tokenizer.count("a\n"), toolOutputMaxLines: 1 } })
    expect(result.continuationNote).toContain("contracts/Vault.sol from line 2")
    expect(tokenizer.count(result.content)).toBeLessThanOrEqual(tokenizer.count(marker) + tokenizer.count("a\n"))
  })
})

describe("ProductionContextEngine context reductions", () => {
  const tokenizer = createO200kTokenizer()
  const requestFor = (items: ContextItem[]) => ({ runId: "run", stepIndex: 1, attemptIndex: 1, profileId: "model", items })
  const words = (count: number) => "word ".repeat(count)
  const result = (id: string, content: string, filePath = "src/Vault.sol"): ContextItem => ({
    id, turn: 1, type: "tool_result", isPinned: false, content,
    toolMeta: { callId: `call-${id}`, toolName: "read_file", filePath, lineRange: [1, 50] },
  })
  const withFlags = (flags: Partial<ContextPolicy["flags"]>, overrides: Partial<ContextPolicy> = {}): ContextPolicy =>
    ({ ...policy, recentWindowTokens: 50, maxCompactions: 2, ...overrides, flags: { ...policy.flags, ...flags } })

  test("masks old tool results in the sent request, reports each once, and counts the saving", async () => {
    const engine = new ProductionContextEngine(tokenizer)
    const items = [result("old", words(600)), result("recent", words(100))]
    const masking = withFlags({ enableObsMasking: true })
    const first = await engine.prepare({ items, request: requestFor(items), policy: masking, modelLimits: limits, budget })
    if (first.status !== "ready") throw new Error("expected ready")
    expect(first.preparedRequest?.items[0]!.content).toStartWith("[earlier read_file result for src/Vault.sol lines 1-50 hidden")
    expect(first.preparedItems).toEqual(first.preparedRequest!.items)
    expect(first.transformations?.map((change) => change.targetItemId)).toEqual(["old"])
    expect(first.telemetry.tokensSaved).toBeGreaterThan(500)
    expect(items[0]!.content).toBe(words(600))
    expect(PrepareResultSchema.safeParse(first).success).toBe(true)
    const again = await engine.prepare({ items, request: requestFor(items), policy: masking, modelLimits: limits, budget })
    expect(again.transformations).toBeUndefined()
    const plain = await engine.prepare({ items, request: requestFor(items), policy, modelLimits: limits, budget })
    expect(again.telemetry.estimatedInputTokens).toBeLessThan(plain.telemetry.estimatedInputTokens - 500)
  })

  test("asks for a compaction past the threshold when enabled, and only when it can get under it", async () => {
    // threshold = 0.8 x (2,000 - 200) = 1,440 tokens.
    const small = { windowLimitTokens: 2_000, outputReserveTokens: 200 }
    const items = [result("old", words(1_500)), result("recent", words(100))]
    const compacting = withFlags({ enableLlmCompaction: true }, small)
    const asked = await new ProductionContextEngine(tokenizer).prepare({ items, request: requestFor(items), policy: compacting, modelLimits: limits, budget })
    if (asked.status !== "needs_compaction") throw new Error(`expected needs_compaction, got ${asked.status}`)
    expect(asked.itemsToSummarize.map((candidate) => candidate.id)).toEqual(["old"])
    expect(PrepareResultSchema.safeParse(asked).success).toBe(true)

    const off = await new ProductionContextEngine(tokenizer).prepare({ items, request: requestFor(items), policy: withFlags({}, small), modelLimits: limits, budget })
    expect(off.status).toBe("stop")
    // A pinned item keeps the request over the threshold whatever is summarized, so no summary call is asked for.
    const pinned = [{ ...item("pinned", words(1_500), true) }, result("old", words(20)), result("recent", words(100))]
    const futile = await new ProductionContextEngine(tokenizer).prepare({ items: pinned, request: requestFor(pinned), policy: compacting, modelLimits: limits, budget })
    expect(futile.status).toBe("stop")
  })

  test("a calibrated estimate starts from the provider's real prompt count of the previous request", async () => {
    const engine = new ProductionContextEngine(tokenizer)
    const calibrated = withFlags({}, { tokenEstimate: "calibrated" })
    const items = [item("instructions", "Inspect this contract", true)]
    await engine.prepare({ items, request: requestFor(items), policy: calibrated, modelLimits: limits, budget })
    await engine.record({ actualUsage: { promptTokens: 5_000, completionTokens: 10, totalTokens: 5_010 }, modelLimits: limits, budget })
    const appended = [...items, result("read", words(40))]
    const next = await engine.prepare({ items: appended, request: requestFor(appended), policy: calibrated, modelLimits: limits, budget })
    expect(next.telemetry.estimatedInputTokens).toBe(5_000 + tokenizer.count(words(40)))
  })
})

describe("ProductionContextEngine overflow-only reduction (reductionTarget)", () => {
  const tokenizer = createO200kTokenizer()
  const requestFor = (items: ContextItem[]) => ({ runId: "run", stepIndex: 1, attemptIndex: 1, profileId: "model", items })
  const words = (count: number) => "word ".repeat(count)
  const read = (id: string, content: string, filePath: string, lineRange: [number, number]): ContextItem => ({
    id, turn: 1, type: "tool_result", isPinned: false, content,
    toolMeta: { callId: `call-${id}`, toolName: "read_file", filePath, lineRange },
  })
  const search = (id: string, content: string, isError = false): ContextItem => ({
    id, turn: 1, type: "tool_result", isPinned: false, content, toolMeta: { callId: `call-${id}`, toolName: "grep", isError },
  })
  // room = 2,000 - 200 = 1,800: reductions start past 0.8 x 1,800 = 1,440 and stop at 0.6 x 1,800 = 1,080.
  const overflowOnly: ContextPolicy = {
    ...policy, windowLimitTokens: 2_000, outputReserveTokens: 200, recentWindowTokens: 50, reductionTarget: 0.6,
    toolOutputMaxTokens: 500, toolOutputMaxLines: 2_000,
    flags: { ...policy.flags, enableObsMasking: true, enableSupersedeReads: true, enableDropEmpty: true },
  }
  const prepare = (engine: ProductionContextEngine, items: ContextItem[], withPolicy = overflowOnly) =>
    engine.prepare({ items, request: requestFor(items), policy: withPolicy, modelLimits: limits, budget })

  test("under the threshold the request goes unchanged, whatever the flags", async () => {
    const items = [read("old", words(600), "src/A.sol", [1, 50]), read("recent", words(100), "src/B.sol", [1, 50])]
    const result = await prepare(new ProductionContextEngine(tokenizer), items)
    if (result.status !== "ready") throw new Error(`expected ready, got ${result.status}`)
    expect(result.preparedItems).toEqual(items)
    expect(result.preparedRequest?.items).toEqual(items)
    expect(result.transformations).toBeUndefined()
    expect(result.telemetry.tokensSaved).toBe(0)
  })

  test("past the threshold: superseded and failed results first, then the oldest, down to the target", async () => {
    const engine = new ProductionContextEngine(tokenizer)
    const items = [
      read("a-first", words(400), "src/A.sol", [1, 50]),
      search("failed", `Invalid arguments for grep: ${words(30)}`, true),
      search("empty", 'No matches for "foo".'),
      read("a-again", words(500), "src/A.sol", [1, 100]),
      read("b", words(500), "src/B.sol", [1, 50]),
      read("recent", words(100), "src/C.sol", [1, 50]),
    ]
    const result = await prepare(engine, items)
    if (result.status !== "ready") throw new Error(`expected ready, got ${result.status}`)
    expect(result.transformations?.map((change) => [change.targetItemId, change.action])).toEqual([
      ["a-first", "superseded"],
      ["failed", "dropped_empty"],
      ["a-again", "masked"],
    ])
    const sent = new Map(result.preparedItems.map((entry) => [entry.id, entry.content]))
    expect(sent.get("a-first")).toBe("[earlier read_file result for src/A.sol lines 1-50 hidden: a later read in this conversation covers these lines]")
    expect(sent.get("failed")).toBe("[earlier failed grep call hidden]")
    expect(sent.get("a-again")).toStartWith("[earlier read_file result for src/A.sol lines 1-100 hidden")
    // An empty search shorter than its note, the next-oldest read once the target is met, and the recent read stay whole.
    expect(sent.get("empty")).toBe('No matches for "foo".')
    expect(sent.get("b")).toBe(words(500))
    expect(sent.get("recent")).toBe(words(100))
    expect(result.telemetry.estimatedInputTokens).toBeLessThanOrEqual(1_080)
    expect(items[0]!.content).toBe(words(400))
    expect(PrepareResultSchema.safeParse(result).success).toBe(true)

  })

  test("what one step hid stays hidden, the next steps hide nothing more under the threshold, and a takeover agrees", async () => {
    // room = 4,200 - 200 = 4,000: hiding starts past 3,200 and stops at 2,400.
    const roomy = { ...overflowOnly, windowLimitTokens: 4_200 }
    const at = (turn: number, entry: ContextItem): ContextItem => ({ ...entry, turn })
    const r1 = at(1, read("r1", words(1_200), "src/A.sol", [1, 50]))
    const r2 = at(2, read("r2", words(1_200), "src/B.sol", [1, 50]))
    const r3 = at(3, read("r3", words(800), "src/C.sol", [1, 50]))
    const r4 = at(4, read("r4", words(500), "src/D.sol", [1, 50]))
    const engine = new ProductionContextEngine(tokenizer)
    const third = await prepare(engine, [r1, r2, r3], roomy)
    expect(third.transformations?.map((change) => [change.targetItemId, change.action])).toEqual([["r1", "masked"]])
    const fourth = await prepare(engine, [r1, r2, r3, r4], roomy)
    if (fourth.status !== "ready") throw new Error(`expected ready, got ${fourth.status}`)
    expect(fourth.transformations).toBeUndefined()
    expect(fourth.preparedItems[0]!.content).toStartWith("[earlier read_file result for src/A.sol")
    expect(fourth.preparedItems.slice(1).map((entry) => entry.content)).toEqual([r2, r3, r4].map((entry) => entry.content))
    // A worker taking the run over prepares the same request from the history alone.
    const takeover = await prepare(new ProductionContextEngine(tokenizer), [r1, r2, r3, r4], roomy)
    if (takeover.status !== "ready") throw new Error(`expected ready, got ${takeover.status}`)
    expect(takeover.preparedItems).toEqual(fourth.preparedItems)
    // Hiding from scratch on the whole history (one step) takes r2 as well: the replay is what keeps the batch.
    const oneStep = await prepare(new ProductionContextEngine(tokenizer), [r1, r2, r3, r4].map((entry) => at(4, entry)), roomy)
    expect(oneStep.transformations?.map((change) => change.targetItemId)).toEqual(["r1", "r2"])
  })

  test("with a calibrated estimate, the provider's real prompt counts of earlier steps anchor the decision", async () => {
    // room = 4,000: hiding starts past 3,200. Counted locally, the three reads stay under it.
    const calibrated = { ...overflowOnly, windowLimitTokens: 4_200, tokenEstimate: "calibrated" as const }
    const at = (turn: number, entry: ContextItem): ContextItem => ({ ...entry, turn })
    const items = [
      at(1, read("r1", words(1_000), "src/A.sol", [1, 50])),
      at(2, read("r2", words(1_000), "src/B.sol", [1, 50])),
      at(3, read("r3", words(500), "src/C.sol", [1, 50])),
    ]
    const local = await prepare(new ProductionContextEngine(tokenizer), items, calibrated)
    expect(local.transformations).toBeUndefined()
    // The provider counted step 3's request (r1, r2) at 3,000 tokens, far above the local count: a tokenizer that
    // counts this code higher. Step 4 adds r3 on top of that and passes the threshold, so the oldest reads are hidden
    // until the anchored estimate is back at the target (r3, the newest, stays).
    const observedPrompts = [{ stepIndex: 3, promptTokens: 3_000 }]
    const anchored = await new ProductionContextEngine(tokenizer).prepare({
      items, request: requestFor(items), policy: calibrated, modelLimits: limits, budget, observedPrompts,
    })
    expect(anchored.transformations?.map((change) => change.targetItemId)).toEqual(["r1", "r2"])
    // A takeover passes the same persisted counts and prepares the same request.
    const takeover = await new ProductionContextEngine(tokenizer).prepare({
      items, request: requestFor(items), policy: calibrated, modelLimits: limits, budget, observedPrompts,
    })
    if (anchored.status !== "ready" || takeover.status !== "ready") throw new Error("expected ready")
    expect(takeover.preparedItems).toEqual(anchored.preparedItems)
    // Without a calibrated estimate the real counts are not used.
    const uncalibrated = await new ProductionContextEngine(tokenizer).prepare({
      items, request: requestFor(items), policy: { ...calibrated, tokenEstimate: "characters" }, modelLimits: limits, budget, observedPrompts,
    })
    expect(uncalibrated.transformations).toBeUndefined()
  })

  test("never hides a pinned item, and with every reduction off the request is not changed", async () => {
    const pinned = { ...read("pinned", words(900), "src/A.sol", [1, 50]), isPinned: true }
    const items = [pinned, read("old", words(600), "src/B.sol", [1, 50]), read("recent", words(100), "src/C.sol", [1, 50])]
    const hidden = await prepare(new ProductionContextEngine(tokenizer), items)
    expect(hidden.transformations?.map((change) => change.targetItemId)).toEqual(["old"])
    const off = { ...overflowOnly, flags: { ...overflowOnly.flags, enableObsMasking: false, enableSupersedeReads: false, enableDropEmpty: false } }
    const untouched = await prepare(new ProductionContextEngine(tokenizer), items, off)
    expect(untouched.transformations).toBeUndefined()
    expect(untouched.status).toBe("stop")
  })

  test("rejects a reduction target above the threshold", async () => {
    const items = [read("old", words(10), "src/A.sol", [1, 5])]
    expect((await prepare(new ProductionContextEngine(tokenizer), items, { ...overflowOnly, reductionTarget: 0.9 })).status).toBe("stop")
  })
})
