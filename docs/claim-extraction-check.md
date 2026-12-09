# Kiểm bước tách claim (03/12/2026, change `stabilize-claim-extraction`)

Không gọi model, 0 token. Phạm vi: 253 báo cáo valid trong `contest-dataset`. Đo bằng `draftClaim` (luật, không model) trước và sau change.

| Trường hợp | Trước | Sau |
|---|---:|---:|
| Đủ root cause, đường tấn công/impact và tham chiếu target | 129 | **179** |
| Thiếu root cause | 92 | **24** |
| Có root cause nhưng không có tham chiếu target nào | 29 | 42 |
| Thiếu đường tấn công và impact | 10 | 10 |

Root cause của báo cáo Code4rena giờ được lấy nguyên văn từ đoạn mở đầu dưới tiêu đề. Có thêm 50 báo cáo đủ trường mà không cần gọi model. Dòng "không có tham chiếu target" tăng từ 29 lên 42 vì 13 báo cáo trước đây thiếu cả hai thứ, nay đã có root cause nhưng vẫn thiếu target.

## Còn lại cho model

- **Target:** 44 báo cáo không nêu `Contract.function` hoặc link tới dòng mã. Ví dụ wenwin M03 chỉ ghi `claimWinningTickets()`. Những báo cáo này vẫn cần bước tách claim bằng model, nên thay đổi số 2–4 dưới đây mới quan trọng.
- **Root cause:** 24 báo cáo vẫn cần model.

## Thay đổi ở bước gọi model

1. Giới hạn output = giới hạn của run, tối đa 8.192 (trước là 2.000). Lượt mimo M07 bị dừng ngày 02/12 đã dùng đúng 2.000 token.
2. Cờ `claimExtractionAttempts` (mặc định 2, snapshot cũ đọc là 1): câu trả lời không phải JSON, bị cắt, hoặc không dùng được thì hỏi lại một lần. Mỗi lần là một step riêng (1, 2) trong `provider.attempted`. CLI có `--claim-extraction-attempts`.
3. `stage.finished` của `claim_extraction` lưu `extractionReplies`: lần thử, `finishReason`, câu trả lời đã lọc secret, tối đa 4.000 ký tự.
4. So khớp nguyên văn bỏ qua escape (`\_`) và dấu `*`, `_`, `` ` ``. Đoạn không có trong báo cáo vẫn bị loại.

## Kiểm thử

| Lệnh | Kết quả |
|---|---|
| `bun turbo typecheck` | 6/6 |
| `bun turbo test` | core 1.098 pass, 1 fail (`disk-snapshot-e2e`, có sẵn từ trước); protocol 171, cli 83, server 73, llm 50, schema 2 |
| Demo 6 kịch bản, stress 100 run | 0 lỗi |

Chưa đo bằng model thật. Nếu muốn đo, cần duyệt riêng: tách claim 2 lần cho các báo cáo còn thiếu, với 1 model nhỏ. Ước tính khoảng 0,7M token cho 24 báo cáo, hoặc khoảng 2M nếu tính cả 44 báo cáo thiếu target.
