import type { RuntimeEvidence, VerificationTelemetry } from "@harness/protocol"

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined

export type FoundryResult =
  | { outcome: RuntimeEvidence["outcome"] }
  | { outcome: "setup_failed"; evidenceReason: NonNullable<VerificationTelemetry["evidenceReason"]> }

export const classifyFoundryResult = (
  stdout: string, exitCode: number, suite: string, test: string, reviewedFailureReason?: string,
): FoundryResult => {
  let suites: Record<string, unknown> | undefined
  try { suites = record(JSON.parse(stdout)) } catch { /* malformed output cannot establish evidence */ }
  if (!suites) return { outcome: "setup_failed", evidenceReason: "malformed_output" }
  const matches = Object.entries(suites)
  if (matches.length === 0) return { outcome: "setup_failed", evidenceReason: "missing_test" }
  if (matches.length !== 1 || matches[0][0].replaceAll("\\", "/") !== suite)
    return { outcome: "setup_failed", evidenceReason: "wrong_suite" }
  const results = record(record(matches[0][1])?.test_results)
  if (!results || Object.keys(results).length !== 1 || !Object.hasOwn(results, test))
    return { outcome: "setup_failed", evidenceReason: "missing_test" }
  const selected = record(results[test])
  if (selected?.status === "Success" && exitCode === 0) return { outcome: "passed" }
  if (selected?.status === "Failure" && exitCode > 0)
    return reviewedFailureReason && selected.reason === reviewedFailureReason
      ? { outcome: "assertion_failed" }
      : { outcome: "setup_failed", evidenceReason: "failure_reason_mismatch" }
  return { outcome: "setup_failed", evidenceReason: "status_mismatch" }
}
