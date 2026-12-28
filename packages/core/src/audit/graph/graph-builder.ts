import type { BuilderRoundTelemetry } from "../../architecture-docs/telemetry"
import { digestOf } from "../../util/digest"
import { isolated, type Topic, type View } from "./graph-merge"

export interface GraphBuilderInput {
  topic: Topic
  rounds: number
  askRound: (round: number, current: View) => Promise<{ next: View; raw: unknown }>
}

function countIncomingUpdates(raw: unknown): number {
  if (!raw || typeof raw !== "object") return 0
  const obj = raw as { components?: unknown[], links?: unknown[] }
  const c = Array.isArray(obj.components) ? obj.components.length : 0
  const l = Array.isArray(obj.links) ? obj.links.length : 0
  return c + l
}

export async function buildGraphView(input: GraphBuilderInput) {
  let view: View = { ...input.topic, components: [], links: [] }
  const rounds: BuilderRoundTelemetry[] = []
  let addedComponents = 0
  let addedRelationships = 0
  let duplicateUpdates = 0
  let stopReason: "converged" | "max_rounds" = "max_rounds"

  for (let round = 1; round <= input.rounds; round++) {
    const nodesBefore = view.components.length
    const edgesBefore = view.links.length
    const isolatedBefore = isolated(view).length
    const { next, raw } = await input.askRound(round, view)
    const nodesAfter = next.components.length
    const edgesAfter = next.links.length
    const isolatedAfter = isolated(next).length
    const roundAddedComponents = nodesAfter - nodesBefore
    const roundAddedRelationships = edgesAfter - edgesBefore
    const duplicate = Math.max(
      0,
      countIncomingUpdates(raw) - (roundAddedComponents + roundAddedRelationships),
    )

    addedComponents += roundAddedComponents
    addedRelationships += roundAddedRelationships
    duplicateUpdates += duplicate
    rounds.push({
      round,
      nodesBefore,
      nodesAfter,
      edgesBefore,
      edgesAfter,
      isolatedBefore,
      isolatedAfter,
      addedComponents: roundAddedComponents,
      addedRelationships: roundAddedRelationships,
      duplicateUpdates: duplicate,
    })

    const unchanged = digestOf(next) === digestOf(view)
    view = next
    if (unchanged) {
      stopReason = "converged"
      break
    }
  }

  const referencedCards = new Set<number>([
    ...view.components.flatMap((component) => component.sources),
    ...view.links.flatMap((link) => link.sources),
  ]).size

  return {
    view,
    rounds,
    stopReason,
    addedComponents,
    addedRelationships,
    duplicateUpdates,
    referencedCards,
  }
}
