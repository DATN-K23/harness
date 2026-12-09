import { describe, expect, test } from "bun:test"
import type { ToolCall, ToolRegistryPort } from "@harness/protocol"
import { toolDefinitions } from "../../src/tool/definitions"
import { withEndLineWindow } from "../../src/tool/end-line-window"

const recording = () => {
  const calls: ToolCall[] = []
  const registry: ToolRegistryPort = {
    definitions: () => toolDefinitions,
    execute: async (call) => {
      calls.push(call)
      return { content: "ok", isError: false }
    },
  }
  return { calls, registry }
}
const read = (args: Record<string, unknown>, toolName = "read_file"): ToolCall => ({ runId: "r", callId: "c", toolName, arguments: { path: "src/A.sol", ...args } })

describe("readEndLineWindow", () => {
  test("only endLine: the window ending at endLine is read", async () => {
    const { calls, registry } = recording()
    const wrapped = withEndLineWindow(registry, 50)
    await wrapped.execute(read({ endLine: 975 }))
    await wrapped.execute(read({ endLine: 30 }))
    expect(calls.map((call) => call.arguments)).toEqual([
      { path: "src/A.sol", endLine: 975, startLine: 926 },
      { path: "src/A.sol", endLine: 30, startLine: 1 },
    ])
  })

  test("a startLine, no range, a bad endLine or another tool pass through unchanged", async () => {
    const { calls, registry } = recording()
    const wrapped = withEndLineWindow(registry, 50)
    const unchanged = [read({ startLine: 10, endLine: 975 }), read({}), read({ endLine: 0 }), read({ endLine: "9" }), read({ endLine: 9 }, "grep")]
    for (const call of unchanged) await wrapped.execute(call)
    expect(calls).toEqual(unchanged)
  })

  test("only the read_file description changes, and says how a call is read", () => {
    const { registry } = recording()
    const wrapped = withEndLineWindow(registry, 50).definitions()
    expect(wrapped.map((tool) => tool.name)).toEqual(toolDefinitions.map((tool) => tool.name))
    expect(wrapped.filter((tool) => tool.name !== "read_file")).toEqual(toolDefinitions.filter((tool) => tool.name !== "read_file"))
    expect(wrapped.find((tool) => tool.name === "read_file")?.description).toContain("the 50 lines ending at endLine")
  })
})
