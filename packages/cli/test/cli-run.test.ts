import { describe, expect, test } from "bun:test"
import { executeRunCommand } from "../src/commands/run"
import { runCli } from "../src/index"
import { InMemoryRunStore, ScriptedModelGateway, errorResponse, textResponse } from "@harness/core/testing"

describe("executeRunCommand", () => {
  test("fails when prompt flag is omitted or empty", async () => {
    const { exitCode, output } = await executeRunCommand({ prompt: "" })
    expect(exitCode).toBe(1)
    expect(output).toContain("Error: --prompt is required")
  })

  test("successfully executes prompt with injected gateway and store", async () => {
    const store = new InMemoryRunStore({ clock: { nowMs: () => 1000 } })
    const gateway = new ScriptedModelGateway([
      textResponse("Smart contracts are immutable programs on blockchain.", {
        usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30, costUsd: 0.00015 },
      }),
    ])

    const { exitCode, result, output } = await executeRunCommand(
      {
        prompt: "Explain smart contracts",
        model: "gpt-4o-mini",
      },
      { store, gateway },
    )

    expect(exitCode).toBe(0)
    expect(result).toBeDefined()
    expect(result?.state).toBe("completed")
    expect(result?.content).toBe("Smart contracts are immutable programs on blockchain.")
    expect(result?.usage?.totalTokens).toBe(30)
    expect(result?.usage?.costUsd).toBe(0.00015)

    expect(output).toContain("Run Execution Summary")
    expect(output).toContain("State:        completed")
    expect(output).toContain("Model:        gpt-4o-mini")
    expect(output).toContain("Smart contracts are immutable programs on blockchain.")
  })

  test("prints unknown cost for an unpriced single-turn response", async () => {
    const store = new InMemoryRunStore({ clock: { nowMs: () => 1000 } })
    const gateway = new ScriptedModelGateway([
      textResponse("Answer without a registry price.", {
        usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30, costUsd: 0, pricing: "unpriced" },
      }),
    ])
    const { exitCode, output } = await executeRunCommand(
      { prompt: "Test unpriced cost", model: "cx/gpt-6-luna" },
      { store, gateway },
    )
    expect(exitCode).toBe(0)
    expect(output).toContain("Cost:         unknown")
    expect(output).not.toContain("$0.000000")
  })

  test("gracefully handles and redacts errors during model execution", async () => {
    const store = new InMemoryRunStore({ clock: { nowMs: () => 1000 } })
    const apiKey = "sk-secret-leaked-key-123456"
    const gateway = new ScriptedModelGateway([
      errorResponse({
        category: "authentication",
        message: `Authentication failed using key ${apiKey}`,
        isRetryable: false,
      }),
    ])

    const { exitCode, result, output } = await executeRunCommand(
      {
        prompt: "Will fail",
        model: "gpt-4o-mini",
      },
      { store, gateway, secrets: [apiKey] },
    )

    expect(exitCode).toBe(1)
    expect(result?.state).toBe("failed")
    expect(result?.errorCategory).toBe("authentication")
    expect(result?.error).not.toContain(apiKey)
    expect(output).toContain("State:        failed")
    expect(output).toContain("Category:     authentication")
    expect(output).not.toContain(apiKey)
  })

  test("instantiates RealModelGateway when modelApiKey is in config and gateway is not injected", async () => {
    const store = new InMemoryRunStore({ clock: { nowMs: () => 1000 } })
    const apiKey = "sk-test-live-key-999999999999"

    // Invoking with invalid key against real gateway should safely fail with authentication category without crashing
    const { exitCode, result, output } = await executeRunCommand(
      {
        prompt: "Test prompt with real gateway",
        model: "gpt-4o-mini",
      },
      {
        store,
        config: {
          databaseUrl: "postgresql://localhost:5432/test",
          providerName: "openai",
          modelName: "gpt-4o-mini",
          modelApiKey: apiKey,
          modelTimeoutMs: 1000,
          modelMaxOutputTokens: 256,
          modelOutputTokensField: "max_tokens",
          snapshotDir: "data/snapshots",
          runLimits: {},
        },
      },
    )

    expect(exitCode).toBe(1)
    expect(result?.state).toBe("failed")
    expect(["authentication", "transport"]).toContain(result?.errorCategory as string)
    expect(output).toContain("State:        failed")
    expect(output).not.toContain(apiKey)
  })

  test("runCli surfaces ConfigValidationError when required env vars are missing without --mock", async () => {
    const prevEnv = { ...process.env }
    delete process.env.DATABASE_URL
    delete process.env.PROVIDER_NAME
    delete process.env.MODEL_NAME
    delete process.env.MODEL_API_KEY

    const errLogs: string[] = []
    const originalError = console.error
    console.error = (...args: unknown[]) => {
      errLogs.push(args.map(String).join(" "))
    }

    try {
      const exitCode = await runCli(["run", "--prompt", "test without config"])
      expect(exitCode).toBe(1)
      expect(errLogs.join("\n")).toContain("Invalid runtime configuration")
      expect(errLogs.join("\n")).toContain("DATABASE_URL")
    } finally {
      console.error = originalError
      process.env = prevEnv
    }
  })

  test("runCli supports --mock flag without throwing or requiring config", async () => {
    const prevEnv = { ...process.env }
    delete process.env.DATABASE_URL
    delete process.env.PROVIDER_NAME
    delete process.env.MODEL_NAME
    delete process.env.MODEL_API_KEY

    const outLogs: string[] = []
    const originalLog = console.log
    console.log = (...args: unknown[]) => {
      outLogs.push(args.map(String).join(" "))
    }

    try {
      const exitCode = await runCli(["run", "--prompt", "hello mock", "--mock"])
      expect(exitCode).toBe(0)
      expect(outLogs.join("\n")).toContain("Run Execution Summary")
      expect(outLogs.join("\n")).toContain("Hello from Harness CLI mock runner.")
    } finally {
      console.log = originalLog
      process.env = prevEnv
    }
  })

  test("runCli view requires DATABASE_URL unless --mock is specified", async () => {
    const prevEnv = { ...process.env }
    delete process.env.DATABASE_URL

    const errLogs: string[] = []
    const originalError = console.error
    console.error = (...args: unknown[]) => {
      errLogs.push(args.map(String).join(" "))
    }

    try {
      const exitCode = await runCli(["view", "--id", "run-123"])
      expect(exitCode).toBe(1)
      expect(errLogs.join("\n")).toContain("Error: DATABASE_URL is required to inspect persistent runs. Use --mock for in-memory testing.")
    } finally {
      console.error = originalError
      process.env = prevEnv
    }
  })

  test("runCli view supports --mock flag", async () => {
    const prevEnv = { ...process.env }
    delete process.env.DATABASE_URL

    const errLogs: string[] = []
    const originalError = console.error
    console.error = (...args: unknown[]) => {
      errLogs.push(args.map(String).join(" "))
    }

    try {
      const exitCode = await runCli(["view", "--id", "run-mock-123", "--mock"])
      // Run is not found in fresh mock store, but it executes through view command without DATABASE_URL error.
      expect(exitCode).toBe(1)
      expect(errLogs.join("\n")).toContain("Error: Run 'run-mock-123' not found in persistent store.")
    } finally {
      console.error = originalError
      process.env = prevEnv
    }
  })

  test("runCli requires --snapshot when --finding is supplied", async () => {
    const errLogs: string[] = []
    const originalError = console.error
    console.error = (...args: unknown[]) => {
      errLogs.push(args.map(String).join(" "))
    }

    try {
      const exitCode = await runCli(["run", "--finding", "finding.md", "--mock"])
      expect(exitCode).toBe(1)
      expect(errLogs.join("\n")).toContain("Error: --snapshot <id> is required when --finding is provided.")
    } finally {
      console.error = originalError
    }
  })

  test("runCli executes Judge finding in mock mode", async () => {
    const { mkdtemp, rm, writeFile, mkdir } = await import("node:fs/promises")
    const { tmpdir } = await import("node:os")
    const { join } = await import("node:path")
    const { SnapshotManager } = await import("@harness/core")

    const tmpSource = await mkdtemp(join(tmpdir(), "cli-judge-src-"))
    const tmpSnapshots = await mkdtemp(join(tmpdir(), "cli-judge-snaps-"))
    const findingPath = join(tmpSource, "finding.md")

    try {
      await mkdir(join(tmpSource, "src"), { recursive: true })
      await writeFile(join(tmpSource, "src", "Vault.sol"), "contract Vault {}")
      await writeFile(findingPath, "Finding report markdown content.")
      const ingested = await SnapshotManager.ingestRepository({
        sourceDir: tmpSource,
        storageDir: tmpSnapshots,
        snapshotId: "cli-judge-snap-1",
      })

      const outLogs: string[] = []
      const originalLog = console.log
      console.log = (...args: unknown[]) => {
        outLogs.push(args.map(String).join(" "))
      }

      const errLogs: string[] = []
      try {
        const exitCode = await runCli(
          ["run", "--finding", findingPath, "--snapshot", ingested.snapshotId, "--mock"],
          {
            snapshotDir: tmpSnapshots,
            stderr: (msg) => errLogs.push(msg),
            stdout: (msg) => outLogs.push(msg),
          },
        )
        if (exitCode !== 0) {
          throw new Error(`CLI run exited ${exitCode}: ${errLogs.join("\n")}`)
        }
        expect(exitCode).toBe(0)
        const combined = outLogs.join("\n")
        expect(combined).toContain("Judge Run Summary")
        expect(combined).toContain("Judge Verdict:")
        expect(combined).toContain("Validity:          unverified")
        expect(combined).toContain("Status:            UNVERIFIED")

        // A context window that is not a positive integer is refused before the run starts.
        const refused = await runCli(
          ["run", "--finding", findingPath, "--snapshot", ingested.snapshotId, "--mock", "--context-window", "0"],
          { snapshotDir: tmpSnapshots, stderr: (msg) => errLogs.push(msg), stdout: (msg) => outLogs.push(msg) },
        )
        expect(refused).toBe(1)
        expect(errLogs.join("\n")).toContain("--context-window")
      } finally {
        console.log = originalLog
      }
    } finally {
      await rm(tmpSource, { recursive: true, force: true })
      await rm(tmpSnapshots, { recursive: true, force: true })
    }
  })
})

describe("--poc for run --finding", () => {
  test("is accepted only with run --finding and judge-fixture", async () => {
    const { parseCliArgs } = await import("../src/index")
    expect(parseCliArgs(["run", "--finding", "f.md", "--snapshot", "s", "--poc"]).poc).toBe(true)
    expect(parseCliArgs(["run", "--finding", "f.md", "--snapshot", "s"]).poc).toBe(false)
    expect(() => parseCliArgs(["judge", "--finding", "f.md", "--snapshot", "s", "--poc"])).toThrow()
    expect(() => parseCliArgs(["run", "--prompt", "x", "--poc"])).toThrow()
    expect(() => parseCliArgs(["run", "--finding", "f.md", "--probe", "p"])).toThrow()
    expect(parseCliArgs(["run", "--finding", "f.md", "--snapshot", "s", "--poc", "--poc-stop-on-failure"]).pocStopOnFailure).toBe(true)
    expect(() => parseCliArgs(["run", "--finding", "f.md", "--snapshot", "s", "--poc-stop-on-failure"])).toThrow()
    expect(parseCliArgs(["run", "--finding", "f.md", "--snapshot", "s", "--claim-extraction-attempts", "3"]).claimExtractionAttempts).toBe("3")
  })

  test("a Foundry snapshot without a config line gets a detected harness", async () => {
    const { mkdtemp, mkdir, rm, writeFile } = await import("node:fs/promises")
    const { tmpdir } = await import("node:os")
    const { join } = await import("node:path")
    const { SnapshotManager } = await import("@harness/core")
    const source = await mkdtemp(join(tmpdir(), "cli-detect-src-"))
    const snapshots = await mkdtemp(join(tmpdir(), "cli-detect-snaps-"))
    try {
      await mkdir(join(source, "src"))
      await mkdir(join(source, "test"))
      await writeFile(join(source, "foundry.toml"), "[profile.default]\nsolc_version = \"0.8.19\"\n")
      await writeFile(join(source, "src", "Vault.sol"), "pragma solidity 0.8.19;\ncontract Vault { function withdraw() external {} }\n")
      await writeFile(join(source, "test", "Vault.t.sol"),
        "pragma solidity 0.8.19;\nimport \"../src/Vault.sol\";\ncontract VaultTest { Vault vault = new Vault(); function testWithdraw() public { vault.withdraw(); } }\n")
      const finding = join(source, "finding.md")
      await writeFile(finding, "Target: Vault.withdraw\nRoot cause: missing check\nImpact: loss\n\n```solidity\nfunction testDrain() public { vault.withdraw(); }\n```\n")
      const { snapshotId } = await SnapshotManager.ingestRepository({ sourceDir: source, storageDir: snapshots, snapshotId: "cli-detect-snap" })
      const out: string[] = []
      const code = await runCli(["run", "--finding", finding, "--snapshot", snapshotId, "--mock", "--poc", "--no-live"],
        { snapshotDir: snapshots, stdout: (line) => out.push(line), stderr: (line) => out.push(line) })
      expect(code).toBe(0)
      expect(out.join("\n")).toContain("PoC: detected harness test/Vault.t.sol:VaultTest")
    } finally {
      await rm(source, { recursive: true, force: true })
      await rm(snapshots, { recursive: true, force: true })
    }
  }, 120_000)

  test("a snapshot without a contest harness line runs Judge without executing the PoC", async () => {
    const { mkdtemp, rm, writeFile } = await import("node:fs/promises")
    const { tmpdir } = await import("node:os")
    const { join } = await import("node:path")
    const { SnapshotManager } = await import("@harness/core")
    const source = await mkdtemp(join(tmpdir(), "cli-poc-src-"))
    const snapshots = await mkdtemp(join(tmpdir(), "cli-poc-snaps-"))
    try {
      await writeFile(join(source, "Vault.sol"), "contract Vault { function withdraw() external {} }\n")
      const finding = join(source, "finding.md")
      await writeFile(finding, "Target: Vault.withdraw\nRoot cause: missing check\nImpact: loss\n\n```solidity\nfunction testX() public { vm.ffi(cmd); }\n```\n")
      const { snapshotId } = await SnapshotManager.ingestRepository({ sourceDir: source, storageDir: snapshots, snapshotId: "cli-poc-snap" })
      const out: string[] = []
      const code = await runCli(["run", "--finding", finding, "--snapshot", snapshotId, "--mock", "--poc", "--no-live"],
        { snapshotDir: snapshots, stdout: (line) => out.push(line), stderr: (line) => out.push(line) })
      expect(code).toBe(0)
      expect(out.join("\n")).toContain("PoC: no test harness detected (no_foundry)")
    } finally {
      await rm(source, { recursive: true, force: true })
      await rm(snapshots, { recursive: true, force: true })
    }
  })
})

describe("--bare-name-targets", () => {
  test("parses the mode", async () => {
    const { parseCliArgs } = await import("../src/index")
    expect(parseCliArgs(["run", "--finding", "f.md", "--snapshot", "s", "--bare-name-targets", "first"]).bareNameTargets).toBe("first")
    expect(parseCliArgs(["run", "--finding", "f.md", "--snapshot", "s"]).bareNameTargets).toBeUndefined()
    expect(parseCliArgs(["run", "--finding", "f.md", "--snapshot", "s", "--trust-check", "--impact-check"])).toMatchObject({ trustCheck: true, impactCheck: true })
    expect(parseCliArgs(["run", "--finding", "f.md", "--snapshot", "s"])).toMatchObject({ trustCheck: true, impactCheck: false })
    expect(parseCliArgs(["run", "--finding", "f.md", "--snapshot", "s", "--no-trust-check"])).toMatchObject({ trustCheck: false })
    const base = ["run", "--finding", "f.md", "--snapshot", "s"]
    expect(parseCliArgs(base)).toMatchObject({ trustUnclearBlocksValid: true, intentCheck: false, missingFunctionClaims: true })
    expect(parseCliArgs([...base, "--no-trust-unclear-blocks-valid", "--no-missing-function-claims", "--intent-check"]))
      .toMatchObject({ trustUnclearBlocksValid: false, intentCheck: true, missingFunctionClaims: false })
    expect(parseCliArgs([...base, "--trust-unclear-blocks-valid", "--missing-function-claims"])).toMatchObject({ trustUnclearBlocksValid: true, missingFunctionClaims: true })
    // Without the trust check the unclear rule has nothing to act on, so it stays off and the prompts are not v4.
    expect(parseCliArgs([...base, "--no-trust-check"]).trustUnclearBlocksValid).toBe(false)
    expect(parseCliArgs(base)).toMatchObject({ noProgressForcesAnswer: false, intentSourceNamesTarget: true, directionRepairHint: true, intentDocsOnly: false })
    expect(parseCliArgs([...base, "--no-progress-forces-answer", "--no-intent-source-names-target", "--no-direction-repair-hint", "--intent-docs-only"])).toMatchObject({ noProgressForcesAnswer: true, intentSourceNamesTarget: false, directionRepairHint: false, intentDocsOnly: true })
    expect(parseCliArgs(["repo", "add", "./repo"]).includeDocs).toBe(true)
    expect(parseCliArgs(["repo", "add", "./repo", "--include-docs"]).includeDocs).toBe(true)
    expect(parseCliArgs(["repo", "add", "./repo", "--no-include-docs"]).includeDocs).toBe(false)
  })
})
