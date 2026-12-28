import { mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { digestOf } from "@harness/core"
import { CheckpointFailure } from "@harness/core/architecture-docs/session"
import type { ArchitectureStopReason } from "@harness/core/architecture-docs/telemetry"
import { redactSecrets, RealModelGateway } from "@harness/llm"
import type { CardsFile, ModelGatewayPort } from "@harness/protocol"
import type { RuntimeConfig } from "../config"
import { verifyArtifactManifestCards, type VerifySettingsInput } from "./cache"
import { extract } from "./facts"
import type { View } from "./views"

export async function readJsonFile(path: string, label: string): Promise<unknown> {
  const file = Bun.file(path)
  if (!(await file.exists())) throw new Error(`Expected ${label} at missing path`)
  try {
    return await file.json()
  } catch {
    throw new Error(`Invalid JSON in ${label}`)
  }
}

export async function readTextFile(path: string, label: string): Promise<string> {
  const file = Bun.file(path)
  if (!(await file.exists())) throw new Error(`Expected ${label} at missing path`)
  return await file.text()
}

export async function directoryExists(dir: string): Promise<boolean> {
  const found = await stat(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null
    throw error
  })
  return found !== null
}

export async function atomicWriteDirectory(dir: string, prefix: string, files: Record<string, string>): Promise<void> {
  await mkdir(dirname(dir), { recursive: true })
  const temp = await mkdtemp(join(dirname(dir), prefix))
  try {
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(temp, name), content)
    }
    await rename(temp, dir)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

export function createModelGateway(env: RuntimeConfig, overrides?: {
  timeoutMs?: number
  reasoningEffort?: RuntimeConfig["modelReasoningEffort"]
}): ModelGatewayPort {
  return new RealModelGateway({
    apiKey: env.modelApiKey,
    model: env.modelName,
    baseURL: env.modelBaseUrl,
    timeoutMs: overrides?.timeoutMs ?? env.modelTimeoutMs,
    outputTokensField: env.modelOutputTokensField,
    reasoningEffort: overrides?.reasoningEffort ?? env.modelReasoningEffort,
    inputCostPerMTok: env.modelInputCostPerMTok,
    outputCostPerMTok: env.modelOutputCostPerMTok,
  })
}

export function sanitizeCliErrorMessage(error: unknown, allowedPrefix: RegExp, fallback: string, secrets: string[] = []): string {
  const raw = error instanceof Error ? redactSecrets(error.message, secrets) : ""
  return allowedPrefix.test(raw) ? raw : fallback
}

export function verifySettingsInput(
  env: RuntimeConfig,
  rawEnv: Record<string, string | undefined>,
  reviewer: string,
): VerifySettingsInput {
  const explicit = (key: string) => rawEnv[key] !== undefined && rawEnv[key] !== ""
  return {
    provider: env.providerName,
    endpointDigest: digestOf(env.modelBaseUrl ?? "default"),
    model: env.modelName,
    reviewer,
    context: env.modelMaxContextTokens ?? 32000,
    outputField: env.modelOutputTokensField,
    ...(explicit("MODEL_MAX_OUTPUT_TOKENS") ? { output: env.modelMaxOutputTokens } : {}),
    ...(explicit("MODEL_TIMEOUT_MS") ? { timeoutMs: env.modelTimeoutMs } : {}),
    ...(explicit("MODEL_REASONING_EFFORT") ? { effort: env.modelReasoningEffort } : {}),
  }
}

export function architectureEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  return {
    ...env,
    PROVIDER_NAME: env.ARCHITECTURE_PROVIDER ?? env.PROVIDER_NAME,
    MODEL_NAME: env.ARCHITECTURE_MODEL ?? env.MODEL_NAME,
    MODEL_TIMEOUT_MS: env.ARCHITECTURE_TIMEOUT_MS ?? env.MODEL_TIMEOUT_MS,
  }
}

export async function loadVerifiedParentArtifact(inputDir: string, cards: CardsFile) {
  const inputRaw = await readJsonFile(join(inputDir, "architecture.json"), "input/architecture.json")
  if (!inputRaw || typeof inputRaw !== "object" || !Array.isArray((inputRaw as { views?: unknown }).views)) {
    throw new Error("Invalid JSON in input/architecture.json")
  }
  const input = inputRaw as { views: View[], extracted?: unknown }
  const markdown = await readTextFile(join(inputDir, "architecture.md"), "input/architecture.md")
  const parentRaw = await readJsonFile(join(inputDir, "config.json"), "input/config.json")
  if (!parentRaw || typeof parentRaw !== "object") {
    throw new Error("Invalid JSON in input/config.json")
  }
  const parent = parentRaw as { config?: unknown, digest?: string }
  const extracted = extract(cards)
  if (
    !verifyArtifactManifestCards(parent.config, cards) ||
    digestOf({ result: input, markdown }) !== parent.digest ||
    digestOf(input.extracted) !== digestOf(extracted)
  ) {
    throw new Error("Input digest mismatch")
  }
  return { views: input.views, extracted, parentDigest: parent.digest }
}

export function mapVerificationStopReason(error: unknown, message: string): ArchitectureStopReason {
  if (/^Provider /.test(message)) return "provider_error"
  if (message.includes("Context exceeded")) return "context_overflow"
  if (error instanceof CheckpointFailure || message.startsWith("Checkpoint ")) return "checkpoint_error"
  if (/^Verification failed/.test(message)) return "repair_exhausted"
  return "execution_error"
}
