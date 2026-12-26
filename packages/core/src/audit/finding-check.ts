import {
  AuditSchemaVersion, FindingsFileSchema, checkAuditArtifactLinks,
  type AuditFindingRecord, type Bundle, type CardsFile, type Goal,
} from "@harness/protocol"
import { hasProhibitedJudgeMetadata } from "../ingestion/judge-report"
import { draftClaim, missingFields } from "../ingestion/report-normalizer"

export interface RejectedFinding {
  finding: Record<string, unknown>
  reasons: string[]
}

export interface FindingCheckResult {
  /** Ids count within this goal only; writing findings.json numbers them again across goals. */
  accepted: AuditFindingRecord[]
  rejected: RejectedFinding[]
}

// The Judge reads each field from one `Key: value` line, so a line break inside a value would cut or fake a field.
const oneLine = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "")
/** The cards whose source holds every line of `span`; none when the model named a line that does not exist. */
export const cardsHolding = (cards: CardsFile, span: { filePath: string; startLine: number; endLine: number }) =>
  cards.cards.filter((card) => card.file === span.filePath && card.startLine <= span.startLine && span.endLine <= card.endLine)

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const reportFor = (finding: Record<string, unknown>) =>
  [
    `# ${oneLine(finding.title)}`,
    "",
    ...listOf(finding.targetSymbols).map((symbol) => `Target: ${oneLine(symbol)}`),
    ...([["Root cause", finding.rootCause], ["Attack scenario", finding.attack], ["Impact", finding.impact]] as const)
      .flatMap(([key, value]) => (oneLine(value) === "" ? [] : [`${key}: ${oneLine(value)}`])),
  ].join("\n")

/**
 * B3: keeps the claims whose functions and lines exist in cards.json and whose report the Judge can read.
 * It proves that the evidence is real, not that the vulnerability is.
 */
export const checkFindings = (
  input: { cards: CardsFile; goal: Goal; bundle: Bundle },
  findings: readonly Record<string, unknown>[],
): FindingCheckResult => {
  const { cards, goal, bundle } = input
  const bundled = new Set(bundle.cards.map((card) => card.id))
  const accepted: AuditFindingRecord[] = []
  const rejected: RejectedFinding[] = []

  for (const finding of findings) {
    const reportMarkdown = reportFor(finding)
    const parsed = FindingsFileSchema.safeParse({
      schemaVersion: AuditSchemaVersion, runId: cards.runId, snapshotId: cards.snapshotId, repo: cards.repo,
      producer: { stage: "hypo" },
      findings: [{
        findingId: `F-${String(accepted.length + 1).padStart(2, "0")}`,
        goalIds: [goal.id],
        title: finding.title,
        severity: finding.severity,
        // Text-mode cards carry no reliable modifier or state data, so nothing found on them is more than a lead.
        confidence: cards.method === "text" ? "LOW" : finding.confidence,
        targetSymbols: finding.targetSymbols,
        rootCause: finding.rootCause,
        attack: finding.attack,
        impact: finding.impact,
        citesEvidence: finding.citesEvidence,
        reportMarkdown,
      }],
    })
    if (!parsed.success) {
      rejected.push({ finding, reasons: parsed.error.issues.map((issue) => `${issue.path.slice(2).join(".")}: ${issue.message}`) })
      continue
    }

    const record = parsed.data.findings[0]!
    const claim = draftClaim(reportMarkdown)
    const reasons = [
      ...checkAuditArtifactLinks({ cards, findings: parsed.data }).map((issue) => issue.message),
      ...missingFields(claim, claim.targets.length > 0).map((field) => `the Judge cannot read ${field} from the report`),
      ...(hasProhibitedJudgeMetadata(reportMarkdown) ? ["the Judge refuses the report: it looks like scoring data"] : []),
    ]
    if (reasons.length > 0) {
      rejected.push({ finding, reasons })
      continue
    }

    // shortcut: only cited cards count as read beyond the bundle, use the tool log if B2 needs every read.
    const cited = record.citesEvidence.flatMap((evidence) => cardsHolding(cards, evidence)).map((card) => card.id)
    const extraCardIds = [...new Set(cited)].filter((id) => !bundled.has(id))
    accepted.push({ ...record, extraCardIds })
  }
  return { accepted, rejected }
}
