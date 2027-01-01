import { describe, expect, test } from "bun:test"
import { mapChatCompletion } from "../src"

const completion = (usage: unknown) => ({
  id: "c", object: "chat.completion", created: 0, model: "m",
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "ok" } }],
  usage,
}) as unknown as Parameters<typeof mapChatCompletion>[0]

describe("provider usage details", () => {
  test("keeps reasoning and cached token counts when the provider reports them", () => {
    const response = mapChatCompletion(completion({
      prompt_tokens: 100, completion_tokens: 20, total_tokens: 120,
      prompt_tokens_details: { cached_tokens: 40 },
      completion_tokens_details: { reasoning_tokens: 7 },
    }), { model: "m" })
    expect(response.usage).toMatchObject({
      promptTokens: 100, completionTokens: 20, totalTokens: 120, reasoningTokens: 7, cachedTokens: 40,
    })
  })

  test("leaves absent or malformed detail counts out instead of fabricating zero", () => {
    const response = mapChatCompletion(completion({
      prompt_tokens: 10, completion_tokens: 2, total_tokens: 12,
      prompt_tokens_details: { cached_tokens: "many" },
      completion_tokens_details: { reasoning_tokens: -1 },
    }), { model: "m" })
    expect("reasoningTokens" in response.usage).toBe(false)
    expect("cachedTokens" in response.usage).toBe(false)
    expect(response.usage).toMatchObject({ promptTokens: 10, completionTokens: 2, totalTokens: 12 })
  })
})
