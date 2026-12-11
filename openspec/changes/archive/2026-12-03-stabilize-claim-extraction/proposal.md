# Proposal: ổn định bước tách claim

> Trạng thái: **plan chờ Pon duyệt**. Chưa sửa code.

## Why

Trong các đợt chạy live 30/11 và 01–03/12, có 4 run dừng sớm ở `INSUFFICIENT_REPORT` trên những báo cáo đúng là valid: Sonnet M03, glm M03, mimo M07 và một lượt qwen M03. Model bảo "báo cáo thiếu thông tin", nên run kết thúc trước khi model kịp đọc mã nguồn hay PoC.

Mình đã tìm nguyên nhân, không tốn token:

1. **Báo cáo Code4rena không được đọc bằng luật.** `draftClaim` không lấy được root cause ở **92/253** báo cáo valid. Gần như tất cả là báo cáo Code4rena: nguyên nhân gốc nằm ở đoạn mở đầu ngay dưới tiêu đề, không có heading riêng. Vì vậy hơn 1/3 số báo cáo phải nhờ model tách, và bước đó lại có biến động giữa các lần chạy.
2. **Giới hạn output 2.000 token của bước tách quá nhỏ cho model có suy luận.** Lượt mimo M07 bị dừng dùng **đúng 2.000 token output**, tức câu trả lời bị cắt trước khi kịp ra JSON. Các lượt mimo khác dùng 250 đến 1.950 token, rất sát giới hạn.
3. **Không lưu câu trả lời của bước tách**, nên không xem lại được vì sao một lượt fail.
4. **So khớp "chép nguyên văn" quá cứng.** Báo cáo Code4rena có ký tự escape như `\_`. Model chép lại thường bỏ dấu `\`, và đoạn trích bị loại dù đúng nội dung.

## Phục vụ câu hỏi nghiên cứu nào

RQ1 (độ chính xác và độ ổn định giữa các lần chạy). Bước tách claim là đầu vào của mọi run Judge. Biến động ở đây làm nhiễu cả phép so sánh có và không có PoC.

## What Changes

1. **Luật cho Code4rena (0 token):** khi không có heading root cause, lấy đoạn văn đầu tiên dưới tiêu đề làm root cause. Bỏ qua dòng "Submitted by" và các dòng chỉ chứa link. Đoạn lấy ra vẫn là trích nguyên văn. Thử trên dataset: **68/92** báo cáo có thêm root cause, nên số báo cáo cần model tách giảm từ 92 xuống 24.
2. **Nới giới hạn output của bước tách:** dùng giới hạn output của run (`--max-output-tokens`, mặc định CLI 8.192) thay cho hằng 2.000. Khi provider báo bị cắt (`finish_reason: length`), ghi rõ lý do đó.
3. **Thử lại một lần** khi câu trả lời không phải JSON, bị cắt, hoặc không có trường nào dùng được. Số lần thử là cờ cấu hình `claimExtractionAttempts` (mặc định 2), ghi vào config run (R1).
4. **Lưu câu trả lời** của bước tách (đã qua bộ lọc secret) vào event `stage.finished`, để xem lại được.
5. **So khớp nguyên văn bỏ qua escape markdown:** bỏ `\` escape và các ký tự `*`, `_`, `` ` `` ở cả hai phía trước khi so. Đoạn trích vẫn phải có thật trong báo cáo.

## Không làm

- Không đổi prompt tách claim (v2 đã đo là tránh được bộ lọc an toàn của Gemini).
- Không cho model tự điền thông tin không có trong báo cáo.
- Không xử lý lỗi mạng tới provider.

## Capabilities

### Modified

- `judge-run-lifecycle`: bước tách claim có luật Code4rena, thử lại có giới hạn, và lưu câu trả lời.

## Ảnh hưởng

- `packages/core/src/ingestion/report-normalizer.ts`: luật đoạn mở đầu và so khớp nguyên văn.
- `packages/core/src/judge/claim-extraction.ts` và `packages/core/src/runner/run-stages.ts`: giới hạn output, thử lại, lưu câu trả lời.
- `packages/protocol`: thêm cờ `claimExtractionAttempts` và trường câu trả lời trong event.
- Run mới có config digest khác run cũ, vì bộ luật và cờ đều đổi (R1).
