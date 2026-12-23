import { isAbsolute, posix } from "node:path"
import { readFoundryProfile } from "../../verification/contest-detect"
import type { CardProject } from "./scope"

/** Import remappings the way Foundry finds them: guessed from lib/, overridden by the project's own lists. */
const discover = (project: CardProject, files: readonly string[], read: (file: string) => string, npm: string | undefined) => {
  const exists = (path: string) => files.some((file) => file === path || file.startsWith(path.endsWith("/") ? path : `${path}/`))
  const profile = project.foundryToml === undefined ? {} : readFoundryProfile(project.foundryToml)
  const found = new Map<string, string>()
  // Two libraries may ship the same dependency. Foundry takes the copy nearest the project root, so types stay one type.
  const offer = (key: string, target: string) => {
    const current = found.get(key)
    if (current === undefined || target.split("/").length < current.split("/").length) found.set(key, target)
  }
  const guess = (libs: string, depth: number) => {
    const names = [...new Set(files.filter((file) => file.startsWith(`${libs}/`)).map((file) => file.slice(libs.length + 1).split("/")).filter((p) => p.length > 1).map(([name]) => name))]
    for (const name of names) {
      const root = `${libs}/${name}`
      const target = ["src", "contracts"].map((dir) => `${root}/${dir}`).find(exists) ?? root
      offer(`${name}/`, `${target}/`)
      if (files.includes(`${root}/foundry.toml`)) own(readFoundryProfile(read(`${root}/foundry.toml`)).remappings ?? [], root, false)
      if (files.includes(`${root}/remappings.txt`)) own(read(`${root}/remappings.txt`).split(/\r?\n/), root, false)
    }
    if (depth < 3) for (const name of names) guess(`${libs}/${name}/lib`, depth + 1)
  }
  const own = (lines: readonly string[], base: string, override: boolean) => {
    for (const line of lines.map((text) => text.trim()).filter((text) => text.includes("="))) {
      const at = line.indexOf("=")
      const key = line.slice(0, at)
      const written = line.slice(at + 1)
      const slash = written.endsWith("/") ? "/" : ""
      const target = posix.normalize(posix.join(base || ".", written)).replace(/\/$/, "")
      const inNpm = npm !== undefined ? /(?:^|\/)node_modules(?:\/(.*))?$/.exec(target) : null
      const mapped = inNpm ? (inNpm[1] ? `${npm}/${inNpm[1]}` : npm!) : target
      if (isAbsolute(written) || mapped.startsWith("..") || (!inNpm && !exists(mapped))) continue
      if (override) found.set(key, mapped + slash)
      else offer(key, mapped + slash)
    }
  }
  for (const lib of profile.libs ?? ["lib"]) if (!lib.includes("node_modules")) guess(posix.join(project.path, lib), 0)
  if (npm !== undefined) found.set("node_modules/", `${npm}/`)
  return { found, own, profile, exists }
}

/** Every remapping solc needs for one project, with targets relative to the snapshot root. */
export const projectRemappings = (input: {
  project: CardProject; files: readonly string[]; read: (file: string) => string
  /** Where the prepared libraries are staged, and which packages they hold. */
  npm?: { dir: string; packages: readonly string[] }
  extra: readonly string[]
}) => {
  const { project, files, read, npm } = input
  const { found, own: apply, profile, exists } = discover(project, files, read, npm?.dir)
  apply(profile.remappings ?? [], project.path, true)
  const listed = posix.join(project.path || ".", "remappings.txt")
  if (files.includes(listed)) apply(read(listed).split(/\r?\n/), project.path, true)
  for (const name of npm?.packages ?? []) if (!found.has(`${name}/`)) found.set(`${name}/`, `${npm!.dir}/${name}/`)
  // `import "src/A.sol"` is relative to the project, while source names here are relative to the snapshot root.
  if (project.path !== "") for (const dir of ["src", "contracts", "lib", "test", "interfaces"])
    if (!found.has(`${dir}/`) && exists(`${project.path}/${dir}`)) found.set(`${dir}/`, `${project.path}/${dir}/`)
  apply(input.extra, "", true)
  // solc remaps resolved relative imports too. A remapping named like the project's own folder would then catch its files.
  if (project.path !== "" && [...found.keys()].some((key) => `${project.path}/`.startsWith(key)))
    for (const dir of new Set(files.filter((file) => file.startsWith(`${project.path}/`)).map((file) => file.slice(project.path.length + 1).split("/")[0])))
      found.set(`${project.path}/${dir}`, `${project.path}/${dir}`)
  return { remappings: [...found].map(([key, target]) => `${key}=${target}`), profile }
}
