# Tasks

Pon bảo bắt đầu ngày 05/12/2026 mà không trả lời Q1–Q2, nên dùng đề xuất: mặc định `fallback`, câu Q2 tách thành việc riêng. Chỉ kiểm offline, không gọi model thật, không commit khi Pon chưa bảo.

## 1. Luật

- [x] 1.1 `target-resolver.ts`: `resolveBareName(names, paths, read)` trả target khi đúng một contract hoặc library trong mã của repo có hàm external/public, không phải view/pure, mang tên đó. Bằng chứng: unit test cho từng trường hợp trong `design.md` §Kiểm.
- [x] 1.2 `report-normalizer.ts`: liệt kê tên hàm trần theo thứ tự tiêu đề rồi đến thân, bỏ qua khối code. Bằng chứng: unit test.

## 2. Cờ và ghi nguồn (R1)

- [x] 2.1 Thêm `bareNameTargets` (`off`, `fallback`, `first`) vào config run (snapshot cũ đọc ra `off`) và CLI `--bare-name-targets`. Bằng chứng: test schema, test CLI, ba giá trị cho config digest khác nhau.
- [x] 2.2 `snapshot-ingestion.ts` và `run-stages.ts` gọi luật theo cờ, ghi `targetSource` vào event. Bằng chứng: test cho cả ba giá trị. Với `first`, model không được gọi khi luật đã ra target; với `fallback`, luật chỉ chạy sau model.

## 3. Kiểm

- [x] 3.1 `bun turbo typecheck`, `bun turbo test`, demo, stress.
- [x] 3.2 Khảo sát 253 báo cáo và bảng so nhãn (phía chấm), ghi vào `docs/judge-reports/bare-name-target-check.md`.
- [x] 3.3 Chạy offline `--mock --bare-name-targets first` với wenwin M03: có target mà không gọi model.

Bằng chứng: `docs/judge-reports/bare-name-target-check.md`. 34 báo cáo có target từ tên hàm trần; trong 27 báo cáo có nhãn, 12 trùng nhãn.

Khác plan: mặc định `fallback` chỉ áp dụng cho CLI. `JudgeRunner` gọi thẳng (ví dụ từ server) không đặt cờ thì vẫn là `off`, để không đổi hành vi server khi chưa được duyệt.

## Việc riêng (chưa làm)

- Q2: target của claim nên là hàm báo cáo bàn tới hay entrypoint mà kẻ tấn công gọi. Luật cũ trùng nhãn khoảng 40%, luật mới 12/27.
