# Tasks

Hoàn thành 4/4 mục ngày 28/12/2026. Giữ `intentDocsOnly` tắt mặc định.

## 1. Cờ (R1)
- [x] 1.1 Protocol, core, `VerificationChecks` `intentDocsOnly` (mặc định `off`); CLI `--intent-docs-only`; snapshot của run. Bằng chứng: test protocol, test runner, test CLI.

## 2. Hành vi
- [x] 2.1 Hạ `yes` thành `unclear` khi không phải mọi span đều là docs, cùng khối với `intentSourceNamesTarget`. Bằng chứng: unit test (README giữ, `.sol` hạ, trộn README và `.sol` hạ, không có span thì hạ); test runner bật/tắt.

## 3. Kiểm
- [x] 3.1 typecheck, test, demo, stress, `openspec validate`.
- [x] 3.2 Đo trên tập val 20 ca × 3 lần bật/tắt cờ (cửa sổ 200k, `ocg/glm-5.3-flash`, 28/12/2026; snapshot sạch `val-decent-clean`): bật 0/20 bỏ phiếu (3/60 run), tắt 2/20 (8/60), cả hai nhánh 34/60 `schema_repair_exhausted` do model reasoning chạm trần output 2048. Bản val 10–11/12 (tắt cờ) chỉ có 5 kết quả hướng `intendedBehavior: yes` trong 3 run, đều trích `.sol` và cả 3 run đã đúng `invalid`; 57 run còn lại cờ không thể đổi kết quả. Kết luận: không có bằng chứng cải thiện; giữ mặc định tắt; đóng change. Chi tiết: [báo cáo validation ngày 28/12](../../../../docs/judge-reports/judge-intent-docs-only-val-check.md).
