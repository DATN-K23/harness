import { digestOf } from "../../util/digest"
import { topics, type Topic } from "./graph-merge"

export const discoverTask = `Choose at most the supplied limit of distinct system-wide documentation views. Each focus under 100 characters. Return a JSON array of {"name":"SystemArchitecture",
"focus":"..."} with SystemArchitecture first. Use fewer than the limit if appropriate. Do not partition by file.`

export interface GraphCatalogEntry {
  n: number
  id: string
  kind: string
}

export interface GraphDiscoveryInput {
  catalog: GraphCatalogEntry[]
  limit: number
  extracted?: unknown
}

export type GraphAsk = <T>(
  task: string,
  data: unknown,
  identity: unknown,
  parse: (raw: unknown) => T,
) => Promise<T>

export async function discoverGraphViews(input: GraphDiscoveryInput, ask: GraphAsk): Promise<Topic[]> {
  const { catalog, limit, extracted } = input
  const data = extracted === undefined ? { catalog, limit } : { catalog, limit, extracted }
  const identity = { catalogDigest: digestOf(catalog), limit }
  return ask(discoverTask, data, identity, (raw) => topics(raw, limit))
}
