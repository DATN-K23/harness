/**
 * Solidity source as bytes. solc offsets are UTF-8 byte offsets, so everything here works on Buffers and on latin1
 * strings (one character per byte); indexing a normal string would shift after the first accent or emoji.
 */
export const lineAt = (raw: Buffer, offset: number) => {
  let line = 1
  for (let at = raw.indexOf(10); at !== -1 && at < offset; at = raw.indexOf(10, at + 1)) line++
  return line
}

/** Whole lines, as `Card.code` requires: indentation and trailing comments on those lines stay. */
export const linesOf = (text: string, startLine: number, endLine: number) => text.split("\n").slice(startLine - 1, endLine).join("\n")

/** Comments and strings replaced by spaces, newlines kept, one character per source byte. */
export const blankSource = (raw: Buffer) =>
  raw.toString("latin1").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (match) => match.replace(/[^\n]/g, " "))

/** Blanked source without its assembly blocks: Yul declares functions with the same keyword. */
export const blankAssembly = (text: string) => {
  let rest = text
  for (const { index, 0: { length } } of text.matchAll(/\bassembly\b[^{};]*\{/g)) {
    const end = closingAt(text, index + length - 1)
    rest = rest.slice(0, index) + text.slice(index, end).replace(/[^\n]/g, " ") + rest.slice(end)
  }
  return rest
}

/** Offset just past the bracket that closes the one at `at`. */
export const closingAt = (text: string, at: number) => {
  const open = text[at]
  const close = open === "{" ? "}" : ")"
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === open) depth++
    else if (text[i] === close && --depth === 0) return i + 1
  }
  throw new Error(`Unbalanced "${open}" at byte ${at}`)
}

export const squeeze = (text: string) => text.replace(/\s+/g, "")
