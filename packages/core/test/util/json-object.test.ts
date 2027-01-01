import { describe, expect, test } from "bun:test"
import { parseJsonObject } from "../../src/util/json-object"

describe("parseJsonObject", () => {
  test("reads a plain or fenced JSON object", () => {
    expect(parseJsonObject('{"findings":[]}')).toEqual({ findings: [] })
    expect(parseJsonObject('```json\n{"findings":[]}\n```')).toEqual({ findings: [] })
  })

  test("finds a valid object before or after prose, even when prose has braces", () => {
    expect(parseJsonObject('{"findings":[]}\n\nI checked `stakeVested` {lines 397-438} and it is safe.')).toEqual({ findings: [] })
    expect(parseJsonObject('Result follows:\n{"findings":[{"title":"x {y}"}]}\nthanks')).toEqual({ findings: [{ title: "x {y}" }] })
  })

  test("rejects prose, broken JSON and top-level arrays", () => {
    expect(parseJsonObject("I found a problem.")).toBeUndefined()
    expect(parseJsonObject('{"findings": [')).toBeUndefined()
    expect(parseJsonObject('[{"findings":[]}]')).toBeUndefined()
  })
})
