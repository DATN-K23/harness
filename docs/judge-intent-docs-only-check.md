# Kiểm change judge-intent-docs-only

> Change: `openspec/changes/judge-intent-docs-only/`. Ngày 10/12/2026. Nhánh `judge-trust-intent-readwindow`.
> Pon gõ "apply intent docs" (09/12 19:53 UTC), rồi "cho chạy test luôn đi" (09/12 19:55 UTC).

## Tóm tắt

- Cờ `intentDocsOnly`: câu trả lời "đúng thiết kế" của một hướng chỉ được giữ khi mọi đoạn trích là file docs. Mặc định tắt ở mọi lớp.
- Offline: typecheck 6/6. Test chỉ còn lỗi cũ `disk-snapshot-e2e` (core 1171 pass). Demo đủ 6 kịch bản, stress 100/100.
- Live: 6 ca, cửa sổ 200k, mặc định CLI cộng `--intent-docs-only`. Tổng **535k token**.
- **Kết quả: đúng 2/6, trong khi đợt trước đúng 4/6 trên cùng các ca. Đề xuất chưa bật mặc định.**
  - Cờ làm đúng việc của nó: mọi câu "đúng thiết kế" trích từ code đều bị hạ, và sukukfi-M02 lên valid.
  - Ba ca invalid đổi kết quả vì hướng xác minh tự đổi kết luận (blocked thành reconstructed hoặc incomplete), không do cờ hạ intent. Với 1 lần chạy mỗi ca thì không tách được nhiễu của model khỏi tác động của cờ.

## Live

Log ở `.local/intent-docs-2026-12-10/`. Cột "đợt trước" lấy đợt 200k (`backlog-recheck-200k`); riêng titles-391 và wenwin-484 lấy đợt 09/12, vì không có trong đợt 200k.

| Ca (nhãn) | Đợt trước | intent-docs | intendedBehavior đã ghi (fwd / bwd) | Ghi chú | Token |
|---|---|---|---|---|---|
| sukukfi-M02 docs (valid) | unverified (trích code 790-812 là intended) | **valid ✓** | unclear / unclear (bwd trích KNOWN_ISSUES:190-205, bị hạ vì không nhắc tên đích) | cờ chặn đúng | 222k |
| titles-M04 docs (valid) | invalid ✗ | unverified | (không chạy tới bước xác minh) | lần này không trích được claim (INSUFFICIENT_REPORT), không liên quan cờ | 26k |
| basin-44 (invalid) | invalid ✓ | **unverified ✗** | unclear / unclear (fwd trả `yes` từ `WellUpgradeable.sol:57-61` thì bị hạ) | backward đổi từ blocked sang reconstructed, nên consensus thành agreed-valid; pha verdict không đưa được verdict valid | 75k |
| pooltogether-179 (invalid) | invalid ✓ | **unverified ✗** | unclear / unclear | consensus inconclusive (một hướng incomplete) | 121k |
| titles-391 docs (invalid) | invalid ✓ | **unverified ✗** | unclear / yes (README:85-86, giữ vì là docs) | consensus disputed | 42k |
| wenwin-484 (invalid) | invalid ✓ | invalid ✓ | unclear / unclear (trích code `StakedTokenLock.sol`) | | 48k |

- Lời gọi tool: không còn lỗi lặp, sai đường dẫn hay hết context. Sai schema lần đầu xảy ra 5 lần trong 5 run, đều sửa được.
- Cửa sổ telemetry là 200000 ở mọi run có bước xác minh.

## Trạng thái Judge hiện tại

**Cờ và mặc định CLI** (schema và runner đều mặc định `off`, nên digest cũ giữ nguyên):

| Cờ | CLI mặc định | Từ change |
|---|---|---|
| `trustCheck`, `trustUnclearBlocksValid`, `missingFunctionClaims`, `repo add --include-docs` | bật | judge-trust-and-impact-checks, judge-intent-and-context-checks |
| `impactCheck`, `intentCheck` | tắt | như trên |
| `directionRepairHint`, `intentSourceNamesTarget` | bật (từ 10/12) | judge-backlog-fixes |
| `noProgressForcesAnswer` | tắt | judge-read-window-and-no-progress |
| `intentDocsOnly` | tắt | judge-intent-docs-only |
| context PR #16: cửa sổ 200k, kết quả tool nguyên vẹn, rút gọn khi vượt 80% | bật | dev (Quang Vinh) |

`.env` cần `MODEL_MAX_CONTEXT_TOKENS=200000`, hoặc bỏ dòng này. Giá trị 32768 lấy từ file mẫu làm cửa sổ tụt xuống 32k.

**Kết quả các đợt** (cùng nhóm ca lỗi tồn đọng, glm-5.3-flash):

| Đợt | Bản code | Đúng nhãn |
|---|---|---|
| 09/12 | trước PR #16 (cắt 50 dòng) | 3/10 (tính M02) |
| 10/12, 32k | sau PR #16, `.env` 32k | 3/10 |
| 10/12, 200k | 200k, cộng `directionRepairHint`, `intentSourceNamesTarget` | 6/11 |
| 10/12, intent-docs | thêm `intentDocsOnly` (6 ca) | 2/6 (đợt trước 4/6 trên cùng ca) |

## Việc còn lại

1. **Nhiễu một lần chạy.** Cùng ca, cùng cấu hình, mà kết luận của hướng xác minh vẫn đổi giữa các lần (basin-44: blocked rồi reconstructed). Muốn đánh giá một cờ phải chạy lặp, ví dụ 3 lần mỗi ca và bỏ phiếu, rồi so tỉ lệ.
2. **titles-M04:** docs bị đọc ngược nghĩa. Cần kiểm ngữ nghĩa, ví dụ cho một model thứ hai đọc lại; ngoài các change hiện có.
3. **titles-157:** ra valid ở mọi đợt, nhãn invalid. Nghi là nhãn nền tảng (trùng lặp hoặc ngoài phạm vi), cần đọc lý do nhãn.
4. **Trích claim không ổn định:** titles-M04 lúc trích được, lúc không (INSUFFICIENT_REPORT).
5. **Sai schema lần đầu** vẫn xuất hiện (hướng trả verdict), nhưng `directionRepairHint` sửa được hết.
6. `disk-snapshot-e2e` fail cũ (EACCES `/private`), không liên quan.
7. Commit và push nhánh `judge-trust-intent-readwindow`: chờ Pon.
8. Archive các change OpenSpec đã xong: judge-trust-and-impact-checks, judge-intent-and-context-checks, judge-read-window-and-no-progress, judge-backlog-fixes. Riêng judge-intent-docs-only giữ mở cho tới khi đo đủ.
9. **Trước khi chốt:** đo trên tập val theo R3 (chia theo nguyên contest), không dùng các ca đã soi lỗi này, vì các ca này đã được dùng để chỉnh harness.
