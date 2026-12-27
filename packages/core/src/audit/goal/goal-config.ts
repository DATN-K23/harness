/**
 * Cờ của B1 (sinh goal). Mọi cờ ảnh hưởng kết quả đều ghi vào `producer.flags` của goals.json (R1).
 * Plan: project files `plans/b1-goal-plan-chi-tiet.md` mục 3. Các giá trị mặc định dưới đây là đề xuất của plan,
 * chưa được nhóm chốt (câu 11.1–11.7): đổi bằng cờ CLI, không sửa code.
 */
export const TargetingStrategies = ["function", "coverage", "flow"] as const
export type TargetingStrategy = (typeof TargetingStrategies)[number]

export const KnowledgeGroundings = ["none"] as const
export type KnowledgeGrounding = (typeof KnowledgeGroundings)[number]

export interface GoalConfig {
  /** Số hàm điểm vào tối đa được tách bước (Function + Coverage). */
  maxEntries: number
  maxGoalsPerEntry: number
  maxGoalsTotal: number
  /** Mặc định tắt: deployer là bên tin cậy. Đo bật/tắt ở E3 (câu 11.1). */
  includeConstructors: boolean
  deprioritizeAdminOnly: boolean
  /** Số tầng hàm con đưa code vào prompt tách bước của một hàm điểm vào. */
  calleeDepth: number
  calleeTokenCap: number
  /** Số card tối đa trong danh sách "được chọn làm focus" của prompt sinh goal. */
  neighborCap: number
  useGraphs: boolean
  targeting: TargetingStrategy[]
  /** Giai đoạn 1 chưa có RAG: chạy đường dự phòng "không có bug cũ" của proposal. */
  knowledgeGrounding: KnowledgeGrounding
  maxFlows: number
  /** Trần token code của 1 luồng. Thay cho hop limit (sơ đồ modeling để Hop limit màu đỏ). */
  flowTokenCap: number
  /** Tỉ lệ tối đa của maxGoalsTotal dành cho goal theo luồng. */
  flowGoalShare: number
  neutralLint: boolean
  maxRepairAttempts: number
  /** Bài học claim-extraction: model reasoning bị cắt trước JSON ở 2.000 token. */
  maxOutputTokens: number
  /** Trần token cả khâu B1; vượt thì dừng gọi model, ghi `truncated: true`. */
  maxStageTokens: number
  /** Ngôn ngữ của `question`/`action` (câu 11.2). */
  goalLanguage: "en" | "vi"
  temperature: number
  /** Không đổi kết quả: thứ tự đầu ra luôn theo thứ hạng, không theo thứ tự trả về. */
  concurrency: number
}

export const DefaultGoalConfig: Readonly<GoalConfig> = Object.freeze({
  maxEntries: 8,
  maxGoalsPerEntry: 3,
  maxGoalsTotal: 10,
  includeConstructors: false,
  deprioritizeAdminOnly: true,
  calleeDepth: 1,
  calleeTokenCap: 6_000,
  neighborCap: 30,
  useGraphs: true,
  targeting: [...TargetingStrategies],
  knowledgeGrounding: "none",
  maxFlows: 3,
  flowTokenCap: 12_000,
  flowGoalShare: 0.3,
  neutralLint: true,
  maxRepairAttempts: 1,
  maxOutputTokens: 8_192,
  maxStageTokens: 300_000,
  goalLanguage: "en",
  temperature: 0,
  concurrency: 2,
})

const positiveInt = (name: string, value: number, min = 1) => {
  if (!Number.isInteger(value) || value < min) throw new Error(`${name} phải là số nguyên ≥ ${min}`)
}

/** Gộp cờ người dùng với mặc định và kiểm giá trị. Sai thì báo lỗi, không tự sửa. */
export const resolveGoalConfig = (overrides: Partial<GoalConfig> = {}): GoalConfig => {
  const config: GoalConfig = { ...DefaultGoalConfig, targeting: [...DefaultGoalConfig.targeting], ...overrides }
  positiveInt("maxEntries", config.maxEntries)
  positiveInt("maxGoalsPerEntry", config.maxGoalsPerEntry)
  positiveInt("maxGoalsTotal", config.maxGoalsTotal)
  positiveInt("calleeDepth", config.calleeDepth, 0)
  positiveInt("calleeTokenCap", config.calleeTokenCap, 0)
  positiveInt("neighborCap", config.neighborCap)
  positiveInt("maxFlows", config.maxFlows, 0)
  positiveInt("flowTokenCap", config.flowTokenCap)
  positiveInt("maxRepairAttempts", config.maxRepairAttempts, 0)
  positiveInt("maxOutputTokens", config.maxOutputTokens)
  positiveInt("maxStageTokens", config.maxStageTokens)
  positiveInt("concurrency", config.concurrency)
  if (!(config.flowGoalShare >= 0 && config.flowGoalShare <= 1)) throw new Error("flowGoalShare phải trong [0, 1]")
  if (!(config.temperature >= 0 && config.temperature <= 2)) throw new Error("temperature phải trong [0, 2]")
  if (config.targeting.length === 0) throw new Error("targeting cần ít nhất 1 chiến lược")
  for (const t of config.targeting) {
    if (!TargetingStrategies.includes(t)) throw new Error(`targeting không biết: ${t}`)
  }
  if (!config.targeting.includes("function")) throw new Error('targeting phải có "function" (coverage/flow dựa trên nó)')
  if (!KnowledgeGroundings.includes(config.knowledgeGrounding)) {
    throw new Error(`knowledgeGrounding giai đoạn 1 chỉ có "none" (RAG để giai đoạn 2)`)
  }
  if (config.goalLanguage !== "en" && config.goalLanguage !== "vi") throw new Error('goalLanguage là "en" hoặc "vi"')
  config.targeting = TargetingStrategies.filter((t) => config.targeting.includes(t))
  return config
}

/** Cờ dạng phẳng (string/number/boolean) để ghi vào `producer.flags`. */
export const goalConfigFlags = (config: GoalConfig): Record<string, string | number | boolean> => {
  const { targeting, ...rest } = config
  return { ...rest, targeting: targeting.join(",") }
}
