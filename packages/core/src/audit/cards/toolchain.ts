import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs"
import * as fs from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

/**
 * Compilers for cards, kept apart from the Judge's PoC pins: that list also decides which solc a PoC harness picks, so
 * adding a release there would change Judge results. linux-amd64 digests from binaries.soliditylang.org/list.json.
 */
export const CardSolcDigests: Record<string, string> = {
  "0.5.17": "c35ce7a4d3ffa5747c178b1e24c8541b2e5d8a82c1db3719eb4433a1f19e16f3",
  "0.8.13": "a805dffa86ccd8ed5c9cd18ffcfcca6ff46f635216aa7fc0246546f7be413d62",
  "0.8.15": "5189155ce322d57fb75e8518d9b39139627edea4fb25b5f0ebed0391c52e74cc",
  "0.8.16": "1632786c6c1f856a4a899232ec975a12f305118f43cce90e724ed0b2eebfeee1",
  "0.8.17": "99f2070b776e9714f1f76c43c229cf99b8978a92938ee8d2364c6de11c1a03d4",
  "0.8.19": "7a5c1d3dc9a8eba62bb2ec37192c9178ae5fe8a54a56e5573fd3c9c17cd9eb48",
  "0.8.20": "0479d44fdf9c501c25337fdc540419f1593b884a87b47f023da4f1c700fda782",
  "0.8.21": "f2857a898be15c69e8de5598dcd3f3e169e94964a0ce9a0bbb1b111f145a81df",
  "0.8.24": "fb03a29a517452b9f12bcf459ef37d0a543765bb3bbc911e70a87d6a37c30d5f",
  "0.8.25": "c42aada7a52057ddbed93ec011235e256c564c440b68dbaac5ae482babbb3d6d",
  "0.8.26": "d5f23436f443edb85d8e76906d12f0a86ce0490e7663a9e608efeb7a93f149ef",
  "0.8.28": "9a0fb7e0db2c0641dbae1c5cc645dc686820c83af516226abb1c0a2f76636f25",
  "0.8.29": "18d418a40dc04d17656b1b5c8a7b35cfbab8942b51f38d005d5b59e8aa6637e0",
}
export const cardSolcVersions = Object.keys(CardSolcDigests)
export const SlitherVersion = "0.11.6"

/** Same folder as the Judge toolchain (`HARNESS_TOOLCHAIN_DIR` overrides it), so a downloaded solc is shared. */
export const cardToolchainDir = () =>
  process.env.HARNESS_TOOLCHAIN_DIR?.trim() || join(homedir(), ".local", "share", "harness", "toolchain")
export const solcPath = (dir: string, version: string) => join(dir, `${process.platform}-${process.arch}`, `solc-${version}`)
export const cardVenvDir = (dir: string) => join(dir, `slither-${SlitherVersion}`)

export const SlitherRequirements = join(import.meta.dir, "requirements.txt")
const requirementsMark = (venv: string) => join(venv, "requirements.sha256")

/** Builds in a sibling folder and renames, so an interrupted run never looks finished. An invalid target is replaced. */
export const installOnce = async (target: string, valid: () => Promise<boolean>, build: (dir: string) => Promise<void>): Promise<"reused" | "installed"> => {
  if (existsSync(target) && await valid()) return "reused"
  const partial = `${target}.partial-${process.pid}`
  await fs.rm(partial, { recursive: true, force: true })
  await fs.mkdir(partial, { recursive: true })
  await build(partial)
  await fs.rm(target, { recursive: true, force: true })
  await fs.rename(partial, target)
  return "installed"
}

/** Whether the venv was installed from today's requirements.txt. */
export const isCardVenvCurrent = (dir: string) => {
  const mark = requirementsMark(cardVenvDir(dir))
  return existsSync(join(cardVenvDir(dir), "bin", "python")) && existsSync(mark) && readFileSync(mark, "utf8") === bytesSha256(readFileSync(SlitherRequirements))
}
export const markCardVenv = (venv: string) => fs.writeFile(requirementsMark(venv), bytesSha256(readFileSync(SlitherRequirements)))

export interface CardPython {
  /** Real interpreter path: the process runner refuses symlinks, and a venv's python is one. */
  executable: string
  sitePackages: string[]
}

/** The interpreter and packages `cards:prepare` installed, or undefined when it has not been run or its package list has changed since. */
export const resolveCardPython = (dir: string): CardPython | undefined => {
  const venv = cardVenvDir(dir)
  if (!existsSync(join(venv, "bin", "python")) || !isCardVenvCurrent(dir)) return undefined
  const lib = join(venv, "lib")
  return {
    executable: realpathSync(join(venv, "bin", "python")),
    sitePackages: readdirSync(lib).filter((name) => name.startsWith("python3")).map((name) => join(lib, name, "site-packages")),
  }
}

export const bytesSha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
