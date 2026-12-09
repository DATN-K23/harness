import { redactSecrets } from "../util/secrets"

const prohibitedKey = /(?:ground[ ._-]?truth|adjudication|scor(?:e|ing)|label)/i
// Match metadata keys in prose without rejecting ordinary mentions of labels. A `::` is Solidity scope resolution, not a
// key: `TitlesCore::createEdition` contains "score" and used to reject the report.
const prohibitedProseKey = /(?:^|[\s"'\x60{,])["'\x60*_]*[\w-]*(?:ground[ ._-]?truth|adjudication|scor(?:e|ing)|label)[\w-]*["'\x60*_]*[ \t]*:(?!:)/im
const metadataHeadingOrCell = /(?:^[ \t]*#{1,6}[ \t]+|\|[ \t]*)[*_\x60]*(?:ground[ ._-]?truth(?:[ _-]?labels?)?|adjudication(?:[ _-]?report)?|scor(?:e|ing)(?:[ _-]?metadata)?|labels?)[*_\x60]*[ \t]*(?=$|\|)/im
const codeMetadataLine = /^[ \t]*(?:(?:\/\/|\/\*|\*)[ \t]*)?["'\x60*_]*(?:ground[ ._-]?truth(?:[ _-]?labels?)?|adjudication(?:[ _-]?report)?|scor(?:e|ing)(?:[ _-]?metadata)?|labels?)["'\x60*_]*[ \t]*:/im
const codeFences = /(?:^|\n)[ \t]*(\x60{3,}|~{3,})([^\r\n]*)\r?\n([\s\S]*?)^[ \t]*\1[ \t]*(?=\r?$)/gm
const solidityFence = /^(?:solidity|sol|forge)$/i
const credentialAssignment = /(\b(?:api[ _-]?key|password|private[ _-]?key|secret|(?:access[ _-]?|refresh[ _-]?)token|credentials?|authorization)["'\x60*_]*[ \t]*[:=][ \t]*)("(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s,;:<>{}\[\]"'\x60]+)/gi

const hasProhibitedKey = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.some(hasProhibitedKey)
  if (typeof value !== "object" || value === null) return false
  return Object.entries(value).some(([key, child]) => prohibitedKey.test(key) || hasProhibitedKey(child))
}

export const hasProhibitedJudgeMetadata = (report: string): boolean => {
  for (const [, , info, contents] of report.matchAll(codeFences)) {
    const jsonFence = /^json\s*$/i.test(info.trim())
    if (solidityFence.test(info.trim()) && codeMetadataLine.test(contents)) return true
    if (!jsonFence && !/^\s*[\[{]/.test(contents)) continue
    try {
      if (hasProhibitedKey(JSON.parse(contents))) return true
    } catch {
      if (jsonFence) return true
    }
  }
  const prose = report.replace(codeFences, (fence, _marker: string, info: string) =>
    solidityFence.test(info.trim()) ? "\n" : fence,
  )
  return prohibitedProseKey.test(prose) || metadataHeadingOrCell.test(prose)
}

/** Keep report markup and line boundaries for verbatim claim extraction and context replay. */
export const sanitizeJudgeReport = (report: string, secrets: readonly string[] = []): string | undefined => {
  if (hasProhibitedJudgeMetadata(report)) return undefined
  return redactSecrets(report, secrets).replace(credentialAssignment, (match, prefix: string, value: string) => {
    if (/^authorization/i.test(prefix) && /^bearer$/i.test(value)) return match
    const quote = prefix.match(/(["'])[ \t]*:/)?.[1] ?? (value.startsWith('"') || value.startsWith("'") ? value[0] : "")
    return `${prefix}${quote}<redacted>${quote}`
  })
}
