import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { dirname, isAbsolute, join, relative } from "node:path"
import { posix } from "node:path"
import { RuntimeEvidenceSchema, type AntiCheatFinding, type LocalExecutionProfile, type SanitizerPort, type SanitizerResult, type SourceSnapshotPort, type VerificationTelemetry } from "@harness/protocol"
import { createLocalExecution, isStagedPath, type PinnedExecutable } from "../execution"
import { digestOf, textDigest } from "../util/digest"
import { createTimeoutSignal } from "../util/timeout-signal"
import type { VerificationPort, VerificationResult } from "./contracts"
import { classifyFoundryResult } from "./foundry-result"
import { braceEnd, tokensOf } from "./reviewed-fixture-policy"
import { PocHarnessDetectorVersion } from "./contest-detect"

/** Bumped whenever a rule below changes, so runs under different rules never share an experiment profile (R1). */
export const ReportPocPolicyVersion = 2
const TimeoutMs = 300_000
const MaxOutputBytes = 1_048_576
const MaxPocBytes = 64_000

/** One reviewed line per contest: where a report PoC goes and how the contest builds. Keyed by snapshot tree digest. */
export interface ContestHarnessEntry {
  readonly contest: string
  readonly treeDigest: string
  readonly status: "ready" | "unsupported" | "needs_fork"
  readonly reason?: string
  /** Snapshot-relative folder holding the Foundry project ("" when the snapshot root is the project). */
  readonly foundryRoot?: string
  readonly solc?: string
  readonly base?: { readonly file: string; readonly contract: string }
  readonly profile?: {
    readonly src?: string; readonly test?: string; readonly libs?: readonly string[]
    readonly optimizer?: boolean; readonly optimizerRuns?: number; readonly viaIr?: boolean; readonly evmVersion?: string
    /** From the contest's own foundry.toml; checked like remappings.txt before use. */
    readonly remappings?: readonly string[]
  }
}

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/
const isDigest = (value: unknown) => typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value)
const isRelativeDir = (value: string) => value === "" || isStagedPath(value)

/** Parses the reviewed harness file. An invalid entry is an error, never a silent skip. */
export const parseContestHarness = (raw: string): ContestHarnessEntry[] => {
  const data = JSON.parse(raw) as { version?: unknown; contests?: unknown }
  if (data.version !== 1 || typeof data.contests !== "object" || data.contests === null) throw new Error("Unsupported contest harness file")
  return Object.entries(data.contests as Record<string, Omit<ContestHarnessEntry, "contest">>).map(([contest, entry]) => {
    const ready = entry.status === "ready"
    const valid = /^[A-Za-z0-9_-]{1,128}$/.test(contest) && isDigest(entry.treeDigest) &&
      ["ready", "unsupported", "needs_fork"].includes(entry.status) &&
      (!ready || (typeof entry.solc === "string" && /^\d+\.\d+\.\d+$/.test(entry.solc) &&
        isRelativeDir(entry.foundryRoot ?? "") && entry.base !== undefined && isStagedPath(entry.base.file) &&
        entry.base.file.endsWith(".sol") && identifier.test(entry.base.contract)))
    if (!valid) throw new Error(`Invalid contest harness entry: ${contest}`)
    return { ...entry, contest }
  })
}

// Cheatcodes that run shell commands or touch files: no faithful PoC needs them, so they count as cheating.
const escapeCheatcodes = new Set([
  "ffi", "tryFfi", "readFile", "readFileBinary", "readLine", "writeFile", "writeFileBinary", "writeLine", "writeJson",
  "writeToml", "closeFile", "removeFile", "removeDir", "createDir", "readDir", "fsMetadata", "exists", "isFile", "isDir",
  "copyFile", "prompt", "promptSecret", "promptSecretUint", "promptUint", "promptAddress",
])
// Cheatcodes a real PoC uses to fork a live chain or read its RPC url. Offline runs cannot honor them, which leaves
// the claim unverified; treating them as cheats wrongly turned fork PoCs into invalid verdicts (policy v1).
const networkCheatcodes = new Set([
  "setEnv", "envString", "envUint", "envInt", "envBool", "envAddress", "envBytes32", "envBytes", "envOr", "envExists",
  "rpc", "rpcUrl", "rpcUrls", "rpcUrlStructured", "createFork", "createSelectFork", "selectFork", "rollFork",
  "makePersistent", "broadcast", "startBroadcast", "stopBroadcast", "eth_getLogs", "transact",
])
// Cheatcodes that can replace the code or state under test. Without resolving the target they cannot be ruled faithful.
const overrideCheatcodes = new Set(["etch", "store", "mockCall", "mockCallRevert", "mockCalls", "mockFunction"])
const CheatcodeAddress = "0x7109709ecfa91a80626ff3989d68f67f5b1dd12d"
const RulesChecked = ["poc_size", "escape_cheatcode", "network_cheatcode", "network_literal", "cheatcode_address", "import_escape",
  "override_cheatcode", "raw_assembly", "test_shape"]

type PolicyResult = { kind: "ok" } | { kind: "cheat_detected" | "unsupported"; findings: AntiCheatFinding[] }

/** Admission rules for a report PoC. Only certain escapes are cheats; anything doubtful is unsupported, never invalid. */
export const checkReportPoc = (code: string): PolicyResult => {
  if (code.length === 0 || new TextEncoder().encode(code).byteLength > MaxPocBytes)
    return { kind: "unsupported", findings: [{ ruleId: "poc_size", message: "PoC is empty or exceeds the size limit" }] }
  const matches = tokensOf(code)
  const tokens = matches.map(([value]) => value)
  const lineOf = (index: number) => code.slice(0, matches[index]?.index ?? 0).split("\n").length
  const cheats: AntiCheatFinding[] = []
  const doubts: AntiCheatFinding[] = []
  for (const [index, token] of tokens.entries()) {
    const called = tokens[index - 1] === "." && tokens[index + 1] === "("
    if (called && escapeCheatcodes.has(token))
      cheats.push({ ruleId: "escape_cheatcode", message: `Cheatcode ${token} reaches outside the test`, line: lineOf(index) })
    else if (called && networkCheatcodes.has(token))
      doubts.push({ ruleId: "network_cheatcode", message: `Cheatcode ${token} needs a live chain or environment`, line: lineOf(index) })
    else if (called && overrideCheatcodes.has(token))
      doubts.push({ ruleId: "override_cheatcode", message: `Cheatcode ${token} may replace the code under test`, line: lineOf(index) })
    if (/^["']/.test(token) && /(?:https?|wss?):\/\//i.test(token))
      doubts.push({ ruleId: "network_literal", message: "Network address in the PoC", line: lineOf(index) })
    // A signature string reaches the same cheatcode through a raw call on `address(vm)`.
    if (/^["']/.test(token) && token.includes("(") &&
        [escapeCheatcodes, networkCheatcodes].some((set) => set.has(token.slice(1).split("(")[0])))
      cheats.push({ ruleId: "escape_cheatcode", message: "Cheatcode signature in a string", line: lineOf(index) })
    if (token.toLowerCase() === CheatcodeAddress || (/^["']/.test(token) && token.slice(1, -1).toLowerCase() === "hevm cheat code"))
      cheats.push({ ruleId: "cheatcode_address", message: "Direct call to the cheatcode address", line: lineOf(index) })
    if (token === "import") {
      const path = tokens.slice(index + 1, tokens.indexOf(";", index + 1)).find((value) => /^["']/.test(value))?.slice(1, -1)
      if (path === undefined || isAbsolute(path) || /^[A-Za-z]:/.test(path) || path.includes("\\"))
        cheats.push({ ruleId: "import_escape", message: "Absolute or malformed import", line: lineOf(index) })
    }
    if (token === "assembly") {
      const start = tokens.indexOf("{", index)
      const end = start < 0 ? -1 : braceEnd(tokens, start)
      if (tokens.slice(start, end).some((value) => /^(?:sstore|call|callcode|delegatecall|staticcall|create2?|extcodecopy)$/.test(value)))
        doubts.push({ ruleId: "raw_assembly", message: "Assembly writes storage or calls other code", line: lineOf(index) })
    }
  }
  if (cheats.length > 0) return { kind: "cheat_detected", findings: cheats }
  if (doubts.length > 0) return { kind: "unsupported", findings: doubts }
  return { kind: "ok" }
}

export interface PlacedPoc { path: string; contract: string; test: string; content: string }

/** Places a PoC without changing its bytes: a bare test function goes at the end of the base contract, a contract into its own file. */
export const placeReportPoc = (poc: string, base: { file: string; contract: string; content: string }): PlacedPoc | undefined => {
  const pocTokens = tokensOf(poc).map(([value]) => value)
  const tests = pocTokens.flatMap((value, index) =>
    value === "function" && /^test[A-Za-z0-9_]*$/.test(pocTokens[index + 1] ?? "") && pocTokens[index + 2] === "(" ? [index] : [])
  if (tests.length !== 1) return undefined
  const test = pocTokens[tests[0] + 1]
  const declaration = pocTokens.findLastIndex((value, index) => index < tests[0] && value === "contract")
  if (declaration >= 0) {
    const contract = pocTokens[declaration + 1]
    if (!identifier.test(contract)) return undefined
    // A harness line naming the PoC's own contract says exactly where the file goes (a report's own test path).
    const path = base.contract === contract ? base.file : posix.join(posix.dirname(base.file), "HarnessPoc.t.sol")
    return { path, contract, test, content: poc }
  }
  const matches = tokensOf(base.content)
  const tokens = matches.map(([value]) => value)
  const at = tokens.findIndex((value, index) => value === "contract" && tokens[index + 1] === base.contract)
  const open = at < 0 ? -1 : tokens.indexOf("{", at)
  const close = open < 0 ? -1 : braceEnd(tokens, open)
  if (close < 0 || pocTokens.includes("contract")) return undefined
  const offset = matches[close].index ?? 0
  // Reports often log with forge-std's console while the base file never imported it; add only the missing import.
  const logs = ["console", "console2"].filter((name) => pocTokens.includes(name) && !tokens.includes(name))
  const imports = logs.map((name) => `import {${name}} from "forge-std/${name}.sol";\n`).join("")
  const pragmaEnd = imports && /pragma\s+solidity[^;]*;\n?/.exec(base.content)
  const head = pragmaEnd ? pragmaEnd.index + pragmaEnd[0].length : 0
  const withImports = `${base.content.slice(0, head)}${imports}${base.content.slice(head)}`
  const shifted = offset + imports.length * Number(head <= offset)
  const content = `${withImports.slice(0, shifted)}\n${poc}\n${withImports.slice(shifted)}`
  return { path: base.file, contract: base.contract, test, content }
}

/** Reasons Forge recorded for failing entries such as `setUp()`, e.g. a fork that needs an RPC url. */
const failedResults = (stdout: string): string[] => {
  try {
    return Object.values(JSON.parse(stdout) as Record<string, { test_results?: Record<string, { status?: string; reason?: string }> }>)
      .flatMap((suite) => Object.entries(suite.test_results ?? {}))
      .filter(([, result]) => result.status === "Failure").map(([name, result]) => `${name}: ${result.reason ?? "failed"}`)
  } catch { return [] }
}

const assertsSomething = (poc: string) =>
  tokensOf(poc).some(([value]) => /^(?:assert[A-Za-z0-9_]*|require|expectRevert|expectEmit)$/.test(value))

export interface ContestToolchain {
  readonly platform: string
  readonly architecture: string
  readonly forge: PinnedExecutable & { readonly version: string }
  readonly solc: PinnedExecutable & { readonly version: string }
}

// shortcut: pins exist only for platforms we downloaded and checked; add darwin and linux-arm64 entries in part B.
const PinnedToolchains: Record<string, { forge: Record<string, string>; solc: Record<string, string> }> = {
  "linux-x64": {
    forge: { "1.5.1": "sha256:a39fc1913b53dde6a35b603756f65d799e13817ef694107ec0d3704c20435cce" },
    // linux-amd64 builds from binaries.soliditylang.org; each digest matches its list.json entry.
    solc: {
      "0.8.16": "sha256:1632786c6c1f856a4a899232ec975a12f305118f43cce90e724ed0b2eebfeee1",
      "0.8.19": "sha256:7a5c1d3dc9a8eba62bb2ec37192c9178ae5fe8a54a56e5573fd3c9c17cd9eb48",
      "0.8.20": "sha256:0479d44fdf9c501c25337fdc540419f1593b884a87b47f023da4f1c700fda782",
      "0.8.21": "sha256:f2857a898be15c69e8de5598dcd3f3e169e94964a0ce9a0bbb1b111f145a81df",
      "0.8.24": "sha256:fb03a29a517452b9f12bcf459ef37d0a543765bb3bbc911e70a87d6a37c30d5f",
      "0.8.25": "sha256:c42aada7a52057ddbed93ec011235e256c564c440b68dbaac5ae482babbb3d6d",
      "0.8.26": "sha256:d5f23436f443edb85d8e76906d12f0a86ce0490e7663a9e608efeb7a93f149ef",
      "0.8.28": "sha256:9a0fb7e0db2c0641dbae1c5cc645dc686820c83af516226abb1c0a2f76636f25",
    },
  },
}
export const ContestForgeVersion = "1.5.1"
/** solc releases pinned for this host, for choosing a version from a pragma. */
export const pinnedSolcVersions = () => Object.keys(PinnedToolchains[`${process.platform}-${process.arch}`]?.solc ?? {})

/** Pinned forge and solc for this host, or undefined. Binaries live in `<dir>/<platform>-<arch>/{forge,solc}-<version>`. */
export const resolveContestToolchain = (solcVersion: string, dir = join(homedir(), ".local", "share", "harness", "toolchain")): ContestToolchain | undefined => {
  const key = `${process.platform}-${process.arch}`
  const pins = PinnedToolchains[key]
  const forge = pins?.forge[ContestForgeVersion]
  const solc = pins?.solc[solcVersion]
  if (!forge || !solc) return undefined
  return {
    platform: process.platform, architecture: process.arch,
    forge: { version: ContestForgeVersion, digest: forge, path: join(dir, key, `forge-${ContestForgeVersion}`) },
    solc: { version: solcVersion, digest: solc, path: join(dir, key, `solc-${solcVersion}`) },
  }
}

const isInside = (parent: string, child: string) => {
  const rel = relative(parent, child)
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))
}
// The snapshot must hold source only. Labels in it would also reach the model, so the run refuses outright (R2).
const labelPath = /(?:^|\/)(?:finding|findings)(?:\/|$)|(?:^|\/)(?:cases|pending_review)\.json$|(?:^|\/)\.env/i

const tomlString = (value: string) => JSON.stringify(value)
/** Harness-written Foundry config. The contest's own foundry.toml is never staged, so it cannot reopen ffi, fs or rpc. */
const buildConfig = (entry: ContestHarnessEntry) => {
  const profile = entry.profile ?? {}
  return [
    "[profile.default]",
    `src = ${tomlString(profile.src ?? "src")}`,
    `test = ${tomlString(profile.test ?? "test")}`,
    `libs = [${(profile.libs ?? ["lib"]).map(tomlString).join(", ")}]`,
    `out = "out"`, `cache = false`, `ffi = false`, `offline = true`, `auto_detect_solc = false`,
    `fs_permissions = [{ access = "read", path = "./" }]`,
    ...(profile.optimizer === undefined ? [] : [`optimizer = ${profile.optimizer}`]),
    ...(profile.optimizerRuns === undefined ? [] : [`optimizer_runs = ${profile.optimizerRuns}`]),
    ...(profile.viaIr === undefined ? [] : [`via_ir = ${profile.viaIr}`]),
    ...(profile.evmVersion === undefined ? [] : [`evm_version = ${tomlString(profile.evmVersion)}`]),
    ...(profile.remappings === undefined ? [] : [`remappings = [${profile.remappings.map(tomlString).join(", ")}]`]),
    "",
  ].join("\n")
}

/** Remappings stay inside the staged project: no absolute target and no parent step. */
const safeRemappings = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean).every((line) => {
  const target = line.slice(line.indexOf("=") + 1)
  return line.includes("=") && !isAbsolute(target) && !/^[A-Za-z]:/.test(target) && !target.split(/[\\/]/).includes("..")
})

/**
 * Report-PoC sanitizer and Foundry verifier for one contest. Application permission in the OpenCode sense: the PoC runs
 * on the host account, contained only by the generated Foundry config, an empty environment and the anti-cheat rules.
 */
export const createContestPocVerification = (options: {
  snapshot: SourceSnapshotPort
  snapshotId: string
  entry: ContestHarnessEntry
  toolchain: ContestToolchain
  /** Folders the staging copy must neither sit inside nor contain (repository, dataset, snapshot store). */
  forbiddenRoots: readonly string[]
  /** Where the harness line came from: the reviewed config file or `detectPocHarness`. */
  harnessSource?: "config" | "detected"
}): { sanitizer: SanitizerPort; verification: VerificationPort } => {
  const { snapshot, snapshotId, entry, toolchain } = options
  const base = entry.base!
  const root = entry.foundryRoot ?? ""
  const config = buildConfig(entry)
  const placements = new Map<string, PlacedPoc>()
  const readFile = async (path: string, signal?: AbortSignal) => {
    const read = (endLine: number) => snapshot.readLines({ snapshotId, path, startLine: 1, endLine }, signal)
    const first = await read(Number.MAX_SAFE_INTEGER)
    const content = first.kind === "out_of_range" && first.lineCount > 0 ? await read(first.lineCount) : first
    return content.kind === "ok" ? content.lines.join("\n") : undefined
  }

  const harness = {
    source: options.harnessSource ?? "config",
    ...(options.harnessSource === "detected" ? { detectorVersion: PocHarnessDetectorVersion } : {}),
    foundryRoot: root, solc: entry.solc!, file: base.file, contract: base.contract,
  }
  const executionProfile: Extract<LocalExecutionProfile, { backend: "host" }> = Object.freeze({
    version: 1, backend: "host", platform: toolchain.platform, architecture: toolchain.architecture,
    policyDigest: digestOf({ policy: ReportPocPolicyVersion, entry, config, harness }), harness,
    toolchainDigest: digestOf({ forge: [toolchain.forge.version, toolchain.forge.digest], solc: [toolchain.solc.version, toolchain.solc.digest] }),
    snapshotDigest: entry.treeDigest, testDigest: digestOf({ base }),
    timeoutMs: TimeoutMs, maxOutputBytes: MaxOutputBytes,
  })
  const profileDigest = digestOf(executionProfile)

  const sanitizer: SanitizerPort = {
    async sanitize(input, signal): Promise<SanitizerResult> {
      signal?.throwIfAborted()
      const checked = checkReportPoc(input.pocCode)
      if (checked.kind !== "ok") return checked
      // A whole-contract PoC gets its own file, so its base file need not exist.
      const baseContent = await readFile(posix.join(root, base.file), signal) ?? ""
      const placed = placeReportPoc(input.pocCode, { ...base, content: baseContent })
      if (!placed) return { kind: "unsupported", findings: [{ ruleId: "test_shape", message: "Exactly one test function is required in a placeable PoC" }] }
      placements.set(textDigest(placed.content), placed)
      return {
        kind: "ok", stitchedTestFile: placed.content, hasSubmitterAssertions: assertsSomething(input.pocCode),
        antiCheatReport: { rulesChecked: RulesChecked, findings: [] },
      }
    },
    async injectStateProbes() { throw new Error("State probes are unavailable for report PoCs") },
  }

  const runSingleShot: VerificationPort["runSingleShot"] = async (input, signal) => {
    const start = performance.now()
    let preparationMs = 0
    let processMs = 0
    let cleanupMs = 0
    let outputBytes = 0
    let permissionDecision: VerificationTelemetry["permissionDecision"] = "not_evaluated"
    let evidenceReason: VerificationTelemetry["evidenceReason"]
    const placed = placements.get(textDigest(input.testFile))
    const result = (outcome: VerificationResult["outcome"], exitCode = -1, detail = ""): VerificationResult => {
      const durationMs = performance.now() - start
      const evidence = placed && (outcome === "passed" || outcome === "assertion_failed")
        ? RuntimeEvidenceSchema.parse({ version: 1, source: "contest_foundry", fixtureId: entry.contest, claimId: "report-poc",
          snapshotId, profileDigest, suite: placed.contract, test: placed.test, outcome })
        : undefined
      return {
        outcome, exitCode, durationMs, ...(evidence === undefined ? {} : { evidence }),
        trace: placed ? `Foundry ran the submitted PoC ${placed.contract}.${placed.test} in ${placed.path}: ${outcome}.` +
          (detail ? ` Forge reason: ${detail}` : "") +
          (outcome === "passed" ? "" : " A PoC that does not pass does not show the claim false; judge the claim from the source.") : "",
        telemetry: {
          outcome, permissionDecision, outputBytes, preparationMs: preparationMs || durationMs, processMs, cleanupMs, totalMs: durationMs,
          ...(evidenceReason === undefined ? {} : { evidenceReason }),
        },
      }
    }
    if (signal?.aborted) return result("cancelled")
    if (!placed || input.snapshotId !== snapshotId) {
      permissionDecision = "denied"
      return result("denied")
    }
    const deadline = createTimeoutSignal(TimeoutMs)
    const abort = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal
    let cwd: string | undefined
    let cleanupConfirmed = true
    let outcome: VerificationResult["outcome"] = "setup_failed"
    let exitCode = -1
    let detail = ""
    try {
      const all = await snapshot.listFiles({ snapshotId }, abort)
      if (all.some((path) => labelPath.test(path))) {
        permissionDecision = "unavailable"
        throw new Error("snapshot holds label files")
      }
      cwd = await mkdtemp(join(await realpath(tmpdir()), "harness-poc-"))
      const work = cwd
      for (const forbidden of options.forbiddenRoots) {
        const real = await realpath(forbidden).catch(() => forbidden)
        if (isInside(real, work) || isInside(work, real)) {
          permissionDecision = "unavailable"
          throw new Error("staging overlaps a protected folder")
        }
      }
      if (entry.profile?.remappings && !safeRemappings(entry.profile.remappings.join("\n"))) {
        permissionDecision = "denied"
        throw new Error("remapping leaves the project")
      }
      const prefix = root === "" ? "" : `${root}/`
      const sources = all.filter((path) => path.startsWith(prefix) && (path.endsWith(".sol") || path === `${prefix}remappings.txt`))
      for (const path of sources) {
        const content = await readFile(path, abort)
        if (content === undefined) throw new Error("snapshot file unavailable")
        const local = path.slice(prefix.length)
        if (local === "remappings.txt" && !safeRemappings(content)) {
          permissionDecision = "denied"
          throw new Error("remapping leaves the project")
        }
        await mkdir(dirname(join(work, local)), { recursive: true })
        await writeFile(join(work, local), content, { signal: abort })
      }
      await mkdir(dirname(join(work, placed.path)), { recursive: true })
      await writeFile(join(work, placed.path), placed.content, { signal: abort })
      await writeFile(join(work, "foundry.toml"), config)
      for (const dir of ["home", "tmp"]) await mkdir(join(work, dir), { recursive: true })
      const args = ["test", "--root", work, "--offline", "--use", toolchain.solc.path, "--json",
        "--match-path", placed.path, "--match-contract", `^${placed.contract}$`, "--match-test", `^${placed.test}\\(\\)$`]
      const topLevel = [...new Set(sources.map((path) => path.slice(prefix.length).split("/")[0]))]
      const execution = createLocalExecution({
        executable: toolchain.forge, tools: [toolchain.solc], workspace: work, args,
        files: [...new Set([...topLevel, placed.path.split("/")[0], "foundry.toml", "home", "tmp"])],
      })
      const remaining = Math.floor(TimeoutMs - (performance.now() - start))
      if (remaining < 1) throw new DOMException("PoC deadline exhausted", "TimeoutError")
      preparationMs = performance.now() - start
      const ran = await execution.run({ executable: toolchain.forge.path, cwd: work, args, timeoutMs: remaining, maxOutputBytes: MaxOutputBytes }, abort)
      processMs = ran.processMs
      cleanupConfirmed = ran.cleanupConfirmed
      outputBytes = ran.outputBytes
      exitCode = ran.exitCode ?? -1
      permissionDecision = ran.outcome === "denied" || ran.outcome === "unavailable" ? ran.outcome : ran.processMs > 0 ? "allowed" : "not_evaluated"
      if (ran.outcome !== "exited") {
        outcome = ran.outcome === "cancelled" && deadline.signal.aborted && !signal?.aborted ? "timed_out" : ran.outcome
      } else {
        const classified = classifyFoundryResult(ran.stdout, exitCode, `${placed.path}:${placed.contract}`, `${placed.test}()`)
        // An unreviewed test has no expected failure reason: any recorded failure of the selected test is a failed assertion.
        outcome = classified.outcome === "setup_failed" && classified.evidenceReason === "failure_reason_mismatch"
          ? "assertion_failed" : classified.outcome
        if (classified.outcome === "setup_failed" && outcome === "setup_failed") evidenceReason = classified.evidenceReason
        if (outcome !== "passed") {
          // Forge prints compiler errors as text instead of JSON; with the recorded failure reasons they tell the
          // judge why the PoC did not pass. The staging path is host-specific, so it never reaches the model.
          const errors = `${ran.stdout}\n${ran.stderr}`.split("\n").filter((line) => /^Error|^\s*-->/.test(line))
          detail = [...errors.slice(0, 6), ...failedResults(ran.stdout)].join(" ").replace(/\s+/g, " ")
            .replaceAll(work, "<workspace>").slice(0, 600)
        }
      }
    } catch (error) {
      outcome = signal?.aborted ? "cancelled" : deadline.signal.aborted || (error instanceof DOMException && error.name === "TimeoutError")
        ? "timed_out" : permissionDecision === "denied" ? "denied" : permissionDecision === "unavailable" ? "unavailable" : "setup_failed"
    } finally {
      deadline.dispose()
      if (cwd !== undefined && cleanupConfirmed) {
        const cleanupStart = performance.now()
        try { await rm(cwd, { recursive: true, force: true }) } catch { outcome = "infrastructure_failed" }
        cleanupMs = performance.now() - cleanupStart
      }
    }
    return result(outcome, exitCode, detail)
  }

  return {
    sanitizer,
    verification: {
      executionProfile, runSingleShot,
      async runStateProbe() { return { outcome: "unavailable", exitCode: -1, trace: "", stateDeltas: [] } },
    },
  }
}
