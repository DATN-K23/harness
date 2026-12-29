import { describe, expect, test } from "bun:test"
import { DefaultGoalConfig, goalConfigFlags, resolveGoalConfig } from "../../../src/audit/goal/goal-config"

describe("B1 goal config", () => {
  test("mặc định theo plan mục 3", () => {
    const config = resolveGoalConfig()
    expect(config.maxGoalsTotal).toBe(10)
    expect(config.targeting).toEqual(["function", "coverage", "flow"])
    expect(config.knowledgeGrounding).toBe("none")
    expect(config.includeConstructors).toBe(false)
    expect(DefaultGoalConfig.targeting).toEqual(["function", "coverage", "flow"])
  })

  test("giá trị sai thì báo lỗi, không tự sửa", () => {
    expect(() => resolveGoalConfig({ maxGoalsTotal: 0 })).toThrow("maxGoalsTotal")
    expect(() => resolveGoalConfig({ flowGoalShare: 1.5 })).toThrow("flowGoalShare")
    expect(() => resolveGoalConfig({ targeting: ["coverage"] })).toThrow("function")
    expect(() => resolveGoalConfig({ knowledgeGrounding: "rag" as never })).toThrow("RAG")
    expect(() => resolveGoalConfig({ goalLanguage: "fr" as never })).toThrow("goalLanguage")
  })

  test("targeting giữ thứ tự chuẩn, cờ phẳng để ghi producer.flags", () => {
    const config = resolveGoalConfig({ targeting: ["flow", "function"] })
    expect(config.targeting).toEqual(["function", "flow"])
    const flags = goalConfigFlags(config)
    expect(flags.targeting).toBe("function,flow")
    expect(Object.values(flags).every((v) => ["string", "number", "boolean"].includes(typeof v))).toBe(true)
  })
})
