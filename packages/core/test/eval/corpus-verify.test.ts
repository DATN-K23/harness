import { expect, test } from "bun:test"
import * as fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readFindingTitles } from "../../src/eval/corpus-verify"

test("reads valid titles from valid/ and valid/report/, so zero leaks means they were compared", async () => {
  const root = await fs.mkdtemp(join(tmpdir(), "corpus-verify-"))
  try {
    await fs.mkdir(join(root, "nested/finding/valid/report"), { recursive: true })
    await fs.mkdir(join(root, "nested/finding/invalid"), { recursive: true })
    await fs.mkdir(join(root, "flat/finding/valid"), { recursive: true })
    await fs.writeFile(join(root, "nested/finding/valid/report/12.md"), "# First valid title\n")
    await fs.writeFile(join(root, "nested/finding/invalid/13.md"), "# Some invalid title\n")
    await fs.writeFile(join(root, "flat/finding/valid/M01.md"), "# [M01] Second valid title\n")
    await fs.writeFile(join(root, "flat/finding/valid/report.md"), "# Whole report\n")
    expect(await readFindingTitles(root, "nested", "finding")).toEqual([
      { findingId: "12", title: "First valid title", status: "valid" },
      { findingId: "13", title: "Some invalid title", status: "invalid" },
    ])
    expect(await readFindingTitles(root, "flat", "finding")).toEqual([{ findingId: "M01", title: "Second valid title", status: "valid" }])
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
