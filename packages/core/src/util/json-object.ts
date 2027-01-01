const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n?```$/i

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)

const tryRecord = (candidate: string): Record<string, unknown> | undefined => {
  try {
    const parsed: unknown = JSON.parse(candidate)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

/** The shortest balanced `{...}` span starting at `start`, respecting JSON strings and escapes. */
const balancedObject = (text: string, start: number): string | undefined => {
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const char = text[i]!
    if (inString) {
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === "\"") inString = false
      continue
    }
    if (char === "\"") inString = true
    else if (char === "{") depth += 1
    else if (char === "}") {
      depth -= 1
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return undefined
}

/**
 * The one JSON object in a model reply: the whole text, the body of a single ```json fence, or the first balanced
 * `{...}` span when the model wrapped the object in prose. A top-level array is never sliced into an object.
 */
export const parseJsonObject = (text: string): Record<string, unknown> | undefined => {
  const trimmed = text.trim()
  const fenceBody = fenced.exec(trimmed)?.[1]
  const direct = tryRecord(fenceBody === undefined ? trimmed : fenceBody.trim())
  if (direct !== undefined) return direct
  if (trimmed.startsWith("[")) return undefined
  for (let index = trimmed.indexOf("{"); index !== -1; index = trimmed.indexOf("{", index + 1)) {
    const candidate = balancedObject(trimmed, index)
    if (candidate === undefined) continue
    const parsed = tryRecord(candidate)
    if (parsed !== undefined) return parsed
  }
  return undefined
}
