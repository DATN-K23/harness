import { describe, expect, test } from "bun:test"
import type { JudgeVerdict } from "@harness/protocol"
import {
  decideConsensus,
  directionPrompt,
  parseBackwardResult,
  parseForwardResult,
  readVerificationState,
  resultNote,
  verificationPromptDigest,
  type BackwardResult,
  type ForwardResult,
  type VerificationChecks,
} from "../../src/judge/bidirectional-verifier"
import { submitVerificationTool } from "../../src/judge/structured-output"
import { checkedVerdictDecision, staticVerdictDecision } from "../../src/judge/verdict-policy"
import { loadPrompt } from "../../src/prompts/index"

const off: VerificationChecks = { trustCheck: "off", impactCheck: "off" }
const trust: VerificationChecks = { trustCheck: "on", impactCheck: "off" }
const impact: VerificationChecks = { trustCheck: "off", impactCheck: "on" }
const both: VerificationChecks = { trustCheck: "on", impactCheck: "on" }

const valid = (snippet = "function registerVault(address v) external onlyOwner {"): JudgeVerdict => ({
  runId: "run-1",
  findingId: "f-1",
  validity: "valid",
  verificationStatus: "PASS",
  reasonCode: "EXPLOIT_CONFIRMED",
  severity: "HIGH",
  confidence: "MEDIUM",
  summary: "A summary of at least twenty characters.",
  reasoning: "A reasoning text that is long enough to satisfy the verdict schema minimum.",
  citesEvidence: [{ filePath: "src/Vault.sol", startLine: 1, endLine: 1, explanation: "cited", snippet }],
})

const fwd = (trustedMisuse?: ForwardResult["trustedMisuse"]): ForwardResult => ({ reachability: "reachable", ...(trustedMisuse ? { trustedMisuse } : {}) })
const bwd = (extra: Partial<BackwardResult> = {}): BackwardResult => ({ reconstruction: "reconstructed", ...extra })

describe("trust and impact checks off: exactly as before", () => {
  test("prompts, prompt digest and the submission tool are the v2 ones", () => {
    expect(directionPrompt("forward", off)).toBe(directionPrompt("forward"))
    expect(directionPrompt("backward", off)).toContain(loadPrompt("backward-verification.v2").text)
    expect(verificationPromptDigest(off)).toBe(verificationPromptDigest())
    expect(submitVerificationTool("backward", off)).toEqual(submitVerificationTool("backward"))
  })

  test("parsing ignores the v3 fields and the verdict decision is the TV4 one", () => {
    const text = '{"reachability":"reachable","trustedMisuse":"yes","explanation":"x"}'
    expect(parseForwardResult(text, off)).toEqual({ kind: "ok", result: { reachability: "reachable", explanation: "x" } })
    const f = fwd("yes")
    const b = bwd({ trustedMisuse: "yes", actualImpact: "none", actualSeverity: "NONE" })
    expect(decideConsensus(f, b, off)).toBe("agreed-valid")
    const verdict = valid()
    expect(checkedVerdictDecision(verdict, "agreed-valid", { checks: off, forward: f, backward: b })).toEqual({
      verdict,
      decision: staticVerdictDecision(verdict, "agreed-valid"),
    })
  })
})

describe("v3 prompts and parsing", () => {
  test("any check on selects v3 and changes the recorded digest", () => {
    for (const checks of [trust, impact, both]) {
      expect(directionPrompt("forward", checks)).toContain(loadPrompt("forward-verification.v3").text)
      expect(verificationPromptDigest(checks)).not.toBe(verificationPromptDigest(off))
    }
    for (const direction of ["forward", "backward"] as const) {
      const text = loadPrompt(`${direction}-verification.v3`).text
      expect(text).toContain("Never use blocked for")
      expect(text).toContain("trustedMisuse")
      expect(text).not.toMatch(/attack|exploit/i)
    }
    expect(loadPrompt("backward-verification.v3").text).toContain("actualSeverity")
    const tool = submitVerificationTool("backward", trust).parameters as { properties: Record<string, unknown>; required: string[] }
    expect(Object.keys(tool.properties)).toEqual(["reconstruction", "trustedMisuse", "actualImpact", "actualSeverity", "explanation"])
    expect(tool.required).toEqual(["reconstruction", "explanation"])
    expect(Object.keys((submitVerificationTool("forward", impact).parameters as { properties: object }).properties)).toEqual(["reachability", "trustedMisuse", "explanation"])
  })

  test("a missing or unknown v3 field is unclear, never a failed reply", () => {
    expect(parseForwardResult('{"reachability":"reachable","explanation":"x"}', both)).toEqual({ kind: "ok", result: { reachability: "reachable", trustedMisuse: "unclear", explanation: "x" } })
    expect(parseBackwardResult('{"reconstruction":"reconstructed","trustedMisuse":"maybe","actualSeverity":"huge","explanation":"x"}', both)).toEqual({
      kind: "ok",
      result: { reconstruction: "reconstructed", trustedMisuse: "unclear", actualImpact: "unclear", explanation: "x" },
    })
    expect(parseBackwardResult('{"reconstruction":"reconstructed","trustedMisuse":"no","actualImpact":"lower","actualSeverity":"MEDIUM","explanation":"x"}', both)).toEqual({
      kind: "ok",
      result: { reconstruction: "reconstructed", trustedMisuse: "no", actualImpact: "lower", actualSeverity: "MEDIUM", explanation: "x" },
    })
  })

  test("a recorded v3 result note is read back with its fields", () => {
    const result = { reconstruction: "reconstructed" as const, trustedMisuse: "yes" as const, actualImpact: "lower" as const, actualSeverity: "LOW" as const, explanation: "x" }
    const state = readVerificationState([{ id: "i", turn: 1, type: "system_prompt", isPinned: true, content: resultNote("backward", result) }])
    expect(state.backward).toEqual(result)
  })
})

describe("trust check", () => {
  test("one direction saying trusted misuse makes an agreement disputed; both or neither keeps it agreed", () => {
    expect(decideConsensus(fwd("yes"), bwd({ trustedMisuse: "no" }), trust)).toBe("disputed")
    expect(decideConsensus(fwd("unclear"), bwd({ trustedMisuse: "yes" }), trust)).toBe("disputed")
    expect(decideConsensus(fwd("yes"), bwd({ trustedMisuse: "yes" }), trust)).toBe("agreed-valid")
    expect(decideConsensus(fwd("no"), bwd({ trustedMisuse: "unclear" }), trust)).toBe("agreed-valid")
    expect(decideConsensus({ reachability: "blocked", trustedMisuse: "yes" }, { reconstruction: "blocked" }, trust)).toBe("agreed-invalid")
    expect(decideConsensus(fwd("yes"), bwd({ trustedMisuse: "no" }), impact)).toBe("agreed-valid")
  })

  test("both directions yes: invalid TRUSTED_ROLE_REQUIRED, accepted only with a cited role check", () => {
    const results = { checks: trust, forward: fwd("yes"), backward: bwd({ trustedMisuse: "yes" }) }
    const accepted = checkedVerdictDecision(valid(), "agreed-valid", results)
    expect(accepted.decision).toEqual({ kind: "accept" })
    expect(accepted.verdict).toMatchObject({ validity: "invalid", verificationStatus: "FAIL", reasonCode: "TRUSTED_ROLE_REQUIRED" })
    expect(accepted.verdict.severity).toBeUndefined()
    expect(checkedVerdictDecision(valid("vaults[v] = true;"), "agreed-valid", results).decision.kind).toBe("withhold")
  })

  test("a model verdict naming the harness reason codes is not accepted by them", () => {
    const forged = { ...valid(), validity: "invalid" as const, verificationStatus: "FAIL" as const, reasonCode: "TRUSTED_ROLE_REQUIRED" as const }
    expect(checkedVerdictDecision(forged, "agreed-valid", { checks: both, forward: fwd("yes"), backward: bwd({ trustedMisuse: "yes" }) }).decision.kind).toBe("withhold")
  })
})

describe("impact check", () => {
  const decide = (backward: BackwardResult, checks = impact) => checkedVerdictDecision(valid("balances[msg.sender] -= amount;"), "agreed-valid", { checks, forward: fwd("no"), backward })

  test("LOW or NONE impact: invalid IMPACT_OVERSTATED", () => {
    for (const backward of [bwd({ actualImpact: "lower", actualSeverity: "LOW" }), bwd({ actualImpact: "none" }), bwd({ actualImpact: "as_claimed", actualSeverity: "NONE" })]) {
      const checked = decide(backward)
      expect(checked.decision).toEqual({ kind: "accept" })
      expect(checked.verdict).toMatchObject({ validity: "invalid", reasonCode: "IMPACT_OVERSTATED" })
    }
  })

  test("lower but still High/Medium: valid with the backward severity", () => {
    const checked = decide(bwd({ actualImpact: "lower", actualSeverity: "MEDIUM" }))
    expect(checked.decision).toEqual({ kind: "accept" })
    expect(checked.verdict).toMatchObject({ validity: "valid", severity: "MEDIUM" })
  })

  test("as claimed, unclear or missing: unchanged; impact rules need impactCheck on", () => {
    for (const backward of [bwd({ actualImpact: "as_claimed", actualSeverity: "HIGH" }), bwd({ actualImpact: "unclear" }), bwd()])
      expect(decide(backward).verdict).toMatchObject({ validity: "valid", severity: "HIGH" })
    expect(decide(bwd({ actualImpact: "none", actualSeverity: "NONE" }), trust).verdict.validity).toBe("valid")
  })

  test("trust is decided before impact; neither applies without an agreed-valid consensus", () => {
    const results = { checks: both, forward: fwd("yes"), backward: bwd({ trustedMisuse: "yes", actualImpact: "none" as const }) }
    expect(checkedVerdictDecision(valid(), "agreed-valid", results).verdict.reasonCode).toBe("TRUSTED_ROLE_REQUIRED")
    expect(checkedVerdictDecision(valid(), "disputed", results).decision.kind).toBe("withhold")
  })
})
