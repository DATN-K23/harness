# Kiểm thử tài liệu kiến trúc Fjord trên 9router

**Chưa đạt ngưỡng nghiệm thu ngữ nghĩa trên 95%.** Bản V3 đã lưu ngày 27/12/2026 đạt 41/45 (91,11%). Có thể mở và kiểm tra tài liệu. Gemini trực tiếp qua 9router đã chạy bước kiểm tra chéo, giữ nguyên cả 45 câu. [Bản biên tập tiếng Việt](../architecture/fjord-manual-test-20261227/architecture-edited.md) sửa bốn nhận định ngoài tập chấm.

[Tài liệu V3](../architecture/fjord-manual-test-20261227/v3/architecture.md) · [Chấm từng câu và bốn đề xuất sửa](../architecture/fjord-manual-test-20261227/v3/semantic-review.md) · [Graph tương tác](../architecture/fjord-manual-test-20261227/v3/graphify-out/graph.html) · [Nguồn](../architecture/fjord-manual-test-20261227/v3/graphify-out/coverage.md)

## Phạm vi và bằng chứng

Đánh giá module tài liệu độc lập, bắt đầu từ [57 card Fjord](samples/2024-08-fjord.cards.json). Lần kiểm tra này đọc lại artifact 9router đã có, đối chiếu digest của dữ liệu và Markdown, xác nhận V3 trỏ về đúng bản dựng cha, chạy lại cache và xuất lại Graphify. Không tính cache replay là lần sinh mới. Đã thử hai yêu cầu JSON ngắn qua gateway thành công trước khi tuyến Antigravity báo hết hạn mức.

| Chỉ số từ telemetry | [Build](../architecture/fjord-manual-test-20261227/v1-8k/architecture.json) | [V3](../architecture/fjord-manual-test-20261227/v3/architecture.json) |
|---|---:|---:|
| Góc nhìn / node / cạnh | 3 / 18 / 27 | 3 / 18 / 27 |
| Số card từ model | 28/57 | 34/57 |
| Hợp với 56 card Slither | 57/57 | 57/57 |
| Lượt gọi / số lần thử lại | 11 / 1 | 30 / 0 |
| Token vào / ra | 173.228 / 2.349 | 408.976 / 10.565 |
| Thời gian thực | 49,882 s | 48,383 s |
| Tổng thời gian các lượt gọi | 49,808 s | 119,869 s |
| Chi phí ước tính, USD | 0,027394 | 0,067685 |
| Số lần gọi khi đọc cache | 0 | 0 |

Cộng hai bước là 595.118 token và 41 lượt, khoảng 0,095079 USD theo [bảng giá nội bộ](../../packages/llm/src/pricing/model-pricing.ts). Bảng này dùng giá chung cho tên Gemini Flash, chưa xác thực hóa đơn 9router. Các yêu cầu thử, lần gọi bị từ chối và kiểm tra checkpoint riêng không nằm trong tổng. V3 chạy đồng thời nên tổng latency vượt thời gian thực.

Cả ba góc nhìn dừng ở giới hạn hai vòng. V3 giữ 44 câu, chỉ sửa 3E3, không đánh dấu câu nào chờ duyệt. Đã kiểm tra 201 lượt tham chiếu card và 457 vị trí dòng. Bản [94/96](../architecture/fjord-v3/semantic-review.md) có bốn góc nhìn và tập nhận định khác. Không tính chênh lệch hai điểm này như một phép đo hồi quy cùng mẫu.

## Kiểm tra chức năng

| Hạng mục | Quan sát |
|---|---|
| Lỗi ghi checkpoint | Builder và phiên duyệt đã tách lỗi lưu khỏi lỗi phản hồi. Regression test kiểm tra số lần gọi và stop reason. |
| Khôi phục | [Lần thử riêng](../architecture/fjord-manual-test-20261227/ckpt-test/architecture.json) dùng lại 2 bước, gọi mới 1 lần. 27.684 token lịch sử và 20.769 token mới. |
| Cache | Đã xác nhận cache hit 0 lượt cho Build và V3 của đợt này và V3 cũ với đúng tham số. |
| Graphify | Xuất 32 node và 59 liên kết tính cả Slither. Chrome tìm thấy 4 kết quả FjordStaking. Đã mở cả kết quả EXTRACTED và INFERRED. |
| Kiểm tra chéo | Tùy chọn mới đã qua test gateway giả. Antigravity trả HTTP 503 do hạn mức. Lượt bổ sung dùng gemini/gemini-3.1-flash-lite trên cùng 9router và hoàn thành đủ 45 mục. |
| Test | Core 38/38, CLI 69/69. Typecheck cả 6 package thành công. Toàn repo 11/12 tác vụ, lỗi CLI tại cli-run.test.ts do thiếu forge/solc 0.8.19 ghim cho darwin-arm64. |

### Bằng chứng trình duyệt

[Toàn cảnh](../architecture/fjord-manual-test-20261227/v3/overview.png) · [Nguồn Slither](../architecture/fjord-manual-test-20261227/v3/inspector.png) · [Mô tả từ model](../architecture/fjord-manual-test-20261227/v3/inferred.png)

Chrome chạy headless trên file HTML thật. Ban đầu danh sách dài tràn vào chú giải. Sau khi giới hạn chiều cao và cho phép cuộn, khung 505 px cuộn được 1.700 px trên nội dung 2.205 px. Đọc được nguồn cuối #54, dòng 823–843. Khi chọn node khác, khung quay về đầu. HTML sử dụng vis-network từ unpkg, cần truy cập CDN khi chưa có cache.

## Thay đổi và giới hạn

- [Engine](../../packages/core/src/architecture-docs/verify-v3-engine.ts) cũ chỉ đưa câu vào bước giải quyết bất đồng khi có phương án sửa, trùng chủ thể và nằm ở góc nhìn khác. Vì vậy một node và cạnh ngay trong một sơ đồ có thể trái nhau mà không được so sánh.
- [CLI](../../packages/cli/src/architecture/verify-v3.ts) hỗ trợ `--cross-check` tắt mặc định. Khi bật, CLI lưu digest hai [prompt](../../packages/core/src/architecture-docs/verification-v3.ts) trong manifest. Engine đối chiếu cả các node và cạnh có chung đầu mút, yêu cầu duyệt câu sửa bằng lượt chọn riêng và bảo toàn nguồn. Không đưa bảng chấm vào yêu cầu. Kiểm tra bằng test core về liên hệ cùng góc nhìn và test CLI về chọn câu, cache và phân biệt cấu hình.
- [Graphify](../../packages/core/src/architecture-docs/graphify.ts) điều chỉnh khung xem nguồn. Test giao diện kiểm tra HTML và trình duyệt. Git bỏ qua thư mục checkpoint lồng nhau và cache Graphify. Artifact cũ của lần 96 mục vẫn giữ nguyên.
- Đã so sánh ID, chủ thể, câu chữ và nguồn với V3. Không có câu nào thay đổi sau lượt bổ sung. Nếu số mục giữ nguyên, cần tối thiểu 43/45 để vượt 95%. Không gộp các câu đề xuất thủ công vào điểm tự động.

## Tái lập từ gốc repo

Dùng .env có 9router cục bộ đúng endpoint, không in khóa. Khối đầu đọc lại hai thư mục đã có. Đổi ROOT thành một thư mục mới để sinh độc lập. Lệnh Graphify cập nhật thư mục graphify-out.

```bash
export ARCHITECTURE_PROVIDER=9router
export ARCHITECTURE_MODEL=ag/gemini-3.8-flash-tiered
export ARCHITECTURE_REVIEWER=ag/gemini-3.8-flash-tiered
export MODEL_MAX_OUTPUT_TOKENS=8192 MODEL_REASONING_EFFORT=low
export ARCHITECTURE_TIMEOUT_MS=120000 MODEL_MAX_CONTEXT_TOKENS=872000
ROOT=../../docs/architecture/fjord-manual-test-20261227
CARDS=../../docs/audit/samples/2024-08-fjord.cards.json
bun run --cwd packages/cli architecture:build -- --cards "$CARDS" \
  --out "$ROOT/v1-8k" --slither --verify-evidence --rounds 2 --max-graphs 4
bun run --cwd packages/cli architecture:verify-v3 -- --cards "$CARDS" \
  --input "$ROOT/v1-8k" --out "$ROOT/v3"
bun run --cwd packages/cli architecture:graphify -- --cards "$CARDS" --dir "$ROOT/v3"
```

Lệnh dưới dùng cùng đầu vào và thư mục đích riêng. Khi có checkpoint hợp lệ trong v3-cross-check.partial, CLI dùng lại những bước khớp. Trên máy mới không có checkpoint, các bước sẽ được gọi lại và có thể cho nội dung khác.

```bash
bun run --cwd packages/cli architecture:verify-v3 -- --cards "$CARDS" \
  --input "$ROOT/v1-8k" --out "$ROOT/v3-cross-check" --cross-check --cross-check-model gemini/gemini-3.1-flash-lite
```

## Lượt đối chiếu chéo bằng Gemini trực tiếp

[Kết quả](../architecture/fjord-manual-test-20261227/v3-cross-check/architecture.md) · [Manifest](../architecture/fjord-manual-test-20261227/v3-cross-check/config.json) · [Graphify](../architecture/fjord-manual-test-20261227/v3-cross-check/graphify-out/graph.html)

Chỉ bước bổ sung dùng `gemini/gemini-3.1-flash-lite`. Không thay đổi .env. Đầu vào được phục hồi từ 30 checkpoint của V3 do Antigravity sinh. Khi tái lập trên máy không có thư mục tạm, cần model chính khả dụng để tạo lại các bước trước.

- Lần thử nhóm 8 mục dừng vì sai danh sách ID. Đã bỏ ID ở phần mô tả tham khảo và thu nhỏ nhóm còn 4. Lần thử tiếp theo dừng khi model trả lại câu không kèm lý do. CLI nay loại bỏ phần chữ không có lý do thay vì dùng nó để sửa câu. Vẫn kiểm tra ID, schema và dòng bằng chứng.
- Lượt chạy hoàn tất dùng 32 checkpoint, gồm 30 bước V3 và 2 nhóm kiểm tra chéo đã thành công. Có 10 yêu cầu mới, 146.376 token, thời gian 21,634 giây. Riêng phần kiểm tra chéo trong artifact có 13 lượt tính cả một lần thử lại, tổng 190.667 token cho 12 nhóm. Hai lần chạy bị ngắt trước đó dùng 128.590 và 89.334 token. Cộng theo yêu cầu thực tế, các lần thử và chạy hoàn tất tiêu thụ 364.300 token bổ sung, không cộng lại checkpoint hoặc tính các yêu cầu thử kết nối.
- Không có đề xuất sửa hợp lệ nên model không được gọi để chọn câu sửa trong lần hoàn tất. Nhánh duyệt đã có test gateway giả. Kiểm tra lại cache không gọi model. Cả 45 ID, chủ thể, nội dung và tập nguồn đều giữ nguyên. Các lỗi 2E2, 3N3, 3E9, 3E13 vẫn còn. Điểm vẫn là 41/45. Không dùng bản biên tập để tính lại điểm.
- Cấu hình `--cross-check-model` chỉ có hiệu lực cùng `--cross-check`. Model bổ sung được ghi trong `config.captionCheck.model` và telemetry từng lượt. Bảng giá tham chiếu dùng chung cho nhiều model Flash nên không coi chi phí ước tính là tiền đã thanh toán.
