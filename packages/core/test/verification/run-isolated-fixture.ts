import { cp, mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { createTimeoutSignal } from "../../src/util/timeout-signal"
import { IsolatedProfileId } from "../../src/verification/isolated-profile"

const root = resolve(import.meta.dir, "../../../..")
const DockerBase = "oven/bun:1.3.14@sha256:e10577f0db68676a7024391c6e5cb4b879ebd17188ab750cf10024a6d700e5c4"
const docker = async (args: string[], timeoutMs = 30_000) => {
  const deadline = createTimeoutSignal(timeoutMs)
  try {
    const command = Bun.spawn(["docker", ...args], {
      stdout: "pipe", stderr: "inherit", signal: deadline.signal,
    })
    const [exitCode, stdout] = await Promise.all([command.exited, new Response(command.stdout).text()])
    if (exitCode !== 0 || deadline.signal.aborted) throw new Error(`Docker ${args[0]} failed`)
    return stdout.trim()
  } finally {
    deadline.dispose()
  }
}

const stageTool = async (context: string, name: "forge" | "solc") => {
  const variable = `HARNESS_TEST_${name.toUpperCase()}`
  const path = Bun.env[variable]
  const digest = Bun.env[`${variable}_SHA256`]
  if (!path || !digest || !/^sha256:[0-9a-f]{64}$/.test(digest))
    throw new Error(`Provide ${variable} and its independently verified SHA-256 digest`)
  const bytes = await readFile(path)
  if (`sha256:${createHash("sha256").update(bytes).digest("hex")}` !== digest)
    throw new Error(`Digest mismatch for ${name}`)
  await writeFile(join(context, "approved-tools", name), bytes, { flag: "wx", mode: 0o755 })
  return digest
}

const context = await mkdtemp(join(tmpdir(), "harness-reviewed-profile-"))
const cancel = new AbortController()
const interrupt = () => cancel.abort()
process.once("SIGINT", interrupt)
process.once("SIGTERM", interrupt)
let container: string | undefined
let image: string | undefined
try {
  await mkdir(join(context, "approved-tools"))
  const [forge, solc] = await Promise.all([stageTool(context, "forge"), stageTool(context, "solc")])
  const version = Bun.env.HARNESS_TEST_SOLC_VERSION ?? "0.8.30"
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Invalid solc version")

  const packageManifests = await Promise.all((await readdir(join(root, "packages"))).map(async (name) => {
    const path = `packages/${name}/package.json`
    return await Bun.file(join(root, path)).exists() ? [path] : []
  }))
  const manifests = ["package.json", "bun.lock", "bunfig.toml", "tsconfig.json", ...packageManifests.flat()]
  const sources = [
    "packages/protocol/src", "packages/core/src", "packages/cli/src",
    "packages/schema/src", "packages/server/src", "packages/llm/src",
    "packages/cli/test/reviewed-fixture-command.test.ts",
    "packages/cli/test/reviewed-fixture-static-control.ts",
    "packages/core/test/execution/local-execution.test.ts",
    "packages/core/test/verification/foundry-fixture.test.ts",
    "packages/core/test/verification/foundry-result.test.ts",
  ]
  for (const [directory, paths] of [["manifests", manifests], ["repo", sources]] as const) {
    for (const path of paths) {
      const target = join(context, directory, path)
      await mkdir(dirname(target), { recursive: true })
      await cp(join(root, path), target, { recursive: true })
    }
  }
  await writeFile(join(context, "Dockerfile"), `FROM ${DockerBase}
WORKDIR /app
COPY manifests/ /app/
RUN bun install --frozen-lockfile --ignore-scripts && \\
    printf synthetic > /root/scorer-canary && chmod 0600 /root/scorer-canary
COPY repo/ /app/
COPY approved-tools/ /usr/local/lib/harness-fixture/
ENTRYPOINT ["bun"]
`)
  const tag = `harness-reviewed-fixture:${randomUUID()}`
  await docker(["build", "--progress=plain", "--tag", tag, context], 180_000)
  image = tag
  cancel.signal.throwIfAborted()
  container = await docker([
    "create", "--pull", "never", "--init", "--read-only", "--network", "none",
    "--user", "65532:65532", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--pids-limit", "64", "--memory", "768m", "--memory-swap", "768m", "--cpus", "2",
    "--tmpfs", "/tmp:rw,noexec,nodev,nosuid,size=64m",
    "--env", `HARNESS_TEST_ISOLATED_PROFILE=${IsolatedProfileId}`,
    "--env", "HARNESS_TEST_FORGE=/usr/local/lib/harness-fixture/forge", "--env", `HARNESS_TEST_FORGE_SHA256=${forge}`,
    "--env", "HARNESS_TEST_SOLC=/usr/local/lib/harness-fixture/solc", "--env", `HARNESS_TEST_SOLC_SHA256=${solc}`,
    "--env", `HARNESS_TEST_SOLC_VERSION=${version}`,
    image, "test", "--cwd", "packages/core", "test/execution/local-execution.test.ts",
    "test/verification/foundry-fixture.test.ts", "test/verification/foundry-result.test.ts",
    "../cli/test/reviewed-fixture-command.test.ts",
  ])
  const deadline = createTimeoutSignal(120_000)
  try {
    const result = Bun.spawn(["docker", "start", "--attach", container], {
      stdout: "inherit", stderr: "inherit", signal: AbortSignal.any([cancel.signal, deadline.signal]),
    })
    if (await result.exited !== 0) process.exitCode = 1
  } finally {
    deadline.dispose()
  }
} finally {
  process.off("SIGINT", interrupt)
  process.off("SIGTERM", interrupt)
  try {
    if (container) await docker(["rm", "--force", container])
  } finally {
    try {
      if (image) await docker(["image", "rm", image])
    } finally {
      await rm(context, { recursive: true, force: true })
    }
  }
}
