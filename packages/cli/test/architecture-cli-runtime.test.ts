import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import type { ModelGatewayPort } from "@harness/protocol"
import { runArchitectureBuild } from "../src/architecture/main"
import { runArchitectureVerifyV2 } from "../src/architecture/verify-v2"
import { runArchitectureVerifyV3 } from "../src/architecture/verify-v3"
import { fileCheckpoints } from "../src/architecture/checkpoint"

const cardsPath = new URL("../../../docs/audit/samples/2024-08-fjord.cards.json", import.meta.url).pathname
const fjordV1Dir = new URL("../../../docs/architecture/fjord-verified", import.meta.url).pathname
const fjordV2Dir = new URL("../../../docs/architecture/fjord-v2", import.meta.url).pathname
const fjordV3Dir = new URL("../../../docs/architecture/fjord-v3", import.meta.url).pathname

const tempDirs: string[] = []
afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

const testEnv = {
  DATABASE_URL: "local",
  PROVIDER_NAME: "opencode-go",
  OPENCODE_GO_API_KEY: "oc_sk_test_dummy_key_1234567890",
  OPENCODE_GO_MODEL: "claude-haiku-5-5",
  MODEL_MAX_CONTEXT_TOKENS: "872000",
  MODEL_MAX_OUTPUT_TOKENS: "8192",
  MODEL_TIMEOUT_MS: "120000",
  MODEL_REASONING_EFFORT: "low",
}

const view = { name: "SystemArchitecture", focus: "Components" }
const comp = { id: "Auction", title: "Auction", sources: [1] }

function makeGateway(responses: unknown[]) {
  let calls = 0
  const gateway: ModelGatewayPort = {
    async executeAttempt(req) {
      const idx = calls++
      return {
        attemptId: `${req.runId}:${req.stepIndex}:${req.attemptIndex}`,
        finishReason: "stop",
        content: JSON.stringify(responses[idx]),
        latencyMs: 5,
        usage: { promptTokens: 50, completionTokens: 10, totalTokens: 60, costUsd: 0, pricing: "unpriced" },
      }
    },
  }
  return { gateway, calls: () => calls }
}

async function buildSlitherParent(root: string): Promise<string> {
  const parent = join(root, "parent")
  const parentGateway = makeGateway([[view], { components: [comp], links: [] }, [{ i: 1, issue: "ok" }]])
  await runArchitectureBuild(["--cards", cardsPath, "--out", parent, "--rounds", "1", "--slither", "--verify-evidence"], {
    env: testEnv,
    gateway: parentGateway.gateway,
    silent: true,
  })
  expect(parentGateway.calls()).toBe(3)
  return parent
}

const v3Responses = [
  [{ id: "1N1", issue: "", text: "", lines: [1] }],
  [{ id: "1N1", issue: "", text: "", lines: [1] }],
  [{ id: "1N1", pick: "original", lines: [1] }],
  [{ id: "1N1", pick: "original", lines: [1] }],
  [{ id: "1N1", defect: "none" }],
]

const v2Responses = [
  [{ id: "1N1", text: "Auction", sources: [1] }],
  [{ id: "1N1", pick: "original", parts: [{ fact: "Auction", lines: [1] }] }],
  [{ id: "1N1", text: "Auction", parts: [{ fact: "Auction", refs: [[1, "FjordAuction"]] }] }],
]

describe("CLI architecture:build cache, --no-cache and checkpoint recovery", () => {
  test("executes build, hits cache with 0 model calls, protects against tampered output, and respects --no-cache on fresh directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "arch-cli-test-"))
    tempDirs.push(root)
    const out1 = join(root, "run1")

    const g1 = makeGateway([[view], { components: [comp], links: [] }])
    const res1 = await runArchitectureBuild(["--cards", cardsPath, "--out", out1, "--rounds", "1"], {
      env: testEnv,
      gateway: g1.gateway,
      silent: true,
    })
    expect(g1.calls()).toBe(2)
    expect(res1.cacheHit).toBe(false)
    expect(res1.telemetry.cacheHits).toBe(0)
    expect(res1.telemetry.totalModelCalls).toBe(2)

    // Repeat against same directory -> cache hit with 0 model calls
    const g2 = makeGateway([])
    const res2 = await runArchitectureBuild(["--cards", cardsPath, "--out", out1, "--rounds", "1"], {
      env: testEnv,
      gateway: g2.gateway,
      silent: true,
    })
    expect(g2.calls()).toBe(0)
    expect(res2.cacheHit).toBe(true)
    expect(res2.telemetry.cacheHits).toBe(1)

    // Passing --no-cache on an existing output directory refuses to overwrite existing artifact
    const g3 = makeGateway([[view], { components: [comp], links: [] }])
    await expect(
      runArchitectureBuild(["--cards", cardsPath, "--out", out1, "--rounds", "1", "--no-cache"], {
        env: testEnv,
        gateway: g3.gateway,
        silent: true,
      }),
    ).rejects.toThrow("Choose a new directory")
    expect(g3.calls()).toBe(0)

    // Passing --no-cache on a new directory runs independently
    const out2 = join(root, "run2")
    const res3 = await runArchitectureBuild(["--cards", cardsPath, "--out", out2, "--rounds", "1", "--no-cache"], {
      env: testEnv,
      gateway: g3.gateway,
      silent: true,
    })
    expect(g3.calls()).toBe(2)
    expect(res3.cacheHit).toBe(false)

    // Tampering with architecture.md invalidates cache and protects existing directory
    await writeFile(join(out1, "architecture.md"), "# Corrupted\n")
    await expect(
      runArchitectureBuild(["--cards", cardsPath, "--out", out1, "--rounds", "1"], {
        env: testEnv,
        gateway: g2.gateway,
        silent: true,
      }),
    ).rejects.toThrow("Output differs")

    // Changing an output-affecting environment setting invalidates the cache before any model call
    const g4 = makeGateway([])
    await expect(
      runArchitectureBuild(["--cards", cardsPath, "--out", out1, "--rounds", "1"], {
        env: { ...testEnv, MODEL_REASONING_EFFORT: "high" },
        gateway: g4.gateway,
        silent: true,
      }),
    ).rejects.toThrow("Output differs")
    expect(g4.calls()).toBe(0)
  })

  test("recovers interrupted CLI build from .partial checkpoint directory and never publishes partial output on failure", async () => {
    const root = await mkdtemp(join(tmpdir(), "arch-cli-ckpt-"))
    tempDirs.push(root)
    const out = join(root, "interrupted")

    let calls = 0
    const failingGateway: ModelGatewayPort = {
      async executeAttempt() {
        calls++
        if (calls === 2) {
          return {
            attemptId: "err",
            finishReason: "error",
            latencyMs: 3,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, pricing: "unpriced" },
            error: { category: "transport", statusCode: 502, message: "bad gateway", isRetryable: true },
          }
        }
        return {
          attemptId: "ok",
          finishReason: "stop",
          content: JSON.stringify([view]),
          latencyMs: 4,
          usage: { promptTokens: 30, completionTokens: 10, totalTokens: 40, costUsd: 0, pricing: "unpriced" },
        }
      },
    }

    let failure: unknown
    try {
      await runArchitectureBuild(["--cards", cardsPath, "--out", out, "--rounds", "1"], {
        env: testEnv,
        gateway: failingGateway,
        silent: true,
      })
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toContain("Provider failure")
    const failureTelemetry = (failure as { telemetry?: Record<string, unknown> }).telemetry
    expect(failureTelemetry?.status).toBe("failed")
    expect(failureTelemetry?.stopReason).toBe("provider_error")
    expect(failureTelemetry?.totalModelCalls).toBe(2)
    expect(failureTelemetry?.failedCalls).toBe(1)
    expect(JSON.stringify(failureTelemetry)).not.toContain("bad gateway")
    expect(String(failure)).not.toContain("bad gateway")

    // Final output directory must NOT exist when execution fails midway
    expect(await Bun.file(join(out, "architecture.json")).exists()).toBe(false)

    // Resume on the same output path: discovery step is read from out + ".partial", only round 1 is called
    const resumeGateway = makeGateway([{ components: [comp], links: [] }])
    const resumed = await runArchitectureBuild(["--cards", cardsPath, "--out", out, "--rounds", "1"], {
      env: testEnv,
      gateway: resumeGateway.gateway,
      silent: true,
    })
    expect(resumeGateway.calls()).toBe(1)
    expect(resumed.telemetry.checkpointHits).toBe(1)
    expect(resumed.telemetry.totalModelCalls).toBe(1)
    expect(await Bun.file(join(out, "architecture.json")).exists()).toBe(true)
  })

  test("fileCheckpoints rejects corrupt JSON on disk instead of silently ignoring", async () => {
    const root = await mkdtemp(join(tmpdir(), "arch-ckpt-corrupt-"))
    tempDirs.push(root)
    await writeFile(join(root, "badkey.json"), "{ invalid json")
    const port = fileCheckpoints(root, "run-1")
    await expect(port.read("badkey")).rejects.toThrow()
  })

  test("CLI verify-v3 hits cache on official Fjord V3 artifact with 0 model calls", async () => {
    const g = makeGateway([])
    const res = await runArchitectureVerifyV3(
      ["--cards", cardsPath, "--input", fjordV1Dir, "--out", fjordV3Dir, "--reviewer", "gpt-5.6-luna"],
      { env: testEnv, gateway: g.gateway, silent: true },
    )
    expect(res.cacheHit).toBe(true)
    expect(g.calls()).toBe(0)
  })

  test("CLI verify-v3 rejects mismatched generation settings and --no-cache on an existing artifact", async () => {
    const g = makeGateway([])
    await expect(
      runArchitectureVerifyV3(
        ["--cards", cardsPath, "--input", fjordV1Dir, "--out", fjordV3Dir, "--reviewer", "gpt-5.6-luna"],
        { env: { ...testEnv, MODEL_REASONING_EFFORT: "high" }, gateway: g.gateway, silent: true },
      ),
    ).rejects.toThrow("Output mismatch")
    await expect(
      runArchitectureVerifyV3(
        ["--cards", cardsPath, "--input", fjordV1Dir, "--out", fjordV3Dir, "--reviewer", "gpt-5.6-luna", "--no-cache"],
        { env: testEnv, gateway: g.gateway, silent: true },
      ),
    ).rejects.toThrow("Choose another directory")
    expect(g.calls()).toBe(0)
  })

  test("new verify-v3 run records config policies, caches its artifact and rejects changed config", async () => {
    const root = await mkdtemp(join(tmpdir(), "arch-v3-new-"))
    tempDirs.push(root)
    const parent = await buildSlitherParent(root)
    const out = join(root, "v3")
    const g = makeGateway(v3Responses)
    const res = await runArchitectureVerifyV3(
      ["--cards", cardsPath, "--input", parent, "--out", out, "--reviewer", "gpt-5.6-luna"],
      { env: testEnv, gateway: g.gateway, silent: true },
    )
    expect(g.calls()).toBe(5)
    expect(res.cacheHit).toBe(false)
    expect(res.telemetry.status).toBe("completed")
    expect(res.telemetry.totalModelCalls).toBe(5)
    expect(res.telemetry.attempts).toHaveLength(5)
    expect(res.telemetry.totalUsage.totalTokens).toBe(300)

    const manifest = JSON.parse(await readFile(join(out, "config.json"), "utf8"))
    expect(manifest.format).toBe("architecture-docs-v3")
    expect(manifest.policies).toEqual({ cachePolicy: "enabled", checkpointPolicy: "enabled" })
    const saved = JSON.parse(await readFile(join(out, "architecture.json"), "utf8"))
    expect(saved.decisions).toHaveLength(1)
    expect(saved.telemetry.status).toBe("completed")

    const g2 = makeGateway([])
    const cached = await runArchitectureVerifyV3(
      ["--cards", cardsPath, "--input", parent, "--out", out, "--reviewer", "gpt-5.6-luna"],
      { env: testEnv, gateway: g2.gateway, silent: true },
    )
    expect(cached.cacheHit).toBe(true)
    expect(cached.telemetry.cacheHits).toBe(1)
    expect(g2.calls()).toBe(0)

    const g3 = makeGateway([])
    await expect(
      runArchitectureVerifyV3(
        ["--cards", cardsPath, "--input", parent, "--out", out, "--reviewer", "gpt-5.6-luna"],
        { env: { ...testEnv, MODEL_REASONING_EFFORT: "high" }, gateway: g3.gateway, silent: true },
      ),
    ).rejects.toThrow("Output mismatch")
    expect(g3.calls()).toBe(0)
  })

  test("verify-v3 attaches safe failure telemetry and resumes from .partial checkpoints", async () => {
    const root = await mkdtemp(join(tmpdir(), "arch-v3-resume-"))
    tempDirs.push(root)
    const parent = await buildSlitherParent(root)
    const out = join(root, "v3-resume")

    let calls = 0
    const secret = "sk-secret_provider_message_1234567890"
    const failingGateway: ModelGatewayPort = {
      async executeAttempt(req) {
        const idx = calls++
        if (idx === 2) {
          return {
            attemptId: "err",
            finishReason: "error",
            latencyMs: 3,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, pricing: "unpriced" },
            error: { category: "transport", statusCode: 502, message: secret, isRetryable: true },
          }
        }
        return {
          attemptId: `${req.runId}:${req.stepIndex}`,
          finishReason: "stop",
          content: JSON.stringify(v3Responses[idx]),
          latencyMs: 5,
          usage: { promptTokens: 50, completionTokens: 10, totalTokens: 60, costUsd: 0, pricing: "unpriced" },
        }
      },
    }

    let failure: unknown
    try {
      await runArchitectureVerifyV3(
        ["--cards", cardsPath, "--input", parent, "--out", out, "--reviewer", "gpt-5.6-luna"],
        { env: testEnv, gateway: failingGateway, silent: true },
      )
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toContain("Provider transport 502")
    expect((failure as Error).message).not.toContain(secret)
    const ft = (failure as { telemetry?: Record<string, unknown> }).telemetry
    expect(ft?.status).toBe("failed")
    expect(ft?.stopReason).toBe("provider_error")
    expect(ft?.totalModelCalls).toBe(3)
    expect(ft?.successfulCalls).toBe(2)
    expect(ft?.failedCalls).toBe(1)
    expect((ft?.attempts as unknown[]).length).toBe(3)
    expect(JSON.stringify(ft)).not.toContain(secret)
    expect(await Bun.file(join(out, "architecture.json")).exists()).toBe(false)

    const resumedGateway = makeGateway(v3Responses.slice(2))
    const resumed = await runArchitectureVerifyV3(
      ["--cards", cardsPath, "--input", parent, "--out", out, "--reviewer", "gpt-5.6-luna"],
      { env: testEnv, gateway: resumedGateway.gateway, silent: true },
    )
    expect(resumedGateway.calls()).toBe(3)
    expect(resumed.telemetry.checkpointHits).toBe(2)
    expect(resumed.telemetry.totalModelCalls).toBe(3)
    expect(resumed.telemetry.successfulCalls).toBe(3)
    expect(resumed.telemetry.failedCalls).toBe(0)
    expect(resumed.telemetry.historicalCheckpointUsage.totalTokens).toBe(120)
    expect(resumed.telemetry.currentUsage.totalTokens).toBe(180)
    expect(resumed.telemetry.totalUsage.totalTokens).toBe(300)
    expect(resumed.telemetry.attempts.filter((a) => a.fromCheckpoint)).toHaveLength(2)
    expect(await Bun.file(join(out, "architecture.json")).exists()).toBe(true)
  })

  test("--no-checkpoint disables .partial checkpoint directory across build, verify-v2, and verify-v3", async () => {
    const root = await mkdtemp(join(tmpdir(), "arch-no-ckpt-"))
    tempDirs.push(root)
    const buildDir = join(root, "build-no-ckpt")
    const gBuild = makeGateway([[view], { components: [comp], links: [] }, [{ i: 1, issue: "ok" }]])
    await runArchitectureBuild(
      ["--cards", cardsPath, "--out", buildDir, "--rounds", "1", "--slither", "--verify-evidence", "--no-checkpoint"],
      { env: testEnv, gateway: gBuild.gateway, silent: true },
    )
    expect(await Bun.file(join(buildDir + ".partial")).exists()).toBe(false)
    const buildManifest = JSON.parse(await readFile(join(buildDir, "config.json"), "utf8"))
    expect(buildManifest.policies).toEqual({ cachePolicy: "enabled", checkpointPolicy: "disabled" })

    const v3Dir = join(root, "v3-no-ckpt")
    await runArchitectureVerifyV3(
      ["--cards", cardsPath, "--input", buildDir, "--out", v3Dir, "--reviewer", "gpt-5.6-luna", "--no-checkpoint"],
      { env: testEnv, gateway: makeGateway(v3Responses).gateway, silent: true },
    )
    const v3Manifest = JSON.parse(await readFile(join(v3Dir, "config.json"), "utf8"))
    expect(v3Manifest.policies).toEqual({ cachePolicy: "enabled", checkpointPolicy: "disabled" })

    // Running verify-v3 again with different cards.runId hits cache with 0 model calls
    const altCardsPath = join(root, "alt-run-cards.json")
    const raw = JSON.parse(await readFile(cardsPath, "utf8"))
    raw.runId = "different-run-id-for-cache-test"
    await writeFile(altCardsPath, JSON.stringify(raw))
    const gHit = makeGateway([])
    const hit = await runArchitectureVerifyV3(
      ["--cards", altCardsPath, "--input", buildDir, "--out", v3Dir, "--reviewer", "gpt-5.6-luna"],
      { env: testEnv, gateway: gHit.gateway, silent: true },
    )
    expect(hit.cacheHit).toBe(true)
    expect(gHit.calls()).toBe(0)
  })

  test("CLI verify-v3 mismatch error names differing config fields without leaking credentials", async () => {
    let message = ""
    try {
      await runArchitectureVerifyV3(
        ["--cards", cardsPath, "--input", fjordV1Dir, "--out", fjordV3Dir, "--reviewer", "gpt-5.6-luna"],
        { env: { ...testEnv, MODEL_MAX_OUTPUT_TOKENS: "4096", MODEL_TIMEOUT_MS: "60000" }, gateway: makeGateway([]).gateway, silent: true },
      )
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).toContain("Output mismatch")
    expect(message).toContain("settings.output")
    expect(message).toContain("settings.timeoutMs")
    expect(message).not.toContain(testEnv.OPENCODE_GO_API_KEY)
  })

  test("CLI verify-v2 and verify-v3 map checkpoint write failure to checkpoint_error without retrying model or publishing output", async () => {
    const root = await mkdtemp(join(tmpdir(), "arch-verify-ckpt-write-"))
    tempDirs.push(root)
    const parent = await buildSlitherParent(root)

    for (const [name, fn, replies] of [
      ["v2", runArchitectureVerifyV2, v2Responses],
      ["v3", runArchitectureVerifyV3, v3Responses],
    ] as const) {
      const out = join(root, name)
      const g = makeGateway([...replies])
      let caught: unknown
      try {
        await fn(["--cards", cardsPath, "--input", parent, "--out", out, "--reviewer", "gpt-5.6-luna"], {
          env: testEnv,
          gateway: g.gateway,
          silent: true,
          checkpoint: {
            async read() { return undefined },
            async write() { throw new Error("ENOSPC: disk full") },
          },
        })
      } catch (err) {
        caught = err
      }
      expect(g.calls()).toBe(1)
      expect(caught).toBeInstanceOf(Error)
      const tel = (caught as { telemetry?: Record<string, unknown> }).telemetry as {
        status: string
        stopReason: string
        totalModelCalls: number
        retryCount: number
        attempts: unknown[]
      }
      expect(tel.status).toBe("failed")
      expect(tel.stopReason).toBe("checkpoint_error")
      expect(tel.totalModelCalls).toBe(1)
      expect(tel.retryCount).toBe(0)
      expect(tel.attempts).toHaveLength(1)
      expect(await Bun.file(join(out, "architecture.json")).exists()).toBe(false)
    }
  })

  test("CLI verify-v2 hits official cache, rejects changed generation settings, and snapshots policies on new runs", async () => {
    const g = makeGateway([])
    const cached = await runArchitectureVerifyV2(
      ["--cards", cardsPath, "--input", fjordV1Dir, "--out", fjordV2Dir, "--reviewer", "gpt-5.6-luna"],
      { env: testEnv, gateway: g.gateway, silent: true },
    )
    expect(cached.cacheHit).toBe(true)
    expect(cached.telemetry.cacheHits).toBe(1)
    expect(g.calls()).toBe(0)

    const root = await mkdtemp(join(tmpdir(), "arch-v2-new-"))
    tempDirs.push(root)
    const parent = await buildSlitherParent(root)
    const out = join(root, "v2")
    const g2 = makeGateway(v2Responses)
    const res = await runArchitectureVerifyV2(
      ["--cards", cardsPath, "--input", parent, "--out", out, "--reviewer", "gpt-5.6-luna"],
      { env: testEnv, gateway: g2.gateway, silent: true },
    )
    expect(res.cacheHit).toBe(false)
    expect(g2.calls()).toBe(3)
    expect(res.telemetry.status).toBe("completed")
    expect(res.telemetry.totalModelCalls).toBe(3)
    expect(res.telemetry.attempts).toHaveLength(3)
    const manifest = JSON.parse(await readFile(join(out, "config.json"), "utf8"))
    expect(manifest.policies).toEqual({ cachePolicy: "enabled", checkpointPolicy: "enabled" })

    await expect(
      runArchitectureVerifyV2(
        ["--cards", cardsPath, "--input", fjordV2Dir, "--out", fjordV2Dir, "--reviewer", "gpt-5.6-luna"],
        { env: { ...testEnv, MODEL_REASONING_EFFORT: "high" }, gateway: makeGateway([]).gateway, silent: true },
      ),
    ).rejects.toThrow("Output mismatch")
  })
})

test("architecture verification uses the configured router reviewer unless CLI overrides it", async () => {
  const root = await mkdtemp(join(tmpdir(), "arch-router-"))
  tempDirs.push(root)
  const parent = await buildSlitherParent(root)
  const env = {
    ...testEnv, ARCHITECTURE_PROVIDER: "9router", MODEL_NAME: "shared",
    MODEL_BASE_URL: "http://localhost:20128/v1", MODEL_API_KEY: "dummy",
    ARCHITECTURE_MODEL: "main", ARCHITECTURE_REVIEWER: "reviewer",
  }
  for (const [verify, replies] of [[runArchitectureVerifyV2, v2Responses], [runArchitectureVerifyV3, v3Responses]] as const) {
    for (const override of [false, true]) {
      const out = join(root, String(replies.length) + String(override))
      const { gateway } = makeGateway(replies)
      const args = ["--cards", cardsPath, "--input", parent, "--out", out]
      if (override) args.push("--reviewer", "override")
      const result = await verify(args, { env, gateway, silent: true })
      expect(result.telemetry.model).toBe("main")
      expect(result.telemetry.reviewerModel).toBe(override ? "override" : "reviewer")
    }
  }
})

test("opt-in caption review uses a separate cache, requires a vote and replays without calls", async () => {
  const root = await mkdtemp(join(tmpdir(), "arch-caption-"))
  tempDirs.push(root)
  const parent = await buildSlitherParent(root)
  const args = ["--cards", cardsPath, "--input", parent, "--out", join(root, "review"), "--reviewer", "review"]
  const data = makeGateway([...v3Responses,
    [{ id: "1N1", issue: "Tên thiếu", text: "FjordAuction", lines: [1] }],
    [{ id: "1N1", pick: "edit", lines: [1] }],
  ])
  const deps = { env: testEnv, gateway: data.gateway, silent: true }
  const checked = [...args, "--cross-check", "--cross-check-model", "independent"]
  const result = await runArchitectureVerifyV3(checked, deps)
  expect(result.telemetry.totalModelCalls).toBe(7)
  expect(result.telemetry.attempts.slice(-2).map(a => a.model)).toEqual(["independent", "independent"])
  await expect(runArchitectureVerifyV3([...args, "--cross-check"], deps)).rejects.toThrow("Output mismatch")
  expect((await runArchitectureVerifyV3(checked, deps)).cacheHit).toBe(true)
  await expect(runArchitectureVerifyV3(args, deps)).rejects.toThrow("Output mismatch")
  expect(data.calls()).toBe(7)
})
