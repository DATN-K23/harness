import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { wenwinCardsFile } from "./fixtures/wenwin"

// Fixture viết tay phải khớp đúng code + số dòng thật của contest. Không có contest-dataset cạnh repo thì bỏ qua.
const datasetDir = process.env.CONTEST_DATASET_DIR ?? resolve(import.meta.dir, "../../../../../../contest-dataset")
const root = join(datasetDir, "2023-03-wenwin", "src")

describe.skipIf(!existsSync(root))("fixture wenwin khớp source thật", () => {
  test("mỗi card: code = đúng các dòng startLine..endLine của file", () => {
    for (const card of wenwinCardsFile().cards) {
      const lines = readFileSync(join(root, card.file), "utf8").split("\n")
      expect(lines.slice(card.startLine - 1, card.endLine).join("\n")).toBe(card.code)
    }
  })
})
