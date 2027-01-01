## Context

B3 ghi `findings.json`, `run.json` và `findings.trace.json`. Mỗi lần gọi provider nằm ở `provider.attempted` với `usage` và `costUsd`; kết thúc lượt có thể là `model.responded`, `run.budget_exhausted`, `run.cancelled`, `run.failed` hoặc `run.completed` (khi bị cắt ngắn). Trace cũ dùng `output` thô và không có `goalId` trực tiếp.

## Goals / Non-Goals

- Mục tiêu: giải thích được chi phí và lý do dừng từng goal mà không gọi model, không lộ nội dung; USD chỉ hiện khi toàn bộ lượt gọi có đơn giá xác nhận; benchmark lặp lại được và không gọi mạng.
- Không thuộc phạm vi: thay đổi Judge, chấm điểm lỗ hổng thật, tự động sửa mã nguồn, thêm nhà cung cấp mới, tăng mặc định ngân sách B3.

## Decisions

- Nhãn lý do lấy từ `b3-report/accounting.ts` và dùng chung cho Markdown/CSV/JSON. Nhiều giới hạn cùng chạm (`observedLimits.length > 1`) trả `budget_unknown`; chỉ dùng `context_window`/`run_budget`/`stage_budget` khi quyết định ghi nhận phân biệt được. Phản hồi phải parse thành JSON có mảng `findings` (hoặc `result` cho phản biện) mới tính là `answered`; văn xuôi là `invalid_reply`, `finishReason = length` là `incomplete`.
- Lượt provider có `usage` hợp lệ dù tổng token bằng 0 vẫn là lượt đã đo (không phải thiếu số liệu), để lỗi/hủy trước khi gọi không làm mất trạng thái `priced`. Lượt có `usage = null` mới tăng `missingUsage`.
- `reasoningTokens`/`cachedTokens` là trường tùy chọn trong `TokenUsage`; báo cáo đếm riêng phần đã có (`reasoningCalls`, `cachedCalls`) và không suy đoán số còn thiếu. Runner cộng dồn theo provider báo.
- Giá USD lấy từ override `MODEL_INPUT_COST_PER_MTOK`/`MODEL_OUTPUT_COST_PER_MTOK` của CLI hoặc trường `pricing` sẵn có. Nếu bất kỳ lượt nào `unpriced` hoặc thiếu usage/giá, tổng USD là 0 kèm `priced=false` và báo cáo hiển thị `—`.
- Sửa JSON tối đa `maxSearchRepairs` (mặc định 1) bằng cách gửi lại prompt gốc kèm `FindingRepairInstruction`; token của cả lượt đầu và lượt sửa được cộng vào goal, `retries` ghi trong cờ artifact và diagnostics.
- Benchmark dùng 10 task tổng hợp cố định (3 ngắn, 3 vừa, 4 dài), sinh `cards/goals/bundles` hợp lệ và dùng `buildAuditFindings` thật với runner giả lập theo profile. Mỗi profile mô phỏng hành vi (đúng, trả lời dài, sửa JSON, hủy/lỗi/hết ngân sách) và tính token/cost theo độ dài prompt/phản hồi. Báo cáo lưu dataset digest, prompt digest từng task, cấu hình, Git commit, các lần đo và thống kê (trung bình, trung vị, độ lệch chuẩn tổng thể). `completionRate` = số goal `status = ok` / tổng; `qualityOnAnswered` = số câu đúng / số goal đã trả lời (0 nếu chưa trả lời câu nào). Task chưa trả lời không bao giờ được tính đúng/hoàn thành.

## Risks / Trade-offs

- Phân loại ngân sách dựa trên bằng chứng trong trace; nếu thiếu `context.allocated` hoặc nhiều giới hạn cùng lúc thì trả `budget_unknown` thay vì đoán.
- Benchmark là giả lập xác định, không thay thế đo hiệu năng thật của model; dùng để kiểm chứng logic kế toán, sửa JSON, ngân sách và thống kê. Khi đo model thật cần chạy B3 và `audit:report:b3`.
- Việc sửa JSON thêm một lượt gọi có thể tăng chi phí; mặc định giới hạn 1 lượt và có thể tắt bằng `--repair-attempts 0`.
- Báo cáo B3 đọc trace nội bộ nên chỉ dùng trên thư mục tin cậy; Markdown/CSV không xuất câu hỏi, prompt hay nội dung trả lời.
