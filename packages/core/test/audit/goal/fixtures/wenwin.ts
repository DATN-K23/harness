import { CardsFileSchema, GraphsFileSchema } from "@harness/protocol"
import cards from "./wenwin/cards.json"
import graphs from "./wenwin/graphs.json"

/** Card/graph viết tay từ code thật contest 2023-03-wenwin (src/). Chỉ code, không nhãn (R2). */
export const wenwinCardsFile = () => CardsFileSchema.parse(structuredClone(cards))
export const wenwinGraphsFile = () => GraphsFileSchema.parse(structuredClone(graphs))
