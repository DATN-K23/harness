# Chạy cả pipeline Audit bằng một lệnh

`audit:run` gọi lần lượt Card, Graph, B1, B2, B3 và Judge trong một thư mục `runs/<runId>/`. Lệnh này gọi model có trả phí.

```bash
# Đã có cards.json (và các file khác nếu có)
bun run audit:run -- --dir runs/sample-fjord --store <thư-mục-snapshot>

# Dựng cả cards.json: cần Linux x64 và đã chạy cards:prepare
bun run audit:run -- --dir runs/<runId> --store <thư-mục-snapshot> --snapshot <id> --repo <contest>
```

- **Bước đã có file thì dùng lại**, không gọi model. Muốn làm lại thì chuyển file đó đi chỗ khác. Judge chỉ chấm finding chưa có nhãn.
- **Kiểm trước khi tốn tiền:** cấu hình model, liên kết giữa các file, tên thư mục trùng `runId`, snapshot mở được.
- **`--max-tokens`** là trần của B3 (mặc định 1.500.000). `--max-run-tokens` (mặc định 200.000) là trần một lượt tìm/phản biện; `--max-steps` (mặc định 10) là số bước model tối đa một lượt; `--max-tool-calls` (mặc định 20) là số lượt công cụ tối đa một lượt; `--repair-attempts` (mặc định 1) là số lượt sửa JSON tối đa. B1 có trần riêng 300.000. Graph, B2 và Judge chưa có trần tổng.
- **Mã thoát:** 0 hoàn tất, 1 một phần hoặc thất bại, 130 đã huỷ (Ctrl+C).

## run.json

| `status` | Nghĩa |
|---|---|
| `running` | Đang chạy. Nếu `updatedAt` đã cũ thì phiên bị tắt ngang |
| `completed` | Mọi bước xong. 0 finding vẫn là hoàn tất, khi đó Judge là `not_applicable` |
| `partial` | Có mục lỗi, thiếu nhãn, xếp hạng bản đồ lỗi, hoặc B1 không ra câu hỏi nào |
| `failed` | Một bước trước Judge hỏng hẳn, các bước sau còn `pending` |
| `cancelled` | Người dùng huỷ. Chạy lại lệnh để làm tiếp |

Mỗi bước ghi `counts` (`total` = `ok` + `failed`), `tokens` (`null` là không đo được) và `reused`. Khi Graph dừng và trả về số liệu, phiên vẫn lưu phần đã đo. Các bước khác có thể không có số token khi gặp lỗi hoặc bị hủy. Chạy lại trong cùng thư mục thì bản cũ được giữ ở `run-<sessionId>.json`.

### Khi Graph dừng

Đọc `steps.graph.status`, `error` và `failure` trong `run.json`. Trường `failure` chỉ có khi Graph chuyển số liệu về cho bộ điều phối. Phiên cũ, tiến trình bị tắt đột ngột hoặc lỗi ngoài bộ dựng Graph có thể thiếu trường này.

- `stopReason` mô tả lý do dừng. Trong `attempts`, xem `phase`, `stepIndex`, `attemptIndex`, `finishReason`, `errorCategory` và các trường tùy chọn `statusCode`, `classification`, `isTimeout`. Không suy ra timeout từ mã HTTP hoặc thời gian chờ. HTTP 503 chưa cho biết thành phần nào trong dịch vụ gặp lỗi.
- `startedAt` và `endedAt` của bước bao trùm toàn bước. `failure.wallMs` đo thời gian trong bộ dựng Graph. `modelMs` cộng độ trễ của các lượt gọi mới, bao gồm lượt lỗi. Không cộng ba đại lượng này với nhau. `latencyMs` đo từng lượt.
- `calls` đếm lượt gọi của phiên hiện tại. `checkpointHits` đếm kết quả cũ được dùng lại. Các kết quả cũ không được cộng vào chi phí của phiên mới. Lưu chi tiết tối đa 64 lượt cuối để giới hạn kích thước tệp. Tổng vẫn tính trên toàn bộ lượt mới.
- `knownUsage` ghi số token đầu vào, đầu ra và tổng đã đo, gồm cả phản hồi bị cắt ngắn nếu dịch vụ trả số liệu. Khi nguồn chỉ có bộ đếm 0 thay thế cho số liệu thiếu, lượt đó có `usage: null`. Nếu `unknownUsageCalls` lớn hơn 0 thì `steps.graph.tokens` là `null`. Không thể suy ra số token đã tính phí cho những lượt đó.

## Báo cáo và giới hạn

[Báo cáo ngoại tuyến](offline-reporting.md) đọc hồ sơ đã lưu và xuất JSON cùng Markdown bằng lệnh riêng. Phiên chạy không tự xuất báo cáo.

Các phần còn thiếu gồm hồ sơ nghiệm thu và hai mục sau.

- Khoá thư mục: đừng chạy hai phiên cùng lúc trên một thư mục.
- Phiên bản mã nguồn (Git SHA) trong `run.json`.
