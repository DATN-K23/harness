# Tasks

Pon gõ "bắt đầu apply" (19/12/2026). Owner tất cả: TV (Thế Vinh). Không commit khi Pon chưa bảo.

## 1. Cấu hình (R1)
- [x] 1.1 `GoalConfig` + `resolveGoalConfig` + `goalConfigFlags`. Gate: giá trị sai báo lỗi. Bằng chứng: `test/audit/goal/goal-config.test.ts`.

## 2. Chọn mục tiêu
- [x] 2.1 Chọn hàm (Function) + quota contract (Coverage). Bằng chứng: `entry-selection.test.ts` (fixture vault).
- [x] 2.2 Dựng luồng (Flow), nối interface, trần token. Bằng chứng: `flow-builder.test.ts` (fixture wenwin từ code thật).

## 3. Gọi model
- [x] 3.1 Prompt `goal-steps.v1`, `goal-synthesis.v1`; tách bước + kiểm + hỏi lại. Bằng chứng: `steps-and-goals.test.ts`.
- [x] 3.2 Sinh goal + kiểm, bỏ trùng, chia trần. Bằng chứng: `steps-and-goals.test.ts`.
- [x] 3.3 `runGoalStage` end-to-end với gateway giả (R2, song song, lỗi provider, hết trần, text fallback). Bằng chứng: `goal-stage.test.ts`.

## 4. Scorer + CLI
- [x] 4.1 Scorer B1. Bằng chứng: `test/eval/audit-goal-score.test.ts`.
- [x] 4.2 CLI `audit-goal`, `audit-goal-score`, không cần DB. Bằng chứng: `packages/cli/test/audit-goal-command.test.ts`.

## 5. Kiểm
- [x] 5.1 typecheck core + cli, test core + cli. (Test NOTICE của architecture lỗi ở bản sao thiếu `.editorconfig`, không liên quan change.)
- [x] 5.2 Fixture wenwin khớp từng dòng code thật (`wenwin-fixture-source.test.ts`, cần `contest-dataset` cạnh repo).
- [ ] 5.3 Thế Vinh phụ trách lần chạy Wenwin. Chưa ghi nhận kết quả.
- [ ] 5.4 Thế Vinh phụ trách đợt đánh giá trên 6 contest dev. Chưa ghi nhận kết quả tổng hợp.

### 5.5 Quyết định riêng của B1

- [x] Xác định phạm vi áp dụng của 11.1–11.7 trong design.md và ghi nhận phiên bản bàn giao. Không phụ thuộc mốc kết thúc Phase 1.
- [x] Ngày 27/12/2026, Nguyễn Lê Thế Vinh xác nhận giữ nguyên cấu hình B1 tại `ba86098` cho các mục 11.1–11.5.
- [x] Ghi nhận vị trí scorer và tên thay đổi (11.6–11.7) theo cây thư mục hiện tại.
