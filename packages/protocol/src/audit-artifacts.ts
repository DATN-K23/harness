/**
 * Định dạng file chung giữa 5 phần của Audit Mode giai đoạn 1 (Card, Graph, B1, B2, B3).
 * Plan: docs/audit/audit-phase-1-plan.md. Điểm phải làm đúng: docs/audit/audit-phase-1-notes.md.
 *
 * Luồng file trong runs/<runId>/:
 *   cards.json (Card) -> graphs.json (Graph) -> goals.json (B1) -> bundles.json (B2) -> findings.json (B3)
 *
 * LƯU Ý CHUNG (đọc trước khi sửa file này)
 * 1. Đây là giao kèo của cả nhóm. Ai đổi một trường phải báo cả 5 người và tăng `schemaVersion`.
 * 2. Mã card (`CardId`) là quy ước duy nhất bắt buộc. Chỉ phần Card tạo mã; phần khác chỉ được dùng lại mã có thật
 *    trong cards.json. `checkAuditArtifactLinks` bắt mọi mã không tồn tại.
 * 3. R2: không file nào ở đây được chứa dữ liệu dataset (cases.json, nhãn, điểm chấm, `assumptions`). Mọi schema chạy
 *    `forbiddenKeyPaths` giống trajectory event, nên KHÔNG đặt tên trường là `label`, `labels`, `score`, `token`,
 *    `secret`… (sẽ bị từ chối). Dùng `title`, `rank`, `tokenEstimate` thay thế. Kết quả chấm ghi ở file riêng của scorer.
 * 4. R1: mỗi file có `producer` ghi phần nào tạo ra, model nào, cờ nào. Tuỳ chọn mới ảnh hưởng kết quả phải vào `flags`.
 * 5. Số dòng đếm từ 1, gồm cả dòng cuối. Đường dẫn file là đường dẫn tương đối từ gốc repo, dùng `/`, như `locators`
 *    của dataset (vd `src/Lottery.sol:133-142`).
 */
import { z } from "zod"
import { forbiddenKeyPaths } from "./events"

export const AuditSchemaVersion = 1

/**
 * Mã card: `<file>:<Contract>.<tên>(<kiểu tham số>)`, `<file>:<Contract>.<modifier>` hoặc `<file>:<Contract>#header`.
 * Vd `src/Vault.sol:Vault.withdraw(uint256,address)`. Constructor là `Contract.constructor(...)`, fallback/receive là
 * `Contract.fallback()`/`Contract.receive()`. Phần `tên(kiểu)` lấy đúng `solidity_signature` của Slither (struct thành
 * tuple, không có dấu cách), để hai hàm trùng tên (overload) có mã khác nhau và cùng một hàm luôn ra cùng một mã.
 */
export const CardIdSchema = z
  .string()
  .regex(/^[^:\s]+\.sol:[A-Za-z_$][A-Za-z0-9_$]*(#header|\.[A-Za-z_$][A-Za-z0-9_$]*(\([^\s]*\))?)$/, "mã card sai quy ước")
export type CardId = z.infer<typeof CardIdSchema>

/**
 * Tên dạng `Contract.tên`, đúng như `target_entrypoint`, `required_functions`, `symbols` của dataset. Dùng để chấm điểm
 * (B1 vùng code, B2 required_recall/noise) và cho biến state (`Vault.balances`). Contract là contract KHAI BÁO ra hàm
 * hay biến, không phải contract con kế thừa (dataset viết `LotterySetup.expectedPayout`, không phải `Lottery.…`).
 */
export const SymbolSchema = z.string().regex(/^[A-Za-z_$][A-Za-z0-9_$]*\.[A-Za-z_$][A-Za-z0-9_$]*$/, "phải là Contract.tên")

const RelPathSchema = z
  .string()
  .min(1)
  .refine((p) => !p.startsWith("/") && !p.includes("\\") && !p.split("/").includes(".."), "đường dẫn tương đối, dùng /")

const LineSpanFields = { startLine: z.number().int().min(1), endLine: z.number().int().min(1) }
const lineSpanOk = (v: { startLine: number; endLine: number }) => v.endLine >= v.startLine

/** Phần nào tạo ra file, bằng model nào, với cờ nào (R1). Card không gọi model nên để trống `model`. */
export const ProducerSchema = z
  .object({
    stage: z.enum(["card", "graph", "goal", "gather", "hypo"]),
    model: z.string().min(1).optional(),
    flags: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
    tools: z.record(z.string(), z.string()).optional(),
  })
  .strict()

const fileHeader = (stage: z.infer<typeof ProducerSchema>["stage"]) => ({
  schemaVersion: z.literal(AuditSchemaVersion),
  runId: z.string().min(1),
  /** Snapshot chỉ chứa code của contest. B3 và Judge phải mở đúng snapshot này; mọi file trong một lần chạy dùng chung. */
  snapshotId: z.string().min(1),
  repo: z.string().min(1),
  producer: ProducerSchema.refine((p) => p.stage === stage, `producer.stage phải là "${stage}"`),
})

/** R2: chặn nhãn, điểm chấm, khoá bí mật ở mọi độ sâu, giống TrajectoryEventSchema. */
const rejectForbiddenKeys = (value: unknown, ctx: z.RefinementCtx) => {
  for (const path of forbiddenKeyPaths(value)) {
    ctx.addIssue({ code: "custom", path, message: "không được chứa nhãn, điểm chấm hay khoá bí mật (R2)" })
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// 1. cards.json — phần Card (Quang Vinh). Không gọi model.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Một card = nguyên 1 hàm, 1 modifier, hoặc phần đầu 1 contract.
 * - `code` phải trùng y các dòng `startLine..endLine` trong file. `startLine` là dòng có chữ `function`/`modifier`/
 *   `contract` (không tính comment NatSpec phía trên), để khớp `locators` của dataset.
 * - `modifiers`: mã card của modifier trong phạm vi bọc hàm, theo thứ tự viết.
 * - `modifierNames`: TÊN mọi modifier bọc hàm, kể cả modifier ngoài phạm vi (`onlyOwner`, `nonReentrant` của
 *   OpenZeppelin), theo thứ tự viết, không kèm tham số. B3 đọc trường này; modifier có card thì mã của nó cũng nằm
 *   trong `modifiers`. Modifier ngoài phạm vi không được đẩy vào `calls`.
 * - `readsState`/`writesState`: lấy từ Slither, dạng `Contract.biến` theo contract khai báo. Cần CẢ HAI (proposal chỉ
 *   có writes) vì B2 kéo code theo biến state.
 * - `calls`: hàm trong phạm vi được gọi (mã card). `externalCalls`: gọi ra ngoài phạm vi hoặc qua interface,
 *   dạng `IERC20.transfer` (không có card, dataset gọi là `external_functions`).
 * - Card `header`: dòng kế thừa, struct, enum, event, error và khai báo biến state, tới trước hàm đầu tiên.
 *   Biến state khai báo ở đây ghi vào `declaresState`.
 */
export const CardSchema = z
  .object({
    id: CardIdSchema,
    kind: z.enum(["function", "modifier", "header"]),
    symbol: SymbolSchema.optional(),
    contract: z.string().min(1),
    file: RelPathSchema,
    ...LineSpanFields,
    code: z.string().min(1),
    visibility: z.enum(["external", "public", "internal", "private"]).optional(),
    mutability: z.enum(["view", "pure", "payable", "nonpayable"]).optional(),
    modifiers: z.array(CardIdSchema).default([]),
    modifierNames: z.array(z.string().min(1)).default([]),
    readsState: z.array(SymbolSchema).default([]),
    writesState: z.array(SymbolSchema).default([]),
    declaresState: z.array(SymbolSchema).default([]),
    calls: z.array(CardIdSchema).default([]),
    externalCalls: z.array(z.string().min(1)).default([]),
    inheritedBy: z.array(z.string().min(1)).default([]),
    tokenEstimate: z.number().int().min(0),
  })
  .strict()
  .refine(lineSpanOk, { message: "endLine < startLine", path: ["endLine"] })
  .refine((c) => c.id.startsWith(`${c.file}:${c.contract}`), { message: "id phải bắt đầu bằng file:contract", path: ["id"] })
  .refine((c) => c.kind === "header" || c.symbol !== undefined, { message: "hàm và modifier cần symbol", path: ["symbol"] })
  .refine(
    (c) =>
      c.modifiers.every((id) => {
        const name = id.slice(id.lastIndexOf(".") + 1).replace(/\(.*$/, "")
        return c.modifierNames.includes(name)
      }),
    { message: "modifierNames phải ghi tên của mọi modifier trong modifiers", path: ["modifierNames"] },
  )
export type Card = z.infer<typeof CardSchema>

/**
 * `method: "text"` khi Slither không compile được: card cắt theo chữ, `readsState`/`writesState` có thể rỗng.
 * Text mode không được im lặng: bắt buộc có `warnings` và `producer.flags.textFallback: true` để B3 hạ confidence.
 */
export const CardsFileSchema = z
  .object({
    ...fileHeader("card"),
    method: z.enum(["slither", "text"]),
    warnings: z.array(z.string()).default([]),
    cards: z.array(CardSchema).min(1),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (f.method !== "text") return
    if (f.warnings.length === 0) {
      ctx.addIssue({ code: "custom", path: ["warnings"], message: 'method "text" bắt buộc có cảnh báo, không được im lặng' })
    }
    if (f.producer.flags.textFallback !== true) {
      ctx.addIssue({ code: "custom", path: ["producer", "flags", "textFallback"], message: 'method "text" cần producer.flags.textFallback = true' })
    }
  })
  .superRefine(rejectForbiddenKeys)
export type CardsFile = z.infer<typeof CardsFileSchema>

// ---------------------------------------------------------------------------------------------------------------------
// 2. graphs.json — phần Graph (Bảo An). Theo GraphDiscovery + DynamicNode/DynamicEdge của Hound.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Nút của bản đồ. Hound gọi `source_refs`; ở đây là `cardIds` và BẮT BUỘC có ít nhất 1 mã card có thật (Hound gốc có
 * 59% nút không có căn cứ). Nút chỉ mô tả hệ thống: không ghi nhận xét lỗi (Hound cũng để trống observations khi dựng).
 * Không dùng tên trường `label` (bị chặn R2), dùng `title`.
 */
export const GraphNodeSchema = z
  .object({
    id: z.string().min(1),
    type: z.string().min(1),
    title: z.string().min(1),
    description: z.string().optional(),
    cardIds: z.array(CardIdSchema).min(1),
  })
  .strict()

/** Cạnh có loại rõ ràng (`guarded_by`, `mints`, `transfers`, `writes`…). `cardIds` là code làm chứng cho cạnh. */
export const GraphEdgeSchema = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
    type: z.string().min(1),
    cardIds: z.array(CardIdSchema).default([]),
  })
  .strict()

/** Bản đồ đầu tiên luôn là `SystemArchitecture`; các bản đồ khác phải là góc nhìn khác nhau. */
export const GraphSchema = z
  .object({
    name: z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/),
    focus: z.string().min(1),
    nodes: z.array(GraphNodeSchema).min(1),
    edges: z.array(GraphEdgeSchema).default([]),
  })
  .strict()
  .superRefine((g, ctx) => {
    const ids = new Set(g.nodes.map((n) => n.id))
    if (ids.size !== g.nodes.length) ctx.addIssue({ code: "custom", path: ["nodes"], message: "trùng id nút" })
    g.edges.forEach((e, i) => {
      if (!ids.has(e.from) || !ids.has(e.to)) ctx.addIssue({ code: "custom", path: ["edges", i], message: "cạnh trỏ tới nút không có" })
    })
  })
export type Graph = z.infer<typeof GraphSchema>

export const GraphsFileSchema = z
  .object({
    ...fileHeader("graph"),
    graphs: z.array(GraphSchema).min(1),
  })
  .strict()
  .refine((f) => f.graphs[0]?.name === "SystemArchitecture", { message: "bản đồ đầu phải là SystemArchitecture", path: ["graphs", 0, "name"] })
  .refine((f) => new Set(f.graphs.map((g) => g.name)).size === f.graphs.length, { message: "trùng tên bản đồ", path: ["graphs"] })
  .superRefine(rejectForbiddenKeys)
export type GraphsFile = z.infer<typeof GraphsFileSchema>

// ---------------------------------------------------------------------------------------------------------------------
// 3. goals.json — phần B1 (Thế Vinh). Theo ExecutionStep + goal JSON trong proposal mục 3.4.
// ---------------------------------------------------------------------------------------------------------------------

export const StepKinds = ["Validation", "OracleRead", "Arithmetic", "TokenTransfer", "StateWrite", "ExternalCall", "AccessControl", "Other"] as const

/**
 * Một bước của hàm điểm vào. `action` chỉ mô tả code làm gì, KHÔNG đoán lỗi, viết bằng từ chung (không tên biến riêng)
 * để sau này RAG khớp được với bug cũ. Tên biến/hàm thật để ở `stateReads`/`stateWrites`/`calls`.
 */
export const ExecutionStepSchema = z
  .object({
    n: z.number().int().min(1),
    ...LineSpanFields,
    action: z.string().min(1),
    kind: z.enum(StepKinds),
    stateReads: z.array(SymbolSchema).default([]),
    stateWrites: z.array(SymbolSchema).default([]),
    calls: z.array(z.string().min(1)).default([]),
    guards: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .refine(lineSpanOk, { message: "endLine < startLine", path: ["endLine"] })

/**
 * Bug cũ gắn vào goal (proposal gọi là MergedBugPrior). Giai đoạn 1 chưa có RAG nên luôn là mảng rỗng.
 * R2: `sourceBugIds` không bao giờ được là finding của 22 contest trong dataset.
 */
export const BugPriorSchema = z
  .object({
    bugClass: z.string().min(1),
    matchedSteps: z.array(z.number().int().min(1)).min(1),
    preconditions: z.array(z.string()).default([]),
    mechanism: z.string().min(1),
    sourceBugIds: z.array(z.string().min(1)).min(1),
  })
  .strict()

/**
 * Một goal = một nghi vấn kiểm được, chưa có bằng chứng khai thác.
 * - `focusCardIds`: điểm xuất phát của B2, phải có `entryCardId`. Chấm B1 bằng cách so symbol của các card này với
 *   `target_entrypoint`/`required_functions` (trùng vùng code), không so câu chữ với `goal` của dataset.
 * - `targetSteps`: số `n` của các bước liên quan.
 * - `graphNames`: bản đồ nên hỏi ở B2 (rỗng = hỏi tất cả).
 */
export const GoalSchema = z
  .object({
    id: z.string().regex(/^G-\d{2,}$/),
    entryCardId: CardIdSchema,
    steps: z.array(ExecutionStepSchema).min(1).max(10),
    question: z.string().min(1),
    targetSteps: z.array(z.number().int().min(1)).min(1),
    focusCardIds: z.array(CardIdSchema).min(1),
    graphNames: z.array(z.string().min(1)).default([]),
    priors: z.array(BugPriorSchema).default([]),
  })
  .strict()
  .superRefine((g, ctx) => {
    const ns = new Set(g.steps.map((s) => s.n))
    g.targetSteps.forEach((n, i) => {
      if (!ns.has(n)) ctx.addIssue({ code: "custom", path: ["targetSteps", i], message: "bước không có trong steps" })
    })
    if (!g.focusCardIds.includes(g.entryCardId)) ctx.addIssue({ code: "custom", path: ["focusCardIds"], message: "phải chứa entryCardId" })
  })
export type Goal = z.infer<typeof GoalSchema>

export const GoalsFileSchema = z
  .object({
    ...fileHeader("goal"),
    goals: z.array(GoalSchema),
  })
  .strict()
  .refine((f) => new Set(f.goals.map((g) => g.id)).size === f.goals.length, { message: "trùng id goal", path: ["goals"] })
  .superRefine(rejectForbiddenKeys)
export type GoalsFile = z.infer<typeof GoalsFileSchema>

// ---------------------------------------------------------------------------------------------------------------------
// 4. bundles.json — phần B2 (Đức Toàn). Theo Scatter-Gather + VN-RRF + State-Pivot + knapsack (proposal mục 4–5).
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Lý do card được chọn. Giai đoạn 2 dùng để biết nguồn nào có ích.
 * - `focus`: có trong `focusCardIds` của goal. `graph`: bản đồ `graph` đề cử ở hạng `rank` (1 = cao nhất).
 * - `state`: kéo theo biến `stateVar`. `modifier`: modifier của card đã chọn. `header`: phần đầu contract của card đã chọn.
 * Không ghi điểm số thực (tên `score` bị chặn R2, và proposal cũng khuyên dùng hạng thay cho điểm).
 */
export const BundleReasonSchema = z.discriminatedUnion("source", [
  z.object({ source: z.literal("focus") }).strict(),
  z.object({ source: z.literal("graph"), graph: z.string().min(1), nodeId: z.string().min(1), rank: z.number().int().min(1) }).strict(),
  z.object({ source: z.literal("state"), stateVar: SymbolSchema, role: z.enum(["writer", "reader", "guard"]) }).strict(),
  z.object({ source: z.literal("modifier") }).strict(),
  z.object({ source: z.literal("header") }).strict(),
])

export const BundleCardSchema = z
  .object({ id: CardIdSchema, why: z.array(BundleReasonSchema).min(1) })
  .strict()

/** Bảng biến state (proposal gọi là ma trận State-Pivot): biến nào, card nào ghi, đọc, bảo vệ. */
export const StateTableRowSchema = z
  .object({
    stateVar: SymbolSchema,
    writers: z.array(CardIdSchema).default([]),
    readers: z.array(CardIdSchema).default([]),
    guards: z.array(CardIdSchema).default([]),
  })
  .strict()

/**
 * Bundle không chép code; B3 lấy code từ cards.json theo `id`. `tokenEstimate` là tổng `tokenEstimate` các card và
 * phải ≤ `tokenBudget` (cờ R1, nhỏ hơn cửa sổ model B3 trừ prompt).
 */
export const BundleSchema = z
  .object({
    goalId: z.string().regex(/^G-\d{2,}$/),
    cards: z.array(BundleCardSchema).min(1),
    stateTable: z.array(StateTableRowSchema).default([]),
    tokenEstimate: z.number().int().min(0),
    tokenBudget: z.number().int().min(1),
  })
  .strict()
  .refine((b) => b.tokenEstimate <= b.tokenBudget, { message: "vượt ngân sách token", path: ["tokenEstimate"] })
  .refine((b) => new Set(b.cards.map((c) => c.id)).size === b.cards.length, { message: "trùng card trong bundle", path: ["cards"] })
export type Bundle = z.infer<typeof BundleSchema>

export const BundlesFileSchema = z
  .object({
    ...fileHeader("gather"),
    bundles: z.array(BundleSchema),
  })
  .strict()
  .superRefine(rejectForbiddenKeys)
export type BundlesFile = z.infer<typeof BundlesFileSchema>

// ---------------------------------------------------------------------------------------------------------------------
// 5. findings.json — phần B3 (Nhật Đạt). Trường giống AuditFinding (core/src/audit/audit-report.ts) + phần nối Judge.
// ---------------------------------------------------------------------------------------------------------------------

export const FindingEvidenceSchema = z
  .object({
    filePath: RelPathSchema,
    ...LineSpanFields,
    explanation: z.string().min(1),
  })
  .strict()
  .refine(lineSpanOk, { message: "endLine < startLine", path: ["endLine"] })

/** Judge chỉ đọc target từ dòng `Target: Contract.hàm`, không đọc heading `## Target`. */
const reportKeyValues = (report: string, key: string): string[] => {
  const pattern = new RegExp(`^\\s*(?:[-*]\\s+)?\\*{0,2}${key}\\*{0,2}\\s*:\\s*(\\S.*)$`, "i")
  return report.split(/\r?\n/).flatMap((line) => {
    const match = pattern.exec(line)
    return match ? [match[1]!.trim().replace(/^`+|`+$/g, "").trim()] : []
  })
}

/** `SnapshotIngestion` từ chối report lớn hơn 64.000 byte; contract phải chặn cùng ngưỡng để B3 không tạo file Judge bỏ. */
const ReportMaxBytes = 64_000
const reportBytes = (report: string) => new TextEncoder().encode(report).byteLength

/**
 * - `severity`: đầu ra chính chỉ HIGH/MEDIUM (Audit đo trên H/M); Low trở xuống không ghi vào file này.
 * - `targetSymbols`: hàm bị nhắm dạng `Contract.hàm` (đúng dạng Judge đọc được và dataset dùng).
 * - `citesEvidence`: dòng phải nằm trong một card cùng file (checkAuditArtifactLinks kiểm).
 * - `reportMarkdown`: bản đưa cho Judge (CandidateFinding.reportMarkdown). Đúng mẫu `Target: Contract.hàm`,
 *   `Root cause: ...`, `Attack scenario: ...` hoặc `Impact: ...`; tối đa 64.000 byte UTF-8. Dòng `Target:` phải khớp
 *   đúng `targetSymbols`; thiếu hoặc dùng heading `## Target` thì Judge không tách được claim.
 * - `judge`: Judge gắn sau. Giai đoạn 1 CHỈ gắn, không xoá finding (Judge mới bắt được 2/10 ca invalid ở bản val).
 * - `extraCardIds`: card B3 tự đọc thêm ngoài bundle, để biết B2 thiếu gì.
 */
export const AuditFindingRecordSchema = z
  .object({
    findingId: z.string().regex(/^F-\d{2,}$/),
    goalIds: z.array(z.string().regex(/^G-\d{2,}$/)).min(1),
    title: z.string().min(1),
    severity: z.enum(["HIGH", "MEDIUM"]),
    confidence: z.enum(["HIGH", "MEDIUM", "LOW"]),
    targetSymbols: z.array(SymbolSchema).min(1),
    rootCause: z.string().min(1),
    attack: z.string().default(""),
    impact: z.string().default(""),
    citesEvidence: z.array(FindingEvidenceSchema).min(1),
    extraCardIds: z.array(CardIdSchema).default([]),
    reportMarkdown: z.string().trim().min(1).max(100_000),
    judge: z
      .object({ runId: z.string().min(1), verdict: z.enum(["valid", "invalid", "unverified"]), severity: z.string().optional() })
      .strict()
      .optional(),
  })
  .strict()
  .refine((f) => f.attack.trim() !== "" || f.impact.trim() !== "", { message: "cần attack hoặc impact", path: ["attack"] })
  .superRefine((f, ctx) => {
    if (reportBytes(f.reportMarkdown) > ReportMaxBytes) {
      ctx.addIssue({ code: "custom", path: ["reportMarkdown"], message: `report vượt ${ReportMaxBytes} byte UTF-8` })
    }
    const reported = new Set(reportKeyValues(f.reportMarkdown, "Target"))
    for (const symbol of f.targetSymbols) {
      if (!reported.has(symbol)) ctx.addIssue({ code: "custom", path: ["reportMarkdown"], message: `thiếu dòng Target: ${symbol}` })
    }
    for (const symbol of reported) {
      if (!f.targetSymbols.includes(symbol)) ctx.addIssue({ code: "custom", path: ["reportMarkdown"], message: `Target: ${symbol} không có trong targetSymbols` })
    }
    if (reportKeyValues(f.reportMarkdown, "Root cause").length === 0) {
      ctx.addIssue({ code: "custom", path: ["reportMarkdown"], message: "thiếu dòng Root cause:" })
    }
    if (reportKeyValues(f.reportMarkdown, "Attack scenario").length === 0 && reportKeyValues(f.reportMarkdown, "Impact").length === 0) {
      ctx.addIssue({ code: "custom", path: ["reportMarkdown"], message: "thiếu dòng Attack scenario: hoặc Impact:" })
    }
  })
export type AuditFindingRecord = z.infer<typeof AuditFindingRecordSchema>

export const FindingsFileSchema = z
  .object({
    ...fileHeader("hypo"),
    findings: z.array(AuditFindingRecordSchema),
  })
  .strict()
  .refine((f) => new Set(f.findings.map((x) => x.findingId)).size === f.findings.length, { message: "trùng findingId", path: ["findings"] })
  .superRefine(rejectForbiddenKeys)
export type FindingsFile = z.infer<typeof FindingsFileSchema>

// ---------------------------------------------------------------------------------------------------------------------
// Kiểm tra nối giữa các file: mọi mã card, tên bản đồ, goal được nhắc tới phải có thật ở file đứng trước.
// ---------------------------------------------------------------------------------------------------------------------

export interface AuditArtifacts {
  cards: CardsFile
  graphs?: GraphsFile
  goals?: GoalsFile
  bundles?: BundlesFile
  findings?: FindingsFile
}

export interface AuditLinkIssue {
  file: "cards" | "graphs" | "goals" | "bundles" | "findings"
  path: string
  message: string
}

/** Trả danh sách lỗi nối (rỗng = khớp). Chạy sau mỗi phần khi ghép; file nào chưa có thì bỏ qua. */
export const checkAuditArtifactLinks = (a: AuditArtifacts): AuditLinkIssue[] => {
  const issues: AuditLinkIssue[] = []
  const cards = new Map(a.cards.cards.map((c) => [c.id, c]))
  const need = (file: AuditLinkIssue["file"], path: string, id: string) => {
    if (!cards.has(id)) issues.push({ file, path, message: `mã card không có trong cards.json: ${id}` })
  }
  if (cards.size !== a.cards.cards.length) issues.push({ file: "cards", path: "cards", message: "trùng mã card" })
  const files = [a.cards, a.graphs, a.goals, a.bundles, a.findings].filter((f) => f !== undefined)
  if (new Set(files.map((f) => f.runId)).size > 1) issues.push({ file: "cards", path: "runId", message: "các file thuộc nhiều lần chạy khác nhau" })
  if (new Set(files.map((f) => f.snapshotId)).size > 1) issues.push({ file: "cards", path: "snapshotId", message: "các file dùng nhiều snapshot khác nhau" })

  a.cards.cards.forEach((c, i) => {
    c.modifiers.forEach((m, j) => need("cards", `cards.${i}.modifiers.${j}`, m))
    c.calls.forEach((m, j) => need("cards", `cards.${i}.calls.${j}`, m))
  })
  a.graphs?.graphs.forEach((g, gi) => {
    g.nodes.forEach((n, ni) => n.cardIds.forEach((id, k) => need("graphs", `graphs.${gi}.nodes.${ni}.cardIds.${k}`, id)))
    g.edges.forEach((e, ei) => e.cardIds.forEach((id, k) => need("graphs", `graphs.${gi}.edges.${ei}.cardIds.${k}`, id)))
  })
  const graphNames = new Set(a.graphs?.graphs.map((g) => g.name) ?? [])
  a.goals?.goals.forEach((g, gi) => {
    need("goals", `goals.${gi}.entryCardId`, g.entryCardId)
    g.focusCardIds.forEach((id, k) => need("goals", `goals.${gi}.focusCardIds.${k}`, id))
    if (a.graphs) {
      g.graphNames.forEach((name, k) => {
        if (!graphNames.has(name)) issues.push({ file: "goals", path: `goals.${gi}.graphNames.${k}`, message: `không có bản đồ ${name}` })
      })
    }
  })
  const goalIds = new Set(a.goals?.goals.map((g) => g.id) ?? [])
  a.bundles?.bundles.forEach((b, bi) => {
    if (a.goals && !goalIds.has(b.goalId)) issues.push({ file: "bundles", path: `bundles.${bi}.goalId`, message: `không có goal ${b.goalId}` })
    b.cards.forEach((c, k) => {
      need("bundles", `bundles.${bi}.cards.${k}.id`, c.id)
      c.why.forEach((w, wi) => {
        if (w.source === "graph" && a.graphs && !graphNames.has(w.graph)) {
          issues.push({ file: "bundles", path: `bundles.${bi}.cards.${k}.why.${wi}`, message: `không có bản đồ ${w.graph}` })
        }
      })
    })
    const sum = b.cards.reduce((s, c) => s + (cards.get(c.id)?.tokenEstimate ?? 0), 0)
    if (sum !== b.tokenEstimate) issues.push({ file: "bundles", path: `bundles.${bi}.tokenEstimate`, message: `tổng card là ${sum}` })
  })
  const symbols = new Set(a.cards.cards.flatMap((c) => (c.symbol ? [c.symbol] : [])))
  a.findings?.findings.forEach((f, fi) => {
    f.goalIds.forEach((id, k) => {
      if (a.goals && !goalIds.has(id)) issues.push({ file: "findings", path: `findings.${fi}.goalIds.${k}`, message: `không có goal ${id}` })
    })
    f.targetSymbols.forEach((s, k) => {
      if (!symbols.has(s)) issues.push({ file: "findings", path: `findings.${fi}.targetSymbols.${k}`, message: `không có hàm ${s} trong cards.json` })
    })
    f.extraCardIds.forEach((id, k) => need("findings", `findings.${fi}.extraCardIds.${k}`, id))
    f.citesEvidence.forEach((e, k) => {
      const inCard = a.cards.cards.some((c) => c.file === e.filePath && c.startLine <= e.startLine && e.endLine <= c.endLine)
      if (!inCard) issues.push({ file: "findings", path: `findings.${fi}.citesEvidence.${k}`, message: "dòng trích không nằm trong card nào" })
    })
  })
  return issues
}
