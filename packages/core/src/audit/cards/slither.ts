import * as fs from "node:fs/promises"
import { join, relative, sep } from "node:path"
import { createLocalExecution } from "../../execution"
import { pinFile, ProjectNotCompilable, requireExited, type CompiledUnit } from "./solc"
import type { CardPython } from "./toolchain"

export interface SlitherFact {
  /** Relative to the snapshot root; undefined for a library outside the snapshot. */
  file?: string
  start: number
  signature: string
  reads: string[]
  writes: string[]
  calls: { file?: string; start: number; name: string }[]
  external: string[]
  /** Slither could not read some statement of this function, so the lists above may miss something. */
  partial?: boolean
}
export const SlitherScript = join(import.meta.dir, "slither_facts.py")

/** Runs Slither over compiled ASTs. Throws `ProjectNotCompilable` when Slither fails on this project. */
export const slitherFacts = async (input: {
  workspace: string; stage: string; units: readonly CompiledUnit[]; python: CardPython; timeoutMs: number; signal?: AbortSignal
}): Promise<SlitherFact[]> => {
  const build = await fs.mkdtemp(join(input.workspace, "build-"))
  const code = { object: "", sourceMap: "", linkReferences: {} }
  for (const [index, { version, sources }] of input.units.entries()) {
    // crytic-compile expects bytecode beside every contract. Slither reads only the AST, so empty bytecode is enough.
    const contracts = Object.fromEntries(Object.entries(sources).map(([file, { ast }]) => [file, Object.fromEntries((ast.nodes ?? [])
      .filter((node) => node.nodeType === "ContractDefinition")
      .map((node) => [node.name, { abi: [], metadata: "", evm: { bytecode: code, deployedBytecode: code, methodIdentifiers: {} } }]))]))
    await fs.writeFile(join(build, `${index}.json`),
      JSON.stringify({ solcVersion: version, input: { language: "Solidity", settings: {} }, output: { sources, contracts } }))
  }
  const out = join(build, "facts.out")
  await fs.writeFile(join(input.workspace, "slither-job.json"), JSON.stringify({ stage: input.stage, build, out, sitePackages: input.python.sitePackages }))
  const [executable, script] = await Promise.all([pinFile(input.python.executable), pinFile(SlitherScript)])
  const args = ["-I", "-B", script.path, "slither-job.json"]
  const run = await createLocalExecution({ executable, tools: [script], args, workspace: input.workspace, files: ["slither-job.json"] })
    .run({ executable: executable.path, args, cwd: input.workspace, timeoutMs: input.timeoutMs, maxOutputBytes: 1_000_000 }, input.signal)
  requireExited("Slither", run)
  if (run.exitCode === 3) throw new Error(`Slither is not installed correctly; run cards:prepare again. ${run.stderr.trim().slice(-300)}`)
  if (run.exitCode !== 0) throw new ProjectNotCompilable(`Slither: ${run.stderr.trim().split("\n").at(-1)?.slice(0, 300)}`)
  const inside = (file: string) => {
    const path = relative(input.stage, file)
    return path === "" || path === ".." || path.startsWith(".." + sep) ? undefined : path.split(sep).join("/")
  }
  type Raw = Omit<SlitherFact, "file" | "calls"> & { file: string; calls: { file: string; start: number; name: string }[] }
  return (JSON.parse(await fs.readFile(out, "utf8")) as Raw[])
    .map((fact) => ({ ...fact, file: inside(fact.file), calls: fact.calls.map((call) => ({ ...call, file: inside(call.file) })) }))
}
