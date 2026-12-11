import { posix } from "node:path"
import type { SourceSnapshotPort } from "@harness/protocol"
import { isStagedPath } from "../execution"
import type { ContestHarnessEntry } from "./contest-poc"
import { braceEnd, tokensOf } from "./reviewed-fixture-policy"

/** Bumped whenever the detection rules change; recorded with every detected harness (R1). */
export const PocHarnessDetectorVersion = 1

export type DetectFailure = "no_foundry" | "no_test_contract" | "no_match" | "ambiguous_poc"
export type DetectResult =
  | { kind: "detected"; entry: ContestHarnessEntry }
  | { kind: "none"; reason: DetectFailure }

type Profile = NonNullable<ContestHarnessEntry["profile"]> & { solc?: string }

/** Reads the keys the harness uses from `[profile.default]`. Everything else in the contest's toml is ignored. */
export const readFoundryProfile = (toml: string): Profile => {
  const values: Record<string, unknown> = {}
  let inDefault = false
  // Join a multi-line array onto one line so each key reads the same way.
  const lines = toml.split("\n").map((raw) => raw.replace(/\s+#.*$/, "").trim()).reduce<string[]>((joined, line) => {
    const last = joined.at(-1)
    if (last !== undefined && /=\s*\[[^\]]*$/.test(last)) joined[joined.length - 1] = `${last} ${line}`
    else joined.push(line)
    return joined
  }, [])
  for (const line of lines) {
    if (line.startsWith("[")) { inDefault = line === "[profile.default]"; continue }
    const match = inDefault ? /^([A-Za-z_]+)\s*=\s*(.+)$/.exec(line) : null
    if (!match) continue
    const value = match[2].trim()
    values[match[1]] = /^["']/.test(value) ? value.slice(1, -1)
      : value.startsWith("[") ? [...value.matchAll(/["']([^"']*)["']/g)].map(([, item]) => item)
      : value === "true" || value === "false" ? value === "true"
      : /^\d+$/.test(value) ? Number(value) : undefined
  }
  const text = (key: string) => typeof values[key] === "string" ? values[key] as string : undefined
  const solc = text("solc_version") ?? text("solc")
  return {
    ...(text("src") ? { src: text("src") } : {}), ...(text("test") ? { test: text("test") } : {}),
    ...(Array.isArray(values.libs) ? { libs: values.libs as string[] } : {}),
    ...(Array.isArray(values.remappings) && values.remappings.length > 0 ? { remappings: values.remappings as string[] } : {}),
    ...(typeof values.optimizer === "boolean" ? { optimizer: values.optimizer } : {}),
    ...(typeof values.optimizer_runs === "number" ? { optimizerRuns: values.optimizer_runs } : {}),
    ...(typeof values.via_ir === "boolean" ? { viaIr: values.via_ir } : {}),
    ...(text("evm_version") ? { evmVersion: text("evm_version") } : {}),
    ...(solc && /^\d+\.\d+\.\d+$/.test(solc) ? { solc } : {}),
  }
}

/** The solc for a pragma: an exact pin as written, otherwise the newest pinned release in the same minor line. */
export const solcForPragma = (code: string, pinned: readonly string[]): string | undefined => {
  const pragma = /pragma\s+solidity\s+([^;]+);/.exec(code)?.[1]
  const lower = pragma?.match(/(\d+)\.(\d+)\.(\d+)/)
  if (!pragma || !lower) return undefined
  if (/^\s*=?\s*\d+\.\d+\.\d+\s*$/.test(pragma)) return lower[0]
  const [, major, minor, patch] = lower.map(Number)
  const upper = pragma.match(/<=?\s*(\d+)\.(\d+)\.(\d+)/)
  const fits = pinned.filter((version) => {
    const [a, b, c] = version.split(".").map(Number)
    if (a !== major || b !== minor || c < patch) return false
    if (!upper) return true
    const limit = Number(upper[3]) - (upper[0].includes("=") ? 0 : 1)
    return Number(upper[1]) !== a || Number(upper[2]) !== b || c <= limit
  })
  return fits.sort((x, y) => Number(y.split(".")[2]) - Number(x.split(".")[2]))[0] ?? lower[0]
}

const versionOf = (text: string) => text.split(".").map(Number) as [number, number, number]
const compare = (a: string, b: string) => {
  const [x, y] = [versionOf(a), versionOf(b)]
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}
/** Whether a release meets a `pragma solidity` expression such as `^0.8.20`, `>=0.8.0 <0.9.0` or `=0.8.25`. */
export const satisfiesPragma = (version: string, pragma: string) =>
  pragma.split("||").some((range) => [...range.matchAll(/(\^|~|>=|<=|>|<|=)?\s*(\d+\.\d+\.\d+)/g)].every(([, op = "", bound]) => {
    const order = compare(version, bound)
    const [major, minor] = versionOf(bound)
    const [vMajor, vMinor] = versionOf(version)
    switch (op) {
      case "^": return order >= 0 && vMajor === major && (major > 0 || vMinor === minor)
      case "~": return order >= 0 && vMajor === major && vMinor === minor
      case ">=": return order >= 0
      case "<=": return order <= 0
      case ">": return order > 0
      case "<": return order < 0
      default: return order === 0
    }
  }))

/**
 * The pinned solc that meets the most pragmas of a project's own files (dependencies excluded), newest on a tie.
 * One compiler builds the whole project, so a project mixing exact pins can still leave a file unbuildable.
 */
export const solcForProject = (pragmas: readonly string[], pinned: readonly string[]): string | undefined => {
  const scored = pinned.map((version) => ({ version, met: pragmas.filter((pragma) => satisfiesPragma(version, pragma)).length }))
    .sort((a, b) => b.met - a.met || compare(b.version, a.version))
  return scored[0]?.met ? scored[0].version : undefined
}

interface TestContract { file: string; name: string; bases: string[]; declared: Set<string>; tests: number; concrete: boolean }

const word = /^[A-Za-z_$][\w$]*$/
const declarationKeywords = new Set(["function", "modifier", "event", "error", "struct", "enum"])

/** Contracts declared in one file, with the names they declare at contract level. */
export const readContracts = (file: string, code: string): TestContract[] => {
  const tokens = tokensOf(code).map(([value]) => value)
  const found: TestContract[] = []
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] !== "contract" || !word.test(tokens[i + 1] ?? "")) continue
    const open = tokens.indexOf("{", i)
    const close = open < 0 ? -1 : braceEnd(tokens, open)
    if (close < 0) break
    const bases: string[] = []
    let depth = 0
    for (let j = i + 2; j < open; j++) {
      if (tokens[j] === "(") depth++
      else if (tokens[j] === ")") depth--
      else if (depth === 0 && word.test(tokens[j]) && (tokens[j - 1] === "is" || tokens[j - 1] === ",")) bases.push(tokens[j])
    }
    const declared = new Set<string>()
    let tests = 0
    depth = 0
    for (let j = open + 1; j < close; j++) {
      const token = tokens[j]
      if (token === "{") depth++
      else if (token === "}") depth--
      if (depth !== 0) continue
      if (declarationKeywords.has(tokens[j - 1] ?? "") && word.test(token)) {
        declared.add(token)
        if (tokens[j - 1] === "function" && /^test/.test(token)) tests++
      } else if (word.test(token) && (tokens[j + 1] === ";" || (tokens[j + 1] === "=" && tokens[j + 2] !== ">"))) {
        declared.add(token)
      }
    }
    found.push({ file, name: tokens[i + 1], bases, declared, tests, concrete: tokens[i - 1] !== "abstract" })
    i = close
  }
  return found
}

/** Test paths a report names, such as "Place the following test in test/unit/unstake.t.sol". */
export const hintedPaths = (report: string) =>
  [...new Set([...report.matchAll(/[\w./-]*\.t\.sol|[\w./-]*test[\w./-]*\.sol/g)].map(([path]) => path.replace(/^\.?\//, "")))]
// A hint may carry a repository URL prefix or drop leading folders, so either side may be the longer path.
const matchesHint = (path: string, hints: readonly string[]) =>
  hints.some((hint) => hint.toLowerCase().endsWith(path.toLowerCase()) || path.toLowerCase().endsWith(hint.toLowerCase()))

/**
 * Finds where a report PoC runs in a snapshot without a model: the Foundry root, its build profile, and the existing
 * test contract whose declarations (inherited ones included) the PoC uses most. A whole-contract PoC gets its own file.
 */
export const detectPocHarness = async (input: {
  snapshot: SourceSnapshotPort
  snapshotId: string
  treeDigest: string
  poc: string
  report?: string
  pinnedSolc?: readonly string[]
}, signal?: AbortSignal): Promise<DetectResult> => {
  const { snapshot, snapshotId } = input
  const read = async (path: string) => {
    const first = await snapshot.readLines({ snapshotId, path, startLine: 1, endLine: Number.MAX_SAFE_INTEGER }, signal)
    const content = first.kind === "out_of_range" && first.lineCount > 0
      ? await snapshot.readLines({ snapshotId, path, startLine: 1, endLine: first.lineCount }, signal) : first
    return content.kind === "ok" ? content.lines.join("\n") : ""
  }
  const pocTokens = tokensOf(input.poc).map(([value]) => value)
  const testIndexes = pocTokens.flatMap((value, index) =>
    value === "function" && /^test[A-Za-z0-9_]*$/.test(pocTokens[index + 1] ?? "") ? [index] : [])
  if (testIndexes.length !== 1) return { kind: "none", reason: "ambiguous_poc" }
  const pocContract = pocTokens.findLastIndex((value, index) => index < testIndexes[0] && value === "contract")
  const used = new Set(pocTokens.filter((value) => word.test(value)))

  const files = await snapshot.listFiles({ snapshotId }, signal)
  const roots = files.filter((path) => posix.basename(path) === "foundry.toml" &&
    !path.split("/").some((part) => part === "lib" || part === "node_modules"))
    .map((path) => posix.dirname(path) === "." ? "" : posix.dirname(path))
  if (roots.length === 0) return { kind: "none", reason: "no_foundry" }

  const hints = input.report ? hintedPaths(input.report) : []
  const candidates: { root: string; profile: Profile; contract: TestContract; score: number; hinted: boolean }[] = []
  const rootScores: { root: string; profile: Profile; score: number }[] = []
  const placements: { root: string; profile: Profile; file: string; existing: boolean; named: boolean }[] = []
  for (const root of roots.sort()) {
    const profile = readFoundryProfile(await read(posix.join(root, "foundry.toml")))
    const under = (dir: string) => `${posix.join(root, dir)}/`
    const testFiles = files.filter((path) => path.startsWith(under(profile.test ?? "test")) && path.endsWith(".sol"))
    const contracts = (await Promise.all(testFiles.map(async (file) => readContracts(file, await read(file))))).flat()
    const byName = new Map(contracts.map((contract) => [contract.name, contract]))
    const names = (contract: TestContract, seen = new Set<string>()): Set<string> => {
      if (seen.has(contract.name)) return new Set()
      seen.add(contract.name)
      return new Set([contract.declared, ...contract.bases.flatMap((base) => {
        const parent = byName.get(base)
        return parent ? [names(parent, seen)] : []
      })].flatMap((set) => [...set]))
    }
    for (const contract of contracts) {
      if (!contract.concrete || contract.tests === 0) continue
      const declared = names(contract)
      const score = [...used].filter((name) => declared.has(name)).length
      const local = contract.file.slice(root === "" ? 0 : root.length + 1)
      candidates.push({ root, profile, contract, score, hinted: matchesHint(contract.file, hints) || matchesHint(local, hints) })
    }
    if (pocContract >= 0) {
      // A report that names a new test file for its contract PoC gets that file, so its relative imports resolve.
      const testDir = profile.test ?? "test"
      for (const hint of hints.filter((path) => path.endsWith(".t.sol"))) {
        const at = hint.toLowerCase().lastIndexOf(`${testDir.toLowerCase()}/`)
        if (at < 0 || (at > 0 && hint[at - 1] !== "/")) continue
        const local = hint.slice(at)
        const full = posix.join(root, local).toLowerCase()
        const existing = files.find((path) => path.toLowerCase() === full)
        // Hints are compared without case; the new file keeps the snapshot's own folder spelling.
        const sibling = files.find((path) => path.toLowerCase().startsWith(`${posix.dirname(full)}/`))
        const sameContract = existing !== undefined &&
          readContracts(existing, await read(existing)).some((contract) => contract.name === pocTokens[pocContract + 1])
        if (sibling && (existing === undefined || sameContract)) {
          const folder = sibling.slice(0, posix.dirname(full).length)
          placements.push({ root, profile, existing: existing !== undefined, named: hint.includes(`${root}/`),
            file: existing ?? posix.join(folder, posix.basename(hint)) })
        }
      }
      const srcFiles = files.filter((path) => path.startsWith(under(profile.src ?? "src")) && path.endsWith(".sol"))
      const srcNames = new Set(srcFiles.map((path) => posix.basename(path, ".sol")))
      rootScores.push({ root, profile, score: [...used].filter((name) => srcNames.has(name)).length })
    }
  }

  const entry = async (root: string, profile: Profile, file: string, contract: string, code: string): Promise<DetectResult> => {
    const local = root === "" ? file : file.slice(root.length + 1)
    if (!isStagedPath(local) || (root !== "" && !isStagedPath(root))) return { kind: "none", reason: "no_match" }
    const { solc: tomlSolc, ...build } = profile
    const own = files.filter((path) => path.endsWith(".sol") && (root === "" || path.startsWith(`${root}/`)) &&
      !path.slice(root === "" ? 0 : root.length + 1).split("/").some((part) => part === "lib" || part === "node_modules"))
    const pragmas = [...await Promise.all(own.map(read)), code]
      .flatMap((text) => /pragma\s+solidity\s+([^;]+);/.exec(text)?.[1] ?? [])
    const solc = tomlSolc ?? solcForProject(pragmas, input.pinnedSolc ?? []) ?? solcForPragma(code, input.pinnedSolc ?? [])
    if (!solc) return { kind: "none", reason: "no_match" }
    return { kind: "detected", entry: {
      contest: input.snapshotId.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 128) || "snapshot",
      treeDigest: input.treeDigest, status: "ready", foundryRoot: root, solc,
      base: { file: local, contract }, ...(Object.keys(build).length > 0 ? { profile: build } : {}),
    } }
  }

  // Prefer the root that already has the named file, then the root the hint names.
  const placedByHint = placements.sort((a, b) => Number(b.existing) - Number(a.existing) || Number(b.named) - Number(a.named))[0]
  if (pocContract >= 0 && placedByHint)
    return entry(placedByHint.root, placedByHint.profile, placedByHint.file, pocTokens[pocContract + 1], input.poc)
  if (pocContract >= 0) {
    const best = rootScores.sort((a, b) => b.score - a.score || a.root.localeCompare(b.root))[0]
    if (!best) return { kind: "none", reason: "no_foundry" }
    const testDir = posix.join(best.root, best.profile.test ?? "test")
    return entry(best.root, best.profile, posix.join(testDir, "HarnessPoc.t.sol"), pocTokens[pocContract + 1], input.poc)
  }
  if (candidates.length === 0) return { kind: "none", reason: "no_test_contract" }
  // The file a report names wins whenever the PoC uses something from it; otherwise the best overlap does.
  const rank = (candidate: (typeof candidates)[number]) => Number(candidate.hinted && candidate.score > 0)
  const best = candidates.sort((a, b) => rank(b) - rank(a) || b.score - a.score || Number(b.hinted) - Number(a.hinted) ||
    b.contract.tests - a.contract.tests || a.contract.file.localeCompare(b.contract.file))[0]
  if (best.score === 0) return { kind: "none", reason: "no_match" }
  return entry(best.root, best.profile, best.contract.file, best.contract.name, await read(best.contract.file))
}
