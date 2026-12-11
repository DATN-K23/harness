import type { TargetReference } from "./report-normalizer"

/** Lines read from one file to confirm a target; declarations further down are not searched. */
export const MaxResolutionLines = 5_000

/** Files read to confirm an explicit `Contract.function` target, the ones named after the contract first. */
export const MaxConfirmationFiles = 512

export interface ResolvedTarget {
  contract: string
  functionName: string
  /** Named by an explicit target field; confirmed like any other target by reading its declaration. */
  explicit: boolean
  source: "explicit" | "reference" | "bare_name" | "model" | "missing_function"
}

interface Declaration {
  name: string
  line: number
  contract?: string
}

/** Comments become spaces, newlines are kept, so line numbers still match the file. */
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (comment) => comment.replace(/[^\n]/g, " "))

const lineAt = (source: string, index: number) => source.slice(0, index).split("\n").length

/** Function declarations with the contract, library or interface declared before them in the file. */
const functionsOf = (source: string): Declaration[] => {
  const code = withoutComments(source)
  const types = [...code.matchAll(/\b(?:abstract\s+contract|contract|library|interface)\s+([A-Za-z_$][\w$]*)/g)].map(
    (match) => ({ name: match[1]!, line: lineAt(code, match.index) }),
  )
  return [...code.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)].map((match) => {
    const line = lineAt(code, match.index)
    const owner = types.filter((type) => type.line <= line).at(-1)
    return { name: match[1]!, line, ...(owner === undefined ? {} : { contract: owner.name }) }
  })
}

const segments = (path: string) => path.replaceAll("\\", "/").split("/").filter((segment) => segment !== "" && segment !== ".")

/** Snapshot paths sharing the longest trailing path with a report path (a link carries its own repository prefix). */
const filesFor = (reference: string, paths: readonly string[]) => {
  const wanted = segments(reference)
  const scored = paths.map((path) => {
    const have = segments(path)
    let shared = 0
    while (shared < Math.min(have.length, wanted.length) && have.at(-1 - shared) === wanted.at(-1 - shared)) shared += 1
    return { path, shared }
  })
  const best = Math.max(0, ...scored.map((entry) => entry.shared))
  return best === 0 ? [] : scored.filter((entry) => entry.shared === best).map((entry) => entry.path)
}

const basename = (path: string) => segments(path).at(-1) ?? ""

/**
 * Whether a function of that name is declared inside a contract, library or interface of that name (comments ignored),
 * in the files named after the contract first, then in the rest, up to `MaxConfirmationFiles` files.
 */
const declares = async (
  contract: string,
  functionName: string,
  paths: readonly string[],
  read: (path: string) => Promise<string | undefined>,
) => {
  const named = paths.filter((path) => basename(path) === `${contract}.sol`)
  const ordered = [...named, ...paths.filter((path) => !named.includes(path))].slice(0, MaxConfirmationFiles)
  for (const path of ordered) {
    const source = await read(path)
    if (source !== undefined && functionsOf(source).some((fn) => fn.name === functionName && fn.contract === contract)) return true
  }
  return false
}

/**
 * The first reference that names exactly one function in the snapshot. An explicit `Contract.function` target is
 * confirmed by finding that function inside that contract in the snapshot; every other reference is confirmed by
 * reading only the file it points to (or, for a bare `Contract.function`, the file named after the contract), so an
 * unconfirmed guess never becomes a target.
 */
export const resolveTarget = async (
  references: readonly TargetReference[],
  paths: readonly string[],
  read: (path: string) => Promise<string | undefined>,
): Promise<ResolvedTarget | undefined> => {
  for (const reference of references) {
    if (reference.explicit && reference.contract !== undefined && reference.functionName !== undefined) {
      if (await declares(reference.contract, reference.functionName, paths, read))
        return { contract: reference.contract, functionName: reference.functionName, explicit: true, source: "explicit" }
      continue
    }
    const files =
      reference.filePath !== undefined
        ? filesFor(reference.filePath, paths)
        : paths.filter((path) => basename(path) === `${reference.contract}.sol`)
    if (files.length !== 1) continue
    const source = await read(files[0]!)
    if (source === undefined) continue
    const functions = functionsOf(source)
    const matches =
      reference.functionName !== undefined
        ? functions.filter(
            (fn) =>
              fn.name === reference.functionName && (reference.contract === undefined || fn.contract === reference.contract),
          )
        : reference.line !== undefined
          ? functions.filter((fn) => fn.line <= reference.line!).slice(-1)
          : []
    const owners = new Set(matches.map((fn) => fn.contract))
    const owner = matches[0]?.contract
    if (owners.size === 1 && owner !== undefined)
      return { contract: owner, functionName: matches[0]!.name, explicit: false, source: reference.fromModel ? "model" : "reference" }
  }
  return undefined
}

/**
 * For a claim that a contract lacks a function (one it inherits and does not override, or never declares): the first
 * `Contract.function` reference whose contract the project's own code declares (a contract, never an interface) while
 * that contract declares no function of that name. The target is that contract and the named function.
 */
export const resolveMissingFunction = async (
  references: readonly TargetReference[],
  paths: readonly string[],
  read: (path: string) => Promise<string | undefined>,
): Promise<ResolvedTarget | undefined> => {
  const own = paths.filter((path) => !notReviewedCode.test(path))
  for (const reference of references) {
    if (reference.contract === undefined || reference.functionName === undefined || !/^[A-Za-z_$][\w$]*$/.test(reference.contract)) continue
    for (const path of own) {
      const code = withoutComments((await read(path)) ?? "")
      const declared = new RegExp(`\\b(?:abstract\\s+contract|contract)\\s+${reference.contract}\\b`).test(code)
      if (!declared) continue
      if (await declares(reference.contract, reference.functionName, own, read)) break
      return { contract: reference.contract, functionName: reference.functionName, explicit: false, source: "missing_function" }
    }
  }
  return undefined
}

// Code that is not under review: dependencies, tests, mocks and deployment scripts.
const notReviewedCode = /(?:^|\/)(?:lib|node_modules|tests?|mocks?|scripts?)\/|\.t\.sol$/i

/**
 * Entry points the project's own code declares: external or public functions that may change state, inside a contract
 * or library (never an interface), keyed by name. Signatures are matched on the code with comments removed.
 */
const entryPoints = async (paths: readonly string[], read: (path: string) => Promise<string | undefined>) => {
  const owners = new Map<string, Set<string>>()
  for (const path of paths.filter((candidate) => !notReviewedCode.test(candidate))) {
    const source = await read(path)
    if (source === undefined) continue
    const code = withoutComments(source)
    const types = [...code.matchAll(/\b(abstract\s+contract|contract|library|interface)\s+([A-Za-z_$][\w$]*)/g)]
      .map((match) => ({ kind: match[1]!, name: match[2]!, at: match.index }))
    for (const match of code.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)([^{;]*)\{/g)) {
      const owner = types.filter((type) => type.at < match.index).at(-1)
      const modifiers = match[2]!
      if (owner === undefined || owner.kind === "interface") continue
      if (!/\b(?:external|public)\b/.test(modifiers) || /\b(?:view|pure)\b/.test(modifiers)) continue
      const set = owners.get(match[1]!) ?? new Set<string>()
      set.add(owner.name)
      owners.set(match[1]!, set)
    }
  }
  return owners
}

/**
 * The first bare function name a report mentions that exactly one contract or library of the project's own code
 * declares as a state-changing entry point. A name several contracts declare, or none, is skipped: no guess is made.
 */
export const resolveBareName = async (
  names: readonly string[],
  paths: readonly string[],
  read: (path: string) => Promise<string | undefined>,
): Promise<ResolvedTarget | undefined> => {
  if (names.length === 0) return undefined
  const owners = await entryPoints(paths, read)
  for (const name of names) {
    const declaring = owners.get(name)
    if (declaring?.size === 1) return { contract: [...declaring][0]!, functionName: name, explicit: false, source: "bare_name" }
  }
  return undefined
}
