# Proposal: B1 tìm goal (Audit giai đoạn 1)

> Trạng thái: Pon gõ "bắt đầu apply" ngày 19/12/2026. Đã implement và kiểm offline (gateway giả). **Chưa chạy live, chưa commit.**
> Plan gốc: project files `plans/b1-goal-plan-chi-tiet.md`. Người làm: Thế Vinh (TV).

## Why

Audit giai đoạn 1 cần khâu B1: từ `cards.json` (+ `graphs.json`) chọn ra tối đa 10 câu hỏi điều tra (goal) để B2 gom code và B3 audit. Không có B1 thì B3 phải đọc cả repo, tốn token và mất trọng tâm. Hound gốc không có khâu riêng (gần nhất `Strategist.plan_next`), nên B1 được thiết kế theo sơ đồ khung của Pon: targeting Function + Coverage + Flow-Driven, knowledge grounding để `none` (RAG làm sau).

## What Changes

1. `packages/core/src/audit/goal/`: chọn hàm điểm vào (Function, xét ghi state qua bao đóng `calls`), quota theo contract (Coverage), dựng luồng gọi xuyên contract và luồng qua biến state chung (Flow, trần token thay hop limit), tách bước (1 lượt model/mục tiêu, có kiểm và hỏi lại 1 lần), sinh goal (1 lượt/mục tiêu), bỏ trùng, chia trần, ghi `goals.json` theo contract `audit-artifacts.ts`.
2. Prompt `goal-steps.v1`, `goal-synthesis.v1` (tiếng Anh, chỉ trả JSON); digest ghi vào `producer.flags`.
3. Scorer B1 `packages/core/src/eval/audit-goal-score.ts` (chỉ scorer đọc `cases.json`).
4. CLI `audit-goal --run <dir> [--dry-run] [--set k=v]` và `audit-goal-score --run <dir> --cases <path>`; không cần DB.
5. Mọi tuỳ chọn đổi kết quả là cờ trong `GoalConfig`, ghi phẳng vào `goals.json` `producer.flags` (R1).

## Không làm

- RAG / bug cũ (`priors` luôn `[]`, `knowledgeGrounding` chỉ nhận `none`).
- Không đổi schema `audit-artifacts.ts` (không thêm `file` vào `ExecutionStep`, Pon chốt 19/12).
- Không chạy live, không tune trên val/test.

## Capabilities

### Added
- `audit-goal-generation`.
