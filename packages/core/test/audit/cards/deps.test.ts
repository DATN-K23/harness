import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { cardDepsDir, checkCardDeps, installCardDeps, readCardLock, requireCardDeps } from "../../../src/audit/cards/deps"
import { loadCardConfig } from "../../../src/audit/cards/repo-config"
import { fakeInstall, writeLock } from "./fake-deps"

let temp: string
let lockDir: string
beforeEach(async () => {
  temp = await fs.mkdtemp(join(tmpdir(), "cards-deps-"))
  lockDir = join(temp, "lock")
  await fs.mkdir(lockDir)
  await writeLock(lockDir, "1.0.0")
})
afterEach(async () => { await fs.rm(temp, { recursive: true, force: true }) })
const install = (version: string) => installCardDeps(temp, readCardLock(lockDir), (dir) => fakeInstall(dir, version))

describe("installCardDeps", () => {
  it("reuses an install only while it still matches", async () => {
    expect(await install("1.0.0")).toBe("installed")
    expect(await install("1.0.0")).toBe("reused")
    const lock = readCardLock(lockDir)
    const file = join(cardDepsDir(temp, lock), "node_modules", "helper", "Helper.sol")
    await fs.appendFile(file, "// edited")
    expect(await checkCardDeps(cardDepsDir(temp, lock), lock)).toBe("library files were edited after installation")
    expect(await install("1.0.0")).toBe("installed")
    expect(await fs.readFile(file, "utf8")).not.toContain("edited")
  })

  it("installs again when a version in the lockfile changes, and reads the version from the package", async () => {
    await install("1.0.0")
    const before = readCardLock(lockDir)
    await writeLock(lockDir, "2.0.0")
    const after = readCardLock(lockDir)
    expect(after.digest).not.toBe(before.digest)
    expect(await checkCardDeps(cardDepsDir(temp, after), after)).toBe("not installed")
    expect(await install("2.0.0")).toBe("installed")
    expect(await checkCardDeps(cardDepsDir(temp, after), after)).toMatchObject({ installed: { "@fake/lib": "2.0.0", helper: "3.0.0" } })
  })

  // CARD-14: damage must read as "invalid", so prepare repairs it and build refuses it.
  it.each([
    ["installed.json", "{ broken"], ["installed.json", "null"], ["installed.json", "{}"], ["installed.json", '{"lockDigest":1,"treeDigest":2}'],
    ["node_modules/@fake/lib/package.json", "{ broken"], ["node_modules/@fake/lib/package.json", "[]"], ["node_modules/helper/package.json", ""],
  ])("repairs a cache whose %s holds %s", async (file, text) => {
    await install("1.0.0")
    const lock = readCardLock(lockDir)
    const dir = cardDepsDir(temp, lock)
    await fs.writeFile(join(dir, file), text)
    expect(await checkCardDeps(dir, lock)).toBeString()
    await expect(requireCardDeps(temp, lock, "contest")).rejects.toThrow("run cards:prepare -- --repo contest")
    expect(await install("1.0.0")).toBe("installed")
    expect(await requireCardDeps(temp, lock, "contest")).toMatchObject({ installed: { "@fake/lib": "1.0.0" } })
  })

  it("repairs a cache whose folders were replaced", async () => {
    await install("1.0.0")
    const lock = readCardLock(lockDir)
    const dir = cardDepsDir(temp, lock)
    await fs.rm(join(dir, "node_modules"), { recursive: true })
    await fs.writeFile(join(dir, "node_modules"), "not a folder")
    expect(await checkCardDeps(dir, lock)).toBe("cannot be read (ENOTDIR)")
    expect(await install("1.0.0")).toBe("installed")
  })

  it("rejects an install whose packages are not the locked versions", async () => {
    await expect(install("1.0.1")).rejects.toThrow("@fake/lib is 1.0.1, lockfile says 1.0.0")
  })
})

it("every library folder named in the config has a lockfile that covers its direct packages", () => {
  const locks = Object.values(loadCardConfig()).flatMap(({ projects }) => Object.values(projects ?? {})).flatMap(({ lock }) => lock ? [readCardLock(lock)] : [])
  expect(locks.length).toBeGreaterThan(0)
  for (const { declared, locked } of locks) for (const [name, version] of Object.entries(declared)) {
    if (version.startsWith("github:")) expect(version).toMatch(/#[0-9a-f]{40}$/)
    else expect(locked[name]).toBe(version.split("@").at(-1)!)
  }
})
