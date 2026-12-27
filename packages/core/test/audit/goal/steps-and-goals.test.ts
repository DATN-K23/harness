import { describe, expect, test } from "bun:test"
import { buildCardIndex } from "../../../src/audit/goal/card-index"
import { resolveGoalConfig } from "../../../src/audit/goal/goal-config"
import { selectEntries } from "../../../src/audit/goal/entry-selection"
import { allowedFocusCards, buildTargets } from "../../../src/audit/goal/targets"
import { checkSteps, stepItems } from "../../../src/audit/goal/step-decomposition"
import { checkGoals, type GoalDraft } from "../../../src/audit/goal/goal-synthesis"
import { allocateGoals, dedupeGoals, jaccard } from "../../../src/audit/goal/goal-postprocess"
import { evaluativeTerms } from "../../../src/audit/goal/neutral-lint"
import { VaultIds, vaultCardsFile, vaultGraphsFile } from "./fixtures/vault"

const setup = (overrides = {}) => {
  const config = resolveGoalConfig(overrides)
  const index = buildCardIndex(vaultCardsFile())
  const sel = selectEntries(index, config)
  const targets = buildTargets(index, sel.selected, [], config)
  const deposit = targets.find((t) => t.entryCardId === VaultIds.deposit)!
  return { config, index, targets, deposit, entry: index.byId.get(VaultIds.deposit)! }
}

describe("B1 tách bước", () => {
  test("input có số dòng thật, không có nhãn", () => {
    const { index, deposit, config, entry } = setup()
    const text = stepItems(index, deposit, config, "SYS")[1]!.content
    expect(text).toContain(`${entry.startLine}| `)
    expect(text).toContain("STATE DECLARATIONS")
  })

  test("reply đúng: bỏ biến lạ (warning), giữ bước", () => {
    const { index, deposit, config, entry } = setup()
    const check = checkSteps(
      { steps: [{ n: 1, startLine: entry.startLine, endLine: entry.endLine, action: "Mints shares", kind: "StateWrite", stateWrites: ["Vault.shares", "Vault.ghost"] }] },
      index,
      deposit,
      config,
    )
    expect(check.problems).toEqual([])
    expect(check.value![0]!.stateWrites).toEqual(["Vault.shares"])
    expect(check.warnings.join()).toContain("Vault.ghost")
  })

  test("reply sai: ngoài dòng hàm, kind lạ, sai thứ tự, từ đánh giá", () => {
    const { index, deposit, config, entry } = setup()
    const check = checkSteps(
      {
        steps: [
          { n: 1, startLine: entry.endLine, endLine: entry.endLine, action: "Transfers tokens", kind: "Magic" },
          { n: 2, startLine: entry.startLine, endLine: entry.endLine + 50, action: "This is an unsafe exploit", kind: "Validation" },
        ],
      },
      index,
      deposit,
      config,
    )
    const all = check.problems.join("\n")
    expect(check.value).toBeUndefined()
    expect(all).toContain('"kind"')
    expect(all).toContain("outside the entry function")
    expect(all).toContain("line order")
    expect(all).toContain("judgement words")
    const lintOff = checkSteps({ steps: [{ n: 1, startLine: entry.startLine, endLine: entry.endLine, action: "unsafe", kind: "Validation" }] }, index, deposit, resolveGoalConfig({ neutralLint: false }))
    expect(lintOff.problems).toEqual([])
  })

  test("lint từ đánh giá có cả tiếng Việt, không bắt nhầm từ mô tả", () => {
    expect(evaluativeTerms("Hàm này có lỗ hổng")).not.toEqual([])
    expect(evaluativeTerms("Transfers tokens to the caller and updates balances")).toEqual([])
  })
})

describe("B1 sinh goal", () => {
  const steps = (start: number, end: number) => [
    { n: 1, startLine: start, endLine: end, action: "a", kind: "StateWrite" as const, stateReads: [], stateWrites: [], calls: [], guards: [] },
  ]

  test("bỏ mã card bịa, bước lạ, bản đồ lạ; hàm đầu luôn đứng đầu focus", () => {
    const { index, deposit, config, entry } = setup()
    const allowed = allowedFocusCards(index, deposit, config)
    const check = checkGoals(
      { goals: [{ question: "Q?", targetSteps: [1, 9], focusCardIds: [VaultIds.mint, "x.sol:Fake.f()"], graphNames: ["AssetFlow", "Nope"], priority: 8 }] },
      index,
      deposit,
      steps(entry.startLine, entry.endLine),
      allowed,
      vaultGraphsFile(),
      config,
    )
    const g = check.value![0]!
    expect(g.focusCardIds).toEqual([VaultIds.deposit, VaultIds.mint])
    expect(g.targetSteps).toEqual([1])
    expect(g.graphNames).toEqual(["AssetFlow"])
    expect(check.warnings.length).toBe(3)
  })

  test("câu hỏi rỗng hoặc không goal nào dùng được thì hỏi lại; vượt maxGoalsPerEntry thì cắt theo priority", () => {
    const { index, deposit, config, entry } = setup()
    const s = steps(entry.startLine, entry.endLine)
    expect(checkGoals({ goals: [{ question: "", targetSteps: [1] }] }, index, deposit, s, [], undefined, config).problems.length).toBe(1)
    expect(checkGoals({ goals: [] }, index, deposit, s, [], undefined, config).problems.length).toBe(1)
    const many = checkGoals(
      { goals: [1, 2, 3, 4].map((p) => ({ question: `q${p}`, targetSteps: [1], priority: p })) },
      index,
      deposit,
      s,
      [],
      undefined,
      resolveGoalConfig({ maxGoalsPerEntry: 2 }),
    )
    expect(many.value!.map((g) => g.priority)).toEqual([4, 3])
  })
})

describe("B1 hậu xử lý", () => {
  const draft = (targetId: string, entryCardId: string, question: string, focus: string[], priority = 5): GoalDraft => ({
    targetId,
    entryCardId,
    question,
    targetSteps: [1],
    focusCardIds: [entryCardId, ...focus],
    graphNames: [],
    scope: "cross_step",
    priority,
    rationale: "",
  })

  test("jaccard", () => {
    expect(jaccard(new Set([1, 2]), new Set([2, 3]))).toBeCloseTo(1 / 3)
  })

  test("bỏ trùng trong và giữa mục tiêu, mục tiêu hạng cao thắng", () => {
    const { targets } = setup()
    const [a, b] = targets
    const q = "does the stored share total stay consistent with deposited assets"
    const out = dedupeGoals(
      [
        draft(b!.id, b!.entryCardId, q, [VaultIds.mint]),
        draft(a!.id, a!.entryCardId, q, [VaultIds.mint]),
        draft(a!.id, a!.entryCardId, q + " overall", [VaultIds.mint], 4),
        draft(a!.id, a!.entryCardId, "who can change the fee and when", [VaultIds.mint], 3),
      ],
      targets,
    )
    expect(out.kept.map((g) => g.targetId)).toEqual([a!.id, a!.id])
    expect(out.dropped.map((d) => d.reason).sort()).toEqual(["duplicate_across_targets", "duplicate_in_target"])
  })

  test("chia trần: vòng 1 mỗi mục tiêu 1 goal, contract chưa có goal được trước, luồng tối đa flowGoalShare", () => {
    const { targets } = setup()
    const entries = targets.filter((t) => t.kind === "entry")
    const rewards = entries.find((t) => t.contract === "Rewards")!
    const flow = { ...entries[0]!, id: "FLOW-01", kind: "flow" as const, rank: 99 }
    const drafts = [
      ...entries.flatMap((t) => [1, 2, 3].map((i) => draft(t.id, t.entryCardId, `${t.id} q${i}`, [], 10 - i))),
      ...[1, 2, 3].map((i) => draft(flow.id, flow.entryCardId, `flow q${i}`, [], 10 - i)),
    ]
    const config = resolveGoalConfig({ maxGoalsTotal: 5, flowGoalShare: 0.2 })
    const { chosen, dropped } = allocateGoals(drafts, [...targets, flow], config)
    expect(chosen.length).toBe(5)
    expect(chosen.filter((g) => g.targetId === "FLOW-01").length).toBe(1)
    expect(chosen.slice(0, 2).some((g) => g.targetId === rewards.id)).toBe(true)
    expect(dropped.every((d) => d.reason === "over_cap")).toBe(true)
  })
})
