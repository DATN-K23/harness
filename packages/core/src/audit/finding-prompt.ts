import type { AuditFindingRecord, Bundle, Card, CardId, CardsFile, Goal } from "@harness/protocol"
import { loadPrompt } from "../prompts/index"

const listed = (name: string, values: readonly string[]) => (values.length === 0 ? [] : [`${name}: ${values.join(", ")}`])

const renderCard = (card: Card) =>
  [
    `### ${card.id}`,
    ...listed("Modifiers", card.modifierNames),
    ...listed("Calls outside scope or through an interface", card.externalCalls),
    "```solidity",
    ...card.code.split(/\r?\n/).map((line, index) => `${card.startLine + index}: ${line}`),
    "```",
  ].join("\n")

// Without the compiler an empty modifier list means "unknown"; reading it as "unguarded" yields false reports.
const textModeWarning =
  "## Warning\nThis code was cut without the compiler: modifier and state data may be missing. An empty modifier list does not mean the function is unguarded; read the source to check."

/** The code B2 selected, any `extra` cards, and the state table. */
const codeSections = (cardsFile: CardsFile, bundle: Bundle, extra: readonly CardId[] = []): string[] => {
  const cardsById = new Map(cardsFile.cards.map((card) => [card.id, card]))
  const cards = [...new Set([...bundle.cards.map(({ id }) => id), ...extra])].map((id) => {
    const card = cardsById.get(id)
    if (card === undefined) throw new Error(`bundle ${bundle.goalId} names a card missing from cards.json: ${id}`)
    return card
  })
  // Short names keep the table small; the code section already gives the full card ids.
  const symbols = (ids: readonly string[]) => ids.map((id) => cardsById.get(id)?.symbol ?? id)

  return [
    ["## Code", ...cards.map(renderCard)].join("\n\n"),
    ...(bundle.stateTable.length === 0
      ? []
      : [[
          "## State table",
          ...bundle.stateTable.map((row) =>
            `- ${[row.stateVar, ...listed("written by", symbols(row.writers)), ...listed("read by", symbols(row.readers)), ...listed("guarded by", symbols(row.guards))].join("; ")}`),
        ].join("\n")]),
  ]
}

/** B3: the instructions, one goal and the code B2 selected for it, as the single prompt `MultiTurnRunner` takes. */
export const buildFindingPrompt = (cardsFile: CardsFile, goal: Goal, bundle: Bundle): string => {
  if (bundle.goalId !== goal.id) throw new Error(`bundle ${bundle.goalId} does not belong to goal ${goal.id}`)
  return [
    loadPrompt("audit-find.v1").text.trim(),
    ...(cardsFile.method === "text"
      ? [`${textModeWarning} Use confidence LOW for any finding that rests on modifiers or state.`]
      : []),
    [
      "## Question",
      goal.question,
      `Entry point: ${goal.entryCardId}`,
      "Steps of the entry point (* = the question is about this step):",
      ...goal.steps.map((step) =>
        `${goal.targetSteps.includes(step.n) ? "*" : "-"} ${step.n}. lines ${step.startLine}-${step.endLine} [${step.kind}] ${step.action}`),
    ].join("\n"),
    ...codeSections(cardsFile, bundle),
  ].join("\n\n")
}

/**
 * B3: one claim to prove wrong, with the bundle and the cards the claim cites from outside it. Severity and confidence
 * stay out, since a reader told "HIGH" tends to agree.
 */
export const buildRefutationPrompt = (cardsFile: CardsFile, bundle: Bundle, finding: AuditFindingRecord): string =>
  [
    loadPrompt("audit-refute.v1").text.trim(),
    ...(cardsFile.method === "text" ? [textModeWarning] : []),
    [
      "## Report to check",
      finding.reportMarkdown.replace(/^# /, "Title: "),
      "Evidence:",
      ...finding.citesEvidence.map((evidence) => `- ${evidence.filePath}:${evidence.startLine}-${evidence.endLine} ${evidence.explanation}`),
    ].join("\n"),
    ...codeSections(cardsFile, bundle, finding.extraCardIds),
  ].join("\n\n")
