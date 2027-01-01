## 1. Hợp đồng hậu kiểm — Phase 1

- [x] 1.1 TV phụ trách báo cáo (Thế Vinh) hoàn thành nhập và kiểm tra artifact, trạng thái, nhãn và số đo. Bằng chứng là test tổng hợp, thiếu dữ liệu và trộn phiên bản.
- [x] 1.2 TV phụ trách báo cáo (Thế Vinh) xác nhận bảo mật và định danh. Bằng chứng là test R2, liên kết sai và số đo sai digest.

## 2. CLI độc lập — Phase 1

- [x] 2.1 TV phụ trách báo cáo (Thế Vinh) xuất JSON và Markdown, bảo vệ đầu vào và lưu lịch sử. Bằng chứng là test thư mục tạm, đọc lại, trùng runId và chống ghi đè.
- [x] 2.2 TV phụ trách báo cáo (Thế Vinh) kiểm tra lệnh thực bằng fixture, lỗi đầu vào, dữ liệu riêng tư và trạng thái chưa hoàn tất. Bằng chứng là test CLI offline.

## 3. Bàn giao — Phase 1

- [x] 3.1 TV phụ trách báo cáo (Thế Vinh) ghi tài liệu sử dụng, giới hạn và ghi chú nội bộ. Xác nhận typecheck, kiểm thử CLI ngoại tuyến, OpenSpec strict và trạng thái sau apply.

## Bằng chứng ngày 29/12/2026

- `bun test packages/cli/test/offline-report-*.test.ts` đạt 17/17, gồm CLI, lịch sử, kiểm tra dữ liệu và các tình huống lỗi.
- `bun test packages/protocol/test/audit-artifacts.test.ts` đạt 13/13.
- `bun turbo typecheck --force --output-logs=errors-only` đạt 6/6 package, không lấy kết quả từ cache.
- `openspec validate audit-offline-reporting --strict` đạt. [Tài liệu sử dụng](../../../../docs/audit/offline-reporting.md) có quy ước số đo và giới hạn.
- Đã đối chiếu hai phiên bản báo cáo ngoại tuyến trên cùng bộ tệp có sẵn. Bản bổ sung số đo nằm riêng trong lịch sử. Không chạy lại thực nghiệm. Ghi chú nội bộ nằm trong `.local/reviews/audit-offline-reporting/`.

## 4. Đồng bộ với hồ sơ phiên chạy

- [x] 4.1 Đọc trạng thái của sáu bước từ `run.json`, đối chiếu số liệu theo phiên và giữ tương thích hồ sơ cũ. Kiểm tra bằng phiên giả lập và dữ liệu tổng hợp, gồm trường hợp dùng lại kết quả, hủy và trộn phiên.

Ngày 30/12/2026, 51/51 test đạt, gồm 16 test phiên chạy giả lập, 22 test báo cáo và 13 test hợp đồng artifact. Báo cáo được tạo độc lập sau khi có dữ liệu đã lưu.
