# Tasks

Pon bảo làm ngày 09/12/2026. Kiểm offline; chạy live cần duyệt. Không commit khi Pon chưa bảo.

## 1. Cờ (R1)

- [x] 1.1 Protocol `readEndLineWindow`, `noProgressForcesAnswer` (mặc định `off`). Bằng chứng: test schema.
- [x] 1.2 Core run-config, `judge-runner.ts` ghi snapshot. CLI `--read-end-line-window`, `--no-progress-forces-answer`. Bằng chứng: test runner, test CLI.

## 2. Hành vi

- [x] 2.1 `tool/end-line-window.ts` và `runTools`. Bằng chứng: unit test (cửa sổ, đi thẳng qua, mô tả); test runner bật/tắt.
- [x] 2.2 `forceAnswer` trong `judge-step.ts`, lượt ép một lần trong `judge-runner.ts`. Bằng chứng: test runner (cờ tắt vẫn no_progress; bật thì completed sau bước không có tool; lặp tiếp thì no_progress).

## 3. Kiểm

- [x] 3.1 typecheck 6/6. Test chỉ còn lỗi cũ `disk-snapshot-e2e`. Demo, stress đạt.
- [x] 3.2 Script kiểm lời gọi tool bất thường, 0 token (`.local/tools/tool-call-audit.py`, đọc Postgres tạm nên để ngoài repo). Chạy sau mỗi đợt đo.
- [x] 3.3 Live 10 run với A+B bật: thay bằng đợt 200k ngày 10/12 (`docs/judge-reports/read-file-no-progress-check.md`); cờ A đã bỏ, B giữ tắt mặc định.

## 4. Cập nhật 10/12

- [x] 4.1 Bỏ cờ A `readEndLineWindow` (thừa sau PR #16). Bằng chứng: typecheck, test; change `judge-backlog-fixes`.
