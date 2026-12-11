# Tasks

Pon duyệt ngày 03/12/2026, chỉ kiểm offline. Không chạy live khi chưa duyệt riêng, không commit khi Pon chưa bảo.

## 1. Luật (0 token)

- [x] 1.1 `draftClaim`: luật đoạn mở đầu cho báo cáo Code4rena, nhận diện `format: code4rena`. Bằng chứng: unit test trên 3 báo cáo thật (wenwin M03, revert-lend M01, một báo cáo Sherlock không được đổi), và khảo sát 253 báo cáo trước và sau.
- [x] 1.2 So khớp nguyên văn bỏ qua escape markdown. Bằng chứng: unit test có `\_` và backtick; đoạn không có trong báo cáo vẫn bị loại.

## 2. Bước tách claim

- [x] 2.1 Giới hạn output lấy theo run (`min(maxOutputTokens, 8192)`), ghi lý do "bị cắt" khi provider trả `length`. Bằng chứng: test với gateway kịch bản trả `length`.
- [x] 2.2 Cờ `claimExtractionAttempts` (mặc định 2) trong config run và CLI, thử lại khi câu trả lời không dùng được. Bằng chứng: test 1 lượt hỏng rồi 1 lượt tốt; test hết lượt; snapshot cũ đọc ra 1.
- [x] 2.3 Lưu `extractionReplies` (đã lọc secret, tối đa 4.000 ký tự mỗi lượt) vào `stage.finished`. Bằng chứng: test schema event và test lọc secret.

## 3. Kiểm

- [x] 3.1 `bun turbo typecheck`, `bun turbo test`, demo offline, stress 100 run.
- [x] 3.2 Ghi khảo sát trước và sau vào `docs/judge-reports/claim-extraction-check.md`.


Bằng chứng (03/12/2026): `docs/judge-reports/claim-extraction-check.md`.
- Báo cáo thiếu root cause giảm từ 92 xuống 24; báo cáo đủ trường tăng từ 129 lên 179.
- typecheck 6/6; test toàn repo pass (trừ `disk-snapshot-e2e` có sẵn); demo và stress 0 lỗi.
- Thêm CLI `--claim-extraction-attempts`.

## Hoãn (chưa duyệt)

- Đo bằng model thật: tách claim 2 lần trên các báo cáo còn thiếu với 1 model nhỏ. Khoảng 0,7M token cho 24 báo cáo thiếu root cause, khoảng 2M nếu tính cả 44 báo cáo thiếu target.
- Target: 44 báo cáo không nêu `Contract.function`. Hướng tiếp theo có thể là luật ghép tên hàm trần (ví dụ `claimWinningTickets()`) với hàm có trong snapshot. Việc này cần một change riêng.
