import type { CardsFile, ModelGatewayPort } from "@harness/protocol"
import { build, type BuildOptions, type Settings } from "../../architecture-docs/build"
import { createGraphHandoff } from "../../architecture-docs/graphs"

export async function runGraphBuild(
  cards: CardsFile,
  cfg: Settings,
  gateway: ModelGatewayPort,
  options: BuildOptions = {},
) {
  const result = await build(cards, cfg, gateway, options)
  return createGraphHandoff(cards, result, { ...cfg })
}
