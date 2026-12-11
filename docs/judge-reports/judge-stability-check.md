# Kiểm độ ổn định của run Judge (05/12/2026)

Model `ocg/glm-5.3-flash`, gọi qua 9router (OpenCode Go). Đợt chạy gồm 10 finding valid có PoC chạy được, mỗi finding chạy có và không có `--poc`, lặp 2 lần: **40 run, 4,38M token**, trong khoảng 46 phút.

Cờ dùng mặc định của CLI hiện tại:
- `continueAfterPocFailure` bật khi có `--poc`
- `claimExtractionAttempts` = 2
- `bareNameTargets` = `fallback`

Mỗi run giới hạn 300k token, 60 step, 8192 token output, 300 s cho mỗi lượt gọi model. Dữ liệu lưu ở Postgres tạm `127.0.0.1:5434`, không dùng DB trong `.env`.

## Kết quả

| Tiêu chí | Kết quả |
|---|---|
| Run hỏng vì lỗi hạ tầng (`failed`, retry cạn, lỗi provider) | **0/40** (0 lượt gọi lỗi) |
| Bước tách claim dừng sớm | **0**: 24 run cần model tách và cả 24 ok; 16 run không cần model |
| Kết quả Forge giống nhau giữa 2 lần | **10/10 cặp có PoC** (8 PoC pass, 2 PoC fail ở assertion: wenwin M04, basin M02) |
| Verdict của cùng cấu hình giống nhau giữa 2 lần | **19/20 cặp** |
| Verdict đúng nhãn (valid) | có PoC 19/20, không PoC **20/20** |
| Token trung bình mỗi run | có PoC 106k, không PoC 125k |

Cặp duy nhất lệch là **wenwin M04 có `--poc`**. PoC của M04 fail. Lần 1 model chấm invalid (`BENIGN_MECHANICS`), lý do là hạn đăng ký vé chặn được kịch bản tấn công. Lần 2 model chấm valid. Đây là biến động của model trên một finding khó, khi bằng chứng runtime nói ngược với báo cáo, không phải lỗi hạ tầng.

Nguồn target: 28 run lấy từ tham chiếu trong báo cáo, 12 run do model tách. Không run nào cần luật tên hàm trần, vì với `fallback` model đã tìm được target.

## Kiểm offline (0 token)

- `bun turbo typecheck`: 6/6. `bun turbo test`: tất cả pass, trừ `disk-snapshot-e2e` (lỗi đường dẫn macOS, có từ trước).
- `poc:survey` trên 90 PoC: 85/90 dòng giống lần đo ngày 03/12. 5 dòng khác là đúng thay đổi đã định của bộ luật chống gian lận v2: PoC fork chain đổi từ `cheat_detected` sang `unsupported`. Khung test và kết quả Forge không đổi.

## Giới hạn trước khi đo performance

- Cả 10 finding đều là valid, nên đợt này **chưa đo được false positive**. Đo performance cần thêm finding invalid (có trong `contest-dataset/<slug>/finding/invalid`) và chia theo nguyên contest (R3).
- Mới dùng 1 model. Đợt 01–03/12, qwen và mimo bị lỗi mạng tới OpenCode Go ở 6/20 run.
