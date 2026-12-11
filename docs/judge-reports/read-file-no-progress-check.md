# Kiểm change judge-read-window-and-no-progress và rà lỗi tồn đọng

> Change: `openspec/changes/judge-read-window-and-no-progress/`. Ngày 09/12/2026. Plan: `.local/plans/fix-read-file-no-progress.md`.
> Nguyên nhân: run `run-1796833506236` (sukukfi-M02, `sukukfi-docs`) dừng `budget_exhausted / no_progress`, không có verdict.

## Tóm tắt

- Thêm 2 cờ, mặc định tắt (R1). Cờ tắt thì hành vi và digest không đổi.
  - `readEndLineWindow` (A): `read_file` chỉ có `endLine` đọc 50 dòng kết thúc ở `endLine`.
  - `noProgressForcesAnswer` (B): lần no_progress đầu tiên được thay bằng 1 bước ép trả lời.
- Offline:
  - typecheck 6/6.
  - Test chỉ còn lỗi cũ `disk-snapshot-e2e`.
  - Demo, stress đạt.
- Live 10 run: **chưa chạy**. Lệnh chạy bị chặn bởi cơ chế duyệt của phiên. Đang chờ Pon duyệt lại.
- Rà toàn bộ DB (176 run, 02–09/12, 0 token): danh sách lỗi im lặng tồn đọng ở cuối tài liệu.

## Vì sao lúc trước không phát hiện

- Các đợt đo chỉ chấm verdict từng run, không đếm mẫu lời gọi tool.
- `read_file` chỉ có `endLine` không báo lỗi: tool vẫn trả nội dung (50 dòng đầu file) kèm ghi chú "read from line 51". Run vẫn ra verdict.
- no_progress mới xảy ra đúng 1 lần (chính run trên).
- Từ nay chạy `.local/tools/tool-call-audit.py` sau mỗi đợt đo. Script đọc Postgres tạm, chỉ đếm, không in nội dung tool.

## Kiểm offline

| Kiểm | Kết quả |
|---|---|
| `bun turbo typecheck` | 6/6 |
| `bun turbo test --continue` | core 1151 (1 fail cũ `disk-snapshot-e2e`), cli 84, protocol 174, llm 50, server 73, schema 2 |
| Demo / stress | 4 kịch bản như cũ / 100/100 không crash |
| A, unit | `{endLine: 975}` → `startLine 926`; `{endLine: 30}` → 1; có `startLine`, endLine sai kiểu hoặc tool khác → đi thẳng qua; chỉ mô tả `read_file` đổi |
| A, runner | cờ on: registry nhận `startLine: 11` cho `endLine: 60`, mô tả có câu mới. Cờ off: tham số và mô tả như cũ |
| B, runner | cờ off: lần gọi y hệt thứ 3 → `no_progress` (như cũ). Cờ on: bước 4 không có tool, run `completed`. Model vẫn lặp sau bước ép → `no_progress` |
| Protocol / CLI | snapshot cũ đọc ra off; digest off/on khác nhau; `--read-end-line-window`, `--no-progress-forces-answer` mặc định tắt |

## Live (chưa chạy)

- Bộ đã chốt: `.local/read-window-2026-12-09/selection.tsv`, script `run.sh`.
- 10 run cũ của 09/12 có nhiều lời gọi chỉ `endLine` nhất, gồm run M02 của Pon.
- Mỗi run dùng cùng snapshot và cờ như run gốc, cộng A+B.
- Ước tính khoảng 1,3M token.

## Lỗi im lặng tồn đọng (rà 176 run, 0 token)

Nguồn: `.local/tools/audit-all.txt`, `audit-all.json`. Xếp theo mức ảnh hưởng.

| # | Lỗi | Số lần / số run | Ví dụ run | Nguyên nhân nghi ngờ | Đề xuất (chưa làm) |
|---|---|---|---|---|---|
| 1 | Kết quả tool bị cắt còn 50 dòng | 860/1590 kết quả, 156 run | run-1796791996863 | `toolOutputMaxLines = 50` (context engine) cắt mọi kết quả dài. Model xin 790–860 chỉ thấy 790–839 và phải gọi thêm | Đo tác động; cân nhắc tăng giới hạn hoặc báo rõ phần đã hiện (có cờ) |
| 2 | `read_file` chỉ có `endLine` | 250 lời gọi, 97 run (chỉ glm-5.3-flash) | run-1796791996863 (8 lần) | Không có `startLine` thì đọc từ dòng 1, rồi bị cắt ở #1 | **Change này, cờ A** |
| 3 | Verdict hoặc kết quả hướng sai schema lần đầu | 98 lần, 81 run (77 run glm) | run-1796790575273 | 84/98 là `SCHEMA_VIOLATION` ở gốc (reply không phải JSON hợp lệ). Mỗi lần tốn 1 bước sửa. 2 run hết lượt sửa (basin-44) | Xem reply gốc; cân nhắc structured output hoặc nới parser |
| 4 | Ingestion `CLAIM_INCOMPLETE` | 121 run | run-1796221232917 | Report không có Target/Root cause dạng harness đọc được, phải gọi claim extraction (khoảng 5k token). 6 run vẫn `INSUFFICIENT_REPORT` (gồm titles-M09) | Bình thường cho Sherlock/C4; theo dõi 6 run hỏng |
| 5 | Kết quả trùng lặp (đọc lại nội dung đã có) | 49 lần, 34 run | run-1796231851841 | Model đọc lại cùng đoạn; một phần do #1 và #2 | Giảm nhờ A; đo lại sau live |
| 6 | Lời gọi y hệt liền nhau | 14 lần, 11 run | run-1796466995333 | Cùng gốc #2 | A + B |
| 7 | Lỗi provider (transport) | 76 lần, 16 run, chỉ 02/12 | run-1796222105673 | qwen3.8-flash / mimo qua 9router; 9 run `provider_retries_exhausted` | Không còn từ 05/12 (đã đổi model) |
| 8 | `tool.failed` | 8 lần, 7 run | run-1796790704265 | 4 sai đường dẫn (`src/PrizeVault.sol` thiếu `pt-v5-vault/`); 3 `endLine < startLine`; 1 tool không tồn tại. 1 ca tham số bị trộn kiểu XML (`path` chứa `<arg_key>startLine…`): glm trả tool call sai định dạng, gateway đọc thành path | Kiểm parser tool call cho định dạng `<arg_key>` của glm |
| 9 | Hết context | 2 run | run-1796726484761 | Context đầy dù đã nén | Hiếm |
| 10 | Run treo ở `running` | 1 run (02/12) | run-1796224497638 | Worker chết giữa chừng, lease không được thu hồi trong DB tạm | Kiểm lại cơ chế takeover nếu tái diễn |
| 11 | Input bị từ chối trước khi chạy | titles-M02 (2 lần, 09/12) | không có run id | "unsafe or malformed metadata" ở bước đọc report | Xem report titles-M02 có khối metadata gì |
| 12 | grep không có kết quả | 12 lần, 8 run | run-1796725728000 | Regex quá hẹp | Bình thường |

Lỗi đáng làm tiếp nhất:
- #1: chi phí bước và token lớn nhất.
- #3: làm hỏng run.
- #8: định dạng tool call của glm, có thể làm mất tham số mà không báo lỗi.

## Kiểm lại sau khi gộp PR #16 (10/12, nhánh `judge-trust-intent-readwindow`)

10 ca, mỗi ca từng gặp ít nhất một lỗi tồn đọng. Mặc định CLI, cờ A và B tắt, glm-5.3-flash. Tổng 1,49M token. Log ở `.local/backlog-recheck-2026-12-10/`.

| Ca (nhãn) | Lỗi cũ | Verdict cũ → mới | Lỗi cũ còn? | Token |
|---|---|---|---|---|
| sukukfi-M02 docs (valid) | no_progress | không có (no_progress) → unverified | hết; mới: đọc nhầm KNOWN_ISSUES thành intended | 245k |
| basin-44 (invalid) | schema hết lượt sửa | không có → không có (3 lần SCHEMA_VIOLATION) | **còn** | 78k |
| basin-36 (invalid) | tool call `<arg_key>`, lặp | unverified → unverified (disputed) | hết | 113k |
| pooltogether-179 (invalid) | sai đường dẫn | invalid → invalid | hết | 273k |
| sukukfi-535 (invalid) | gọi lặp | valid (sai) → không có (**context_budget**) | lặp hết; mới: hết context | 79k |
| fjord-H01 (valid) | cắt 50 dòng, endLine-only | valid → valid | hết (kết quả dài nhất 720 dòng) | 108k |
| titles-M04 docs (valid) | không trích được claim | unverified → unverified (disputed) | claim hết lỗi; forward coi README là intended | 190k |
| titles-M09 docs (valid) | không trích được claim | unverified → **valid** | hết | 65k |
| titles-373 (invalid) | hết context | không có → valid (sai) | hết context hết; verdict sai | 206k |
| titles-157 docs (invalid) | verdict sai | valid → valid (vẫn sai) | còn | 131k |
| titles-M02 docs (valid) | input bị từ chối | bị từ chối → bị từ chối | **còn** | 0 |

Phát hiện mới:
- `.env` đặt `MODEL_MAX_CONTEXT_TOKENS=32768`. Với PR #16, giới hạn này trở thành cửa sổ thật của run (telemetry `windowLimitTokens: 32768`, trước là 100k). sukukfi-535 đọc nguyên file 735 dòng rồi hết context. Cần xác định giới hạn thật của glm-5.3-flash rồi đặt lại (R1: ghi vào snapshot).
- Sai schema lần đầu vẫn phổ biến: 11 lần trong 8/10 run.
- Docs bị đọc thành "đúng thiết kế" ở 2/3 ca có docs (M02: KNOWN_ISSUES nguyên tắc chung; titles-M04: README về ADMIN_ROLE).
- titles-373 và titles-157 (đều về `msg.value` phí mint) được cả hai hướng tái dựng nhưng nhãn là invalid: cần xem lý do nhãn (trùng lặp hay ngoài phạm vi), có thể là nhãn nền tảng chứ không phải lỗi kỹ thuật.

## Kiểm lại ở cửa sổ 200k với hai cờ của judge-backlog-fixes (10/12)

`MODEL_MAX_CONTEXT_TOKENS=200000` (telemetry `windowLimitTokens: 200000`). Bật `--direction-repair-hint --intent-source-names-target`, các cờ khác theo mặc định CLI. 11 run, tổng 1,75M token. Log ở `.local/backlog-recheck-200k-2026-12-10/`.

| Ca (nhãn) | 09/12 | 32k | 200k + sửa | Token |
|---|---|---|---|---|
| basin-44 (invalid) | không có | không có (hết lượt sửa) | **invalid ✓** (1 lần sửa) | 70k |
| basin-36 (invalid) | unverified | unverified | unverified (disputed) | 99k |
| pooltogether-179 (invalid) | invalid ✓ | invalid ✓ | invalid ✓ | 211k |
| sukukfi-535 (invalid) | valid ✗ | không có (hết context) | **invalid ✓** (TRUSTED_ROLE_REQUIRED) | 251k |
| fjord-H01 (valid) | valid ✓ | valid ✓ | valid ✓ | 95k |
| titles-M04 docs (valid) | unverified | unverified | **invalid ✗** (README đọc ngược nghĩa) | 209k |
| titles-M09 docs (valid) | unverified | valid ✓ | valid ✓ | 111k |
| titles-373 (invalid) | không có | valid ✗ | unverified (disputed) | 249k |
| titles-157 docs (invalid) | valid ✗ | valid ✗ | valid ✗ | 211k |
| titles-M02 docs (valid) | bị từ chối | bị từ chối | **valid ✓** | 70k |
| sukukfi-M02 docs (valid) | valid ✓ | unverified | unverified (cả hai hướng trích code 790-812 là intended) | 177k |

Đúng nhãn: 6/11 (32k: 3/10). Sai: 2 (titles-157, titles-M04). Unverified: 3.

- Sai schema lần đầu: 9 lần trong 8 run (8 lần là hướng trả verdict), nhưng tất cả đều sửa được sau 1–2 lượt; không còn `schema_repair_exhausted`.
- Cờ intent: hạ `yes` thành `unclear` ở basin-36 (cả hai hướng, trích Stable2.sol:160-164 không nhắc `calcReserveAtRatioSwap`) và pooltogether-179 (backward, trích phần import). Không ca nào bị hạ sai.
- Lỗi intent còn lọt: dòng trích có nhắc tên đích nhưng bị đọc thành "đúng thiết kế" (titles-M04 README, sukukfi-M02 dẫn chính đoạn code bị báo lỗi).
- Không còn lỗi tool: không lặp lời gọi, không sai đường dẫn, không hết context.
