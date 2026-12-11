import { dirname, join } from "node:path/posix"
import { isStagedPath } from "../execution"

export const ReviewedFixturePolicyVersion = 1
type RuleId = "fixture_import" | "fixture_test" | "fixture_assertion" | "fixture_capability"
export type ReviewFinding = { ruleId: RuleId; line: number }

export const tokensOf = (code: string) =>
  [...code.matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[\w$]+|[^\s]/g)]
    .filter(([value]) => !value.startsWith("//") && !value.startsWith("/*"))

/** Only a reviewed literal require message can bind a failed result to this assertion. */
export const reviewedAssertionReason = (assertion: string): string | undefined => {
  const tokens = tokensOf(assertion).map(([value]) => value)
  if (tokens[0] !== "require" || tokens.at(-4) !== ",") return undefined
  return /^"([^"\\]+)"$/.exec(tokens.at(-3) ?? "")?.[1]
}

export const braceEnd = (tokens: string[], start: number) => {
  let depth = 0
  for (let i = start; i < tokens.length; i++) {
    if (tokens[i] === "{") depth++
    if (tokens[i] === "}" && --depth === 0) return i
  }
  return -1
}

/** Checks the declared reviewed test shape. Forge still validates syntax and runs the approved assertion. */
export const checkReviewedFixture = (input: {
  code: string
  path: string
  files: ReadonlySet<string>
  test?: { contract: string; name: string; assertion: string }
}): ReviewFinding | undefined => {
  const matches = tokensOf(input.code)
  const tokens = matches.map(([value]) => value)
  const finding = (ruleId: RuleId, at: number): ReviewFinding => ({
    ruleId, line: input.code.slice(0, matches[at]?.index ?? 0).split("\n").length,
  })
  for (const [index, token] of tokens.entries()) {
    if (token === "import") {
      const end = tokens.indexOf(";", index + 1)
      const path = end === -1 ? undefined : tokens.slice(index + 1, end).find((value) => /^["']/.test(value))?.slice(1, -1)
      if (!path || !/^\.\.?\//.test(path) || !/^[\w@./-]+$/.test(path)) return finding("fixture_import", index)
      const target = join(dirname(input.path), path)
      if (!isStagedPath(target) || !input.files.has(target)) return finding("fixture_import", index)
    }
    if (input.test && (token === "vm" || token === "Vm" || token === "assembly"))
      return finding("fixture_capability", index)
  }
  if (!input.test) return
  const { contract, name, assertion } = input.test
  const declaration = tokens.findIndex((value, index) => value === "contract" && tokens[index + 1] === contract)
  if (declaration === -1) return finding("fixture_test", 0)
  const bodyStart = tokens.indexOf("{", declaration + 2)
  const bodyEnd = bodyStart < 0 ? -1 : braceEnd(tokens, bodyStart)
  const test = tokens.findIndex((value, index) =>
    index > bodyStart && index < bodyEnd && value === "function" && tokens[index + 1] === name &&
    tokens[index + 2] === "(" && tokens[index + 3] === ")",
  )
  if (test === -1) return finding("fixture_test", declaration)
  const testStart = tokens.findIndex((value, index) => index > test && (value === "{" || value === ";"))
  if (testStart < 0 || testStart >= bodyEnd || tokens[testStart] !== "{") return finding("fixture_test", test)
  const testEnd = braceEnd(tokens, testStart)
  const expected = tokensOf(assertion).map(([value]) => value)
  const hasAssertion = (expected[0] === "assert" || expected[0] === "require") && expected.at(-1) === ";" &&
    testEnd - testStart - 1 === expected.length &&
    expected.every((value, index) => value === tokens[testStart + 1 + index])
  return hasAssertion ? undefined : finding("fixture_assertion", test)
}
