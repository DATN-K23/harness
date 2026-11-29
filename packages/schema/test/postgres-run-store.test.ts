import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { EventSchemaVersion, type EventType, type NewTrajectoryEvent, type RunState } from "@harness/protocol"
import { digestOf } from "@harness/core"
import { runStoreContractTests, type RunStoreHarness } from "@harness/core/testing"
import { eq } from "drizzle-orm"
import postgres from "postgres"
import { createDatabaseClient } from "../src/db/client"
import { runMigrations } from "../src/db/migrate"
import { events, idempotencyKeys, modelAttempts, outbox, runs } from "../src/db/schema"
import { PostgresRunStore } from "../src/store/postgres-run-store"
import { redactSecrets, sanitizeSecrets } from "../src/store/redaction"

// A dedicated test database only, never DATABASE_URL: these tests write rows into it. Unset, they are skipped.
const testDatabaseUrl = process.env.HARNESS_TEST_DATABASE_URL ?? ""

const checkPostgresReachable = async (url: string): Promise<boolean> => {
  try {
    const sql = postgres(url, { max: 1, connect_timeout: 2, onnotice: () => {} })
    await sql`SELECT 1`
    await sql.end({ timeout: 2 })
    return true
  } catch {
    return false
  }
}

const postgresAvailable = testDatabaseUrl !== "" && (await checkPostgresReachable(testDatabaseUrl))

if (postgresAvailable) {
  // Ensure migrations are up to date before testing
  await runMigrations({ url: testDatabaseUrl })

  describe("PostgresRunStore Conformance (PostgreSQL)", () => {
    const client = createDatabaseClient({ url: testDatabaseUrl, max: 5 })
    let store: PostgresRunStore

    beforeAll(async () => {
      store = new PostgresRunStore({ client })
      await store.clear()
    })

    afterAll(async () => {
      await store.clear()
      await client.close()
    })

    const makeHarness = async (): Promise<RunStoreHarness> => {
      await store.clear()
      return {
        store,
        seedRun: (runId: string, state?: RunState) => store.seedRun(runId, state),
        expireLeases: () => store.expireLeases(),
      }
    }

    runStoreContractTests(makeHarness)

    test("findActiveRunsBySnapshot excludes terminal runs", async () => {
      const suffix = Date.now().toString()
      const activeRunId = "run-snapshot-active-" + suffix
      const completedRunId = "run-snapshot-completed-" + suffix
      const snapshotId = "snapshot-reference-" + suffix
      await store.seedRun(activeRunId, "running", "", snapshotId)
      await store.seedRun(completedRunId, "completed", "", snapshotId)
      try {
        expect(await store.findActiveRunsBySnapshot(snapshotId)).toEqual([activeRunId])
      } finally {
        await client.db.delete(runs).where(eq(runs.id, activeRunId))
        await client.db.delete(runs).where(eq(runs.id, completedRunId))
      }
    })

    test("admission transaction, idempotency and terminal atomic commit survive database reload", async () => {
      const suffix = Date.now().toString()
      const runId = `admission-e2e-${suffix}`
      const key = `key-${suffix}`
      const digest = `sha256:${"4".repeat(64)}`
      try {
        expect(await store.admit({
          runId, findingId: "finding-pg", reportMarkdown: "Report", snapshotId: "snapshot-pg",
          config: { profileId: "profile-pg" }, idempotencyKey: key, requestDigest: digest,
        })).toEqual({ kind: "accepted", runId })
        expect(await store.admit({
          runId: `${runId}-replay`, findingId: "finding-pg", reportMarkdown: "Report", snapshotId: "snapshot-pg",
          config: { profileId: "profile-pg" }, idempotencyKey: key, requestDigest: digest,
        })).toEqual({ kind: "replayed", runId })
        const claim = await store.claim({ runId, workerId: "pg-worker" })
        expect(claim.kind).toBe("claimed")
        if (claim.kind !== "claimed") return
        const terminal = await store.commitTerminal({
          claim: claim.claim,
          expectedState: "queued",
          expectedStateVersion: claim.stateVersion,
          event: {
            eventId: `event-${suffix}`, type: "run.completed", schemaVersion: EventSchemaVersion,
            payload: { verdict: { runId, findingId: "finding-pg", validity: "unverified", verificationStatus: "UNVERIFIED", reasonCode: "UNRESOLVED", confidence: "LOW", summary: "Inconclusive", reasoning: "Evidence insufficient sk-synthetic-terminal-canary-1234", citesEvidence: [] } },
            payloadDigest: `sha256:${"5".repeat(64)}`, occurredAt: new Date().toISOString(),
          },
          nextState: "completed",
          resultContent: "Inconclusive",
          promptTokens: 10,
          completionTokens: 5,
        })
        expect(terminal.kind).toBe("transitioned")
        expect((await store.loadRun(runId))?.state).toBe("completed")
        const storedEvents = await store.loadEvents({ runId })
        expect(storedEvents.map((event) => event.type)).toEqual(["run.completed"])
        expect(storedEvents[0].payload.verdict).toMatchObject({ reasoning: "Evidence insufficient [REDACTED]" })
        expect(storedEvents[0].payloadDigest).toBe(digestOf(storedEvents[0].payload))
        expect(await client.db.select().from(idempotencyKeys).where(eq(idempotencyKeys.key, key))).toHaveLength(1)
        expect(await client.db.select().from(outbox).where(eq(outbox.runId, runId))).toHaveLength(1)
      } finally {
        await client.db.delete(runs).where(eq(runs.id, runId))
      }
    })

    test("Postgres run store cancellation is durable and cannot rewrite a terminal run", async () => {
      const suffix = Date.now().toString()
      const queuedId = `cancel-queued-pg-${suffix}`
      const runningId = `cancel-running-pg-${suffix}`
      try {
        await store.seedRun(queuedId)
        expect(await store.requestCancellation(queuedId)).toEqual({ kind: "cancelled" })
        expect(await store.requestCancellation(queuedId)).toEqual({ kind: "terminal" })
        expect((await store.loadRun(queuedId))?.state).toBe("cancelled")
        expect((await store.loadEvents({ runId: queuedId })).map((event) => event.type)).toEqual(["run.cancelled"])

        await store.seedRun(runningId, "running")
        const cancellation = new (await import("../src/store/postgres-cancellation")).PostgresCancellation(client)
        expect(await cancellation.request(runningId)).toEqual({ kind: "requested" })
        expect(await cancellation.request(runningId)).toEqual({ kind: "already_requested" })
        expect(await cancellation.isRequested(runningId)).toBe(true)
        expect((await store.loadEvents({ runId: runningId })).map((event) => event.type)).toEqual(["run.cancel_requested"])
      } finally {
        await client.db.delete(runs).where(eq(runs.id, queuedId))
        await client.db.delete(runs).where(eq(runs.id, runningId))
      }
    })
  })
} else {
  describe.skip("PostgresRunStore Conformance (PostgreSQL unavailable)", () => {
    test("skipped because HARNESS_TEST_DATABASE_URL is unset or unreachable", () => {})
  })
}

describe("Secret Sanitization", () => {
  test("redactSecrets redacts connection passwords and known secret patterns", () => {
    const textWithUrl = "Database connected at postgresql://admin:super_secret_pw@db.internal:5432/prod"
    expect(redactSecrets(textWithUrl)).toBe("Database connected at postgresql://***:***@db.internal:5432/prod")

    const textWithKey = "API key was sk-1234567890abcdef12345678 and failed"
    expect(redactSecrets(textWithKey)).toBe("API key was [REDACTED] and failed")

    const textWithBearer = "Authorization header: Bearer my-secret-jwt-token-value-here"
    expect(redactSecrets(textWithBearer)).toBe("Authorization header: Bearer [REDACTED]")
  })

  test("sanitizeSecrets deeply sanitizes sensitive object keys and values", () => {
    const payload = {
      label: "model-call",
      apiKey: "sk-test-secret-1234567890",
      nested: {
        password: "my-clear-password",
        databaseUrl: "postgresql://user:pass@host:5432/db",
        normal: "safe-value",
      },
      list: [{ secret: "token-value" }, "just a string with sk-abcdef1234567890123456"],
    }

    const sanitized = sanitizeSecrets(payload) as Record<string, unknown>
    expect(sanitized.apiKey).toBe("[REDACTED]")
    const nested = sanitized.nested as Record<string, unknown>
    expect(nested.password).toBe("[REDACTED]")
    expect(nested.databaseUrl).toBe("postgresql://***:***@host:5432/db")
    expect(nested.normal).toBe("safe-value")

    const list = sanitized.list as Array<Record<string, unknown> | string>
    expect((list[0] as Record<string, unknown>).secret).toBe("[REDACTED]")
    expect(list[1]).toBe("just a string with [REDACTED]")
  })

  if (postgresAvailable) {
    test("PostgresRunStore redacts secrets in appendEvent and recordModelAttempt", async () => {
      const client = createDatabaseClient({ url: testDatabaseUrl, max: 2 })
      const store = new PostgresRunStore({ client })
      await store.clear()

      try {
        await store.seedRun("run-secret-test", "queued")
        const claimResult = await store.claim({ runId: "run-secret-test", workerId: "worker-s" })
        if (claimResult.kind !== "claimed") throw new Error("claim failed")

        const eventWithSecret: NewTrajectoryEvent = {
          eventId: "evt-secret-1",
          type: "model.responded" as EventType,
          schemaVersion: EventSchemaVersion,
          payload: {
            apiKey: "sk-secret-key-1234567890",
            output: "hello world",
          },
          payloadDigest: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
          occurredAt: new Date().toISOString(),
        }

        const appendResult = await store.appendEvent({
          claim: claimResult.claim,
          expectedStateVersion: claimResult.stateVersion,
          event: eventWithSecret,
        })
        expect(appendResult.kind).toBe("appended")

        const loadedEvents = await store.loadEvents({ runId: "run-secret-test" })
        expect(loadedEvents).toHaveLength(1)
        expect(loadedEvents[0].payload.apiKey).toBe("[REDACTED]")
        expect(loadedEvents[0].payload.output).toBe("hello world")
        expect(loadedEvents[0].payloadDigest).toBe(digestOf(loadedEvents[0].payload))
        if (appendResult.kind === "appended") expect(appendResult.event).toEqual(loadedEvents[0])

        // Test model attempt sanitization directly against database row
        await store.recordModelAttempt({
          id: "attempt-1",
          runId: "run-secret-test",
          attemptNumber: 1,
          provider: "openai",
          model: "gpt-4o",
          promptTokens: 10,
          completionTokens: 20,
          totalTokens: 30,
          costUsd: "0.001",
          latencyMs: 150,
          requestJson: {
            headers: { authorization: "Bearer sk-secret-bearer-token" },
            prompt: "ping",
          },
          responseJson: {
            choices: [{ text: "pong" }],
            secretToken: "sk-nested-key-1234567890",
          },
          errorMessage: "Failed with sk-secret-in-error-1234567890",
        })

        const [attemptRow] = await client.db
          .select()
          .from(modelAttempts)
          .where(eq(modelAttempts.id, "attempt-1"))

        expect(attemptRow).toBeDefined()
        const reqJson = attemptRow.requestJson as { headers: { authorization: string } }
        expect(reqJson.headers.authorization).toBe("[REDACTED]")
        const resJson = attemptRow.responseJson as { secretToken: string }
        expect(resJson.secretToken).toBe("[REDACTED]")
        expect(attemptRow.errorMessage).toBe("Failed with [REDACTED]")
      } finally {
        await store.clear()
        await client.close()
      }
    })
    test("PostgresRunStore persists outcome fields and redacts secrets on transition", async () => {
      const client = createDatabaseClient({ url: testDatabaseUrl, max: 2 })
      const store = new PostgresRunStore({ client })
      await store.clear()

      try {
        await store.seedRun("run-outcome-test", "queued")
        const claimResult = await store.claim({ runId: "run-outcome-test", workerId: "worker-outcome" })
        if (claimResult.kind !== "claimed") throw new Error("claim failed")

        const transitionResult = await store.transition({
          claim: claimResult.claim,
          expectedState: claimResult.state,
          expectedStateVersion: claimResult.stateVersion,
          nextState: "completed",
          terminalReason: "wall_clock",
          prompt: "API key was sk-1234567890abcdef12345678 in prompt",
          modelProfile: "gpt-4o",
          resultContent: "Response with sk-abcdef1234567890123456 token",
          errorMessage: "Failed with sk-error1234567890abcdef123",
          promptTokens: 10,
          completionTokens: 25,
          costUsd: "0.001250",
          latencyMs: 350,
        })
        expect(transitionResult.kind).toBe("transitioned")

        const loadedRun = await store.loadRun("run-outcome-test")
        expect(loadedRun).toBeDefined()
        expect(loadedRun?.state).toBe("completed")
        expect(loadedRun?.terminalReason).toBe("wall_clock")
        expect(loadedRun?.prompt).toBe("API key was [REDACTED] in prompt")
        expect(loadedRun?.modelProfile).toBe("gpt-4o")
        expect(loadedRun?.resultContent).toBe("Response with [REDACTED] token")
        expect(loadedRun?.errorMessage).toBe("Failed with [REDACTED]")
        expect(loadedRun?.promptTokens).toBe(10)
        expect(loadedRun?.completionTokens).toBe(25)
        expect(loadedRun?.totalTokens).toBe(35)
        expect(loadedRun?.costUsd).toBe("0.001250")
        expect(loadedRun?.latencyMs).toBe(350)
      } finally {
        await store.clear()
        await client.close()
      }
    })

    test("recordModelAttempt is idempotent with ON CONFLICT DO NOTHING and enforces valid purpose", async () => {
      const client = createDatabaseClient({ url: testDatabaseUrl, max: 2 })
      const store = new PostgresRunStore({ client })
      await store.clear()

      try {
        await store.seedRun("run-attempt-idemp", "queued", "prompt", "snap-test-1")
        const run = await store.loadRun("run-attempt-idemp")
        expect(run?.snapshotId).toBe("snap-test-1")

        // Invalid attemptPurpose is rejected
        expect(
          store.recordModelAttempt({
            id: "att-inv",
            runId: "run-attempt-idemp",
            stepIndex: 1,
            // @ts-expect-error invalid purpose testing
            attemptPurpose: "invalid_purpose",
            attemptNumber: 1,
            provider: "openai",
            model: "gpt-4o",
            promptTokens: 10,
            completionTokens: 10,
            totalTokens: 20,
            costUsd: "0.001",
            latencyMs: 100,
            requestJson: {},
          }),
        ).rejects.toThrow(/Invalid attemptPurpose/)

        // Insert first attempt
        await store.recordModelAttempt({
          id: "att-1",
          runId: "run-attempt-idemp",
          stepIndex: 1,
          attemptPurpose: "reasoning",
          attemptNumber: 1,
          provider: "openai",
          model: "gpt-4o",
          promptTokens: 10,
          completionTokens: 10,
          totalTokens: 20,
          costUsd: "0.001",
          latencyMs: 100,
          requestJson: { msg: "first" },
        })

        // Duplicate attempt at same (runId, stepIndex, attemptPurpose, attemptNumber)
        // should NOT throw, and should DO NOTHING (idempotent)
        await store.recordModelAttempt({
          id: "att-1-dup",
          runId: "run-attempt-idemp",
          stepIndex: 1,
          attemptPurpose: "reasoning",
          attemptNumber: 1,
          provider: "openai",
          model: "gpt-4o",
          promptTokens: 999,
          completionTokens: 999,
          totalTokens: 1998,
          costUsd: "9.999",
          latencyMs: 500,
          requestJson: { msg: "duplicate" },
        })

        // Insert second attempt at stepIndex 2
        await store.recordModelAttempt({
          id: "att-2",
          runId: "run-attempt-idemp",
          stepIndex: 2,
          attemptPurpose: "reasoning",
          attemptNumber: 1,
          provider: "openai",
          model: "gpt-4o",
          promptTokens: 20,
          completionTokens: 20,
          totalTokens: 40,
          costUsd: "0.002",
          latencyMs: 120,
          requestJson: { msg: "step-2" },
        })

        const attempts = await store.loadModelAttempts("run-attempt-idemp")
        expect(attempts).toHaveLength(2)
        expect(attempts[0].id).toBe("att-1")
        expect(attempts[0].stepIndex).toBe(1)
        expect(attempts[0].attemptPurpose).toBe("reasoning")
        expect(attempts[0].promptTokens).toBe(10) // not overwritten by duplicate
        expect(attempts[1].id).toBe("att-2")
        expect(attempts[1].stepIndex).toBe(2)
      } finally {
        await store.clear()
        await client.close()
      }
    })

    test("round trips unpriced model attempts and clears terminal run cost", async () => {
      const client = createDatabaseClient({ url: testDatabaseUrl, max: 2 })
      const store = new PostgresRunStore({ client })
      await store.clear()
      const runId = "run-unpriced-" + Date.now()

      try {
        await store.seedRun(runId, "queued")
        const claimResult = await store.claim({ runId, workerId: "worker-unpriced" })
        if (claimResult.kind !== "claimed") throw new Error("claim failed")

        await store.recordModelAttempt({
          id: "attempt-unpriced-" + Date.now(),
          runId,
          attemptNumber: 1,
          provider: "openai",
          model: "proxy-model",
          promptTokens: 10,
          completionTokens: 5,
          totalTokens: 15,
          costUsd: 0,
          pricing: "unpriced",
          latencyMs: 20,
          requestJson: { prompt: "test" },
        })

        const [attempt] = await store.loadModelAttempts(runId)
        expect(attempt?.pricing).toBe("unpriced")
        expect(attempt?.costUsd).toBeNull()

        const transition = await store.transition({
          claim: claimResult.claim,
          expectedState: "queued",
          expectedStateVersion: claimResult.stateVersion,
          nextState: "completed",
          promptTokens: 10,
          completionTokens: 5,
          costUsd: "0.01",
          pricing: "priced",
        })
        expect(transition.kind).toBe("transitioned")
        expect((await store.loadRun(runId))?.costUsd).toBeNull()
      } finally {
        await store.clear()
        await client.close()
      }
    })
  }
})
