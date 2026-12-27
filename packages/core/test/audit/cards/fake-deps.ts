import * as fs from "node:fs/promises"
import { join } from "node:path"

/** A reviewed lock folder with one direct library, `@fake/lib`, that needs `helper`. */
export const writeLock = async (dir: string, version: string) => {
  await fs.writeFile(join(dir, "package.json"), JSON.stringify({ dependencies: { "@fake/lib": version } }))
  await fs.writeFile(join(dir, "bun.lock"), `{ "lockfileVersion": 1, "packages": { "@fake/lib": ["@fake/lib@${version}", "", {}, "sha512-x"], "helper": ["helper@3.0.0", "", {}, "sha512-y"], } }`)
}

/** Stands in for `bun install`, so these tests need no network. */
export const fakeInstall = async (dir: string, version: string) => {
  const files = {
    "@fake/lib/package.json": JSON.stringify({ version }), "@fake/lib/Dep.sol": 'pragma solidity ^0.8.0;\nimport "helper/Helper.sol";\nabstract contract Dep is Helper {}\n',
    "helper/package.json": JSON.stringify({ version: "3.0.0" }), "helper/Helper.sol": "pragma solidity ^0.8.0;\nabstract contract Helper {}\n",
  }
  for (const [path, text] of Object.entries(files)) {
    await fs.mkdir(join(dir, "node_modules", path, ".."), { recursive: true })
    await fs.writeFile(join(dir, "node_modules", path), text)
  }
}
