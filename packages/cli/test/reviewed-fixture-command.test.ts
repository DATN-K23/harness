import { expect, test } from "bun:test"
import { runCli } from "../src/index"

const launch = async (args: string[]) => {
  const out: string[] = []
  const errors: string[] = []
  const code = await runCli(args, {
    env: {},
    stdout: (line) => out.push(line),
    stderr: (line) => errors.push(line),
  })
  return { code, out, errors }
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
