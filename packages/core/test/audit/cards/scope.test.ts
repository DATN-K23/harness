import { describe, expect, it } from "bun:test"
import { findCardProjects, groupByProject, projectId, resolveCardScope } from "../../../src/audit/cards/scope"

const files = [
  "app/foundry.toml", "app/src/A.sol", "app/src/mocks/MockA.sol", "app/test/A.t.sol", "app/script/Deploy.s.sol",
  "app/lib/dep/src/Dep.sol", "app/lib/dep/foundry.toml", "other/foundry.toml", "other/src/B.sol",
]
const read = (file: string) => file.endsWith("foundry.toml") ? '[profile.default]\nsrc = "src"\n' : ""
const projects = findCardProjects(files, read)

describe("resolveCardScope", () => {
  it("finds the contest's own projects and not the ones inside lib/", () => {
    expect(projects.map(({ path }) => path).sort()).toEqual(["app", "other"])
  })

  it("infers source files, and says that it guessed", () => {
    const scope = resolveCardScope({ files, projects })
    expect(scope.source).toBe("inferred")
    expect(scope.files).toEqual(["app/src/A.sol", "other/src/B.sol"])
    expect(scope.warnings.join("\n")).toContain("suy đoán")
  })

  it("understands every way to write the source folder in foundry.toml", () => {
    const scopeOf = (src: string, extra: string[]) => {
      const all = ["foundry.toml", "lib/x/src/L.sol", ...extra]
      return resolveCardScope({ files: all, projects: findCardProjects(all, () => `[profile.default]\nsrc = "${src}"\n`) }).files
    }
    for (const src of ["source", "source/", "./source", "./source/"]) expect(scopeOf(src, ["source/A.sol", "contracts/Old.sol"])).toEqual(["source/A.sol"])
    for (const src of [".", "./"]) expect(scopeOf(src, ["A.sol", "math/lib/M.sol", "test/T.sol"])).toEqual(["A.sol", "math/lib/M.sol"])
    expect(scopeOf("./test/", ["test/T.sol", "contracts/A.sol"])).toEqual(["contracts/A.sol"])
  })

  it("prefers scope.txt and accepts ./ and Windows line ends", () => {
    const scope = resolveCardScope({ files, projects, scopeText: "./app/src/A.sol\r\n\r\n" })
    expect(scope).toMatchObject({ source: "scope.txt", files: ["app/src/A.sol"], missing: [], warnings: [] })
  })

  it("reads paths followed by a note, and reports what it cannot find", () => {
    const scope = resolveCardScope({ files, projects, scopeText: "# in scope\n- `app/src/A.sol` (12 lines)\napp/src/Gone.sol\napp/src/\n" })
    expect(scope.files).toEqual(["app/src/A.sol"])
    expect(scope.missing).toEqual(["app/src/", "app/src/Gone.sol"])
  })

  it("counts inferred files the snapshot left out as missing, but not skipped tests", () => {
    const scope = resolveCardScope({ files, projects, skipped: ["app/src/Huge.sol", "app/test/Link.sol"] })
    expect(scope.missing).toEqual(["app/src/Huge.sol"])
    expect(scope.warnings.join("\n")).toContain("không phải 100%")
  })

  it("puts all files outside every project in one group", () => {
    const groups = groupByProject(["app/src/A.sol", "shared/B.sol", "shared/C.sol"], projects)
    expect(groups.map(([project, own]) => [projectId(project.path), own])).toEqual([["app", ["app/src/A.sol"]], [".", ["shared/B.sol", "shared/C.sol"]]])
    expect(projectId("root")).not.toBe(projectId(""))
  })

  it("gives a different digest for a different file list", () => {
    expect(resolveCardScope({ files, projects }).digest).not.toBe(resolveCardScope({ files, projects, scopeText: "app/src/A.sol" }).digest)
  })
})
