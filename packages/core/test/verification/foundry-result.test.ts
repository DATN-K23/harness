import { expect, test } from "bun:test"
import { classifyFoundryResult } from "../../src/verification/foundry-result"

const suite = "test/HarnessFixture.t.sol:ReviewedTest"
const selected = "testValue()"
const expectedReason = "fixture value mismatch"
const output = (status: string, reason?: string) =>
  JSON.stringify({ [suite]: { test_results: { [selected]: { status, reason } } } })

test.each([
  [output("Success"), 0, { outcome: "passed" }],
  [output("Failure", expectedReason), 1, { outcome: "assertion_failed" }],
  [output("Failure"), 1, { outcome: "setup_failed", evidenceReason: "failure_reason_mismatch" }],
  [output("Failure", "OutOfGas"), 1, { outcome: "setup_failed", evidenceReason: "failure_reason_mismatch" }],
  ["{}", 0, { outcome: "setup_failed", evidenceReason: "missing_test" }],
  [JSON.stringify({ OtherSuite: { test_results: { [selected]: { status: "Success" } } } }), 0,
    { outcome: "setup_failed", evidenceReason: "wrong_suite" }],
  [JSON.stringify({ [suite]: { test_results: { "unrelated()": { status: "Success" } } } }), 0,
    { outcome: "setup_failed", evidenceReason: "missing_test" }],
  [output("Success"), 1, { outcome: "setup_failed", evidenceReason: "status_mismatch" }],
  [output("Failure"), 0, { outcome: "setup_failed", evidenceReason: "status_mismatch" }],
  ["not a report", 0, { outcome: "setup_failed", evidenceReason: "malformed_output" }],
] as const)("classifies only the exact reviewed test, case %#", (stdout, code, result) => {
  expect(classifyFoundryResult(stdout, code, suite, selected, expectedReason)).toEqual(result)
})

const measurement = { id: "recorded-value", beforeLog: "reviewed-value-before", afterLog: "reviewed-value-after" }
const probeReport = (decoded_logs: unknown, status = "Success", reason?: string) =>
  JSON.stringify({ [suite]: { test_results: { [selected]: { status, reason, decoded_logs } } } })

test("reads the exact ordered before and after logs from the reviewed test", () => {
  expect(classifyFoundryResult(probeReport(["reviewed-value-before: 0", "reviewed-value-after: 7"]), 0, suite, selected,
    expectedReason, measurement)).toEqual({
    outcome: "passed", stateMeasurement: { probeId: "recorded-value", valueType: "uint256", before: "0", after: "7" },
  })
})

test.each([
  [],
  ["reviewed-value-after: 7"],
  ["reviewed-value-after: 7", "reviewed-value-before: 0"],
  ["reviewed-value-before: 0", "reviewed-value-after: 07"],
  ["reviewed-value-before: 0", `reviewed-value-after: ${2n ** 256n}`],
  ["reviewed-value-before: 0", "reviewed-value-before: 1", "reviewed-value-after: 7"],
])("withholds incomplete or malformed measurements, case %#", (...logs) => {
  expect(classifyFoundryResult(probeReport(logs), 0, suite, selected, expectedReason, measurement))
    .toEqual({ outcome: "setup_failed", evidenceReason: "invalid_state_measurement" })
})

test("a failed reviewed test contributes no state measurement even if it emitted logs", () => {
  const stdout = probeReport(["reviewed-value-before: 0", "reviewed-value-after: 7"], "Failure", expectedReason)
  expect(classifyFoundryResult(stdout, 1, suite, selected, expectedReason, measurement))
    .toEqual({ outcome: "assertion_failed" })
})
