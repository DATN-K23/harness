# Proposal: read_file chỉ có endLine đọc đúng đoạn, và no_progress ép trả lời thay vì dừng không verdict

> Trạng thái: ngày 09/12/2026 Pon bảo "Đưa vào đi … Và phương án B trước khi coi còn lỗi nào tồn đọng". Plan: `.local/plans/fix-read-file-no-progress.md`. Đã kiểm offline. Chạy live cần duyệt riêng.

## Why

Run `run-1796833506236` (sukukfi-M02, snapshot `sukukfi-docs`) dừng `budget_exhausted / no_progress`, không có verdict. Có hai nguyên nhân:

1. `read_file {endLine: 975}` không có `startLine` thì đọc từ dòng 1. Context engine chỉ hiện 50 dòng đầu (`toolOutputMaxLines`), nên model không thấy đoạn nó cần và gọi lại y hệt.
   - Trong DB tạm: 249/1032 lời gọi `read_file` (24%, thuộc 97/162 run) chỉ có `endLine`.
2. Guard no_progress (3 lời gọi y hệt liền nhau) kết thúc run trước khi luật saturation (3 kết quả không có gì mới) kịp ép hướng xác minh trả lời. Hai luật cùng ngưỡng 3, và no_progress được kiểm trước.

## Phục vụ câu hỏi nghiên cứu nào

RQ1. Gồm recall/precision (đọc đúng đoạn mã) và độ tin cậy (run phải có verdict).

## What Changes

1. **`readEndLineWindow`** (`off`|`on`): `read_file` chỉ có `endLine` đọc `toolOutputMaxLines` dòng kết thúc ở `endLine`. Mô tả `read_file` nói rõ giới hạn hiển thị (chỉ khi cờ bật, nên digest tool đổi theo cờ).
2. **`noProgressForcesAnswer`** (`off`|`on`): lần no_progress đầu tiên của run không kết thúc run. Thay vào đó harness chạy 1 bước không có tool, ép trả lời bằng cơ chế sẵn có: hướng xác minh trả kết quả, hoặc pha verdict trả verdict. Streak đếm lại từ đầu. Lần no_progress thứ hai thì kết thúc như cũ.
3. Hai cờ ghi vào config của run (R1); snapshot cũ đọc ra `off`. CLI: `--read-end-line-window`, `--no-progress-forces-answer` (mặc định tắt cho tới khi có số liệu live).

## Không làm

- Không đổi giới hạn 2000 dòng của tool, `toolOutputMaxLines`, hay ngưỡng no_progress.
- Không bỏ guard no_progress.
- Không chạy model thật trong change này.

## Capabilities

### Modified

- `judge-run-lifecycle`: hai cờ mới và hành vi của chúng.
- `cli-run-entrypoint`: hai cờ CLI.

## Ảnh hưởng

- `packages/core/src/tool/end-line-window.ts` (mới), `runner/run-stages.ts` (`runTools`), `runner/judge-runner.ts` (vòng lặp), `runner/judge-step.ts` (`forceAnswer`), `runner/run-config.ts`.
- `packages/protocol/src/run-config.ts`, `packages/cli/src/index.ts`.
- Khi cờ tắt, tool definitions, tham số gọi và cách dừng giữ nguyên.
