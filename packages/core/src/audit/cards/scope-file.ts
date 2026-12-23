import * as fs from "node:fs/promises"
import { resolve } from "node:path"
import { isAnswerPath, readPlainFile } from "../../source"
import { CardBuildError } from "./errors"
import { bytesSha256 } from "./toolchain"

export interface ScopeOverride { text: string; digest: string }
const MaxBytes = 256 * 1024

/**
 * Reads a scope list from outside the snapshot. The snapshot checks do not cover this file, so it gets its own: no
 * answer folder (also behind a link), an optional expected digest, and errors that never repeat what the file says.
 */
export const readScopeOverride = async (path: string, expectedDigest?: string): Promise<ScopeOverride> => {
  const given = resolve(path)
  const refuseAnswer = (candidate: string) => {
    if (isAnswerPath(candidate)) throw new CardBuildError("The scope file is in a place that may hold dataset answers, refusing to read it (R2)")
  }
  refuseAnswer(given)
  const real = await fs.realpath(given).catch(() => { throw new CardBuildError("The scope file does not exist") })
  refuseAnswer(real)
  const size = (await fs.lstat(real)).size
  if (size > MaxBytes) throw new CardBuildError(`The scope file is larger than ${MaxBytes} bytes`)
  const text = await readPlainFile(real).catch(() => { throw new CardBuildError("The scope file is not a readable regular file") })
  const digest = `sha256:${bytesSha256(Buffer.from(text))}`
  if (expectedDigest !== undefined && expectedDigest !== digest) throw new CardBuildError(`The scope file has digest ${digest}, expected ${expectedDigest}`)
  return { text, digest }
}
