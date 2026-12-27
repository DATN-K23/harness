import { existsSync, readdirSync, readFileSync } from "node:fs"
import * as fs from "node:fs/promises"
import { join } from "node:path"
import { digestOf, textDigest } from "../../util/digest"
import { CardBuildError } from "./errors"
import { bytesSha256, installOnce } from "./toolchain"

/** Libraries of one project as reviewed in config/audit-card-deps/<name>/. */
export interface CardLock {
  dir: string
  /** Changes when package.json or bun.lock changes; names the install folder, so an old install is never picked up. */
  digest: string
  /** What package.json asks for, e.g. `4.9.5` or `github:owner/repo#commit`. */
  declared: Record<string, string>
  /** Version bun.lock resolves each npm package to. */
  locked: Record<string, string>
}
export interface CardDeps {
  nodeModules: string
  /** Versions read from the installed packages themselves. */
  installed: Record<string, string>
}

export const readCardLock = (dir: string): CardLock => {
  const manifest = readFileSync(join(dir, "package.json"), "utf8")
  const lock = readFileSync(join(dir, "bun.lock"), "utf8")
  const { packages } = JSON.parse(lock.replace(/,(\s*[}\]])/g, "$1")) as { packages: Record<string, [string, ...unknown[]]> }
  const locked = Object.entries(packages).flatMap(([name, [resolved]]) => {
    const version = resolved.slice(resolved.lastIndexOf("@") + 1)
    return /^\d/.test(version) ? [[name, version]] : [] // a git source is pinned by commit and hash in bun.lock instead
  })
  return {
    dir, digest: textDigest(`${manifest}\n${lock}`), locked: Object.fromEntries(locked),
    declared: (JSON.parse(manifest) as { dependencies: Record<string, string> }).dependencies,
  }
}

export const cardDepsDir = (toolchainDir: string, lock: CardLock) => join(toolchainDir, "card-deps", lock.digest.slice("sha256:".length, "sha256:".length + 16))

export const packagesIn = (nodeModules: string) => readdirSync(nodeModules).filter((name) => !name.startsWith("."))
  .flatMap((name) => name.startsWith("@") ? readdirSync(join(nodeModules, name)).map((child) => `${name}/${child}`) : [name]).sort()

const parseObject = (text: string): Record<string, unknown> | undefined => {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}
/** The version a package.json states, or undefined when the text is not a usable package.json. */
export const packageVersion = (text: string) => {
  const version = parseObject(text)?.version
  return typeof version === "string" ? version : undefined
}

const versionOf = (nodeModules: string, name: string) => {
  const path = join(nodeModules, name, "package.json")
  return existsSync(path) ? packageVersion(readFileSync(path, "utf8")) ?? "unknown" : "missing"
}

/** Digest of what the compiler could read, plus the package manifests the versions come from. */
const treeDigest = async (nodeModules: string) => {
  const paths = (await fs.readdir(nodeModules, { recursive: true })).filter((path) => path.endsWith(".sol") || path.endsWith("package.json")).sort()
  const lines: string[] = []
  for (let i = 0; i < paths.length; i += 64) lines.push(...await Promise.all(paths.slice(i, i + 64).map(async (path) => {
    const full = join(nodeModules, path)
    return (await fs.stat(full)).isFile() ? `${path}:${bytesSha256(await fs.readFile(full))}` : `${path}/`
  })))
  return digestOf(lines)
}

const InstallRecord = "installed.json"

/** Why an install cannot be used, or the versions it holds. Checked before every reuse and before every build. */
export const checkCardDeps = async (dir: string, lock: CardLock): Promise<CardDeps | string> => {
  try {
    return await inspect(dir, lock)
  } catch (error) {
    // A damaged cache is an invalid cache: prepare must be able to replace it, and build must refuse it.
    return `cannot be read (${(error as NodeJS.ErrnoException).code ?? (error as Error).name})`
  }
}

const inspect = async (dir: string, lock: CardLock): Promise<CardDeps | string> => {
  const nodeModules = join(dir, "node_modules")
  if (!existsSync(join(dir, InstallRecord)) || !existsSync(nodeModules)) return "not installed"
  const record = parseObject(readFileSync(join(dir, InstallRecord), "utf8"))
  if (typeof record?.lockDigest !== "string" || typeof record.treeDigest !== "string") return "install record is damaged"
  if (record.lockDigest !== lock.digest) return "installed from another lockfile"
  const installed = Object.fromEntries(packagesIn(nodeModules).map((name) => [name, versionOf(nodeModules, name)]))
  const wrong = Object.keys(lock.declared).find((name) => installed[name] === undefined || installed[name] === "missing" || (lock.locked[name] !== undefined && installed[name] !== lock.locked[name]))
  if (wrong) return `${wrong} is ${installed[wrong] ?? "missing"}, lockfile says ${lock.locked[wrong] ?? lock.declared[wrong]}`
  if (await treeDigest(nodeModules) !== record.treeDigest) return "library files were edited after installation"
  return { nodeModules, installed }
}

/** Installs exactly what bun.lock lists. A folder that fails its check is rebuilt, not reused. */
export const installCardDeps = async (toolchainDir: string, lock: CardLock, install: (dir: string) => Promise<void>): Promise<"reused" | "installed"> => {
  const target = cardDepsDir(toolchainDir, lock)
  const valid = async () => typeof await checkCardDeps(target, lock) !== "string"
  const result = await installOnce(target, valid, async (dir) => {
    for (const file of ["package.json", "bun.lock"]) await fs.copyFile(join(lock.dir, file), join(dir, file))
    await install(dir)
    await fs.writeFile(join(dir, InstallRecord), JSON.stringify({ lockDigest: lock.digest, treeDigest: await treeDigest(join(dir, "node_modules")) }, null, 2))
  })
  const checked = await checkCardDeps(target, lock)
  if (typeof checked === "string") throw new CardBuildError(`Libraries from ${lock.dir} did not install as locked: ${checked}`)
  return result
}

export const requireCardDeps = async (toolchainDir: string, lock: CardLock, repo: string): Promise<CardDeps> => {
  const checked = await checkCardDeps(cardDepsDir(toolchainDir, lock), lock)
  if (typeof checked === "string") throw new CardBuildError(`Libraries for ${repo} are not usable (${checked}); run cards:prepare -- --repo ${repo}`)
  return checked
}
