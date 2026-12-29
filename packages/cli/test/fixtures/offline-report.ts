import { summarize, type Inputs } from "../../src/offline-report/summary"

const header = (stage: string, flags = {}) => ({
  schemaVersion: 1, runId: "demo-01", snapshotId: "snaps_01", repo: "demo", producer: { stage, flags },
})
const file = "src/Example.sol"
const id = file + ":Example.read()"
const span = { startLine: 1, endLine: 1 }

export function example(unansweredGoals = 0) {
  return {
    cards: JSON.stringify({
      ...header("card"), method: "slither",
      cards: [{ id, kind: "function", symbol: "Example.read", contract: "Example", file, ...span,
        code: "PRIVATE_FIXTURE", tokenEstimate: 10 }],
    }),
    graphs: JSON.stringify({
      ...header("graph"), graphs: [{ name: "SystemArchitecture", focus: "Example",
        nodes: [{ id: "n", type: "function", title: "Read", cardIds: [id] }] }],
    }),
    goals: JSON.stringify({
      ...header("goal", { totalTokens: 42, targetsSkipped: 0, truncated: false }),
      goals: ["G-01", "G-02"].map(goal => ({
        id: goal, entryCardId: id, question: "Demo?", focusCardIds: [id], targetSteps: [1],
        steps: [{ n: 1, ...span, action: "Read", kind: "Other" }],
      })),
    }),
    bundles: JSON.stringify({
      ...header("gather"), bundles: ["G-01", "G-02"].map(goalId => ({
        goalId, cards: [{ id, why: [{ source: "focus" }] }], tokenEstimate: 10, tokenBudget: 100,
      })),
    }),
    findings: JSON.stringify({ ...header("hypo", { unansweredGoals }), findings: [] }),
  }
}

export function labeled() {
  const input = example()
  const findings = ["valid", "invalid", "unverified", null].map((verdict, i) => ({
    findingId: "F-0" + (i + 1), goalIds: ["G-01"], title: "Demo", severity: "MEDIUM", confidence: "LOW",
    targetSymbols: ["Example.read"], rootCause: "Example", impact: "Demo",
    citesEvidence: [{ filePath: file, ...span, explanation: "Example" }],
    reportMarkdown: "Target: Example.read\nRoot cause: Demo\nImpact: PRIVATE_REPORT",
    judge: verdict ? { runId: "j" + i, verdict } : undefined,
  }))
  input.findings = JSON.stringify({ ...header("hypo", { unansweredGoals: 0 }), findings })
  return input
}

export function withMetrics(input: Inputs, stages: unknown) {
  const { artifactsDigest, repo, runId, snapshotId } = summarize(input)
  const metrics = { schemaVersion: 1, repo, runId, snapshotId, artifactsDigest, stages }
  return { ...input, "report-metrics": JSON.stringify(metrics) }
}
