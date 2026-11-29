import { expect, test } from "bun:test"
import { canonicalJson, digestOf } from "@harness/core"
import { EventPayloadSchemas, TrajectoryEventSchema, type TrajectoryEvent } from "@harness/protocol"
import { runCli } from "../src/index"
import { runStaticControl } from "./reviewed-fixture-static-control"

const launch = async (args: string[]) => {
  const out: string[] = []
  const errors: string[] = []
  const start = performance.now()
  const code = await runCli(args, {
    env: {},
    stdout: (line) => out.push(line),
    stderr: (line) => errors.push(line),
  })
  return { code, out, errors, latencyMs: performance.now() - start }
}

test("an unrecognized internal fixture is rejected before a run starts", async () => {
  const result = await launch(["judge-fixture", "--fixture", "unknown", "--poc"])
  expect(result.code).toBe(1)
  expect(result.out).toEqual([])
  expect(result.errors.join("\n")).toContain("Unknown reviewed fixture")
})

test("ordinary Judge cannot opt into fixture execution", async () => {
  const result = await launch(["judge", "--fixture", "reviewed-value", "--poc"])
  expect(result.code).toBe(1)
  expect(result.out).toEqual([])
})

test("the internal fixture command freezes the disabled profile by default", async () => {
  const result = await launch(["judge-fixture", "--fixture", "reviewed-value"])
  expect(result.code).toBe(0)
  const { runId, events } = JSON.parse(result.out[0])
  expect(events.every((event: { runId: string }) => event.runId === runId)).toBe(true)
  expect(events[0]).toMatchObject({ type: "run.started", payload: { snapshot: {
    enablePocExecution: false, localExecution: { backend: "disabled" },
  } } })
  expect(events.some((event: { type: string }) => event.type === "stage.started" || event.type === "provider.attempted")).toBe(false)
})

const isolated = Bun.env.HARNESS_TEST_ISOLATED_PROFILE === "reviewed-fixture-container-v1"

test("rejects an unreviewed state measurement ID", async () => {
  const result = await launch(["judge-fixture", "--fixture", "reviewed-value", "--poc", "--probe", "other-value"])
  expect(result.code).toBe(1)
  expect(result.out).toEqual([])
  expect(result.errors.join("\n")).toContain("Unknown reviewed state probe")
})

test("the disabled probe arm freezes the measurement identity with a zero probe budget", async () => {
  const result = await launch(["judge-fixture", "--fixture", "reviewed-value", "--probe", "recorded-value"])
  expect(result.code).toBe(0)
  const { events } = JSON.parse(result.out[0])
  expect(events[0].payload.snapshot).toMatchObject({
    enablePocExecution: false, maxProbeRuns: 0, reviewedFixture: { probeId: "recorded-value" },
  })
  expect(events.some((event: { type: string }) => event.type === "stage.finished")).toBe(false)
})

test.skipIf(isolated)("the enabled profile records unavailable isolation without runtime evidence", async () => {
  const result = await launch(["judge-fixture", "--fixture", "reviewed-value", "--poc"])
  expect(result.code).toBe(1)
  const { events } = JSON.parse(result.out[0])
  expect(events[0]).toMatchObject({ type: "run.started", payload: { snapshot: { enablePocExecution: true,
    localExecution: { backend: "host" },
  } } })
  const stage = events.find((event: { type: string }) => event.type === "stage.finished")
  expect(stage.payload.verification).toMatchObject({ outcome: "unavailable", processMs: 0 })
  expect(stage.payload.runtimeEvidence).toBeUndefined()
})

test.skipIf(!isolated)("the internal CLI records the off arm and the pinned native assertion under the same case identity", async () => {
  const off = await launch(["judge-fixture", "--fixture", "reviewed-value"])
  const on = await launch(["judge-fixture", "--fixture", "reviewed-value", "--poc"])
  expect(off.code).toBe(0)
  expect(on.code).toBe(0)
  const baseline = JSON.parse(off.out[0])
  const native = JSON.parse(on.out[0])
  const started = native.events[0].payload
  expect(started.snapshot.reviewedFixture).toEqual(baseline.events[0].payload.snapshot.reviewedFixture)
  expect(started.snapshotDigest).not.toBe(baseline.events[0].payload.snapshotDigest)
  expect(started.snapshot).toMatchObject({ enablePocExecution: true, localExecution: { backend: "host", platform: "linux" } })
  expect(native.events.every((event: { runId: string }) => event.runId === native.runId)).toBe(true)
  expect(native.events.filter((event: { type: string }) => event.type === "provider.attempted")).toHaveLength(0)
  const stage = native.events.find((event: { type: string }) => event.type === "stage.finished")
  expect(stage.payload.runtimeEvidence).toMatchObject({
    fixtureId: "reviewed-value", claimId: "target-returns-expected-value", suite: "ReviewedTest", test: "testValue", outcome: "passed",
  })
  expect(native.events.at(-1).payload.verdict).toMatchObject({ validity: "unverified" })
}, 90_000)

test.skipIf(!isolated)("records a paired end-to-end receipt for the reviewed state probe", async () => {
  const args = ["judge-fixture", "--fixture", "reviewed-value", "--probe", "recorded-value"]
  const off = await launch(args)
  const on = await launch([...args, "--poc"])
  expect(off.code).toBe(0)
  expect(on.code).toBe(0)
  const report = (result: typeof on) => {
    const { runId, events } = JSON.parse(result.out[0]) as { runId: string; events: TrajectoryEvent[] }
    for (const [i, event] of events.entries()) {
      expect(TrajectoryEventSchema.safeParse(event).success).toBe(true)
      expect(event.runId).toBe(runId)
      expect(event.sequence).toBe(i + 1)
      expect(event.payloadDigest).toBe(digestOf(event.payload))
    }
    const config = EventPayloadSchemas["run.started"].parse(events[0].payload)
    const attempts = events.filter((event) => event.type === "provider.attempted")
    expect(attempts).toHaveLength(0)
    const stage = events.find((event) => event.type === "stage.finished")
    const verification = stage && EventPayloadSchemas["stage.finished"].parse(stage.payload)
    return { runId, events, config, verification, latencyMs: result.latencyMs, providerAttempts: attempts.length,
      totalTokens: 0, costUsd: 0 }
  }
  const baseline = report(off)
  const measured = report(on)
  expect(baseline.config.snapshot.reviewedFixture).toEqual(measured.config.snapshot.reviewedFixture)
  expect(baseline.config.profileId).toBe("reviewed-fixture")
  expect(measured.config.profileId).toBe(baseline.config.profileId)
  expect(baseline.config.snapshot).toMatchObject({ enablePocExecution: false, localExecution: { backend: "disabled" } })
  expect(baseline.verification).toBeUndefined()
  expect(measured.config.snapshot).toMatchObject({ enablePocExecution: true, maxProbeRuns: 1, reviewedFixture: { probeId: "recorded-value" } })
  expect(measured.config.snapshotDigest).not.toBe(baseline.config.snapshotDigest)
  expect(measured.verification?.runtimeEvidence).toMatchObject({
    fixtureId: "reviewed-value", claimId: "target-returns-expected-value", snapshotId: "benign-reviewed-fixture",
    suite: "ReviewedState", test: "testRecordValue", outcome: "passed",
    stateMeasurement: { probeId: "recorded-value", valueType: "uint256", before: "0", after: "7" },
  })
  expect(measured.events.filter((event) => event.type === "stage.started")).toHaveLength(1)
  const staticControl = await runStaticControl()
  expect(measured.config.snapshot.reviewedFixture).toMatchObject({
    snapshotId: staticControl.snapshotId, claimId: staticControl.finding.findingId,
  })
  expect(staticControl.profileId).toBe(measured.config.profileId!)
  expect(staticControl.providerAttempts).toBe(2)
  expect(staticControl.events.some((event) => event.type === "tool.completed" && event.payload.toolName === "read_file")).toBe(true)
  expect(staticControl.events.at(-1)?.payload).toMatchObject({ verdictBasis: "static", verdict: { validity: "unverified" } })
  for (const event of staticControl.events) {
    expect(TrajectoryEventSchema.safeParse(event).success).toBe(true)
    expect(event.payloadDigest).toBe(digestOf(event.payload))
  }
  console.log("HARNESS_PROBE_RECEIPT " + canonicalJson({ version: 1, baseline, staticControl, measured }))
}, 90_000)
