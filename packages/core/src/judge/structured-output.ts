// Adapted from OpenCode packages/opencode/src/session/prompt.ts (createStructuredOutputTool, STRUCTURED_OUTPUT_DESCRIPTION)
// @ 3f393d78bf (MIT License, Copyright (c) 2025 opencode). See NOTICE.
import {
  verdictSubmissionJsonSchema,
  type ModelToolCall,
  type ToolDefinition,
  type ToolRegistryPort,
} from "@harness/protocol"
import { loadPrompt } from "../prompts/index"
import { usesV3, usesV4, type VerificationChecks, type VerificationDirection } from "./bidirectional-verifier"

export const SubmitVerdictToolName = "submit_verdict"
export const SubmitVerificationToolName = "submit_verification"

const SubmissionToolNames: readonly string[] = [SubmitVerdictToolName, SubmitVerificationToolName]

const SubmissionRules = `IMPORTANT:
- Call this tool exactly once, at the end of your work, and no other tool in the same reply
- The arguments must be valid JSON matching the required schema
- Complete all necessary reading and probing BEFORE calling this tool
- The harness validates the submission; if it is rejected you are told why and may submit again`

const directionFields = {
  reachability: { type: "string", enum: ["reachable", "blocked", "incomplete"] },
  reconstruction: { type: "string", enum: ["reconstructed", "blocked", "incomplete"] },
} as const

// The v3 fields, offered optional: a reply without them is read as `unclear`, never refused.
const trustField = { trustedMisuse: { type: "string", enum: ["yes", "no", "unclear"] } } as const
const intentFields = {
  intendedBehavior: { type: "string", enum: ["yes", "no", "unclear"] },
  intendedBehaviorSource: { type: "string" },
} as const
const impactFields = {
  actualImpact: { type: "string", enum: ["as_claimed", "lower", "none"] },
  actualSeverity: { type: "string", enum: ["HIGH", "MEDIUM", "LOW", "NONE"] },
} as const

/**
 * The verification result submission. Given a direction it asks for that direction's field only (both required):
 * the only tool a direction keeps once its step budget is used up. Offered with both fields, models fill both
 * (measured 2026-10-23), so the per-direction form is what a forced step sends.
 */
export const submitVerificationTool = (direction?: VerificationDirection, checks?: VerificationChecks): ToolDefinition => {
  const field = direction === undefined ? undefined : direction === "forward" ? "reachability" : "reconstruction"
  return {
    name: SubmitVerificationToolName,
    description: `Submit the result of the ${direction ?? "current"} verification direction (${
      field ?? "forward: reachability; backward: reconstruction"
    }, with explanation).\n\n${SubmissionRules}`,
    parameters: {
      type: "object",
      properties: {
        ...(field === undefined ? directionFields : { [field]: directionFields[field] }),
        ...(usesV3(checks) ? trustField : {}),
        ...(usesV3(checks) && direction !== "forward" ? impactFields : {}),
        ...(usesV4(checks) ? intentFields : {}),
        explanation: { type: "string" },
      },
      required: field === undefined ? ["explanation"] : [field, "explanation"],
      additionalProperties: false,
    },
  }
}

/** The verdict submission; also the only tool the verdict phase keeps once its reading stops finding new evidence. */
export const submitVerdictTool = (): ToolDefinition => ({
  name: SubmitVerdictToolName,
  description: `Submit your final verdict in the verdict format from your instructions.\n\n${SubmissionRules}`,
  parameters: verdictSubmissionJsonSchema(),
})

/** The submission tools, offered after the snapshot tools so the cached prefix of the read tools is unchanged. */
export const submissionTools = (checks?: VerificationChecks): ToolDefinition[] => [submitVerificationTool(undefined, checks), submitVerdictTool()]

/** The instruction pinned after the system prompt; its digest is recorded in the run configuration (Rule R1). */
export const structuredOutputPrompt = () => loadPrompt("structured-output.v1")

/**
 * The run's registry with the submission tools. A submission is read by the step, never dispatched; should one reach
 * the registry anyway, it is an error result rather than a silent success.
 */
export const withSubmissionTools = (registry: ToolRegistryPort, checks?: VerificationChecks): ToolRegistryPort => {
  const definitions = [...registry.definitions(), ...submissionTools(checks)]
  return {
    definitions: () => definitions,
    execute: (call, signal) =>
      SubmissionToolNames.includes(call.toolName)
        ? Promise.resolve({ content: `${call.toolName} is read by the harness and cannot be dispatched.`, isError: true })
        : registry.execute(call, signal),
  }
}

export const offersSubmission = (tools: readonly ToolDefinition[]) =>
  tools.some((tool) => tool.name === SubmitVerdictToolName)

/**
 * The reply a submission stands for: its arguments as JSON text, validated exactly like a text reply. Arguments the
 * provider could not parse are passed on raw, so validation reports them instead of a schema-valid empty object.
 */
export const submittedText = (calls: readonly ModelToolCall[]): string | undefined => {
  const submission = calls.find((call) => SubmissionToolNames.includes(call.name))
  if (submission === undefined) return undefined
  return submission.argumentsError === undefined ? JSON.stringify(submission.arguments) : (submission.rawArguments ?? "")
}
