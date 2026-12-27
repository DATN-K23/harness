import { describe, expect, test } from "bun:test"
import type { ModelGatewayPort, ModelAttemptResponse } from "@harness/protocol"
import { forbiddenKeyPaths } from "@harness/protocol"
import { build, defaults } from "../../src/architecture-docs/build"
import { readCards } from "../../src/architecture-docs/views"
import type { CheckpointPort } from "../../src/architecture-docs/session"

const rawCards = await Bun.file(new URL("../../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url)).json()
const cards = readCards(rawCards)

const view1 = { name: "SystemArchitecture", focus: "System overview" }
const view2 = { name: "AuctionLifecycle", focus: "Auction lifecycle" }
const comp1 = { id: "Auction", title: "Auction contract", sources: [1] }
const comp2 = { id: "Factory", title: "Auction factory", sources: [8, 11] }
const link1 = { from: "Factory", to: "Auction", relation: "creates auction", sources: [11] }

function memoryCheckpoint(): { port: CheckpointPort, store: Map<string, unknown> } {
  const store = new Map<string, unknown>()
  return {
    store,
    port: {
      async read(key) {
        return store.get(key)
      },
      async write(key, value) {
        store.set(key, structuredClone(value))
      },
    },
  }
}

function scriptedGateway(responses: (unknown | (() => ModelAttemptResponse))[], options?: {
  pricing?: "priced" | "unpriced"
  costUsd?: number
  latencyMs?: number
}) {
  let calls = 0
  const gateway: ModelGatewayPort = {
    async executeAttempt(req) {
      const idx = calls++
      const item = responses[idx]
      if (typeof item === "function") {
        return (item as () => ModelAttemptResponse)()
      }
      return {
        attemptId: `${req.runId}:${req.stepIndex}:${req.attemptIndex}`,
        finishReason: "stop",
        content: typeof item === "string" ? item : JSON.stringify(item),
        latencyMs: options?.latencyMs ?? 12,
        usage: {
          promptTokens: 100,
          completionTokens: 25,
          totalTokens: 125,
          costUsd: options?.costUsd ?? 0,
          pricing: options?.pricing ?? "unpriced",
        },
      }
    },
  }
  return { gateway, calls: () => calls }
}

const baseCfg = {
  ...defaults,
  model: "claude-haiku-5-5",
  provider: "opencode-go",
  context: 100_000,
  output: 4096,
}

describe("Builder checkpoint recovery", () => {
  test("recovers interrupted execution across discovery, builder rounds and evidence review without duplicate model calls", async () => {
    const ckpt = memoryCheckpoint()
    let attemptCount = 0
    const stepPayloads = [
      [view1, view2],
      { components: [comp1], links: [] },
      { components: [comp2], links: [link1] },
      [{ i: 1, issue: "ok" }, { i: 2, issue: "ok" }, { i: 3, issue: "ok" }],
      { components: [comp1, comp2], links: [link1] },
      { components: [], links: [] },
      [{ i: 1, issue: "ok" }, { i: 2, issue: "ok" }, { i: 3, issue: "ok" }],
    ]

    // First run crashes right before view2 round 1 (on 5th call)
    const crashingGateway: ModelGatewayPort = {
      async executeAttempt(req) {
        const idx = attemptCount++
        if (idx === 4) {
          return {
            attemptId: "err",
            finishReason: "error",
            latencyMs: 5,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, pricing: "unpriced" },
            error: { category: "transport", statusCode: 503, message: "secret_token_leak_attempt", isRetryable: true },
          }
        }
        return {
          attemptId: `${req.runId}:${req.stepIndex}:${req.attemptIndex}`,
          finishReason: "stop",
          content: JSON.stringify(stepPayloads[idx]),
          latencyMs: 10,
          usage: { promptTokens: 100, completionTokens: 20, totalTokens: 120, costUsd: 0, pricing: "unpriced" },
        }
      },
    }

    const cfg = { ...baseCfg, rounds: 2, verifyEvidence: true }
    let failedError: unknown
    try {
      await build(cards, cfg, crashingGateway, { checkpoint: ckpt.port })
    } catch (err) {
      failedError = err
    }
    expect(failedError).toBeInstanceOf(Error)
    expect((failedError as Error).message).not.toContain("secret_token_leak_attempt")
    // 4 completed steps saved in checkpoint: discovery, view1/1, view1/2, view1/review
    expect(ckpt.store.size).toBe(4)

    // Resume with a gateway that only serves the remaining 3 steps for view2
    const remaining = scriptedGateway(stepPayloads.slice(4), { latencyMs: 10 })
    const resumed = await build(cards, cfg, remaining.gateway, { checkpoint: ckpt.port })
    expect(remaining.calls()).toBe(3)
    expect(resumed.views).toHaveLength(2)

    // Compare against a clean uninterrupted run
    const clean = scriptedGateway(stepPayloads, { latencyMs: 10 })
    const fresh = await build(cards, cfg, clean.gateway)
    expect(resumed.views).toEqual(fresh.views)
    expect(resumed.reviews).toEqual(fresh.reviews)

    // Verify telemetry distinguishes current vs historical checkpoint usage without double counting
    expect(resumed.telemetry.checkpointHits).toBe(4)
    expect(resumed.telemetry.totalModelCalls).toBe(3)
    expect(resumed.telemetry.currentUsage.totalTokens).toBe(3 * 125)
    expect(resumed.telemetry.historicalCheckpointUsage.totalTokens).toBe(4 * 120)
    expect(resumed.usage.totalTokens).toBe(3 * 125 + 4 * 120)
  })

  test("rejects corrupted builder checkpoint and never stores raw prompt or forbidden R2 keys", async () => {
    const ckpt = memoryCheckpoint()
    const g1 = scriptedGateway([[view1], { components: [comp1], links: [] }])
    await build(cards, { ...baseCfg, rounds: 1 }, g1.gateway, { checkpoint: ckpt.port })
    expect(ckpt.store.size).toBe(2)

    for (const val of ckpt.store.values()) {
      const text = JSON.stringify(val)
      expect(text).not.toContain(cards.cards[0].code)
      expect(forbiddenKeyPaths(val)).toEqual([])
    }

    // Corrupt the first checkpoint entry
    const firstKey = [...ckpt.store.keys()][0]!
    ckpt.store.set(firstKey, { digest: "sha256:corrupted", payload: { answer: [view1], records: [] } })

    const g2 = scriptedGateway([])
    await expect(build(cards, { ...baseCfg, rounds: 1 }, g2.gateway, { checkpoint: ckpt.port })).rejects.toThrow("Checkpoint mismatch")
    expect(g2.calls()).toBe(0)
  })

  test("invalidates builder checkpoint when input cards or generation config changes", async () => {
    const ckpt = memoryCheckpoint()
    const g1 = scriptedGateway([[view1], { components: [comp1], links: [] }])
    await build(cards, { ...baseCfg, rounds: 1 }, g1.gateway, { checkpoint: ckpt.port })
    expect(g1.calls()).toBe(2)

    // Changing temperature or model misses checkpoint and invokes gateway
    const g2 = scriptedGateway([[view1], { components: [comp1], links: [] }])
    await build(cards, { ...baseCfg, rounds: 1, temperature: 0.5 }, g2.gateway, { checkpoint: ckpt.port })
    expect(g2.calls()).toBe(2)
  })

  test("builder checkpoint identity also binds endpoint, reasoning effort, output field and context", async () => {
    const ckpt = memoryCheckpoint()
    const base = {
      ...baseCfg,
      rounds: 1,
      endpointDigest: "sha256:" + "a".repeat(64),
      effort: "low",
      outputField: "max_tokens" as const,
    }
    const g1 = scriptedGateway([[view1], { components: [comp1], links: [] }])
    await build(cards, base, g1.gateway, { checkpoint: ckpt.port })
    expect(g1.calls()).toBe(2)

    for (const changed of [
      { endpointDigest: "sha256:" + "b".repeat(64) },
      { effort: "high" },
      { outputField: "max_completion_tokens" as const },
      { context: 90000 },
    ]) {
      const g = scriptedGateway([[view1], { components: [comp1], links: [] }])
      await build(cards, { ...base, ...changed }, g.gateway, { checkpoint: ckpt.port })
      expect(g.calls()).toBe(2)
    }
  })

  test("checkpoint write failure does not retry model, leak fs error into prompt, or duplicate telemetry attempts", async () => {
    const ckpt = memoryCheckpoint()
    const promptsSeen: string[] = []
    let calls = 0
    const gateway: ModelGatewayPort = {
      async executeAttempt(req) {
        calls++
        promptsSeen.push(req.items.map((i) => i.content).join("\n"))
        const payload = calls === 1 ? [view1] : { components: [comp1], links: [] }
        return {
          attemptId: `call-${calls}`,
          finishReason: "stop",
          content: JSON.stringify(payload),
          latencyMs: 15,
          usage: { promptTokens: 100, completionTokens: 20, totalTokens: 120, costUsd: 0.01, pricing: "priced" },
        }
      },
    }

    let writeCount = 0
    const failingWriteCheckpoint: CheckpointPort = {
      read: (key) => ckpt.port.read(key),
      async write(key, value) {
        writeCount++
        if (writeCount >= 2) {
          throw new Error("ENOSPC: disk unavailable at /var/tmp/secret-disk")
        }
        return ckpt.port.write(key, value)
      },
    }

    let caught: unknown
    try {
      await build(cards, { ...baseCfg, rounds: 1, maxRepairs: 2 }, gateway, { checkpoint: failingWriteCheckpoint })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(Error)
    // Prior discovery checkpoint must remain valid
    expect(ckpt.store.size).toBe(1)
    // Model must NOT be retried when checkpoint write fails after valid JSON
    expect(calls).toBe(2)
    expect(promptsSeen.join("\n")).not.toContain("ENOSPC")
    expect(promptsSeen.join("\n")).not.toContain("disk unavailable")

    const telemetry = (caught as { telemetry?: Record<string, unknown> }).telemetry as {
      status: string
      stopReason: string
      totalModelCalls: number
      successfulCalls: number
      failedCalls: number
      retryCount: number
      totalUsage: { totalTokens: number, costUsd: number | null }
      attempts: Array<{ phase: string, stepIndex: number, attemptIndex: number, errorCategory: string | null }>
    }
    expect(telemetry.status).toBe("failed")
    expect(telemetry.stopReason).toBe("checkpoint_error")
    expect(telemetry.totalModelCalls).toBe(2)
    expect(telemetry.successfulCalls).toBe(2)
    expect(telemetry.failedCalls).toBe(0)
    expect(telemetry.retryCount).toBe(0)
    expect(telemetry.totalUsage.totalTokens).toBe(240)
    expect(telemetry.totalUsage.costUsd).toBeCloseTo(0.02, 5)
    expect(telemetry.attempts).toHaveLength(2)
    expect(telemetry.attempts[1]?.errorCategory).toBeNull()
    expect((caught as Error).message).not.toContain("/var/tmp/secret-disk")
  })

  test("checkpoint read failure stops immediately with checkpoint_error and zero model calls", async () => {
    const g = scriptedGateway([])
    const failingReadCheckpoint: CheckpointPort = {
      async read() {
        throw new Error("EACCES: permission denied /private/ckpt")
      },
      async write() {},
    }

    let caught: unknown
    try {
      await build(cards, { ...baseCfg, rounds: 1 }, g.gateway, { checkpoint: failingReadCheckpoint })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(Error)
    expect(g.calls()).toBe(0)
    const telemetry = (caught as { telemetry?: Record<string, unknown> }).telemetry
    expect(telemetry?.status).toBe("failed")
    expect(telemetry?.stopReason).toBe("checkpoint_error")
    expect(telemetry?.totalModelCalls).toBe(0)
    expect((caught as Error).message).not.toContain("/private/ckpt")
  })

  test("invalid JSON followed by successful repair records exact attempts without double counting", async () => {
    const ckpt = memoryCheckpoint()
    const g = scriptedGateway([[view1], "{bad json", { components: [comp1], links: [] }], {
      pricing: "priced",
      costUsd: 0.005,
      latencyMs: 10,
    })
    const res = await build(cards, { ...baseCfg, rounds: 1, maxRepairs: 1 }, g.gateway, { checkpoint: ckpt.port })
    expect(g.calls()).toBe(3)
    expect(res.telemetry.totalModelCalls).toBe(3)
    expect(res.telemetry.retryCount).toBe(1)
    expect(res.telemetry.attempts).toHaveLength(3)
    expect(res.telemetry.attempts.map((a) => a.errorCategory)).toEqual([null, "format_error", null])
    expect(res.telemetry.totalUsage.costUsd).toBeCloseTo(0.015, 5)
  })
})

describe("Telemetry completeness and accuracy", () => {
  test("records run-level, view-level and attempt-level metrics including retries, early stop and priced vs unpriced cost", async () => {
    const responses = [
      [view1],
      "not valid json", // retry 0 fails format
      { components: [comp1, comp2], links: [] }, // round 1 succeeds on retry 1 (2 isolated nodes)
      { components: [comp1], links: [link1] }, // round 2 adds link1 and duplicate comp1 (0 isolated nodes)
      { components: [], links: [] }, // round 3 has no new additions -> early stop
    ]
    const g = scriptedGateway(responses, { pricing: "priced", costUsd: 0.01, latencyMs: 25 })
    const result = await build(cards, { ...baseCfg, rounds: 4, maxRepairs: 1 }, g.gateway)

    const t = result.telemetry
    expect(t.runId).toBeTruthy()
    expect(t.inputDigest).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(t.configDigest).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(t.model).toBe("claude-haiku-5-5")
    expect(t.provider).toBe("opencode-go")
    expect(t.status).toBe("completed")
    expect(t.stopReason).toBe("completed")
    expect(t.totalModelCalls).toBe(5)
    expect(t.successfulCalls).toBe(5)
    expect(t.failedCalls).toBe(0)
    expect(t.retryCount).toBe(1)
    expect(t.cumulativeModelLatencyMs).toBe(125)
    expect(t.wallClockDurationMs).toBeGreaterThanOrEqual(0)
    expect(t.currentUsage.costUsd).toBeCloseTo(0.05, 5)

    // View-level metrics
    expect(t.views).toHaveLength(1)
    const vm = t.views[0]!
    expect(vm.name).toBe("SystemArchitecture")
    expect(vm.roundsExecuted).toBe(3)
    expect(vm.stopReason).toBe("converged")
    expect(vm.rounds[0]).toMatchObject({
      round: 1,
      nodesBefore: 0,
      nodesAfter: 2,
      edgesBefore: 0,
      edgesAfter: 0,
      isolatedBefore: 0,
      isolatedAfter: 2,
      addedComponents: 2,
      addedRelationships: 0,
      duplicateUpdates: 0,
    })
    expect(vm.rounds[1]).toMatchObject({
      round: 2,
      nodesBefore: 2,
      nodesAfter: 2,
      edgesBefore: 0,
      edgesAfter: 1,
      isolatedBefore: 2,
      isolatedAfter: 0,
      addedComponents: 0,
      addedRelationships: 1,
      duplicateUpdates: 1,
    })
    expect(vm.referencedCards).toBe(3) // cards 1, 8, 11
    expect(forbiddenKeyPaths(t)).toEqual([])
  })

  test("attaches safe failure telemetry when execution fails on provider error or exhausted repairs", async () => {
    const g = scriptedGateway([
      [view1],
      () => ({
        attemptId: "fail-1",
        finishReason: "error",
        latencyMs: 15,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, pricing: "unpriced" },
        error: { category: "rate_limit", statusCode: 429, message: "sk-secret1234567890123456", isRetryable: true },
      }),
    ])
    let caught: unknown
    try {
      await build(cards, baseCfg, g.gateway)
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(Error)
    const telemetry = (caught as { telemetry?: unknown }).telemetry as Record<string, unknown>
    expect(telemetry).toBeDefined()
    expect(telemetry.status).toBe("failed")
    expect(telemetry.stopReason).toBe("provider_error")
    expect(telemetry.totalModelCalls).toBe(2)
    expect(telemetry.failedCalls).toBe(1)
    expect(JSON.stringify(telemetry)).not.toContain("sk-secret")
    const attempts = telemetry.attempts as Array<Record<string, unknown>>
    expect(attempts[1]?.errorCategory).toBe("rate_limit")
  })

  test("does not mutate input cards object during build", async () => {
    const snapshot = structuredClone(cards)
    const g = scriptedGateway([[view1], { components: [comp1], links: [] }])
    await build(cards, { ...baseCfg, rounds: 1, slither: true }, g.gateway)
    expect(cards).toEqual(snapshot)
  })
})
