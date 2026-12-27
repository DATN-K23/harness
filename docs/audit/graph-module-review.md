# Module tài liệu kiến trúc · Bàn giao

## Trạng thái hiện tại

Dùng lại Verification V3 cũ và [artifact Fjord V3](../architecture/fjord-v3/semantic-review.md) (94/96, 97,92% theo bảng chấm đã lưu). Không gọi lại model để tạo điểm này. Các lượt thử V3 mới giữ làm lịch sử; không dùng làm kết quả mặc định.

## Đối chiếu kế hoạch

| Hạng mục | Trạng thái |
|---|---|
| Đọc và kiểm tra Card, discovery, builder, merge | Done |
| EXTRACTED và INFERRED | Done |
| Markdown, Graphify và tra cứu nguồn | Done |
| Verification V1, V2, V3 cũ | Done về cơ chế; V3 còn 3N8 và 3E14 theo bảng chấm |
| Cache, checkpoint, telemetry | Done |
| Tách core và CLI | Done: core xử lý dữ liệu và xác minh; CLI ghép gateway, cấu hình và I/O |
| Graph theo schema v1 cho pipeline B1/B2 | Chưa triển khai trong module tài liệu độc lập |
| Đánh giá contest mới và độ biến thiên | Chưa thực hiện |

## Kiến trúc và file

- `packages/core/src/architecture-docs/`: build, facts, views, review, render, graphify, verification V2/V3, hai engine, session, publication và report.
- `packages/cli/src/architecture/`: adapter checkpoint, lệnh build, graphify, verify V2/V3 và các re-export giữ đường dẫn cũ.
- Test tại `packages/cli/test/architecture*.ts`, `verification-v2.test.ts`, `verification-v3.test.ts`, `packages/core/test/architecture-docs/` và `packages/core/test/architecture.test.ts`.
- Manifest core và bun.lock cập nhật cho export và Zod.

V3 giữ logic chọn câu của phiên bản cũ. Các bước đề xuất sửa bổ sung, chứng nhận cuối và guard mới đã được gỡ khỏi luồng. Không thay đổi artifact V3 cũ.

## Chạy lại

```bash
ARCHITECTURE_PROVIDER=opencode-go bun run --cwd packages/cli architecture:verify-v3 -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --input ../../docs/architecture/fjord-verified \
  --out ../../docs/architecture/fjord-v3 \
  --reviewer gpt-5.6-luna

bun turbo typecheck
bun turbo test
```

Thư mục V3 đã có sẽ được kiểm tra digest và dùng cache. Chọn thư mục mới để gọi model thật. Kết quả mới có thể khác 94/96.

Lần kiểm tra trước có một lỗi toàn repo do thiếu Forge/solc được ghim cho darwin-arm64; test module qua. Xem [kế hoạch Graph](graph-phase-1.md) và [lịch sử thử nghiệm](../architecture/fjord-v3-guarded/semantic-review.md).
