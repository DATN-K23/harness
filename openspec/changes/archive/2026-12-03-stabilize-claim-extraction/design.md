# Design: ổn định bước tách claim

## Bằng chứng (03/12/2026, không tốn token)

| Đo | Kết quả |
|---|---|
| `draftClaim` trên 253 báo cáo valid | 129 đủ trường. 92 thiếu root cause (layout Code4rena, `format: markdown`). Số còn lại thiếu tham chiếu target hoặc thiếu impact |
| Luật "đoạn mở đầu" (bản thử) trên 92 báo cáo thiếu root cause | 68 có thêm root cause, 24 vẫn cần model |
| Output token của bước tách (DB tạm, 01–03/12) | mimo: 246–1.950 ở các lượt ok, **2.000** ở lượt fail (M07). qwen: 2.486–5.610 (provider này không tuân giới hạn 2.000) |

## Quyết định

1. **Luật đoạn mở đầu** (`draftClaim`, chỉ dùng khi không có root cause từ dòng `Key:` hay heading):
   - Lấy heading đầu tiên của báo cáo làm tiêu đề.
   - Đoạn văn đầu tiên sau đó là root cause. Dừng ở dòng trống, heading tiếp theo hoặc code fence.
   - Bỏ qua dòng `*Submitted by…*` và các dòng chỉ chứa link.
   - Đoạn phải dài ít nhất 40 ký tự.
   - `format` đổi thành `code4rena` khi có dòng "Submitted by", để ghi lại đúng layout.
2. **Giới hạn output**: `min(run.maxOutputTokens, 8192)` thay cho hằng `MaxExtractionOutputTokens = 2000`.
3. **Thử lại**: tối đa `claimExtractionAttempts` lượt (mặc định 2). Lượt sau chỉ chạy khi lượt trước không ra JSON, bị cắt, hoặc không có trường nào qua được kiểm tra nguyên văn. Mỗi lượt là một provider attempt có tính token như thường.
4. **Lưu câu trả lời**: `stage.finished` của `claim_extraction` thêm `extractionReplies`, gồm văn bản đã lọc secret và cắt còn tối đa 4.000 ký tự cho mỗi lượt. Câu trả lời được tạo từ chính báo cáo (là dữ liệu model được phép thấy), không chứa nhãn (R2). Nó đi qua kiểm tra R2 của event như mọi payload khác.
5. **So khớp nguyên văn**: chuẩn hoá cả hai phía (bỏ `\` đứng trước ký tự markdown, bỏ `*`, `_`, `` ` ``, gộp khoảng trắng) rồi mới kiểm tra "là đoạn con của báo cáo". Giá trị lưu vào claim vẫn là đoạn model trả về.

## Đo sau khi làm

- **0 token:** chạy lại khảo sát `draftClaim` trên 253 báo cáo. Kỳ vọng còn khoảng 24 báo cáo thiếu root cause (thay vì 92). Unit test cho từng quyết định.
- **Cần duyệt riêng (tốn token):** cho model tách claim trên 24 báo cáo còn thiếu, mỗi báo cáo 2 lần, với 1 model nhỏ (ví dụ glm-5.3-flash). Mỗi lượt tốn khoảng 12k–20k token, nên tổng khoảng 48 lượt × 15k ≈ **0,7M token**. Đo tỉ lệ tách thành công và độ ổn định giữa 2 lần.

## Rủi ro

- Đoạn mở đầu có thể chỉ là phần giới thiệu, chưa nêu nguyên nhân. Nó vẫn là trích nguyên văn, và các bước sau vẫn đối chiếu với mã nguồn, nên rủi ro thấp hơn việc dừng run. Có thể đọc tay 20 mẫu để kiểm.
- Thử lại làm tăng token ở những ca khó. Số lần thử có giới hạn và ghi vào config.
