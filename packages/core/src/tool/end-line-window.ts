import type { ToolDefinition, ToolRegistryPort } from "@harness/protocol"

/**
 * `readEndLineWindow`: a read_file call with an endLine and no startLine reads the `windowLines` lines ending at endLine,
 * the most the tool output shows, instead of the file from line 1 (whose first lines alone the model would then see).
 * The read_file description says so, so the definitions, and their digest, change only with the flag on.
 */
export const withEndLineWindow = (registry: ToolRegistryPort, windowLines: number): ToolRegistryPort => {
  const note = ` At most ${windowLines} lines are shown per call: give startLine and endLine. With only endLine, the ${windowLines} lines ending at endLine are read.`
  const definitions: ToolDefinition[] = registry.definitions().map((tool) =>
    tool.name === "read_file" ? { ...tool, description: tool.description + note } : tool)
  return {
    definitions: () => definitions,
    execute: (call, signal) => {
      const { startLine, endLine } = call.arguments
      if (call.toolName !== "read_file" || startLine !== undefined || !Number.isInteger(endLine) || (endLine as number) < 1)
        return registry.execute(call, signal)
      return registry.execute({ ...call, arguments: { ...call.arguments, startLine: Math.max(1, (endLine as number) - windowLines + 1) } }, signal)
    },
  }
}
