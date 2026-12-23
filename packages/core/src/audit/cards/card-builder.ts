import { symlinkSync } from "node:fs"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { AuditSchemaVersion, CardsFileSchema, checkAuditArtifactLinks, type CardsFile } from "@harness/protocol"
import { estimateTokens } from "../../context/token-estimator"
import { canonicalJson, digestOf } from "../../util/digest"
import { astCards } from "./ast-cards"
import type { Draft, Expected, SourceFile } from "./cut"
import { packageVersion, readCardLock, requireCardDeps, type CardLock } from "./deps"
import { CardBuildError } from "./errors"
import { projectRemappings } from "./remappings"
import type { CardRepoConfig } from "./repo-config"
import { CardScopeRuleVersion, findCardProjects, groupByProject, projectId, resolveCardScope, type CardScope } from "./scope"
import { readScopeOverride } from "./scope-file"
import { slitherFacts, type SlitherFact } from "./slither"
import { loadVerifiedSnapshot } from "./snapshot"
import { compileGroup, groupBySolc, ProjectNotCompilable, type CompiledUnit } from "./solc"
import { blankSource, linesOf } from "./source-text"
import { freeFunctions, textCards } from "./text-cards"
import { bytesSha256, resolveCardPython, SlitherVersion } from "./toolchain"

export interface BuildCardsOptions {
  storageDir: string
  snapshotId: string
  repo: string
  runId: string
  toolchainDir: string
  config?: CardRepoConfig
  /** A file outside the snapshot to use instead of its `scope.txt`, and the digest it must have. */
  scopeFile?: string
  scopeFileDigest?: string
  /** `false` fails the build when a project cannot be compiled instead of cutting it by text. Default true. */
  textFallback?: boolean
  timeoutMs?: number
  signal?: AbortSignal
}

/** Three separate measures. The last two count only inside the files that were processed. */
export interface CardCoverage {
  files: { expected: number; covered: number; missing: string[] }
  /** Functions and modifiers in contracts, abstract contracts and libraries. Interface functions are not counted. */
  functions: { expected: number; covered: number }
  /** Interfaces whose header card holds the whole declaration. */
  interfaces: { expected: number; covered: number }
}

export interface BuildCardsResult {
  artifact: CardsFile
  coverage: CardCoverage
  projects: { id: string; method: "slither" | "text"; solc: string[]; reason?: string }[]
}

interface ProjectReport {
  id: string
  method: "slither" | "text"
  solc: string[]
  expected: Expected
  lock?: CardLock
  /** Library files the compiler actually read: what the build really depended on. */
  libraries: { path: string; package: string; version: string; digest: string }[]
  reason?: string
  unresolvedTypes?: string[]
  drafts: Draft[]
  files: SourceFile[]
}

const Deps = "__deps"

/** Builds and checks cards.json for one snapshot. No model call. Throws rather than return a file that is incomplete. */
export const buildCards = async (options: BuildCardsOptions): Promise<BuildCardsResult> => {
  const { files, read, treeDigest, skippedSol, gapsVerified } = await loadVerifiedSnapshot(options.storageDir, options.snapshotId)
  const projects = findCardProjects(files, read)
  const override = options.scopeFile === undefined ? undefined : await readScopeOverride(options.scopeFile, options.scopeFileDigest)
  const scopeText = override?.text ?? (files.includes("scope.txt") ? read("scope.txt") : undefined)
  const scope = resolveCardScope({ files, projects, scopeText, override, roots: options.config?.roots, skipped: skippedSol })
  const python = resolveCardPython(options.toolchainDir)
  if (python === undefined)
    throw new CardBuildError(`Slither ${SlitherVersion} is missing or outdated in ${options.toolchainDir}; run cards:prepare first`)
  const textFallback = options.textFallback ?? true

  const workspace = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "harness-cards-")))
  const hidePaths = (text: string) => text.replaceAll(`${workspace}/`, "")
  try {
    // The tools see a private copy of the checked content, so a later change to the snapshot cannot reach them.
    const stage = join(workspace, "stage")
    for (const dir of [stage, join(stage, Deps), join(workspace, "home"), join(workspace, "tmp")]) await fs.mkdir(dir)
    const solidity = files.filter((file) => file.endsWith(".sol"))
    for (const dir of new Set(solidity.map((file) => dirname(file)))) await fs.mkdir(join(stage, dir), { recursive: true })
    for (let i = 0; i < solidity.length; i += 64)
      await Promise.all(solidity.slice(i, i + 64).map((file) => fs.writeFile(join(stage, file), read(file))))

    const reports: ProjectReport[] = []
    const compiled: { report: ProjectReport; units: CompiledUnit[]; facts: SlitherFact[] }[] = []
    for (const [index, [project, own]] of groupByProject(scope.files, projects).entries()) {
      const id = projectId(project.path)
      const settings = options.config?.projects?.[id]
      const lock = settings?.lock === undefined ? undefined : readCardLock(settings.lock)
      const deps = lock === undefined ? undefined : await requireCardDeps(options.toolchainDir, lock, options.repo)
      const npm = deps === undefined ? undefined : { dir: `${Deps}/${index}`, packages: Object.keys(deps.installed) }
      if (npm) symlinkSync(await fs.realpath(deps!.nodeModules), join(stage, npm.dir))
      const { remappings, profile } = projectRemappings({ project, files, read, npm, extra: settings?.remappings ?? [] })
      const sources = own.map((file): SourceFile => ({ file, raw: Buffer.from(read(file)), text: read(file) }))
      const report: ProjectReport = {
        id, method: "slither", solc: [], expected: { members: 0, interfaces: 0 }, drafts: [], files: sources, libraries: [], ...(lock ? { lock } : {}),
      }
      reports.push(report)
      const limits = { workspace, stage, timeoutMs: options.timeoutMs ?? 300_000, signal: options.signal }
      try {
        const units: CompiledUnit[] = []
        for (const group of groupBySolc(own, read, profile.solc)) units.push(await compileGroup({
          ...limits, group, read, evmVersion: profile.evmVersion, toolchainDir: options.toolchainDir, remappings,
          allowPaths: [stage, ...(deps ? [await fs.realpath(deps.nodeModules)] : [])],
        }))
        const facts = await slitherFacts({ ...limits, units, python })
        report.solc = [...new Set(units.map(({ version }) => version))]
        compiled.push({ report, units, facts })
        const used = [...new Set(units.flatMap(({ sources }) => Object.keys(sources)))].filter((name) => name.startsWith(`${Deps}/`)).sort()
        report.libraries = await Promise.all(used.map(async (name) => {
          const path = name.split("/").slice(2).join("/")
          return { path, package: packageOf(path), version: await versionAt(join(stage, name), join(stage, Deps)), digest: bytesSha256(await fs.readFile(join(stage, name))) }
        }))
      } catch (error) {
        options.signal?.throwIfAborted()
        if (!(error instanceof ProjectNotCompilable)) throw error
        const reason = hidePaths(error.message)
        if (!textFallback) throw new CardBuildError(`Project ${id} cannot be compiled and text fallback is off: ${reason}`)
        const others = solidity.filter((file) => !own.includes(file)).map((file) => Buffer.from(read(file)))
        Object.assign(report, { method: "text", ...textCards(sources, others), reason })
      }
    }
    const cards = astCards(compiled.map(({ report, units, facts }) => ({ sources: report.files, units, facts })))
    compiled.forEach(({ report }, index) => Object.assign(report, cards[index]))
    return assemble(options, { treeDigest, gapsVerified, scope, overrideDigest: override?.digest }, reports, read, textFallback)
  } finally {
    await fs.rm(workspace, { recursive: true, force: true })
  }
}

/** `@scope/name/contracts/A.sol` belongs to `@scope/name`; a nested node_modules folder starts over. */
const packageOf = (path: string) => path.split("node_modules/").at(-1)!.split("/").slice(0, path.split("node_modules/").at(-1)!.startsWith("@") ? 2 : 1).join("/")

/** Version of the installed package that holds a file: the nearest package.json that has one. */
const versionAt = async (file: string, stop: string): Promise<string> => {
  for (let dir = dirname(file); dir.length > stop.length; dir = dirname(dir)) {
    const text = await fs.readFile(join(dir, "package.json"), "utf8").catch(() => undefined)
    const version = text === undefined ? undefined : packageVersion(text)
    if (version !== undefined) return version
  }
  return "unknown"
}

const list = (items: readonly string[], limit = 40) =>
  items.slice(0, limit).join(", ") + (items.length > limit ? `, … (+${items.length - limit})` : "")

const assemble = (
  options: BuildCardsOptions, input: { treeDigest: string; gapsVerified: boolean; scope: CardScope; overrideDigest?: string }, reports: ProjectReport[], read: (file: string) => string, textFallbackAllowed: boolean,
): BuildCardsResult => {
  const { scope } = input
  const drafts = reports.flatMap((report) => report.drafts)
  const repeated = [...Map.groupBy(drafts, ({ card }) => card.id)].filter(([, same]) => same.length > 1)
  if (repeated.length > 0) throw new CardBuildError("Card ids collide and the shared contract has no rule for this yet: " +
    repeated.map(([id, same]) => `${id} at lines ${same.map(({ card }) => card.startLine).join(", ")}`).join("; "))
  for (const { card, balanced } of drafts) {
    if (linesOf(read(card.file), card.startLine, card.endLine) !== card.code)
      throw new CardBuildError(`Card code differs from ${card.file}:${card.startLine}-${card.endLine}: ${card.id}`)
    if (balanced === false) throw new CardBuildError(`Card has unbalanced braces: ${card.id}`)
    if ((card.mutability === "view" || card.mutability === "pure") && card.writesState?.length)
      throw new CardBuildError(`A ${card.mutability} function is marked as writing state: ${card.id} (${card.writesState.join(", ")})`)
  }
  const members = drafts.filter(({ card }) => card.kind !== "header")
  // Counted apart from the cutting: from the AST, or by keyword in text mode.
  const expected = reports.reduce((sum, { expected }) => ({ members: sum.members + expected.members, interfaces: sum.interfaces + expected.interfaces }), { members: 0, interfaces: 0 })
  const interfaces = drafts.filter(({ isInterface }) => isInterface).length
  if (members.length !== expected.members) throw new CardBuildError(`Cards cover ${members.length} of ${expected.members} functions and modifiers`)
  if (interfaces !== expected.interfaces) throw new CardBuildError(`Cards cover ${interfaces} of ${expected.interfaces} interfaces`)

  const text = reports.filter((report) => report.method === "text")
  const late = drafts.flatMap(({ card, lateState }) => lateState?.length ? [`${card.contract} (${lateState.join(", ")})`] : [])
  const assembly = members.filter((draft) => draft.assembly)
  const partial = members.filter((draft) => draft.partial)
  const carded = new Set(drafts.map(({ card }) => card.file))
  const sources = reports.flatMap((report) => report.files)
  const noContract = sources.filter(({ file }) => !carded.has(file)).map(({ file }) => file)
  const free = sources.flatMap(({ file, raw }) => freeFunctions(blankSource(raw)).map((name) => `${file}:${name}`))
  // Only direct versions come from the contest's lockfile. A library pulled in by a library is pinned by our own lockfile.
  const indirect = [...new Set(reports.flatMap(({ lock, libraries }) => libraries
    .filter((file) => file.path.includes("node_modules/") || lock?.declared[file.package] === undefined).map((file) => `${file.package}@${file.version}`)))]
  const warnings = [
    ...scope.warnings,
    // An explicit list already shows what is missing; a guessed one relies on the snapshot's own list of unreadable files.
    ...(input.gapsVerified || scope.source === "scope.txt" || scope.source === "override" ? []
      : ["scope: snapshot không tạo bằng ingestCardSnapshot nên danh sách file không đọc được có thể đã cũ; chỉ số bao phủ file chưa chắc đúng"]),
    ...(indirect.length ? [`dependency: thư viện gián tiếp được biên dịch, phiên bản có thể khác môi trường gốc của contest: ${list(indirect)}`] : []),
    ...text.map((report) => `text: project ${report.id} cắt theo chữ, không có dữ liệu state/calls. Lý do: ${report.reason}`),
    ...text.filter((report) => report.unresolvedTypes?.length).map((report) =>
      `text: chưa đổi được kiểu sang dạng ABI trong mã card: ${list(report.unresolvedTypes!)}`),
    ...(late.length ? [`header: biến state khai báo sau hàm đầu tiên nên không có trong code của card #header: ${list(late)}`] : []),
    ...(assembly.length ? [`assembly: ${assembly.length} hàm có assembly, dữ liệu đọc/ghi state có thể thiếu. Có sstore: ${
      list(assembly.filter(({ sstore }) => sstore).map(({ card }) => card.symbol!)) || "không"}`] : []),
    ...(partial.length ? [`slither: ${partial.length} hàm có câu lệnh Slither không đọc được, dữ liệu state/calls có thể thiếu: ${
      list(partial.map(({ card }) => card.symbol!))}`] : []),
    ...(noContract.length ? [`file-level: file không có contract nên không có card: ${list(noContract)}`] : []),
    ...(free.length ? [`file-level: hàm ngoài contract không có mã card trong schema hiện tại: ${list(free)}`] : []),
  ]
  const coverage: CardCoverage = {
    files: { expected: sources.length + scope.missing.length, covered: sources.length, missing: scope.missing },
    functions: { expected: expected.members, covered: members.length },
    interfaces: { expected: expected.interfaces, covered: interfaces },
  }
  const locked = reports.flatMap(({ lock, ...report }) => lock ? [{ ...report, lock }] : [])
  const byProject = <T>(items: readonly ProjectReport[], value: (report: ProjectReport) => T) =>
    items.length === 0 ? null : canonicalJson(Object.fromEntries(items.map((report) => [report.id, value(report)])))
  const libraries = reports.flatMap((report) => report.libraries.map((file) => `${report.id}/${file.path}:${file.digest}`)).sort()
  const artifact = CardsFileSchema.parse({
    schemaVersion: AuditSchemaVersion, runId: options.runId, snapshotId: options.snapshotId, repo: options.repo,
    producer: {
      stage: "card",
      flags: {
        ...Object.fromEntries(reports.map((report) => [`method:${report.id}`, report.method])),
        textFallback: text.length > 0, textFallbackAllowed,
        scopeSource: scope.source, scopeRuleVersion: scope.source === "scope.txt" || scope.source === "override" ? null : CardScopeRuleVersion, scopeDigest: scope.digest,
        scopeOverrideDigest: input.overrideDigest ?? null,
        snapshotTreeDigest: input.treeDigest, snapshotGapsVerified: input.gapsVerified,
        scopeFilesExpected: coverage.files.expected, scopeFilesCovered: coverage.files.covered,
        functionsExpected: coverage.functions.expected, functionsCovered: coverage.functions.covered,
        interfacesExpected: coverage.interfaces.expected, interfacesCovered: coverage.interfaces.covered,
        // Declared is what the contest asks for; used is read from the packages the compiler really opened.
        dependencyDeclared: byProject(locked, ({ lock }) => lock!.declared),
        dependencyUsed: byProject(locked, (report) => Object.fromEntries(report.libraries.map((file) => [file.package, file.version]))),
        dependencyLockDigest: byProject(locked, ({ lock }) => lock!.digest),
        dependencySourceDigest: libraries.length ? digestOf(libraries) : null,
      },
      tools: {
        slither: SlitherVersion,
        ...Object.fromEntries(reports.filter((report) => report.solc.length).map((report) => [`solc:${report.id}`, report.solc.join("+")])),
      },
    },
    // One value for the whole file: a single text project makes every consumer treat the file as degraded (B3 lowers confidence).
    method: text.length > 0 ? "text" : "slither",
    warnings,
    cards: drafts.map(({ card }) => ({ ...card, tokenEstimate: estimateTokens(card.code) }))
      .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.startLine - b.startLine || Number(b.kind === "header") - Number(a.kind === "header"))),
  })
  const issues = checkAuditArtifactLinks({ cards: artifact })
  if (issues.length > 0) throw new CardBuildError(`Card links are invalid: ${issues.slice(0, 5).map((issue) => `${issue.path}: ${issue.message}`).join("; ")}`)
  return {
    artifact,
    coverage,
    projects: reports.map(({ id, method, solc, reason }) => ({ id, method, solc, ...(reason ? { reason } : {}) })),
  }
}
