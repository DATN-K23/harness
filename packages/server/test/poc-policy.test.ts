import { describe, expect, test } from "bun:test"
import { ConservativePocPolicy } from "../src/poc-policy"

describe("ConservativePocPolicy", () => {
  const policy = new ConservativePocPolicy({ compilerAvailable: false })

  test.each([
    ["import escape", 'import "../../outside.sol";'],
    ["ffi", "vm.ffi(\"touch /tmp/pwned\");"],
    ["network", "vm.rpc(\"http://example.invalid\");"],
    ["implementation replacement", "vm.etch(address(target), bytecode);"],
    ["mock target", "vm.mockCall(address(target), data, result);"],
    ["resource abuse", "while (true) {}"],
  ])("declines %s without reporting a confirmed override", async (_name, source) => {
    expect(await policy.sanitize({ runId: "r", snapshotId: "s", pocCode: source })).toMatchObject({ kind: "unsupported" })
  })

  test("does not grant eligibility when the offline compiler is unavailable", async () => {
    const result = await policy.sanitize({ runId: "r", snapshotId: "s", pocCode: "contract Test { function testX() public { assertTrue(true); } }" })
    expect(result).toMatchObject({ kind: "unavailable", findings: [{ ruleId: "compiler_unavailable" }] })
  })

  test("does not return ok from a text-only policy, even when compiler capability is reported", async () => {
    const textOnly = new ConservativePocPolicy({ compilerAvailable: true })
    expect(await textOnly.sanitize({ runId: "r", snapshotId: "s", pocCode: "contract Test { function testX() public { assertTrue(true); } }" })).toMatchObject({
      kind: "unavailable",
      findings: [{ ruleId: "policy_unverified" }],
    })
  })

  test("does not silently pass malformed or unbound test content", async () => {
    expect(await policy.sanitize({ runId: "r", snapshotId: "s", pocCode: "not solidity" })).toMatchObject({ kind: "unsupported" })
    expect(await policy.sanitize({ runId: "r", snapshotId: "s", pocCode: "contract T { function testExploit() public {} }" })).toMatchObject({ kind: "unsupported" })
  })
})
