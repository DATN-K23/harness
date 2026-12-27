import type { ModelGatewayPort, ModelUsage } from "@harness/protocol"
import { z } from "zod"

import { digestOf } from "../util/digest"

export type VerificationAttempt = {
  phase: string, step: number, retry: number, model: string, latencyMs: number, usage: ModelUsage, finish: string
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
  constructor(step: number, public readonly records: VerificationAttempt[]) {
    super("Verification failed at " + step)
  }
}

const envelope = z.object({
  digest: z.string(),
  payload: z.object({ answer: z.unknown(), records: z.array(z.object({
    phase: z.string(), step: z.number().int(), retry: z.number().int(), model: z.string(),
    latencyMs: z.number().nonnegative(), finish: z.string(),
    usage: z.object({ promptTokens: z.number().nonnegative(), completionTokens: z.number().nonnegative(),
      totalTokens: z.number().nonnegative(), costUsd: z.number().nonnegative(), pricing: z.enum(["priced", "unpriced"]).optional() }),
  })) }),
})

export async function runVerificationTask<T>(session: VerificationSession, phase: string, step: number,
  data: unknown, parse: (raw: unknown) => T): Promise<{ answer: T, records: VerificationAttempt[] }> {
  const key = digestOf({ config: session.config, phase, step, data }).slice(7)
  const saved = await session.checkpoint.read(key)
  if (saved !== undefined) {
    const checked = envelope.safeParse(saved)
    if (!checked.success || digestOf(checked.data.payload) !== checked.data.digest) throw new Error("Checkpoint mismatch")
    return { answer: parse(checked.data.payload.answer), records: checked.data.payload.records }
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
    const record = { phase, step, retry, model: session.model, latencyMs: response.latencyMs,
      usage: response.usage, finish: response.finishReason }
    records.push(record)
    session.onAttempt?.(record)
    if (response.error || response.finishReason === "error") {
      throw new Error(`Provider ${response.error?.category ?? "transport"} ${response.error?.statusCode ?? ""}`)
    }
    let raw: unknown
    let answer: T
    try {
      if (response.finishReason !== "stop") throw new Error("Use shorter answers")
      const json = (response.content ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")
      raw = JSON.parse(json)
      answer = parse(raw)
    } catch (error) {
      correction = error instanceof SyntaxError ? "Invalid JSON" : (error as Error).message
      session.onValidationError?.(correction)
      if (retry >= session.maxRepairs) throw new VerificationFailure(step, records)
      continue
    }
    const payload = { answer: raw, records }
    await session.checkpoint.write(key, { payload, digest: digestOf(payload) })
    return { answer, records }
  }
  throw new VerificationFailure(step, records)
}
