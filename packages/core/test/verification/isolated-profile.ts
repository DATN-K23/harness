import { access, readFile, statfs } from "node:fs/promises"
import { networkInterfaces } from "node:os"

export const IsolatedProfileId = "reviewed-fixture-container-v1"

/** Fails closed before the native test starts when the optional acceptance profile is requested. */
export const requireIsolatedProfile = async () => {
  const [status, mounts, pids, memory, cpu, scratch, scorerCanary, dockerSocket] = await Promise.all([
    readFile("/proc/self/status", "utf8"),
    readFile("/proc/self/mountinfo", "utf8"),
    readFile("/sys/fs/cgroup/pids.max", "utf8"),
    readFile("/sys/fs/cgroup/memory.max", "utf8"),
    readFile("/sys/fs/cgroup/cpu.max", "utf8"),
    statfs("/tmp"),
    access("/root/scorer-canary").then(() => true, () => false),
    access("/var/run/docker.sock").then(() => true, () => false),
  ])
  const root = mounts.split("\n").map((line) => line.split(" ")).find((fields) => fields[4] === "/")
  const [quota, period] = cpu.trim().split(/\s+/).map(Number)
  const numericLimit = (value: string, max: number) => Number(value) > 0 && Number(value) <= max
  const isolated = process.getuid?.() === 65532 && /^NoNewPrivs:\s+1$/m.test(status) &&
    /^CapEff:\s+0+$/m.test(status) && root?.[5].split(",").includes("ro") &&
    numericLimit(pids, 64) && numericLimit(memory, 768 * 1024 * 1024) &&
    quota > 0 && period > 0 && quota / period <= 2 &&
    scratch.type === 0x01021994 && scratch.blocks * scratch.bsize <= 64 * 1024 * 1024 &&
    Object.values(networkInterfaces()).flat().every((address) => address?.internal) &&
    !scorerCanary && !dockerSocket &&
    !["DATABASE_URL", "MODEL_API_KEY", "HARNESS_SCORER_CANARY"].some((key) => key in process.env)
  if (!isolated) throw new Error("The reviewed fixture worker did not meet its isolation profile")
}
