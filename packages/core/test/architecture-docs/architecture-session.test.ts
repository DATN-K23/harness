import { expect, test } from "bun:test"
import type { ModelGatewayPort } from "@harness/protocol"
import { runVerificationTask } from "../../src/architecture-docs/session"

test("verification resumes a validated checkpoint without calling the provider again", async () => {
  const saved = new Map<string, unknown>()
  let calls = 0
  const gateway: ModelGatewayPort = {
    async executeAttempt() {
      calls++
      return { attemptId: "one", finishReason: "stop", content: '{"value":7}', latencyMs: 4,
        usage: { promptTokens: 2, completionTokens: 3, totalTokens: 5, costUsd: 0, pricing: "unpriced" } }
    },
  }
  const deps = {
    gateway, runId: "run", context: 10000, output: 100, temperature: 0, maxRepairs: 1,
    system: "Documentation", source: "source", config: { version: 1 }, model: "fixture", task: "check",
    checkpoint: {
      async read(key: string) { return saved.get(key) },
      async write(key: string, value: unknown) { saved.set(key, value) },
    },
  }
  const parse = (raw: unknown) => {
    if (!raw || typeof raw !== "object" || !("value" in raw) || raw.value !== 7) throw new Error("Invalid value")
    return raw.value
  }
  expect((await runVerificationTask(deps, "check", 0, {}, parse)).answer).toBe(7)
  const resumed = await runVerificationTask(deps, "check", 0, {}, parse)
  expect(resumed.answer).toBe(7)
  expect(resumed.records[0].usage.totalTokens).toBe(5)
  expect(calls).toBe(1)
  await runVerificationTask({ ...deps, config: { version: 2 } }, "check", 0, {}, parse)
  expect(calls).toBe(2)
})

test("verification rejects corrupt checkpoints before calling the provider", async () => {
  let calls = 0
  const gateway: ModelGatewayPort = { async executeAttempt() { calls++; throw new Error("Unexpected call") } }
  const session = {
    gateway, runId: "run", context: 10000, output: 100, temperature: 0, maxRepairs: 1,
    system: "Documentation", source: "source", config: {}, model: "fixture", task: "check",
    checkpoint: {
      async read() { return { digest: "wrong", payload: { answer: 7, records: [] } } },
      async write() { throw new Error("Unexpected write") },
    },
  }
  await expect(runVerificationTask(session, "check", 0, {}, x => x)).rejects.toThrow("Checkpoint mismatch")
  expect(calls).toBe(0)
})

test("verification treats a checkpoint whose answer no longer parses as mismatched", async () => {
  const { digestOf } = await import("../../src/util/digest")
  let calls = 0
  const gateway: ModelGatewayPort = { async executeAttempt() { calls++; throw new Error("Unexpected call") } }
  const payload = { answer: { wrong: true }, records: [] }
  const session = {
    gateway, runId: "run", context: 10000, output: 100, temperature: 0, maxRepairs: 1,
    system: "Documentation", source: "source", config: {}, model: "fixture", task: "check",
    checkpoint: {
      async read() { return { digest: digestOf(payload), payload } },
      async write() { throw new Error("Unexpected write") },
    },
  }
  const parse = (raw: unknown) => {
    if (!raw || typeof raw !== "object" || !("value" in raw)) throw new Error("Invalid value")
    return (raw as { value: number }).value
  }
  await expect(runVerificationTask(session, "check", 0, {}, parse)).rejects.toThrow("Checkpoint mismatch")
  expect(calls).toBe(0)
})

test("verification rejects context overflow before calling the provider", async () => {
  let calls = 0
  const gateway: ModelGatewayPort = { async executeAttempt() { calls++; throw new Error("Unexpected call") } }
  const session = {
    gateway, runId: "run", context: 10, output: 100, temperature: 0, maxRepairs: 1,
    system: "Documentation", source: "source", config: {}, model: "fixture", task: "check",
    checkpoint: { async read() { return undefined }, async write() {} },
  }
  await expect(runVerificationTask(session, "check", 0, {}, x => x)).rejects.toThrow("Context exceeded")
  expect(calls).toBe(0)
})

test("verification retries invalid output but stops on provider failure", async () => {
  let calls = 0
  const gateway: ModelGatewayPort = { async executeAttempt() {
    calls++
    return { attemptId: String(calls), finishReason: calls === 1 ? "stop" : "error", content: "invalid json",
      latencyMs: 1, usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, costUsd: 0 },
      ...(calls === 2 ? { error: { category: "transport" as const, message: "private", isRetryable: true } } : {}) }
  } }
  const session = {
    gateway, runId: "run", context: 10000, output: 100, temperature: 0, maxRepairs: 2,
    system: "Documentation", source: "source", config: {}, model: "fixture", task: "check",
    checkpoint: { async read() { return undefined }, async write() { throw new Error("Unexpected write") } },
  }
  await expect(runVerificationTask(session, "check", 0, {}, x => x)).rejects.toThrow("Provider transport")
  expect(calls).toBe(2)
})

test("verification does not retry model when checkpoint write fails and classifies as CheckpointFailure", async () => {
  let calls = 0
  const gateway: ModelGatewayPort = {
    async executeAttempt() {
      calls++
      return {
        attemptId: "ok-1",
        finishReason: "stop",
        content: '{"value":7}',
        latencyMs: 5,
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, costUsd: 0, pricing: "unpriced" },
      }
    },
  }
  const session = {
    gateway, runId: "run", context: 10000, output: 100, temperature: 0, maxRepairs: 2,
    system: "Documentation", source: "source", config: {}, model: "fixture", task: "check",
    checkpoint: {
      async read() { return undefined },
      async write() { throw new Error("ENOSPC: disk full") },
    },
  }
  let caught: unknown
  try {
    await runVerificationTask(session, "check", 0, {}, x => x)
  } catch (err) {
    caught = err
  }
  expect(calls).toBe(1)
  expect(caught).toBeInstanceOf(Error)
  expect((caught as Error).name).toBe("CheckpointFailure")
  expect((caught as { records?: unknown[] }).records).toHaveLength(1)
})

test("verification classifies checkpoint read I/O failure as CheckpointFailure without calling model", async () => {
  let calls = 0
  const gateway: ModelGatewayPort = {
    async executeAttempt() {
      calls++
      throw new Error("Unexpected call")
    },
  }
  const session = {
    gateway, runId: "run", context: 10000, output: 100, temperature: 0, maxRepairs: 1,
    system: "Documentation", source: "source", config: {}, model: "fixture", task: "check",
    checkpoint: {
      async read() { throw new Error("EIO: input/output error") },
      async write() {},
    },
  }
  let caught: unknown
  try {
    await runVerificationTask(session, "check", 0, {}, x => x)
  } catch (err) {
    caught = err
  }
  expect(calls).toBe(0)
  expect(caught).toBeInstanceOf(Error)
  expect((caught as Error).name).toBe("CheckpointFailure")
})

