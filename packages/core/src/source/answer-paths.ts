import { createHash } from "node:crypto"

/**
 * Rule R2: the Judge and the audit pipeline must never see findings, labels or scoring data. This is the one list of what
 * such files are called. Two levels, because some names are certain and some also belong to ordinary code:
 *
 * - "answer": folders and files only an answer set uses. Never copied into a snapshot, and a snapshot that has one is refused.
 * - "answer-like": a single file with a generic name (`report.md`, `Score.sol`). The shared ingestion keeps it with a
 *   warning, since it may be the code under audit; the card stage refuses it.
 */
const answerFolder = /(?:^|\/)(?:findings?|judging|judge?ments?|adjudications?|ground[-_ ]?truth|reports?|labels?|answers?|scor(?:es?|ing)|verdicts?)\//i
const answerFile = /(?:^|\/)(?:(?:findings?|judging|judge?ments?|adjudications?|ground[-_ ]?truth|bot[-_ ]?report)\.\w+|cases\.jsonl?|(?:cases|crawl)_log\.md|meta\.json)$/i
const answerLikeFile = /(?:^|\/)(?:reports?|labels?|answers?|scor(?:es?|ing)|verdicts?)\.\w+$/i

const formalReports = [
  "60dc67b52f034b5141577d25d998ce30ba9486b8af6571799bcea7f37c62a6d0", "4873f8bf12338b18b62045ba007442d5324785d9e3204a91b6a83a3e4221eb82",
  "b76601a4cc75ae3450ea98cbf72305cf0b89b1bc1881b089e15384ccb48fcc1a",
]
/**
 * Upstream library files that only look like answers, each reviewed by hand. Both the path and the SHA-256 of the
 * content must match, so nothing else can hide behind these names. Add an entry only after reading the file.
 */
const reviewedLibraryFiles: { path: RegExp; sha256: readonly string[] }[] = [
  { path: /(?:^|\/)lib\/openzeppelin-contracts(?:-upgradeable)?\/certora\/reports\/20(?:21-10|22-03|22-05)\.pdf$/, sha256: formalReports },
  { path: /(?:^|\/)lib\/account-abstraction\/reports\/gas-checker\.txt$/, sha256: ["802e5f4036d7bb18610e9edf4dfe556f8d2903800cb2486b9fb60fde1c828295"] },
  { path: /(?:^|\/)lib\/chainlink\/core\/chains\/evm\/label\/label\.go$/, sha256: ["440f8217fca74db57f6ef72669177214f9fe49d4cb068356d3df7151e95b7814"] },
  { path: /(?:^|\/)lib\/chainlink\/core\/scripts\/chaincli\/handler\/report\.go$/, sha256: ["7ad002b1516f3fe5f6223919540be5f4e1e9f2e4e4cc2b0fb79f9804bab33651"] },
]
const reviewed = (path: string) => reviewedLibraryFiles.find((entry) => entry.path.test(path))

type AnswerLevel = "answer" | "answer-like"
const levelOf = (path: string): AnswerLevel | undefined =>
  answerFolder.test(path) || answerFile.test(path) ? "answer" : answerLikeFile.test(path) ? "answer-like" : undefined

/** By name only, both levels. A reviewed library path is let through here; `findAnswerFiles` checks its content too. */
export const isAnswerPath = (path: string) => reviewed(path) === undefined && levelOf(path) !== undefined

/** Files that must not be read at the given strictness. `bytesOf` is called only for reviewed library paths. */
export const findAnswerFiles = async (
  paths: readonly string[], strictness: AnswerLevel, bytesOf: (path: string) => Uint8Array | Promise<Uint8Array>,
): Promise<string[]> => {
  const found: string[] = []
  for (const path of paths) {
    const level = levelOf(path)
    if (level === undefined || (strictness === "answer" && level === "answer-like")) continue
    const known = reviewed(path)
    if (known === undefined || !known.sha256.includes(createHash("sha256").update(await bytesOf(path)).digest("hex"))) found.push(path)
  }
  return found
}

/** Where answers were found, for messages: a finding's file name can give the bug away, so only its folder is named. */
export const describeAnswerFiles = (paths: readonly string[]) => {
  const places = [...new Set(paths.map((path) => {
    const folder = answerFolder.exec(path)
    return folder ? path.slice(0, folder.index + folder[0].length) : path
  }))].sort()
  return `${paths.length} file(s) in ${places.slice(0, 5).join(", ")}${places.length > 5 ? ", …" : ""}`
}
