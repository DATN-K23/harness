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
- [ ] 5.3 Chạy live wenwin (dev): 22 lượt, khoảng 93k token. **Chờ Pon duyệt.**
- [ ] 5.4 Chạy dev đủ 6 contest khi có cards.json thật từ Card (Quang Vinh), chấm bằng `audit-goal-score`. Chỉ tune trên dev (R3).

### Việc để sau khi hoàn tất các phần việc Phase 1

- [ ] 5.5 Nhóm chốt các mặc định 11.1–11.7 trong design.md. Tạm hoãn theo quyết định ngày 27/12/2026, không chặn việc push B1.
