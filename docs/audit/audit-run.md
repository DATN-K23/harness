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
- **`--max-tokens`** là trần của B3 (mặc định 1.500.000). B1 có trần riêng 300.000. Graph, B2 và Judge chưa có trần tổng.
- **Mã thoát:** 0 hoàn tất, 1 một phần hoặc thất bại, 130 đã huỷ (Ctrl+C).

## run.json

| `status` | Nghĩa |
|---|---|
| `running` | Đang chạy. Nếu `updatedAt` đã cũ thì phiên bị tắt ngang |
| `completed` | Mọi bước xong. 0 finding vẫn là hoàn tất, khi đó Judge là `not_applicable` |
| `partial` | Có mục lỗi, thiếu nhãn, xếp hạng bản đồ lỗi, hoặc B1 không ra câu hỏi nào |
| `failed` | Một bước trước Judge hỏng hẳn, các bước sau còn `pending` |
| `cancelled` | Người dùng huỷ. Chạy lại lệnh để làm tiếp |

Mỗi bước ghi `counts` (`total` = `ok` + `failed`), `tokens` (`null` là không đo được) và `reused`. Token của bước bị lỗi hoặc bị huỷ không được ghi. Chạy lại trong cùng thư mục thì bản cũ được giữ ở `run-<sessionId>.json`.

## Báo cáo và giới hạn

[Báo cáo ngoại tuyến](offline-reporting.md) đọc hồ sơ đã lưu và xuất JSON cùng Markdown bằng lệnh riêng. Phiên chạy không tự xuất báo cáo.

Các phần còn thiếu gồm hồ sơ nghiệm thu và hai mục sau.

- Khoá thư mục: đừng chạy hai phiên cùng lúc trên một thư mục.
- Phiên bản mã nguồn (Git SHA) trong `run.json`.
