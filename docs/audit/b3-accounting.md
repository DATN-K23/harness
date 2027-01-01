# Hậu kiểm chi phí B3 theo goal

[Đặc tả](../../openspec/specs/b3-accounting-benchmark/spec.md) · [Quyết định thiết kế](../../openspec/changes/archive/2027-01-01-b3-accounting-benchmark/design.md)

Lệnh này đọc một phiên B3 đã lưu, không gọi model hoặc sửa kết quả. Chỉ dùng với trace nội bộ được phép đọc. Lệnh `audit:report` thông thường vẫn không mở trace.

```sh
bun run audit:report:b3 --dir <thư-mục-phiên>
```

Thư mục mặc định là `.local/b3-reports/<digest>/`. Có thể chỉ định `--out` bên ngoài nguồn. Công cụ xuất bảng `report.md`, dữ liệu chi tiết `report.json` và `goals.csv` với một dòng mỗi goal. Xuất lại cùng nội dung sẽ kiểm tra bản đã lưu. Không đưa câu hỏi, mã nguồn, prompt, nội dung trả lời hoặc thông báo lỗi thô vào báo cáo.

## Ghép các lượt xử lý

Đầu vào gồm `run.json`, `goals.json`, `findings.json` và `findings.trace.json`. Mỗi tệp tối đa 32 MiB. Cần bước B3 có thời gian bắt đầu, kết thúc, bộ đếm và không dùng lại nguyên kết quả phiên trước.

Trace cũ không ghi trực tiếp mã goal cho từng lượt. Công cụ so khớp câu hỏi duy nhất trong mục đầu vào ban đầu và kiểm tra thứ tự với `goals.json`. Lượt phản biện được nhận dạng qua dấu hiệu của định dạng cũ và ghép với goal đã trả lời liền trước. Nếu câu hỏi trùng, định dạng đổi, thiếu trace hoặc bộ đếm không khớp, công cụ từ chối suy đoán. Số goal đã trả lời được đối chiếu với hồ sơ đã lưu, không đánh giá lại chất lượng câu trả lời.

## Phân loại và tổng hợp

- `run_budget` ghi nhận ngân sách riêng không đủ cho lượt tiếp theo. `stage_budget` ghi nhận ngân sách chung B3 là yếu tố giới hạn trong khi ngân sách riêng vẫn đủ.
- `context_window` chỉ dùng khi yêu cầu vượt cửa sổ ngữ cảnh nhưng ngân sách còn đủ. Khi nhiều giới hạn cùng chạm hoặc thiếu số liệu để phân biệt, dùng `budget_unknown`.
- Các lý do khác gồm lỗi dịch vụ, phản hồi bị cắt ngắn, lỗi định dạng có xác nhận, thời gian, chi phí, số bước, số lượt công cụ, không tiến triển, hủy và không rõ. `noProviderCall` là thuộc tính độc lập nên không cộng thêm vào số goal thất bại.
- Số token và số lượt lấy từ `provider.attempted`. `search` là phần xử lý chính, `reviews` chứa từng lượt phản biện, `combined` là tổng hai phần. Trong CSV, các cột `search_*` chỉ đo phần chính. Các cột `calls`, `input`, `output`, `known_tokens` và `elapsed_ms` đã bao gồm phản biện.
- Khi không có số liệu sử dụng cho một lần gọi, `missingUsage` tăng và `knownTokens` chỉ là mức tối thiểu. Goal chưa gọi model có 0 lần gọi và 0 token. Thời lượng từng lượt tính theo mốc sự kiện đầu và cuối. `wallMs` là thời gian toàn bước từ `run.json`.
- Mã goal thuộc riêng từng phiên. Hai goal trùng mã ở hai phiên vẫn có thể chứa câu hỏi khác nhau.

## Mã lý do chuẩn

Báo cáo dùng đúng một bộ mã cho JSON, Markdown và CSV:

| Mã | Nghĩa |
|---|---|
| `answered` | Phản hồi cuối là JSON hợp lệ có mảng `findings` (hoặc `result` với lượt phản biện) |
| `invalid_reply` | Model dừng bình thường nhưng output không đúng định dạng JSON yêu cầu |
| `incomplete` | Phản hồi bị cắt (`finishReason = length`) hoặc `run.completed` có `outputTruncated` |
| `run_budget` | Ngân sách riêng của lượt chạy (mặc định 200.000 token) không đủ cho lượt kế tiếp |
| `stage_budget` | Ngân sách chung B3 (mặc định 1.500.000 token) là giới hạn trong khi ngân sách riêng còn đủ |
| `context_window` | Yêu cầu vượt cửa sổ ngữ cảnh nhưng ngân sách còn đủ |
| `budget_unknown` | Thiếu số liệu phân biệt hoặc nhiều giới hạn cùng chạm đồng thời |
| `provider_error` | Lượt gọi lỗi provider (`run.failed`, `provider_*`, lỗi provider) trước khi có câu trả lời |
| `wall_clock`, `cost_budget`, `max_steps`, `max_tool_calls`, `no_progress` | Các giới hạn tương ứng được runner ghi nhận |
| `cancelled` | Lượt chạy bị hủy (`run.cancelled`) |
| `unknown` | Không đủ bằng chứng để phân loại |

Quy tắc: chỉ dùng `context_window`, `run_budget` hay `stage_budget` khi quyết định cuối trong `context.allocated` cho thấy đúng một giới hạn vượt; nếu `observedLimits` có từ hai giới hạn trở lên hoặc thiếu `context.allocated`, trả `budget_unknown`. Số goal `answered` phải khớp `counts.ok` trong `run.json`; nếu không, công cụ từ chối xuất báo cáo.

## Token chi tiết, retry và chi phí

- `provider.attempted` có thể chứa `usage.reasoningTokens` và `usage.cachedTokens` (provider báo qua `completion_tokens_details.reasoning_tokens` / `prompt_tokens_details.cached_tokens`). Báo cáo cộng riêng hai loại này cùng số lượt có số liệu (`reasoning_calls`, `cached_calls`); lượt không báo không bị suy đoán là 0.
- Khi B3 phải sửa JSON (`--repair-attempts`, mặc định 1), trace có thêm lượt tìm kiếm mang `FindingRepairInstruction`. Công cụ ghép lượt sửa vào đúng goal, cộng token mọi lượt vào `search`/`combined`, ghi `retries` và cột `json_repairs`; cột `final_search_calls` chỉ tính lượt cuối.
- Lượt có `usage = null` làm tăng `missing_usage`; tổng token khi đó là mức tối thiểu (dấu `≥`). Lượt có `usage` toàn số 0 vẫn là lượt đã đo, không phải thiếu số liệu.
- `cost_usd` chỉ có giá trị khi **mọi** lượt gọi có `usage` và được đánh giá `priced` (có `costUsd` từ gateway, không mang `pricing = unpriced`). Thiếu một lượt hoặc một lượt unpriced thì tổng USD bằng 0 kèm `priced = false`, hiển thị `—`. Chi phí của lượt bị hủy hoặc lỗi provider vẫn được giữ nếu `provider.attempted` đã ghi usage và cost.
- Với `audit:findings`, đặt `MODEL_INPUT_COST_PER_MTOK` và `MODEL_OUTPUT_COST_PER_MTOK` (đủ cả hai, số hữu hạn không âm, USD trên triệu token) để gateway tính `costUsd` và đánh dấu `pricing = priced`. Giá trị này được lưu trong `config.json` dưới `hypo.pricing`; không có giá thì `pricing: null`.

## Sửa JSON và ngân sách B3

- `--repair-attempts <n>` (mặc định `1`): số lượt gửi lại tối đa khi phản hồi tìm kiếm không phải JSON hợp lệ. `0` tắt sửa. Cờ `searchRepairAttempts` được ghi trong `findings.json`.
- `--max-run-tokens <n>` (mặc định 200.000): ngân sách token của một lượt tìm/phản biện; `--max-tokens <n>` (mặc định 1.500.000) là ngân sách chung cả bước B3.
- `--max-steps <n>` (mặc định 10) và `--max-tool-calls <n>` (mặc định 20) giới hạn số bước model và số lượt công cụ của một lượt tìm/phản biện; model lý luận dài (DeepSeek high trên Fjord) cần nâng lên (ví dụ 18 bước, 60 lượt công cụ) để tránh `max_steps`/`max_tool_calls`. Lời nhắc sửa JSON cấm fence, markup DSML và lời bàn thêm.
- Bộ đọc phản hồi lấy đối tượng JSON cân bằng đầu tiên, nên chấp nhận JSON đứng trước hoặc sau lời giải thích ngắn (kể cả văn xuôi có dấu ngoặc nhọn); mảng JSON cấp cao nhất vẫn bị từ chối. Với trace cũ, hậu kiểm thử cách đọc tuần tự trước đó và đối chiếu `counts.ok` trong `run.json` để không suy đoán sai các goal đã lưu.
- Phản hồi văn xuôi không còn bị tính là `answered`; nếu lượt sửa cũng thất bại, goal giữ `invalid_reply` và vào `unansweredGoals`.

## Benchmark giả lập 10 tác vụ

```sh
bun run audit:benchmark:b3 --runs 3 --models sim-accurate,sim-repair --out .local/b3-benchmarks/report.json
```

Lệnh chạy ngoại tuyến, không gọi model thật. Bộ dữ liệu cố định gồm 10 tác vụ đọc hiểu code tổng hợp (3 đầu vào ngắn, 3 vừa, 4 dài); cùng một bộ `cards/goals/bundles` và prompt (có digest) được dùng cho mọi model. Báo cáo JSON lưu `dataset.digest`, digest từng prompt, `config` (số lần đo, ngân sách, cờ sửa, mô tả model), `git` (`commit`, `dirty`), từng lần đo và thống kê `mean`/`median`/`stddev` (độ lệch chuẩn tổng thể) cho `completionRate`, `qualityOnAnswered`, `totalTokens`, `costUsd`, `retries`.

Các model giả lập: `sim-accurate` (đúng 10/10), `sim-verbose` (trả lời dài bất thường ở T-09, bỏ sót T-04), `sim-repair` (sai định dạng lần đầu ở T-02/T-07 rồi sửa), `sim-unreliable` (hủy T-08, lỗi provider T-09, hết ngân sách T-10). `completionRate = answered / 10`; `qualityOnAnswered = correct / answered` (0 nếu chưa trả lời câu nào). Task chưa trả lời không được tính là hoàn thành hay đúng; chi phí của lượt hủy/lỗi vẫn được ghi. Có thể đổi ngân sách để kiểm tra ngân sách thiếu (ví dụ `--max-run-tokens 1000` chỉ đủ cho các task ngắn).
