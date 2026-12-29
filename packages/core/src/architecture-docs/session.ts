import type { ModelGatewayPort, ModelUsage, ProviderErrorCategory } from "@harness/protocol"
import { z } from "zod"

import { digestOf } from "../util/digest"

export type VerificationAttempt = {
  phase: string
  step: number
  retry: number
  model: string
  latencyMs: number
  usage: ModelUsage
  finish: string
  errorCategory?: ProviderErrorCategory | "format_error" | null
}

export interface CheckpointPort {
  read(key: string): Promise<unknown | undefined>
  write(key: string, value: unknown): Promise<void>
}

export interface VerificationSession {
  gateway: ModelGatewayPort
  checkpoint: CheckpointPort
  runId: string
  config: unknown
  model: string
  system: string
  source: string
  task: string
  context: number
  output: number
  temperature: number
  maxRepairs: number
  onAttempt?: (attempt: VerificationAttempt) => void
  onValidationError?: (message: string) => void
}

export class VerificationFailure extends Error {
  constructor(step: number, public readonly records: VerificationAttempt[], customMessage?: string) {
    super(customMessage ?? "Verification failed at " + step)
  }
}

export class CheckpointFailure extends Error {
  constructor(
    public readonly step: number,
    public readonly records: VerificationAttempt[],
    message: string,
  ) {
    super(message)
    this.name = "CheckpointFailure"
  }
}

const envelope = z.object({
  digest: z.string(),
  payload: z.object({ answer: z.unknown(), records: z.array(z.object({
    phase: z.string(), step: z.number().int(), retry: z.number().int(), model: z.string(),
    latencyMs: z.number().nonnegative(), finish: z.string(),
    errorCategory: z.enum(["transport", "rate_limit", "authentication", "invalid_request", "format_error"]).nullable().optional(),
    usage: z.object({ promptTokens: z.number().nonnegative(), completionTokens: z.number().nonnegative(),
      totalTokens: z.number().nonnegative(), costUsd: z.number().nonnegative(), pricing: z.enum(["priced", "unpriced"]).optional() }),
  })) }),
})

export async function runVerificationTask<T>(session: VerificationSession, phase: string, step: number,
  data: unknown, parse: (raw: unknown) => T): Promise<{ answer: T, records: VerificationAttempt[], fromCheckpoint?: boolean }> {
  const key = digestOf({ config: session.config, phase, step, data }).slice(7)
  let saved: unknown
  try {
    saved = await session.checkpoint.read(key)
  } catch (error) {
    const msg = error instanceof Error && error.message === "Checkpoint mismatch" ? "Checkpoint mismatch" : "Checkpoint read failed"
    throw new CheckpointFailure(step, [], msg)
  }
  if (saved !== undefined) {
    const checked = envelope.safeParse(saved)
    if (!checked.success || digestOf(checked.data.payload) !== checked.data.digest) {
      throw new CheckpointFailure(step, [], "Checkpoint mismatch")
    }
    let answer: T
    try {
      answer = parse(checked.data.payload.answer)
    } catch {
      throw new CheckpointFailure(step, [], "Checkpoint mismatch")
    }
    return {
      answer,
      records: checked.data.payload.records,
      fromCheckpoint: true,
    }
  }
  const records: VerificationAttempt[] = []
  let correction = ""
  for (let retry = 0; retry <= session.maxRepairs; retry++) {
    const content = session.source + "\n" + JSON.stringify({ task: session.task, data, correction })
    const required = Math.ceil((content.length + session.system.length) / 3) + session.output + 128
    if (required > session.context) throw new Error("Context exceeded")
    const response = await session.gateway.executeAttempt({
      profileId: session.model, runId: session.runId, stepIndex: step, attemptIndex: retry, toolsDisabled: true,
      maxOutputTokens: session.output, temperature: session.temperature,
      items: [
        { id: "system", type: "system_prompt", content: session.system, turn: 0, isPinned: true },
        { id: "document", type: "harness_instruction", content, turn: 0, isPinned: false },
      ],
    })
    const record: VerificationAttempt = {
      phase,
      step,
      retry,
      model: session.model,
      latencyMs: response.latencyMs,
      usage: response.usage,
      finish: response.finishReason,
      ...(response.error || response.finishReason === "error"
        ? { errorCategory: response.error?.category ?? "transport" }
        : {}),
    }
    records.push(record)
    session.onAttempt?.(record)
    if (response.error || response.finishReason === "error") {
      throw new VerificationFailure(
        step,
        records,
        `Provider ${response.error?.category ?? "transport"} ${response.error?.statusCode ?? ""}`,
      )
    }
    let raw: unknown
    let answer: T
    try {
      if (response.finishReason !== "stop") throw new Error("Use shorter answers")
      const json = (response.content ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")
      raw = JSON.parse(json)
      answer = parse(raw)
    } catch (error) {
      record.errorCategory = "format_error"
      correction = error instanceof SyntaxError ? "Invalid JSON" : (error as Error).message
      session.onValidationError?.(correction)
      if (retry >= session.maxRepairs) throw new VerificationFailure(step, records)
      continue
    }
    const payload = { answer: raw, records }
    try {
      await session.checkpoint.write(key, { payload, digest: digestOf(payload) })
    } catch {
      throw new CheckpointFailure(step, records, "Checkpoint write failed")
    }
    return { answer, records }
  }
  throw new VerificationFailure(step, records)
}
