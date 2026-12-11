# Proposal: luật intent chỉ nhận trích dẫn từ file docs

> Trạng thái: Pon gõ "apply intent docs" ngày 09/12/2026 19:53 UTC. Đã implement và kiểm offline; chưa chạy live.

## Why

Đợt 10 ca ở cửa sổ 200k (`docs/judge-reports/read-file-no-progress-check.md`) có hai ca valid bị kéo xuống vì "đúng thiết kế":

- **sukukfi-M02**: cả hai hướng ghi `intendedBehavior: yes` và trích `src/ERC7575VaultUpgradeable.sol:790-812`. Đó chính là đoạn code bị báo lỗi. Code không thể tự chứng minh nó đúng ý đồ. Đoạn trích nhắc đúng tên đích, nên `intentSourceNamesTarget` không chặn được.
- **titles-M04**: trích `README.md:34-38`, đúng là docs và có nhắc `FeeManager`, nhưng model đọc ngược nghĩa.

Rà offline toàn bộ run từ 08/12 (0 token): có 12 run có ít nhất một hướng `intendedBehavior: yes`. Nguồn trích:

| Nguồn trích | Run | Nhãn → verdict |
|---|---|---|
| README.md / KNOWN_ISSUES.md (docs) | titles-391, pooltogether-64, titles-M04 (32k, 200k), sukukfi-M02 (32k) | invalid→invalid, invalid→unverified, valid→unverified/invalid, valid→unverified |
| file `.sol` trong `src/` (code) | basin-44 (09/12, 200k), pooltogether-179 (09/12, 32k), basin-36 (32k), sukukfi-M02 (200k) | invalid→không có/invalid, invalid→invalid, invalid→unverified, valid→unverified |
| file test `.t.sol` | wenwin-484 | invalid→invalid |

## What Changes

1. Cờ **`intentDocsOnly`** (`off`|`on`). Khi bật, `intendedBehavior: yes` của một hướng chỉ được giữ khi **mọi** đoạn trích đọc được đều là file docs. Nếu không, câu trả lời được ghi thành `unclear`, cùng chỗ với `intentSourceNamesTarget` (trước khi lưu kết quả hướng).
2. Tiêu chí docs: đuôi `.md`, `.markdown`, `.txt`, `.rst`, `.adoc`. Không nhận comment hay NatSpec trong file code.
3. CLI `--intent-docs-only`, tắt mặc định ở mọi lớp cho tới khi đo xong.

## Không làm

- Không bắt được kiểu titles-M04 (docs đúng file, đúng tên, nhưng hiểu ngược). Muốn bắt cần đọc hiểu ngữ nghĩa, ví dụ cho model thứ hai kiểm, và nằm ngoài change này.
- Không đổi prompt v4, không đổi luật `intentCheck`.

## Capabilities

### Modified
- `judge-run-lifecycle`, `cli-run-entrypoint`.
