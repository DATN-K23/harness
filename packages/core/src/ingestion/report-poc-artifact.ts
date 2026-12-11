import type { ReportPocArtifact } from "@harness/protocol"
import { textDigest } from "../util/digest"

const fenceLine = /^ {0,3}(`{3,}|~{3,})(.*)$/
const solidity = /^(?:solidity|sol|forge)?$/i
const commentsAndStrings = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g

/** Index a report excerpt for review. Solidity compilation and fixture approval are separate. */
export const indexReportPoc = (
  report: string,
  identity: Pick<Extract<ReportPocArtifact, { kind: "selected" }>, "findingId" | "snapshotId" | "targetContract" | "targetFunction">,
): { pocCode?: string; pocArtifact: ReportPocArtifact } => {
  const lines = report.split("\n")
  let opening: { marker: string; index: number; supported: boolean } | undefined
  let selected: { pocCode: string; pocArtifact: ReportPocArtifact } | undefined
  for (const [index, line] of lines.entries()) {
    const fence = fenceLine.exec(line.trimEnd())
    if (!fence) continue
    const [, marker, info] = fence
    if (!opening) {
      opening = { marker, index, supported: solidity.test(info.trim()) }
      continue
    }
    if (marker[0] !== opening.marker[0] || marker.length < opening.marker.length || info.trim()) continue
    const { index: start, supported } = opening
    opening = undefined
    if (!supported) continue
    // Preserve the excerpt verbatim, excluding the line terminator immediately before the closing fence.
    const excerpt = lines.slice(start + 1, index).join("\n").replace(/\r$/, "")
    const code = excerpt.replace(commentsAndStrings, " ")
    // A bare test function counts: most reports ask to paste it into an existing test contract.
    if (!/\bfunction\s+test[\w$]*\s*\(/.test(code)) continue
    if (selected) return { pocArtifact: { kind: "ambiguous" } }
    selected = {
      pocCode: excerpt,
      pocArtifact: { kind: "selected", ...identity, startLine: start + 2, endLine: index, digest: textDigest(excerpt) },
    }
  }
  if (opening?.supported) return { pocArtifact: { kind: "ambiguous" } }
  return selected ?? { pocArtifact: { kind: "absent" } }
}
