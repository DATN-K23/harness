import { describe, expect, test } from "bun:test"
import { draftClaim, isVerbatimExcerpt, leadParagraph, missingFields, withExtracted } from "../../src/ingestion/report-normalizer"

// Code4rena layout: a linked title, a credit line, the cause in the opening paragraph, then other sections.
const code4rena = `## [[M-03] The buyer can be front-run by the seller](https://github.com/code-423n4/example/issues/1)
*Submitted by [some\\_auditor](https://github.com/code-423n4/example/issues/1), also found by [other](https://example.com)*

<https://github.com/code-423n4/example/blob/main/src/Lottery.sol#L170>

If the ticket owner lists a winning ticket and claims it before the trade settles, the buyer receives a ticket whose reward is gone.

### Proof of Concept

1. Alice lists the ticket.
2. Alice claims first.
`

describe("lead paragraph of a Code4rena report", () => {
  test("is the opening prose under the title, skipping the credit and link lines", () => {
    expect(leadParagraph(code4rena)).toBe(
      "If the ticket owner lists a winning ticket and claims it before the trade settles, the buyer receives a ticket whose reward is gone.",
    )
  })

  test("fills the root cause only when no layout field gave one, and names the format", () => {
    const draft = draftClaim(code4rena)
    expect(draft.format).toBe("code4rena")
    expect(draft.rootCause).toStartWith("If the ticket owner lists")
    expect(draft.attackScenario).toStartWith("1. Alice lists the ticket.")
    const sherlock = "## Summary\nThe vault double pays.\n\n## Root Cause\nwithdraw sends before it updates the balance.\n"
    expect(draftClaim(sherlock).rootCause).toBe("withdraw sends before it updates the balance.")
  })

  test("is absent for a report without a title or with only a short line under it", () => {
    expect(leadParagraph("No headings at all, just a sentence about a bug.")).toBeUndefined()
    expect(leadParagraph("# Title\n\nToo short.\n")).toBeUndefined()
  })
})

describe("verbatim excerpts", () => {
  test("ignore markdown escapes and emphasis but still require the words to be in the report", () => {
    expect(isVerbatimExcerpt("Submitted by some_auditor", code4rena.replace(/\[|\]\([^)]*\)/g, ""))).toBe(true)
    expect(isVerbatimExcerpt("claims it before the trade settles", "the owner *claims* it before the `trade` settles")).toBe(true)
    expect(isVerbatimExcerpt("the buyer is refunded in full", code4rena)).toBe(false)
  })

  test("an extracted field matching only after removing escapes is kept as the model wrote it", () => {
    const report = "## Bug\nNothing here.\n\n## Impact\nThe `claim\\_rewards` call pays twice.\n"
    const merged = withExtracted({ format: "markdown", callerAssumptions: [], targets: [] }, { rootCause: "The claim_rewards call pays twice." }, report)
    expect(merged.rootCause).toBe("The claim_rewards call pays twice.")
  })
})

describe("bare function targets", () => {
  const files: Record<string, string> = {
    "src/Lottery.sol": "contract Lottery {\n  function claimWinningTickets(uint256[] calldata ids) external returns (uint256) {}\n  function currentDraw() external view returns (uint128) {}\n  function withdraw() external {}\n}\n",
    "src/Vault.sol": "contract Vault {\n  function withdraw() external {}\n}\n",
    "src/interfaces/ILottery.sol": "interface ILottery {\n  function claimWinningTickets(uint256[] calldata ids) external returns (uint256);\n  function onlyInInterface() external;\n}\n",
    "lib/oz/Token.sol": "contract Token {\n  function mintFromLib() external {}\n}\n",
    "test/Lottery.t.sol": "contract LotteryTest {\n  function helperOnlyInTests() external {}\n}\n",
  }
  const paths = Object.keys(files).sort()
  const read = async (path: string) => files[path]

  test("lists names from the title first, then the body, skipping code fences and Solidity words", async () => {
    const { bareFunctionNames } = await import("../../src/ingestion/report-normalizer")
    const report = "## Buyer loses rewards in `claimWinningTickets()`\nThe owner calls `withdraw` and `require(x)`.\n```solidity\nfunction testPoc() { lottery.fromCode(); }\n```\nThen currentDraw( is read.\n"
    expect(bareFunctionNames(report)).toEqual(["claimWinningTickets", "withdraw", "currentDraw"])
  })

  test("resolves the first name exactly one contract declares as a state-changing entry point", async () => {
    const { resolveBareName } = await import("../../src/ingestion/target-resolver")
    expect(await resolveBareName(["claimWinningTickets"], paths, read)).toEqual({
      contract: "Lottery", functionName: "claimWinningTickets", explicit: false, source: "bare_name",
    })
    // A shared name is skipped and the next name decides.
    expect(await resolveBareName(["withdraw", "claimWinningTickets"], paths, read)).toMatchObject({ contract: "Lottery", functionName: "claimWinningTickets" })
  })

  test.each([
    ["shared by two contracts", "withdraw"],
    ["only a view function", "currentDraw"],
    ["only declared in an interface", "onlyInInterface"],
    ["only in a dependency", "mintFromLib"],
    ["only in tests", "helperOnlyInTests"],
    ["not in the code", "nowhere"],
  ])("does not guess a name %s", async (_case, name) => {
    const { resolveBareName } = await import("../../src/ingestion/target-resolver")
    expect(await resolveBareName([name], paths, read)).toBeUndefined()
  })
})

describe("Vietnamese report in the harness template", () => {
  test("keeps Target, Root cause and Attack scenario readable by the Judge", () => {
    const report = [
      "Target: LotteryMath.calculateNewProfit",
      "Root cause: Thiếu phép chia cho PERCENTAGE_BASE khi tính lợi nhuận.",
      "Attack scenario: Người dùng gọi executeDraw và nhận lợi nhuận sai.",
      "Impact: Quỹ protocol bị thất thoát.",
    ].join("\n")
    const draft = draftClaim(report)
    expect(draft.targets).toEqual([{ contract: "LotteryMath", functionName: "calculateNewProfit", explicit: true }])
    expect(draft.rootCause).toBe("Thiếu phép chia cho PERCENTAGE_BASE khi tính lợi nhuận.")
    expect(draft.attackScenario).toBe("Người dùng gọi executeDraw và nhận lợi nhuận sai.")
    expect(draft.impact).toBe("Quỹ protocol bị thất thoát.")
    expect(missingFields(draft, true)).toEqual([])
  })
})
