import { posix } from "node:path"
import { CardIdSchema, CardSchema } from "@harness/protocol"
import { digestOf } from "../../util/digest"
import { readFoundryProfile } from "../../verification/contest-detect"
import { CardBuildError } from "./errors"

/** Bumped whenever the inference rules below change; recorded with every inferred scope (R1). */
export const CardScopeRuleVersion = 1

export interface CardProject {
  /** Folder that holds foundry.toml or hardhat.config.*, relative to the snapshot root ("" = the root itself). */
  path: string
  /** Contract folder of the project, relative to the snapshot root. */
  src: string
  foundryToml?: string
}

export interface CardScope {
  /** `override` is a list given by the caller instead of the snapshot's own scope.txt. */
  source: "scope.txt" | "override" | "inferred" | "config"
  files: string[]
  digest: string
  /** Files that belong to the scope but are not in the snapshot, or scope.txt lines that name no readable file. */
  missing: string[]
  warnings: string[]
}

const dependencyDir = /(?:^|\/)(?:lib|node_modules)(?:\/|$)/
const vendoredDir = /(?:^|\/)(?:external|vendor|vendored|openzeppelin[^/]*|forge-std)\//i
const testDir = /(?:^|\/)(?:tests?|mocks?|scripts?|deploy|deployments|audits|forge-tests|certora|echidna)\//i
const testFile = /(?:\.t|\.s|Mock)\.sol$|(?:^|\/)Mock[^/]*\.sol$/

const under = (path: string, dir: string) => dir === "" || path.startsWith(`${dir}/`)
const join = (...parts: string[]) => parts.filter(Boolean).join("/")

export const findCardProjects = (files: readonly string[], readText: (path: string) => string): CardProject[] => {
  const roots = new Set(files.filter((f) => /(?:^|\/)(?:foundry\.toml|hardhat\.config\.\w+)$/.test(f) && !dependencyDir.test(f))
    .map((f) => f.split("/").slice(0, -1).join("/")))
  if (roots.size === 0) roots.add("")
  return [...roots].sort().map((path) => {
    const tomlPath = join(path, "foundry.toml")
    const foundryToml = files.includes(tomlPath) ? readText(tomlPath) : undefined
    const configured = foundryToml === undefined ? undefined : readFoundryProfile(foundryToml).src
    const hasSol = (dir: string) => files.some((f) => f.endsWith(".sol") && under(f, join(path, dir)))
    // `./contracts/` and `.` are as good as `contracts` and the project folder itself.
    const plain = configured === undefined ? undefined : posix.normalize(configured).replace(/\/$/, "").replace(/^\.$/, "")
    // Hardhat projects that only test with Foundry point `src` at their test folder.
    const src = [plain, "contracts", "src"].find((dir) => dir !== undefined && !/^tests?$/.test(dir) && hasSol(dir)) ?? "src"
    return { path, src: join(path, src), ...(foundryToml === undefined ? {} : { foundryToml }) }
  })
}

/** The project a file belongs to: the deepest project folder above it. */
export const projectOf = (file: string, projects: readonly CardProject[]): CardProject | undefined =>
  projects.filter((p) => under(file, p.path)).sort((a, b) => b.path.length - a.path.length)[0]

/** Name of a project in flags, tools and warnings. `.` cannot be a folder name, so the snapshot root never shares one. */
export const projectId = (path: string) => path || "."

/** Files by project. Files above every project folder form one project at the snapshot root, compiled together. */
export const groupByProject = (files: readonly string[], projects: readonly CardProject[]): [CardProject, string[]][] => {
  const rest: CardProject = { path: "", src: "" }
  return [...Map.groupBy(files, (file) => projectOf(file, projects) ?? rest)]
}

/** One scope.txt line: a path, optionally after a list mark and followed by a note such as `(12 lines)`. */
const scopeLine = (line: string) => /^(?:[-*]\s+)?`?(?:\.?\/)?([^\s`|,;]+\.sol)(?=$|[\s`|,;:])(.*)$/.exec(line)?.slice(1)
/** A line of a scope file given by the caller: the path and nothing else. */
const strictScopeLine = (line: string) => /^(?:\.\/)?([^\s`|,;:"'()<>[\]]+\.sol)$/.exec(line)?.slice(1)

/** Text that is plainly a path. Any other scope.txt line is reported by its number only. */
const pathLike = /^[\w@.$+-]+(?:\/[\w@.$+-]+)*\/?$/

/** Every other `.sol` path a line mentions after its first one. */
const morePaths = /[^\s`|,;:()[\]"']*\.sol(?!\w)/g

/** Whether the shared contract can hold cards of this file. Asked of the schema itself, so the two cannot drift apart. */
const fitsCardId = (file: string) => CardIdSchema.safeParse(`${file}:C#header`).success && CardSchema.shape.file.safeParse(file).success

const firstOf = <T>(items: readonly T[], key: (item: T) => string): T[] => [...Map.groupBy(items, key).values()].map(([first]) => first)

/**
 * Which files become cards. The contest's own `scope.txt` wins; `roots` is a reviewed choice from the config file;
 * otherwise the scope is inferred from the project layout, and that guess is reported as a warning.
 */
export const resolveCardScope = (input: {
  files: readonly string[]
  projects: readonly CardProject[]
  scopeText?: string
  /** The list comes from outside the snapshot: it must hold paths only, and its text is never repeated. */
  override?: { digest: string }
  roots?: readonly string[]
  /** Solidity files the snapshot had to leave out (symlink, too large). */
  skipped?: readonly string[]
}): CardScope => {
  const sol = input.files.filter((f) => f.endsWith(".sol"))
  const done = (source: CardScope["source"], files: readonly string[], missing: readonly string[], warnings: string[]): CardScope => {
    if (files.length === 0) throw new CardBuildError(`Card scope (${source}) matches no .sol file in the snapshot`)
    const sorted = [...new Set(files)].sort()
    // Said here, before anything is compiled. Leaving the file out instead would hide code from the audit.
    const unfit = sorted.filter((file) => !fitsCardId(file))
    if (unfit.length > 0) throw new CardBuildError("Card IDs (schema v1) cannot hold a file path with white space, `:` or `\\`; " +
      `rename these files, or leave them out with a --scope list: ${unfit.map((file) => JSON.stringify(file)).join(", ")}`)
    const absent = [...new Set(missing)].sort()
    return { source, files: sorted, digest: digestOf(sorted), missing: absent, warnings: absent.length === 0 ? warnings
      : [...warnings, `scope: thiếu ${absent.length} mục thuộc phạm vi nhưng không đọc được, độ bao phủ không phải 100%: ${absent.join(", ")}`] }
  }
  if (input.scopeText !== undefined) {
    const known = new Set(sol)
    const unfit = sol.filter((file) => !fitsCardId(file))
    const parse = (text: string) => {
      const whole = posix.normalize(text)
      const [path, rest = ""] = known.has(whole) ? [whole] : (input.override ? strictScopeLine : scopeLine)(text) ?? []
      return { path: path === undefined ? undefined : posix.normalize(path), more: (rest.match(morePaths) ?? []).map((other) => posix.normalize(other)) }
    }
    const lines = input.scopeText.split(/\r\n|\r|\n/).map((line, index) => ({ text: line.trim(), at: index + 1 })).filter(({ text }) => text !== "" && !text.startsWith("#"))
      .map(({ text, at }) => ({ at, ...parse(text), raw: text, text: posix.normalize(text) }))
    const listed = new Set(lines.map(({ path }) => path))
    const present = lines.flatMap(({ path }) => path !== undefined && known.has(path) ? [path] : [])
    // One entry per file, however often and in whatever spelling it is listed: line numbers would count each line.
    const absent = firstOf(lines.filter(({ path }) => path === undefined || !known.has(path)), ({ path, text }) => path ?? text)
    if (input.override === undefined) return done("scope.txt", [
      ...present,
      // Such a path is not recognised beside a list mark or a note, but it is plainly named, so `done` refuses it.
      ...unfit.filter((file) => lines.some(({ raw }) => raw.includes(file))),
    ], [
      ...absent.map(({ path, text, at }) => path ?? (pathLike.test(text) ? text : `scope.txt dòng ${at}`)),
      // The rest of the line names a file that has no line of its own. Whether it is in scope is for a person to say, so
      // coverage is not complete.
      ...firstOf(lines.map(({ at, more }) => ({ at, others: more.filter((other) => !listed.has(other)) })).filter(({ others }) => others.length > 0),
        ({ others }) => others.join("\n")).map(({ at }) => `scope.txt dòng ${at} (nhiều hơn một file)`),
    ], [])
    const prose = absent.find(({ path }) => path === undefined)
    if (prose) throw new CardBuildError(`The scope file must list one .sol path per line; line ${prose.at} is something else`)
    return done("override", present, absent.map(({ at }) => `file scope dòng ${at}`),
      [`scope: dùng danh sách bên ngoài (${input.override.digest}) thay cho ${input.files.includes("scope.txt") ? "scope.txt trong snapshot" : "luật suy đoán"}`])
  }
  const inSource = (f: string, project: CardProject | undefined) => project !== undefined && under(f, project.src) &&
    // Code kept in the project folder itself sits beside its libraries.
    !(project.src === project.path && under(f, join(project.path, "lib")))
  const inside = (f: string) => input.roots
    ? input.roots.some((root) => under(f, root))
    : !f.includes("node_modules/") && inSource(f, projectOf(f, input.projects))
  const isOwn = (f: string) => !testDir.test(f) && !testFile.test(f) && !vendoredDir.test(f)
  const candidates = sol.filter(inside)
  const kept = candidates.filter((f) => !testDir.test(f) && !testFile.test(f))
  const own = kept.filter(isOwn)
  const emptyRoots = (input.roots ?? []).filter((root) => !own.some((f) => under(f, root)))
  const missing = [...(input.skipped ?? []).filter((f) => inside(f) && isOwn(f)), ...emptyRoots]
  const dropped = `bỏ ${candidates.length - kept.length} file test/mock/script, ${kept.length - own.length} file thư viện chép vào repo`
  return input.roots
    ? done("config", own, missing, [`scope: lấy theo cấu hình (${input.roots.join(", ")}), ${own.length} file, ${dropped}`])
    : done("inferred", own, missing, [`scope: suy đoán theo luật v${CardScopeRuleVersion} vì không có scope.txt, ${own.length} file, ${dropped}`])
}
