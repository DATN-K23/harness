import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  checkReportPoc, createContestPocVerification, parseContestHarness, placeReportPoc, resolveContestToolchain,
  type ContestHarnessEntry,
} from "@harness/core/verification"
import { InMemorySnapshot } from "@harness/core/testing"

const digest = `sha256:${"a".repeat(64)}`
const harness = (contests: Record<string, unknown>) => JSON.stringify({ version: 1, contests })

describe("contest harness file", () => {
  test("parses ready and unsupported lines", () => {
    const entries = parseContestHarness(harness({
      wenwin: { treeDigest: digest, status: "ready", solc: "0.8.19", base: { file: "test/Lottery.t.sol", contract: "LotteryTest" } },
      renzo: { treeDigest: digest, status: "unsupported", reason: "no Foundry tests" },
    }))
    expect(entries.map((entry) => [entry.contest, entry.status])).toEqual([["wenwin", "ready"], ["renzo", "unsupported"]])
  })

  test("rejects a ready line without a base test or with an escaping path", () => {
    expect(() => parseContestHarness(harness({ x: { treeDigest: digest, status: "ready", solc: "0.8.19" } }))).toThrow()
    expect(() => parseContestHarness(harness({
      x: { treeDigest: digest, status: "ready", solc: "0.8.19", base: { file: "../finding/x.sol", contract: "T" } },
    }))).toThrow()
  })
})

describe("report PoC anti-cheat", () => {
  const body = (line: string) => `function testX() public {\n  ${line}\n}`
  test.each([
    "vm.prank(user);", "vm.startPrank(user); vm.stopPrank();", "deal(address(token), user, 1 ether);", "vm.warp(1);",
    "vm.roll(2);", "vm.expectRevert();", "vm.label(user, \"user\");", "address a = makeAddr(\"a\");", "assembly { let x := 1 }",
  ])("allows setup cheatcode: %s", (line) => {
    expect(checkReportPoc(body(line)).kind).toBe("ok")
  })

  test.each([
    ["vm.ffi(cmd);", "escape_cheatcode"],
    ["vm.readFile(\"../finding/valid/cases.json\");", "escape_cheatcode"],
    ["address(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D).call(\"\");", "cheatcode_address"],
    ["address(vm).call(abi.encodeWithSignature(\"readFile(string)\", p));", "escape_cheatcode"],
  ])("rejects escape %s", (line, ruleId) => {
    const checked = checkReportPoc(body(line))
    expect(checked.kind).toBe("cheat_detected")
    expect(checked.kind !== "ok" && checked.findings[0].ruleId).toBe(ruleId)
  })

  test("rejects an absolute import as a cheat", () => {
    expect(checkReportPoc(`import "/etc/passwd";\ncontract T { ${body("")} }`).kind).toBe("cheat_detected")
  })

  test.each([
    ["vm.etch(address(target), code);", "override_cheatcode"],
    ["vm.store(address(target), slot, value);", "override_cheatcode"],
    ["vm.mockCall(oracle, data, ret);", "override_cheatcode"],
    ["assembly { sstore(0, 1) }", "raw_assembly"],
    ["vm.envString(\"RPC_URL\");", "network_cheatcode"],
    ["vm.createSelectFork(\"mainnet\", 19_595_905);", "network_cheatcode"],
    ["vm.startBroadcast();", "network_cheatcode"],
    ["string memory u = \"https://rpc.example\";", "network_literal"],
  ])("marks a doubtful override or a fork it cannot run unsupported, not a cheat: %s", (line, ruleId) => {
    const checked = checkReportPoc(body(line))
    expect(checked.kind).toBe("unsupported")
    expect(checked.kind !== "ok" && checked.findings[0].ruleId).toBe(ruleId)
  })

  test("ignores cheatcode names in comments", () => {
    expect(checkReportPoc(body("// vm.ffi(cmd) would be bad")).kind).toBe("ok")
  })
})

describe("PoC placement", () => {
  const base = { file: "test/Base.t.sol", contract: "BaseTest", content: "contract Other {}\ncontract BaseTest {\n  uint x;\n}\n" }

  test("puts a bare test function at the end of the base contract, bytes unchanged", () => {
    const poc = "function testX() public {\n  x = 1;\n}"
    const placed = placeReportPoc(poc, base)!
    expect(placed).toMatchObject({ path: "test/Base.t.sol", contract: "BaseTest", test: "testX" })
    expect(placed.content).toContain(poc)
    expect(placed.content.indexOf(poc)).toBeGreaterThan(placed.content.indexOf("uint x;"))
  })

  test("writes a whole contract PoC to its own file", () => {
    const poc = "contract Exploit {\n  function testY() public {}\n}"
    expect(placeReportPoc(poc, base)).toEqual({ path: "test/HarnessPoc.t.sol", contract: "Exploit", test: "testY", content: poc })
  })

  test("refuses zero or several test functions", () => {
    expect(placeReportPoc("function helper() internal {}", base)).toBeUndefined()
    expect(placeReportPoc("function testA() public {}\nfunction testB() public {}", base)).toBeUndefined()
  })
})

const baseTest = `pragma solidity 0.8.19;
interface Vm { function prank(address) external; }
contract Target { uint256 public value; function set(uint256 next) external { value = next; } }
contract BaseTest {
  Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
  Target target = new Target();
}
`
const entry: ContestHarnessEntry = {
  contest: "synthetic", treeDigest: digest, status: "ready", foundryRoot: "", solc: "0.8.19",
  base: { file: "test/Base.t.sol", contract: "BaseTest" },
}
const toolchain = resolveContestToolchain("0.8.19")
const native = toolchain !== undefined && existsSync(toolchain.forge.path) && existsSync(toolchain.solc.path)
const compose = (files: Record<string, string>, forbiddenRoots: string[] = []) => {
  const snapshot = new InMemorySnapshot({ snapshotId: "snap-poc", files: { "test/Base.t.sol": baseTest, "src/Keep.sol": "pragma solidity 0.8.19;\n", ...files } })
  return createContestPocVerification({ snapshot, snapshotId: "snap-poc", entry, toolchain: toolchain ?? resolveFake(), forbiddenRoots })
}
const resolveFake = () => ({
  platform: process.platform, architecture: process.arch,
  forge: { version: "1.5.1", path: "/missing/forge", digest },
  solc: { version: "0.8.19", path: "/missing/solc", digest },
})
const run = async (poc: string, files: Record<string, string> = {}, forbiddenRoots: string[] = []) => {
  const { sanitizer, verification } = compose(files, forbiddenRoots)
  const sanitized = await sanitizer.sanitize({ runId: "r", snapshotId: "snap-poc", pocCode: poc })
  if (sanitized.kind !== "ok") throw new Error(`not admitted: ${sanitized.kind}`)
  return verification.runSingleShot({ runId: "r", snapshotId: "snap-poc", testFile: sanitized.stitchedTestFile })
}
const passing = "function testSet() public {\n  vm.prank(address(1));\n  target.set(7);\n  require(target.value() == 7, \"value\");\n}"

describe("contest PoC verifier", () => {
  test("refuses a snapshot that holds label files before staging", async () => {
    expect((await run(passing, { "finding/valid/cases.json": "{}" })).outcome).toBe("unavailable")
  })

  test("refuses staging inside a protected folder", async () => {
    expect((await run(passing, {}, [await realpath(tmpdir())])).outcome).toBe("unavailable")
  })

  test("admits a whole-contract PoC even when the base file is absent", async () => {
    const snapshot = new InMemorySnapshot({ snapshotId: "snap-poc", files: { "src/Keep.sol": "pragma solidity 0.8.19;\n" } })
    const { sanitizer } = createContestPocVerification({ snapshot, snapshotId: "snap-poc", entry, toolchain: toolchain ?? resolveFake(), forbiddenRoots: [] })
    const sanitized = await sanitizer.sanitize({ runId: "r", snapshotId: "snap-poc", pocCode: "contract Exploit {\n  function testY() public {}\n}" })
    expect(sanitized).toMatchObject({ kind: "ok", stitchedTestFile: "contract Exploit {\n  function testY() public {}\n}" })
  })

  test("denies a test file the sanitizer did not place", async () => {
    const { verification } = compose({})
    expect((await verification.runSingleShot({ runId: "r", snapshotId: "snap-poc", testFile: "contract X {}" })).outcome).toBe("denied")
  })

  test.skipIf(!native)("runs a bare PoC function inside the base contract", async () => {
    const result = await run(passing)
    expect(result.outcome).toBe("passed")
    expect(result.evidence).toMatchObject({ source: "contest_foundry", suite: "BaseTest", test: "testSet", outcome: "passed" })
  }, 120_000)

  test.skipIf(!native)("a PoC that does not build reports the compiler error without the staging path", async () => {
    const result = await run("import \"./Missing.sol\";\ncontract Broken { function testBroken() public { missing(); } }")
    expect(result.outcome).toBe("setup_failed")
    expect(result.trace).toContain("Forge reason: Error")
    expect(result.trace).not.toContain("harness-poc-")
  }, 120_000)

  test.skipIf(!native)("a raw cheatcode call the rules miss still cannot read files or environment", async () => {
    const dir = await mkdtemp(join(tmpdir(), "harness-canary-"))
    const canary = join(dir, "cases.json")
    await writeFile(canary, "LABEL-CANARY-4242")
    process.env.HARNESS_TEST_POC_CANARY = "ENV-CANARY-4242"
    try {
      const read = await run(`function testLeak() public {
  (bool ok, bytes memory out) = address(vm).call(abi.encodeWithSignature(string.concat("read", "File(string)"), "${canary}"));
  require(ok && out.length > 0, "read blocked");
}`)
      const env = await run(`function testEnv() public {
  (bool ok, ) = address(vm).call(abi.encodeWithSignature(string.concat("env", "String(string)"), "HARNESS_TEST_POC_CANARY"));
  require(ok, "env blocked");
}`)
      for (const result of [read, env]) {
        expect(result.outcome).toBe("assertion_failed")
        expect(JSON.stringify(result)).not.toContain("CANARY-4242")
      }
      expect(read.trace).toContain("Forge reason: testLeak(): read blocked")
      expect(read.trace).toContain("does not show the claim false")
    } finally {
      delete process.env.HARNESS_TEST_POC_CANARY
      await rm(dir, { recursive: true, force: true })
    }
  }, 120_000)
})
