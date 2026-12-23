import { existsSync } from "node:fs"
import * as fs from "node:fs/promises"
import { join } from "node:path"
import { createLocalExecution, type LocalExecutionResult, type PinnedExecutable } from "../../execution"
import { satisfiesPragma } from "../../verification/contest-detect"
import { blankSource } from "./source-text"
import { CardSolcDigests, cardSolcVersions, bytesSha256, solcPath } from "./toolchain"

export interface AstNode extends Record<string, unknown> { id: number; nodeType: string; src: string; name?: string; nodes?: AstNode[] }
export interface CompiledUnit { version: string; sources: Record<string, { id: number; ast: AstNode }> }
export interface SolcGroup { versions: string[]; files: string[] }

/** This project cannot be compiled here. The caller may cut it by text; any other error is a setup or harness fault. */
export class ProjectNotCompilable extends Error {}

const pragmasOf = (code: string) => [...blankSource(Buffer.from(code)).matchAll(/\bpragma\s+solidity\s+([^;]+);/g)]
  .map(([, range]) => range.replace(/(^|[^\d.])(\d+\.\d+)(?![\d.])/g, "$1$2.0")) // `<0.6` means `<0.6.0`

/** Files that can share one compiler, with the releases to try: the configured one first, then the newest. */
export const groupBySolc = (files: readonly string[], read: (file: string) => string, configured?: string): SolcGroup[] => {
  const newest = [...cardSolcVersions].reverse()
  const all = files.map((file) => ({ file, ranges: pragmasOf(read(file)) }))
  const fits = (version: string, ranges: readonly string[]) => ranges.every((range) => satisfiesPragma(version, range))
  const met = (version: string) => all.filter(({ ranges }) => fits(version, ranges)).length
  const main = configured !== undefined && cardSolcVersions.includes(configured) ? configured : [...newest].sort((a, b) => met(b) - met(a))[0]
  const groups = new Map<string, SolcGroup>()
  for (const { file, ranges } of all) {
    const versions = newest.filter((version) => fits(version, ranges))
    // Most files share the main release; only those it cannot compile (an old WETH9, say) go to another group.
    const wanted = fits(main, ranges) ? [main, ...versions.filter((version) => version !== main)] : versions
    const group = groups.get(wanted[0]) ?? { versions: wanted, files: [] }
    group.versions = group.versions.filter((version) => wanted.includes(version))
    group.files.push(file)
    groups.set(wanted[0], group)
  }
  return [...groups.values()]
}

export const pinFile = async (path: string): Promise<PinnedExecutable> => {
  const real = await fs.realpath(path)
  return { path: real, digest: `sha256:${bytesSha256(await fs.readFile(real))}` }
}

export const requireExited = (what: string, run: LocalExecutionResult) => {
  // A timeout or lost process says nothing about the project, so it must not turn into a text fallback.
  if (run.outcome !== "exited") throw new Error(`${what} ${run.outcome}: ${run.stderr.trim().slice(-400)}`)
}

/** Compiles one group to an AST. No bytecode is asked for, so via_ir and optimizer settings do not matter. */
export const compileGroup = async (input: {
  workspace: string; stage: string; allowPaths: readonly string[]; group: SolcGroup; read: (file: string) => string
  remappings: readonly string[]; evmVersion?: string; toolchainDir: string; timeoutMs: number; signal?: AbortSignal
}): Promise<CompiledUnit> => {
  const { workspace, group } = input
  let failure = "no pinned solc release fits the pragmas"
  // solc before 0.8 reads its request from stdin only, and the process runner has no stdin: a fixed shell line redirects it.
  const shell = await pinFile("/bin/sh")
  const line = 'in="$1"; out="$2"; shift 2; exec "$0" "$@" < "$in" > "$out"'
  const attempt = async (version: string, evmVersion?: string) => {
    const path = solcPath(input.toolchainDir, version)
    if (!existsSync(path)) throw new Error(`solc ${version} is not installed at ${path}; run cards:prepare first`)
    const solc = { path: await fs.realpath(path), digest: `sha256:${CardSolcDigests[version]}` }
    await fs.writeFile(join(workspace, "solc-in.json"), JSON.stringify({
      language: "Solidity", sources: Object.fromEntries(group.files.map((file) => [file, { content: input.read(file) }])),
      settings: { remappings: input.remappings, outputSelection: { "*": { "": ["ast"] } }, ...(evmVersion ? { evmVersion } : {}) },
    }))
    const args = ["-c", line, solc.path, "solc-in.json", "solc-out.json", "--standard-json", "--allow-paths", input.allowPaths.join(","),
      ...(version.startsWith("0.8.") ? ["--base-path", input.stage] : [])]
    const run = await createLocalExecution({ executable: shell, tools: [solc], args, workspace, files: ["solc-in.json"] })
      .run({ executable: shell.path, args, cwd: workspace, timeoutMs: input.timeoutMs, maxOutputBytes: 1_000_000 }, input.signal)
    requireExited(`solc ${version}`, run)
    const output = await fs.readFile(join(workspace, "solc-out.json"), "utf8")
    if (output.trim() === "") throw new Error(`solc ${version} wrote nothing (exit ${run.exitCode}): ${run.stderr.trim().slice(-400)}`)
    const parsed = JSON.parse(output) as { errors?: { severity: string; message: string; formattedMessage?: string }[]; sources?: CompiledUnit["sources"] }
    return { error: parsed.errors?.find(({ severity }) => severity === "error"), sources: parsed.sources ?? {} }
  }
  for (const version of group.versions.slice(0, 4)) {
    let result = await attempt(version, input.evmVersion)
    // A project may name an EVM version newer than its compiler knows; Foundry clamps it too.
    if (input.evmVersion && result.error?.message.includes("Invalid EVM version")) result = await attempt(version)
    if (!result.error) return { version, sources: result.sources }
    failure = `solc ${version}: ${(result.error.formattedMessage ?? result.error.message).replace(/\s+/g, " ").trim().slice(0, 300)}`
  }
  throw new ProjectNotCompilable(failure)
}
