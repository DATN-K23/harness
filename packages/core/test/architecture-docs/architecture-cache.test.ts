import { expect, test } from "bun:test"
import { digestOf } from "../../src/util/digest"
import { readCards } from "../../src/architecture-docs/views"
import {
  buildCacheConfig,
  checkBuildCache,
  createBuildManifest,
  verifyV2CacheConfig,
  verifyV3CacheConfig,
  checkVerifyV3Cache,
} from "../../src/architecture-docs/cache"

const rawCards = await Bun.file(new URL("../../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url)).json()
const cards = readCards(rawCards)

const baseBuildSettings = {
  maxGraphs: 4,
  rounds: 2,
  maxRepairs: 1,
  temperature: 0,
  version: 2,
  promptDigest: "sha256:" + "a".repeat(64),
  model: "claude-haiku-5-5",
  provider: "opencode-go",
  endpointDigest: "sha256:" + "b".repeat(64),
  context: 872000,
  output: 4096,
  timeoutMs: 60000,
  outputField: "max_tokens" as const,
  effort: null,
  inputPrice: null,
  outputPrice: null,
  cachePolicy: "enabled" as const,
  checkpointPolicy: "enabled" as const,
}

test("buildCacheConfig captures cards content digest without runId plus snapshotId, repo, method and schemaVersion", () => {
  const cfg1 = buildCacheConfig(cards, baseBuildSettings)
  const renamedRun = { ...cards, runId: "different-run-id" }
  const cfg2 = buildCacheConfig(renamedRun, baseBuildSettings)
  expect(cfg1.contentDigest).toBe(cfg2.contentDigest)
  expect(cfg1.snapshotId).toBe(cards.snapshotId)
  expect(cfg1.repo).toBe(cards.repo)
  expect(cfg1.extractionMethod).toBe(cards.method)
  expect(cfg1.schemaVersion).toBe(cards.schemaVersion)
  expect(digestOf(cfg1)).toBe(digestOf(cfg2))
})

test("buildCacheConfig invalidates when input content, snapshotId, repo, method, model, prompt or generation settings change", () => {
  const base = digestOf(buildCacheConfig(cards, baseBuildSettings))

  const modCard = structuredClone(cards)
  modCard.cards[0].code += "\n// change"
  expect(digestOf(buildCacheConfig(modCard, baseBuildSettings))).not.toBe(base)

  expect(digestOf(buildCacheConfig({ ...cards, snapshotId: "snaps_other" }, baseBuildSettings))).not.toBe(base)
  expect(digestOf(buildCacheConfig({ ...cards, repo: "other-repo" }, baseBuildSettings))).not.toBe(base)
  expect(digestOf(buildCacheConfig({ ...cards, method: "text", warnings: ["w"], producer: { ...cards.producer, flags: { textFallback: true } } }, baseBuildSettings))).not.toBe(base)
  expect(digestOf(buildCacheConfig(cards, { ...baseBuildSettings, model: "other-model" }))).not.toBe(base)
  expect(digestOf(buildCacheConfig(cards, { ...baseBuildSettings, provider: "openai" }))).not.toBe(base)
  expect(digestOf(buildCacheConfig(cards, { ...baseBuildSettings, promptDigest: "sha256:" + "c".repeat(64) }))).not.toBe(base)
  expect(digestOf(buildCacheConfig(cards, { ...baseBuildSettings, temperature: 0.2 }))).not.toBe(base)
  expect(digestOf(buildCacheConfig(cards, { ...baseBuildSettings, maxGraphs: 3 }))).not.toBe(base)
  expect(digestOf(buildCacheConfig(cards, { ...baseBuildSettings, rounds: 3 }))).not.toBe(base)
  expect(digestOf(buildCacheConfig(cards, { ...baseBuildSettings, slither: true, extractionVersion: 1 }))).not.toBe(base)
  expect(digestOf(buildCacheConfig(cards, { ...baseBuildSettings, verifyEvidence: true, reviewVersion: 1 }))).not.toBe(base)
})

test("checkBuildCache validates matching manifest and detects tampered content or mismatched config", () => {
  const config = buildCacheConfig(cards, baseBuildSettings)
  const result = { views: [] }
  const markdown = "# Doc\n"
  const manifest = createBuildManifest(config, result, markdown)

  expect(checkBuildCache(config, { manifest, result, markdown })).toEqual({ status: "hit" })
  expect(() => checkBuildCache(config, { manifest, result, markdown: "# Tampered\n" })).toThrow("Output differs")
  const otherConfig = buildCacheConfig(cards, { ...baseBuildSettings, model: "other" })
  expect(() => checkBuildCache(otherConfig, { manifest, result, markdown })).toThrow("Output differs")
})

test("checkBuildCache remains backward-compatible with legacy V1 Fjord cached artifacts", async () => {
  const v1Manifest = await Bun.file(new URL("../../../../docs/architecture/fjord-verified/config.json", import.meta.url)).json()
  const v1Result = await Bun.file(new URL("../../../../docs/architecture/fjord-verified/architecture.json", import.meta.url)).json()
  const v1Markdown = await Bun.file(new URL("../../../../docs/architecture/fjord-verified/architecture.md", import.meta.url)).text()

  const currentConfig = buildCacheConfig(cards, {
    ...v1Manifest.config.settings,
    version: 2,
    cachePolicy: "enabled",
    checkpointPolicy: "enabled",
  })
  expect(checkBuildCache(currentConfig, { manifest: v1Manifest, result: v1Result, markdown: v1Markdown }, cards)).toEqual({
    status: "hit",
    legacy: true,
  })
})

test("checkVerifyV3Cache reads official legacy V3 artifact and new architecture-docs-v3 format", async () => {
  const v1Manifest = await Bun.file(new URL("../../../../docs/architecture/fjord-verified/config.json", import.meta.url)).json()
  const v3Manifest = await Bun.file(new URL("../../../../docs/architecture/fjord-v3/config.json", import.meta.url)).json()
  const v3Markdown = await Bun.file(new URL("../../../../docs/architecture/fjord-v3/architecture.md", import.meta.url)).text()

  const { config } = verifyV3CacheConfig(cards, v1Manifest.digest, v3Manifest.config.settings)
  expect(digestOf(config)).toBe(digestOf(v3Manifest.config))
  expect(checkVerifyV3Cache(config, { manifest: v3Manifest, markdown: v3Markdown, result: null })).toEqual({ status: "hit" })
  expect(() => checkVerifyV3Cache(config, { manifest: v3Manifest, markdown: v3Markdown + "\n", result: null })).toThrow("Output mismatch")
})

test("verifyV2CacheConfig matches stored Fjord V2 config digest", async () => {
  const v1Manifest = await Bun.file(new URL("../../../../docs/architecture/fjord-verified/config.json", import.meta.url)).json()
  const v2Manifest = await Bun.file(new URL("../../../../docs/architecture/fjord-v2/config.json", import.meta.url)).json()
  const { config } = verifyV2CacheConfig(cards, v1Manifest.digest, v2Manifest.config.settings)
  expect(digestOf(config)).toBe(digestOf(v2Manifest.config))
})
