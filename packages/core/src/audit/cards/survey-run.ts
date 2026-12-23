import { existsSync, readdirSync } from "node:fs"
import * as fs from "node:fs/promises"
import { join, resolve } from "node:path"
import { buildCards } from "./card-builder"
import { CardBuildError } from "./errors"
import type { CardRepoConfig } from "./repo-config"
import { ingestCardSnapshot } from "./snapshot"

export interface CardSurveyOptions {
  dataset: string
  store: string
  toolchainDir: string
  config: Record<string, CardRepoConfig>
  /** Folder for `<contest>.json` files and `summary.json`. */
  out?: string
  only?: string
  signal?: AbortSignal
  onResult?: (result: Record<string, unknown>) => void
}
export interface CardSurveySummary {
  total: number
  succeeded: string[]
  failed: { slug: string; error: string }[]
  /** Not reached because the run was stopped. */
  pending: string[]
  /** Succeeded, but some file of the official scope is missing. Never count these as fully covered. */
  incompleteScope: string[]
}

/** Builds cards for every contest. One failure does not stop the others, but it stays visible in the summary. */
export const runCardSurvey = async (options: CardSurveyOptions): Promise<CardSurveySummary> => {
  const { dataset, onResult = () => {} } = options
  const store = resolve(options.store)
  const out = options.out === undefined ? undefined : resolve(options.out)
  const slugs = readdirSync(dataset).filter((slug) => /^20\d\d-/.test(slug) && slug.includes(options.only ?? "")).sort()
  if (slugs.length === 0) throw new CardBuildError(`No contest matches in ${dataset}`)
  const summary: CardSurveySummary = { total: slugs.length, succeeded: [], failed: [], pending: [...slugs], incompleteScope: [] }
  const save = async () => { if (out) await fs.writeFile(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n") }
  if (out) {
    await fs.mkdir(out, { recursive: true })
    // Results of an earlier run go first, so a contest that fails now has no file rather than an old one.
    for (const slug of slugs) await fs.rm(join(out, `${slug}.json`), { force: true })
    await save()
  }

  const build = async (slug: string) => {
    const sourceDir = resolve(dataset, slug, "src")
    if (!existsSync(sourceDir)) throw new CardBuildError(`${slug} has no src/ folder`)
    const { snapshotId } = await ingestCardSnapshot({ sourceDir, storageDir: store })
    return buildCards({
      storageDir: store, snapshotId, repo: slug, runId: `cards-${slug}`, toolchainDir: options.toolchainDir, config: options.config[slug], signal: options.signal,
    })
  }
  const survey = async (slug: string) => {
    const started = performance.now()
    const seconds = () => Number(((performance.now() - started) / 1000).toFixed(1))
    try {
      const { artifact, coverage, projects } = await build(slug)
      if (out) await fs.writeFile(join(out, `${slug}.json`), JSON.stringify(artifact, null, 2) + "\n")
      summary.succeeded.push(slug)
      if (coverage.files.missing.length > 0) summary.incompleteScope.push(slug)
      const { flags, tools } = artifact.producer
      onResult({ slug, method: artifact.method, scope: flags.scopeSource, cards: artifact.cards.length, coverage, seconds: seconds(), tools, projects, warnings: artifact.warnings })
    } catch (error) {
      if (options.signal?.aborted) return
      summary.failed.push({ slug, error: String(error).slice(0, 600) })
      onResult({ slug, error: String(error).slice(0, 600), seconds: seconds() })
    }
    summary.pending = summary.pending.filter((other) => other !== slug)
  }
  // Slither is single-threaded and takes up to about 1 GB on a large contest, so a few run side by side.
  const queue = [...slugs]
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let slug = queue.shift(); slug !== undefined && !options.signal?.aborted; slug = queue.shift()) await survey(slug)
  }))
  for (const names of [summary.succeeded, summary.incompleteScope]) names.sort()
  summary.failed.sort((a, b) => (a.slug < b.slug ? -1 : 1))
  await save()
  return summary
}
