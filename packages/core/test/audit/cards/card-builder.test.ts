import { existsSync } from "node:fs"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "bun:test"
import { CardsFileSchema } from "@harness/protocol"
import { buildCards, type BuildCardsOptions, type BuildCardsResult } from "../../../src/audit/cards/card-builder"
import { installCardDeps, readCardLock } from "../../../src/audit/cards/deps"
import { cardToolchainDir, resolveCardPython, solcPath } from "../../../src/audit/cards/toolchain"
import { SnapshotManager } from "../../../src/source"
import { fakeInstall, writeLock } from "./fake-deps"

const toolchainDir = cardToolchainDir()
const ready = resolveCardPython(toolchainDir) !== undefined && existsSync(solcPath(toolchainDir, "0.8.19"))
const fixtures = join(import.meta.dir, "fixtures")
let temp: string

beforeAll(async () => { temp = await fs.mkdtemp(join(tmpdir(), "cards-test-")) })
afterAll(async () => { await fs.rm(temp, { recursive: true, force: true }) })

let count = 0
const build = async (sourceDir: string, extra: Partial<BuildCardsOptions> = {}): Promise<BuildCardsResult> => {
  const storageDir = join(temp, "store")
  const { snapshotId } = await SnapshotManager.ingestRepository({ sourceDir, storageDir, snapshotId: `s${count++}` })
  return buildCards({ storageDir, snapshotId, repo: "fixture", runId: "run", toolchainDir, ...extra })
}
/** A throwaway repository with one source file. */
const repo = async (files: Record<string, string>) => {
  const dir = await fs.mkdtemp(join(temp, "repo-"))
  for (const [path, text] of Object.entries({ "foundry.toml": '[profile.default]\nsrc = "src"\nsolc = "0.8.19"\n', ...files })) {
    await fs.mkdir(join(dir, path, ".."), { recursive: true })
    await fs.writeFile(join(dir, path), text)
  }
  return dir
}

// Needs `cards:prepare`; skipped where Slither is not installed so the suite stays green offline.
describe.skipIf(!ready)("buildCards with Slither", () => {
  let result: BuildCardsResult
  const card = (suffix: string) => result.artifact.cards.find(({ id }) => id === `src/Vault.sol:${suffix}`)!
  beforeAll(async () => { result = await build(join(fixtures, "main")) }, 60_000)

  it("covers every function and interface in scope, and nothing outside it", () => {
    expect(CardsFileSchema.safeParse(result.artifact).success).toBe(true)
    expect(result.artifact.method).toBe("slither")
    expect(result.coverage).toEqual({ files: { expected: 3, covered: 3, missing: [] }, functions: { expected: 13, covered: 13 }, interfaces: { expected: 1, covered: 1 } })
    expect([...new Set(result.artifact.cards.map(({ file }) => file))]).toEqual(["src/IVault.sol", "src/Vault.sol", "src/Windows.sol"])
    expect(result.artifact.producer.flags).toMatchObject({ scopeSource: "inferred", "method:.": "slither", textFallback: false })
    expect(result.artifact.producer.tools).toMatchObject({ slither: "0.11.6", "solc:.": "0.8.19" })
  })

  it("names overloads, struct, contract and mapping parameters without spaces", () => {
    expect(card("Vault.deposit(uint256)")).toBeDefined()
    expect(card("Vault.deposit((uint128,address),address)")).toBeDefined()
    expect(card("Positions.weigh(mapping(address=>uint256),address)")).toBeDefined()
    expect(card("Owned.onlyOwner").kind).toBe("modifier")
  })

  it("copies whole lines from the file, also after multi-byte text and with CRLF", async () => {
    expect(await fs.readFile(join(fixtures, "main/src/Windows.sol"), "utf8")).toContain("\r\n")
    for (const { file, startLine, endLine, code } of result.artifact.cards) {
      const text = await fs.readFile(join(fixtures, "main", file), "utf8")
      expect(code).toBe(text.split("\n").slice(startLine - 1, endLine).join("\n"))
    }
    expect(card("Vault.close()").code).toBe("    function close() external {\n        positions[msg.sender].reset();\n    }")
  })

  it("sees writes made through storage pointers, and never on view functions", () => {
    expect(card("Vault._deposit(address,uint256)").writesState).toEqual(["Vault.positions", "Vault.total"])
    expect(card("Vault.close()").writesState).toEqual(["Vault.positions"])
    expect(card("Vault.weight(address)")).toMatchObject({ readsState: ["Vault.FEE", "Vault.weights"], writesState: [] })
  })

  it("links modifiers and calls that have cards, and only names the others", () => {
    expect(card("Vault.deposit((uint128,address),address)")).toMatchObject({
      modifiers: ["src/Vault.sol:Owned.onlyOwner"], modifierNames: ["onlyOwner", "guarded"],
      calls: ["src/Vault.sol:Vault._deposit(address,uint256)"], externalCalls: ["IVault.deposit"],
    })
    expect(card("Vault.constructor()").modifierNames).toEqual([])
    expect(card("Owned#header").inheritedBy).toEqual(["Vault"])
  })

  it("keeps late state variables and warns about them and about assembly", () => {
    expect(card("Vault#header").declaresState).toContain("Vault.total")
    expect(card("Vault#header").code).not.toContain("public total")
    expect(result.artifact.warnings.some((text) => text.startsWith("header:") && text.includes("Vault.total"))).toBe(true)
    expect(result.artifact.warnings.some((text) => text.startsWith("assembly: 1 "))).toBe(true)
  })

  it("gives the same file on a second run", async () => {
    const again = await build(join(fixtures, "main"))
    expect(again.artifact.cards).toEqual(result.artifact.cards)
    expect(again.artifact.producer).toEqual(result.artifact.producer)
  }, 60_000)

  it("falls back to text and marks the whole file, or fails when that is switched off", async () => {
    const { artifact } = await build(join(fixtures, "broken"))
    expect(artifact.method).toBe("text")
    expect(artifact.producer.flags).toMatchObject({ textFallback: true, "method:.": "text" })
    expect(artifact.cards.every((item) => item.kind === "header" || (item.readsState.length === 0 && item.writesState.length === 0))).toBe(true)
    expect(artifact.warnings.join("\n")).not.toContain(tmpdir())
    await expect(build(join(fixtures, "broken"), { textFallback: false })).rejects.toThrow("text fallback is off")
  }, 60_000)

  it("stops and lists the functions when two of them share a card id", async () => {
    const dir = await repo({ "src/Clash.sol": [
      "pragma solidity ^0.8.0;", "library Clash {", "  struct A { uint256 x; }", "  struct B { uint256 y; }",
      "  function get(A storage a) internal view returns (uint256) { return a.x; }",
      "  function get(B storage b) internal view returns (uint256) { return b.y; }", "}", ""].join("\n") })
    await expect(build(dir)).rejects.toThrow("src/Clash.sol:Clash.get((uint256)) at lines 5, 6")
  }, 60_000)

  it("handles a remapping that has the same name as the project folder", async () => {
    const dir = await repo({
      "app/foundry.toml": "[profile.default]\nsrc = 'contracts'\nsolc = '0.8.19'\nremappings = ['app=contracts']\n",
      "app/contracts/A.sol": 'pragma solidity ^0.8.0;\nimport "./B.sol";\ncontract A is B {}\n',
      "app/contracts/B.sol": "pragma solidity ^0.8.0;\ncontract B { function f() external {} }\n",
    })
    await fs.rm(join(dir, "foundry.toml"))
    expect((await build(dir)).artifact.method).toBe("slither")
  }, 60_000)

  it("reports missing scope files instead of full coverage", async () => {
    const dir = await repo({
      "src/A.sol": "pragma solidity ^0.8.0;\ncontract A { function f() external {} }\n",
      "scope.txt": "./src/A.sol (3 lines)\nsrc/Gone.sol\nsrc/everything\n",
    })
    const { artifact, coverage } = await build(dir)
    expect(coverage.files).toEqual({ expected: 3, covered: 1, missing: ["src/Gone.sol", "src/everything"] })
    expect(coverage.functions).toEqual({ expected: 1, covered: 1 })
    expect(artifact.producer.flags).toMatchObject({ scopeFilesExpected: 3, scopeFilesCovered: 1 })
    expect(artifact.warnings.join("\n")).toContain("src/Gone.sol")
  }, 60_000)

  it("records that a scope file from outside replaced the snapshot's own (CARD-11)", async () => {
    const dir = await repo({
      "src/A.sol": "pragma solidity ^0.8.0;\ncontract A {}\n", "src/B.sol": "pragma solidity ^0.8.0;\ncontract B {}\n", "scope.txt": "src/A.sol\n",
    })
    const scopeFile = join(temp, "override.txt")
    await fs.writeFile(scopeFile, "src/B.sol\nSECRET-ANSWER.sol\n")
    const { artifact, coverage } = await build(dir, { scopeFile })
    expect(artifact.cards.map(({ id }) => id)).toEqual(["src/B.sol:B#header"])
    expect(artifact.producer.flags).toMatchObject({ scopeSource: "override", scopeOverrideDigest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) })
    expect(coverage.files).toMatchObject({ expected: 2, covered: 1 })
    expect(JSON.stringify([artifact, coverage])).not.toContain("SECRET")
  }, 60_000)

  it("counts a missing file once in the finished artifact (CARD-18)", async () => {
    const dir = await repo({ "src/A.sol": "pragma solidity ^0.8.0;\ncontract A {}\n" })
    const scopeFile = join(temp, "repeated.txt")
    await fs.writeFile(scopeFile, "src/A.sol\nsrc/C.sol\nsrc/C.sol\n")
    const { artifact, coverage } = await build(dir, { scopeFile })
    expect(coverage.files).toEqual({ expected: 2, covered: 1, missing: ["file scope dòng 2"] })
    expect(artifact.producer.flags).toMatchObject({ scopeFilesExpected: 2, scopeFilesCovered: 1 })
  }, 60_000)

  it("carries every file name the scope accepts through to the artifact (CARD-19)", async () => {
    // Every printable ASCII mark a Linux file name can have, apart from the three that are refused.
    const names = [..."!\"#$%&'()*+,-.;<=>?@[]^_`{|}~", "Ä", "hợp-đồng"].map((mark, index) => ({ file: `src/a${mark}b${index}.sol`, index }))
    const source = ({ index }: { index: number }) => `pragma solidity ^0.8.0;\ncontract C${index} { uint256 x; function f() external { x = 1; } }\n`
    const { artifact, coverage } = await build(await repo(Object.fromEntries(names.map((name) => [name.file, source(name)]))))
    expect(artifact.method).toBe("slither")
    expect(coverage.files).toEqual({ expected: names.length, covered: names.length, missing: [] })
    expect(artifact.cards.map(({ id }) => id).sort()).toEqual(names.flatMap(({ file, index }) => [`${file}:C${index}#header`, `${file}:C${index}.f()`]).sort())
    expect(artifact.cards.filter(({ kind }) => kind === "function").every(({ writesState }) => writesState.length === 1)).toBe(true)
  }, 60_000)

  it("follows storage pointers through delete, member pointers and assignment", async () => {
    const { artifact } = await build(await repo({ "src/P.sol": `pragma solidity ^0.8.0;
contract P {
  struct S { uint256 n; uint256[] list; }
  S one; S two; mapping(uint256 => S) many;
  function clear(S storage s) internal { delete s.list; }
  function listOf(S storage s) internal view returns (uint256[] storage) { return s.list; }
  function pick() internal view returns (S storage s) { s = two; }
  function deleteByCallee() external { clear(one); }
  function deleteByPointer() external { S storage s = many[1]; delete s.n; }
  function deleteReturned() external { delete pick().n; }
  function memberPointer() external { uint256[] storage list = one.list; list[0] = 1; }
  function returnedMember() external { uint256[] storage list = listOf(many[2]); list.pop(); }
  function pointAndRead() external view returns (uint256) { S storage s; s = one; uint256[] storage list = s.list; return list.length; }
}
` }))
    const written = Object.fromEntries(artifact.cards.map(({ symbol, writesState }) => [symbol?.slice(2), writesState]))
    expect(written).toMatchObject({
      pick: [], pointAndRead: [], deleteByCallee: ["P.one"], deleteByPointer: ["P.many"], deleteReturned: ["P.two"], memberPointer: ["P.one"], returnedMember: ["P.many"],
    })
    expect(artifact.cards.find(({ symbol }) => symbol === "P.pointAndRead")!.readsState).toEqual(["P.one"])
  }, 60_000)

  it("keeps both callees when two files declare the same library function", async () => {
    const library = "pragma solidity ^0.8.0;\nlibrary T { function f() internal pure returns (uint256) { return 1; } }\n"
    const { artifact } = await build(await repo({
      "src/x/T.sol": library, "src/y/T.sol": library,
      "src/A.sol": 'pragma solidity ^0.8.0;\nimport {T as X} from "./x/T.sol";\nimport {T as Y} from "./y/T.sol";\ncontract A { function g() external pure returns (uint256) { return X.f() + Y.f(); } }\n',
    }))
    expect(artifact.cards.find(({ symbol }) => symbol === "A.g")!.calls).toEqual(["src/x/T.sol:T.f()", "src/y/T.sol:T.f()"])
  }, 60_000)

  it("keeps the rest of a function when Slither cannot resolve one name in it, and says so", async () => {
    const errors = (name: string) => `pragma solidity ^0.8.0;\nlibrary Errors { error ${name}(); }\n`
    const { artifact } = await build(await repo({
      "src/x/Errors.sol": errors("Old"), "src/y/Errors.sol": errors("Fresh"),
      "src/A.sol": `pragma solidity ^0.8.0;
import {Errors} from "./y/Errors.sol";
import {B} from "./B.sol";
contract A {
  uint256 total;
  function f(uint256 x) external { if (x == 0) revert Errors.Fresh(); total = x; g(); B(msg.sender).ping(); }
  function g() internal {}
}
`,
      "src/B.sol": 'pragma solidity ^0.8.0;\nimport {Errors} from "./x/Errors.sol";\ncontract B { function ping() external { revert Errors.Old(); } }\n',
    }))
    expect(artifact.method).toBe("slither")
    expect(artifact.cards.find(({ symbol }) => symbol === "A.f")).toMatchObject({ writesState: ["A.total"], calls: ["src/A.sol:A.g()", "src/B.sol:B.ping()"] })
    expect(artifact.warnings.filter((text) => text.startsWith("slither:"))).toEqual([expect.stringMatching(/^slither: 1 hàm .*: [AB]\.(?:f|ping)$/)])
  }, 60_000)

  it("sees state behind a local of the same name, and ether sent with transfer or send", async () => {
    const { artifact } = await build(await repo({ "src/A.sol": `pragma solidity ^0.8.0;
contract A {
  mapping(address => uint256) locked;
  function f() external view returns (uint256) { uint256 locked = locked[msg.sender]; return locked; }
  function pay(address payable to) external { to.transfer(1); if (!to.send(1)) revert(); (bool ok, ) = to.call{value: 1}(""); ok; }
}
` }))
    expect(artifact.cards.find(({ symbol }) => symbol === "A.f")).toMatchObject({ readsState: ["A.locked"], writesState: [] })
    expect(artifact.cards.find(({ symbol }) => symbol === "A.pay")!.externalCalls).toEqual(["address.call", "address.send", "address.transfer"])
    expect(artifact.warnings.some((text) => text.startsWith("slither:"))).toBe(false)
  }, 60_000)

  it("reads the pragma wherever it stands, but not from a comment", async () => {
    const { artifact } = await build(await repo({
      "src/A.sol": "/* MIT */ pragma solidity 0.8.20;\ncontract A {}\n", "src/B.sol": "/*\npragma solidity ^0.4.0;\n*/\npragma solidity ^0.8.0;\ncontract B {}\n",
    }))
    expect(artifact.method).toBe("slither")
    expect(artifact.producer.tools).toMatchObject({ "solc:.": "0.8.20+0.8.19" })
  }, 60_000)

  it("keeps the project at the root apart from a project folder called root", async () => {
    const dir = await repo({
      "src/A.sol": "pragma solidity ^0.8.0;\ncontract A {}\n",
      "root/foundry.toml": "[profile.default]\nsrc = 'src'\n",
      "root/src/B.sol": 'pragma solidity ^0.8.0;\nimport "nowhere/X.sol";\ncontract B {}\n',
    })
    const { artifact, projects } = await build(dir)
    expect(projects.map(({ id, method }) => [id, method]).sort()).toEqual([[".", "slither"], ["root", "text"]])
    expect(artifact.producer.flags).toMatchObject({ "method:.": "slither", "method:root": "text" })
    expect(artifact.producer.tools).toMatchObject({ "solc:.": "0.8.19" })
    expect(artifact.producer.tools).not.toHaveProperty("solc:root")
    expect(artifact.method).toBe("text")
  }, 60_000)

  it("builds files outside every project together, and links cards across projects", async () => {
    const dir = await repo({
      "app/foundry.toml": "[profile.default]\nsrc = 'src'\n",
      "app/src/App.sol": 'pragma solidity ^0.8.0;\nimport "../../shared/Base.sol";\ncontract App is Base { function run() external only { bump(); } }\n',
      "shared/Base.sol": "pragma solidity ^0.8.0;\ncontract Base { uint256 n; modifier only() { _; } function bump() internal { n = 1; } }\n",
      "shared/Child.sol": 'pragma solidity ^0.8.0;\nimport "./Base.sol";\ncontract Child is Base { function go() external { bump(); } }\n',
      "scope.txt": "app/src/App.sol\nshared/Base.sol\nshared/Child.sol\n",
    })
    await fs.rm(join(dir, "foundry.toml"))
    const { artifact, projects } = await build(dir)
    const find = (id: string) => artifact.cards.find((item) => item.id === id)
    expect(projects.map(({ id }) => id)).toEqual(["app", "."])
    expect(find("shared/Child.sol:Child.go()")).toMatchObject({ calls: ["shared/Base.sol:Base.bump()"], externalCalls: [] })
    expect(find("app/src/App.sol:App.run()")).toMatchObject({ calls: ["shared/Base.sol:Base.bump()"], modifiers: ["shared/Base.sol:Base.only"] })
    expect(find("shared/Base.sol:Base#header")).toMatchObject({ inheritedBy: ["App", "Child"] })
  }, 60_000)

  it("records the library versions the compiler read, not the ones the config hopes for", async () => {
    const lockDir = await fs.mkdtemp(join(temp, "lock-"))
    await writeLock(lockDir, "1.0.0")
    const lock = readCardLock(lockDir)
    // A toolchain of its own that borrows Slither and solc, so the real one is not touched.
    const tools = await fs.mkdtemp(join(temp, "tools-"))
    for (const name of await fs.readdir(toolchainDir)) if (name !== "card-deps") await fs.symlink(join(toolchainDir, name), join(tools, name))
    await installCardDeps(tools, lock, (dir) => fakeInstall(dir, "1.0.0"))
    const dir = await repo({ "src/A.sol": 'pragma solidity ^0.8.0;\nimport "@fake/lib/Dep.sol";\ncontract A is Dep {}\n' })
    const config = { projects: { ".": { lock: lockDir } } }
    const { artifact } = await build(dir, { toolchainDir: tools, config })
    expect(artifact.producer.flags).toMatchObject({
      dependencyDeclared: '{".":{"@fake/lib":"1.0.0"}}', dependencyUsed: '{".":{"@fake/lib":"1.0.0","helper":"3.0.0"}}', dependencyLockDigest: `{".":"${lock.digest}"}`,
    })
    expect(artifact.warnings.join("\n")).toContain("thư viện gián tiếp được biên dịch, phiên bản có thể khác môi trường gốc của contest: helper@3.0.0")
    await writeLock(lockDir, "2.0.0")
    await expect(build(dir, { toolchainDir: tools, config })).rejects.toThrow("not installed")
  }, 60_000)
})
