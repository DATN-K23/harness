import { expect, test } from "bun:test"
import { publishViews } from "../../src/architecture-docs/publication-v3"

const views = [{ name: "SystemArchitecture", focus: "Components", components: [
  { id: "Reader", title: "Reads data", sources: [1] },
  { id: "Writer", title: "Writes data", sources: [2] },
], links: [{ from: "Reader", to: "Writer", relation: "passes data", sources: [1, 2] }] }]

test("publication applies only selected wording and preserves unresolved claims and endpoints", () => {
  const result = publishViews(views, [
    { id: "1N1", text: "Reads records", sources: [1, 2], pick: "edit" },
    { id: "1N2", text: "Writes data", sources: [2], pick: "pending" },
    { id: "1E1", text: "passes data", sources: [1, 2], pick: "original" },
  ])
  expect(result.pending).toEqual(["1N2"])
  expect(result.views[0].components[0].title).toBe("Reads records")
  expect(result.views[0].components[1]).toEqual(views[0].components[1])
  expect(result.views[0].links).toEqual(views[0].links)
  expect(views[0].components[0].title).toBe("Reads data")
})

test("publication rejects missing or duplicate decisions", () => {
  const decision = { id: "1N1", text: "Reads data", sources: [1], pick: "original" }
  expect(() => publishViews(views, [decision, decision])).toThrow("decisions")
})
