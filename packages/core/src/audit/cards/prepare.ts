/**
 * One-time setup for cards: Slither in its own venv, pinned solc releases, and the libraries a contest does not ship.
 * Needs the network and python3. Install scripts of packages are never run. Safe to repeat: each part is checked against its
 * lockfile or digest first, and only what is missing or no longer matches is installed again.
 *
 *   bun run --cwd packages/core cards:prepare -- [--repo <contest>]... [--all-repos]
 */
import { existsSync, readFileSync } from "node:fs"
import * as fs from "node:fs/promises"
import { dirname, join } from "node:path"
import { parseArgs } from "node:util"
import { installCardDeps, readCardLock } from "./deps"
import { loadCardConfig } from "./repo-config"
import {
  bytesSha256, CardSolcDigests, cardToolchainDir, cardVenvDir, installOnce, isCardVenvCurrent, markCardVenv, SlitherRequirements, solcPath,
} from "./toolchain"

const { values } = parseArgs({ options: { repo: { type: "string", multiple: true }, "all-repos": { type: "boolean" } } })
const dir = cardToolchainDir()
if (process.platform !== "linux" || process.arch !== "x64")
  throw new Error("cards:prepare has checked solc digests for linux-x64 only; on other hosts use a cards.json built on Linux")

const run = async (command: string[], cwd: string) => {
  const child = Bun.spawn(command, { cwd, stdin: "ignore", stdout: "ignore", stderr: "pipe" })
  const stderr = await new Response(child.stderr).text()
  if (await child.exited !== 0) throw new Error(`${command.slice(0, 3).join(" ")} failed: ${stderr.trim().slice(-500)}`)
}
const slither = installOnce(cardVenvDir(dir), async () => isCardVenvCurrent(dir), async (venv) => {
  await run(["python3", "-m", "venv", venv], dir)
  await run([join(venv, "bin", "python"), "-m", "pip", "install", "-q", "--no-deps", "-r", SlitherRequirements], dir)
  await markCardVenv(venv)
})

const compilers = (async () => {
  const wanted = Object.entries(CardSolcDigests).filter(([version, digest]) =>
    !existsSync(solcPath(dir, version)) || bytesSha256(readFileSync(solcPath(dir, version))) !== digest)
  if (wanted.length === 0) return
  const base = "https://binaries.soliditylang.org/linux-amd64"
  const { releases } = await (await fetch(`${base}/list.json`)).json() as { releases: Record<string, string> }
  await Promise.all(wanted.map(async ([version, digest]) => {
    const bytes = new Uint8Array(await (await fetch(`${base}/${releases[version]}`)).arrayBuffer())
    if (bytesSha256(bytes) !== digest) throw new Error(`solc ${version} does not match its pinned digest`)
    const path = solcPath(dir, version)
    await fs.mkdir(dirname(path), { recursive: true })
    await fs.writeFile(`${path}.partial`, bytes, { mode: 0o755 })
    await fs.rename(`${path}.partial`, path)
  }))
})()

const config = loadCardConfig()
const unknown = (values.repo ?? []).filter((repo) => config[repo] === undefined)
if (unknown.length > 0) console.log(`No entry in audit-card-deps.json, so nothing to install: ${unknown.join(", ")}`)
const repos = values["all-repos"] ? Object.keys(config) : values.repo ?? []
const locks = new Map(repos.flatMap((repo) => Object.values(config[repo]?.projects ?? {}))
  .flatMap(({ lock }) => lock ? [readCardLock(lock)] : []).map((lock) => [lock.digest, lock]))
const libraries = async () => {
  const queue = [...locks.values()]
  const counts = { reused: 0, installed: 0 }
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let lock = queue.shift(); lock !== undefined; lock = queue.shift()) counts[await installCardDeps(dir, lock, (target) => run([
      process.execPath, "install", "--frozen-lockfile", "--ignore-scripts", "--omit=dev", "--omit=peer", "--omit=optional",
      "--linker", "hoisted", "--backend", "copyfile", // copies, so nothing here shares a file with Bun's cache
    ], target))]++
  }))
  return counts
}
const [, , counts] = await Promise.all([slither, compilers, libraries()])
console.log(`Ready in ${dir}: Slither, ${Object.keys(CardSolcDigests).length} solc releases, libraries: ${counts.installed} installed, ${counts.reused} checked and reused`)
