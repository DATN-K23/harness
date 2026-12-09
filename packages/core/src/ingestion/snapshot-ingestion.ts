import type { DeconstructedClaim, IngestionPort, IngestionResult, SourceSnapshotPort } from "@harness/protocol"
import { hasProhibitedJudgeMetadata } from "./judge-report"
import { indexReportPoc } from "./report-poc-artifact"
import { bareFunctionNames, draftClaim, missingFields, withExtracted, type ClaimDraft } from "./report-normalizer"
import { MaxResolutionLines, resolveBareName, resolveMissingFunction, resolveTarget, type ResolvedTarget } from "./target-resolver"

const MaxReportBytes = 64_000

const toClaim = (draft: ClaimDraft, target: ResolvedTarget): DeconstructedClaim => ({
  targetContracts: [target.contract],
  targetFunctions: [target.functionName],
  rootCause: draft.rootCause ?? "",
  attackScenario: draft.attackScenario ?? "",
  callerAssumptions: draft.callerAssumptions,
  claimedImpact: draft.impact ?? "",
  claimedState: draft.state ?? "",
})

export class SnapshotIngestion implements IngestionPort {
  constructor(private readonly options: { source: SourceSnapshotPort; maxReportBytes?: number }) {}

  /** The first `MaxResolutionLines` lines of one file the report points to, to confirm a target named in it. */
  private async readForResolution(snapshotId: string, path: string, signal?: AbortSignal) {
    const read = await this.options.source.readLines({ snapshotId, path, startLine: 1, endLine: MaxResolutionLines }, signal)
    if (read.kind === "ok") return read.lines.join("\n")
    if (read.kind !== "out_of_range" || read.lineCount === 0) return undefined
    const whole = await this.options.source.readLines({ snapshotId, path, startLine: 1, endLine: read.lineCount }, signal)
    return whole.kind === "ok" ? whole.lines.join("\n") : undefined
  }

  async ingest(input: Parameters<IngestionPort["ingest"]>[0], signal?: AbortSignal): Promise<IngestionResult> {
    const { reportMarkdown } = input.finding
    if (new TextEncoder().encode(reportMarkdown).byteLength > (this.options.maxReportBytes ?? MaxReportBytes)) return { kind: "invalid_report" }
    if (hasProhibitedJudgeMetadata(reportMarkdown)) return { kind: "invalid_report" }
    // Any platform's layout is mapped onto the claim fields by excerpt; the report itself is never rewritten.
    const draft = withExtracted(draftClaim(reportMarkdown), input.extracted, reportMarkdown)

    const paths = (await this.options.source.listFiles({ snapshotId: input.snapshotId }, signal))
      .filter((path) => !/(?:ground.?truth|adjudication|scor(?:e|ing))/i.test(path))
      .filter((path) => path.endsWith(".sol"))
      .sort()
    const read = (path: string) => this.readForResolution(input.snapshotId, path, signal)
    const target = await resolveTarget(draft.targets, paths, read) ??
      (input.bareNames === true ? await resolveBareName(bareFunctionNames(reportMarkdown), paths, read) : undefined) ??
      (input.missingFunctions === true ? await resolveMissingFunction(draft.targets, paths, read) : undefined)
    const missing = missingFields(draft, target !== undefined)
    if (target === undefined || missing.length > 0) {
      const unresolvedTarget = target === undefined && draft.targets.length > 0 && missing.length === 1
      return { kind: "incomplete", reason: unresolvedTarget ? "target_not_found" : "unsupported_report", missingFields: missing }
    }
    // The model reads the source it needs through the snapshot tools; ingestion only maps the report onto a claim.
    const artifact = indexReportPoc(reportMarkdown, {
      findingId: input.finding.findingId, snapshotId: input.snapshotId,
      targetContract: target.contract, targetFunction: target.functionName,
    })
    return { kind: "narrative_only", claim: toClaim(draft, target), targetSource: target.source, ...artifact }
  }
}
