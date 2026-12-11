# Tasks

Pon duyệt hướng làm ngày 30/11/2026. Không chạy live, không commit khi Pon chưa bảo.

## 1. Bộ dò

- [x] 1.1 `contest-detect.ts`: tìm gốc Foundry, đọc `[profile.default]`, liệt kê contract test (cha, tên khai báo, có test không), chấm điểm PoC chỉ là hàm, xử lý PoC dạng cả contract, lấy solc từ toml hoặc pragma, trả lý do khi không dò ra. Bằng chứng: unit test cho từng bước và từng lý do, cùng ca hoà điểm được gợi ý trong báo cáo quyết định.
- [x] 1.2 PoC dạng cả contract không cần file gốc tồn tại (sanitizer coi nội dung file gốc là rỗng). Bằng chứng: test hiện có vẫn pass, thêm ca contract PoC không có file gốc.

## 2. Nối vào run và ghi R1

- [x] 2.1 Thêm `harness` (source, detectorVersion, foundryRoot, solc, file, contract) vào `localExecution` host trong protocol, và đưa vào `policyDigest`. Bằng chứng: test schema, hai khung khác nhau cho digest khác nhau.
- [x] 2.2 CLI `run --finding --poc`: dùng dòng cấu hình nếu khớp `treeDigest`, không có thì dò từ PoC trong báo cáo. In một dòng kết quả dò hoặc lý do. Bằng chứng: test CLI cho cả hai nguồn và cho ca không dò ra.

## 3. Toolchain

- [x] 3.1 Chạy bộ dò trên 19 contest để lấy danh sách phiên bản solc cần dùng. Tải solc linux-amd64 từng bản, kiểm sha256 với `list.json`, rồi thêm vào bảng ghim. Bằng chứng: bảng phiên bản và mã băm trong `docs/judge-reports/contest-poc-detect-check.md`.

## 4. Đo

- [x] 4.1 Chạy bộ dò, chống gian lận và Forge trên mọi PoC của các contest có test Foundry, 0 token. Ghi tỉ lệ dò ra, khớp gợi ý, chạy được và pass theo từng contest vào `docs/judge-reports/contest-poc-detect-check.md`.
- [x] 4.2 `bun turbo typecheck` và `bun turbo test` xanh (trừ lỗi `disk-snapshot-e2e` có sẵn từ trước).

Bằng chứng (30/11/2026): `docs/judge-reports/contest-poc-detect-check.md`. Khác plan ở 4 chỗ, phát hiện khi đo:
- PoC dùng `console` mà file gốc chưa import: harness thêm import vào file gốc, PoC giữ nguyên.
- solc lấy theo mọi pragma của dự án, không chỉ của file chạy.
- Đọc `remappings` trong `foundry.toml`.
- Nếu báo cáo nêu file test cho PoC dạng cả contract và thư mục chứa file đó có sẵn, PoC được ghi vào đúng file đó.

Còn mở (cần đội chốt):
- Thiếu thư viện trong dataset (25 PoC).
- Monorepo quantamm (14 PoC).
- Ghi đè `via_ir` cho tadle (5 PoC).
- Chặn mạng bằng proxy chết.
- Thư mục `test/findings` trong snapshot union.
