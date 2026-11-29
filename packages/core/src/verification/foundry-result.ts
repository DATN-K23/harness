import { StateMeasurementSchema, type RuntimeEvidence, type StateMeasurement, type VerificationTelemetry } from "@harness/protocol"
import type { ReviewedProbeDefinition } from "./contracts"

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined

export type FoundryResult =
  | { outcome: RuntimeEvidence["outcome"]; stateMeasurement?: StateMeasurement }
  | { outcome: "setup_failed"; evidenceReason: NonNullable<VerificationTelemetry["evidenceReason"]> }

const readMeasurement = (logs: unknown, probe: ReviewedProbeDefinition): StateMeasurement | undefined => {
  if (!Array.isArray(logs) || logs.length !== 2) return undefined
  const value = (log: unknown, key: string) => {
    const prefix = `${key}: `
    return typeof log === "string" && log.startsWith(prefix) ? log.slice(prefix.length) : undefined
  }
  return StateMeasurementSchema.safeParse({
    probeId: probe.id, valueType: "uint256",
    before: value(logs[0], probe.beforeLog), after: value(logs[1], probe.afterLog),
  }).data
}

export const classifyFoundryResult = (
  stdout: string, exitCode: number, suite: string, test: string, reviewedFailureReason?: string, probe?: ReviewedProbeDefinition,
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
  if (selected?.status === "Success" && exitCode === 0) {
    if (!probe) return { outcome: "passed" }
    const stateMeasurement = readMeasurement(selected.decoded_logs, probe)
    return stateMeasurement ? { outcome: "passed", stateMeasurement }
      : { outcome: "setup_failed", evidenceReason: "invalid_state_measurement" }
  }
  if (selected?.status === "Failure" && exitCode > 0)
    return reviewedFailureReason && selected.reason === reviewedFailureReason
      ? { outcome: "assertion_failed" }
      : { outcome: "setup_failed", evidenceReason: "failure_reason_mismatch" }
  return { outcome: "setup_failed", evidenceReason: "status_mismatch" }
}
