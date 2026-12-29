import { rename, writeFile } from "node:fs/promises"
import type { ModelGatewayPort } from "@harness/protocol"

/**
 * Replaces a JSON file in one move, so nobody reads half of it. On Windows a virus scanner or indexer may hold the file
 * for a moment and the move fails with EPERM; giving up then would lose a result that has been paid for.
 */
export const writeWhole = async (file: string, value: unknown) => {
  await writeFile(`${file}.tmp`, JSON.stringify(value, null, 2) + "\n")
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(`${file}.tmp`, file)
    } catch (error) {
      if (attempt === 6 || !["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error
      await Bun.sleep(50 * attempt)
    }
  }
}

/** Ends the running call when `signal` aborts and sends no further one. */
export const abortable = (gateway: ModelGatewayPort, signal: AbortSignal): ModelGatewayPort => ({
  executeAttempt: (request, own) => gateway.executeAttempt(request, own === undefined ? signal : AbortSignal.any([own, signal])),
})
