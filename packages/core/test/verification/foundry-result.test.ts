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
