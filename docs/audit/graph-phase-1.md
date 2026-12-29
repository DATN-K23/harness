# Graph (giai đoạn 1)

**Đã xong phần kỹ thuật bàn giao, chưa nghiệm thu toàn bộ phần Graph của Bảo An.** Cặp đầu ra thực tế nằm tại [`runs/sample-fjord/cards.json`](../../runs/sample-fjord/cards.json), [`graphs.json`](../../runs/sample-fjord/graphs.json), [`config.json`](../../runs/sample-fjord/config.json) và [`coverage.json`](../../runs/sample-fjord/coverage.json). Xem [đối chiếu từng bước và các mục còn mở](graph-bao-an-status.md).

Xem [báo cáo kiểm thử Fjord trên 9router](graph-manual-test-report.md) và [bảng chấm 45 mục](../architecture/fjord-manual-test-20261227/v3/semantic-review.md). Bản chạy này đạt 41/45 (91,11%). Lượt `--cross-check` qua Gemini trực tiếp giữ nguyên 45 câu, điểm vẫn là 41/45.

Bảo An phụ trách. Đọc `cards.json` của một contest, dùng model dựng các bản đồ mô tả hệ thống rồi ghi một file `graphs.json` để Thế Vinh (B1, tuỳ chọn) và Đức Toàn (B2) dùng chung. Giữ `schemaVersion: 1`.

**Mốc đầu tiên** là chạy trọn một lần trên [mẫu Fjord](samples/2024-08-fjord.cards.json), kiểm tra được từng nút trỏ về card nào, sau đó đọc lại kết quả mà không gọi model. Đây là kế hoạch triển khai. Các lệnh, tên module và giá trị mặc định bên dưới là đề xuất.

## Kiểm tra offline đã triển khai

Chạy từ gốc repo để kiểm tra [ví dụ một nút](samples/2024-08-fjord.example.graphs.json) với 57 card Fjord. File ví dụ được viết tay theo mục Quy ước. Lệnh chỉ đọc hai file và in thống kê JSON. Mã thoát 1 báo lỗi đầu vào hoặc liên kết.

```bash
bun run --cwd packages/core graphs:check -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --graphs ../../docs/audit/samples/2024-08-fjord.example.graphs.json
```

Kết quả dự kiến có 1 nút cô lập, 1/57 card được tham chiếu và 0 cạnh. Lệnh chỉ phát hiện focus trùng chữ sau chuẩn hoá. Việc đối chiếu ý nghĩa vẫn cần người đọc.

## Cách chạy dự kiến khi có graphs:build

> Ghi chú: phần dưới là đề xuất ban đầu. Bản triển khai thực tế dùng `bun run --cwd packages/cli architecture:export -- --cards ... --input ... --out ...` hoặc `bun run cli:graph -- export ...`, xuất `cards.json` + `graphs.json` + `config.json` + `coverage.json`. Xem [lệnh và kết quả thực tế](graph-bao-an-status.md#lệnh-xuất-và-kiểm-tra-cặp-bàn-giao).

Từ gốc repo, sau khi thêm script `graphs:build` vào `packages/core/package.json` và cấu hình model theo môi trường của Harness.

```bash
# Dựng một lần trên mẫu có sẵn
bun run --cwd packages/core graphs:build -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --out ../../runs/sample-fjord/graphs.json \
  --model "$MODEL_NAME" --max-graphs 4 --rounds 2

# Kiểm tra lại tại máy, không cần model
bun run --cwd packages/core graphs:check -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --graphs ../../runs/sample-fjord/graphs.json
```

Đường dẫn tính từ `packages/core`. Khi chạy chung, dùng `runs/<runId>/cards.json` và ghi `graphs.json` cùng thư mục. Lấy `runId`, `snapshotId`, `repo` từ file Card. Mẫu Fjord có `runId` là `sample-fjord`.

## Cách làm

### Đối chiếu với Hound

Tham khảo [tài liệu kỹ thuật Hound](https://github.com/scabench-org/hound/blob/83ce761952b00d9090ac0911b5e618bf3753087f/tech.md) và mã Python tại commit `83ce7619`. Các quyết định cho Harness theo [kế hoạch mục 4.2](audit-phase-1-plan.md#42-graph-bảo-an) và [lưu ý mục 2](audit-phase-1-notes.md#2-graph-bảo-an).

| Bước | Hound | Harness giai đoạn 1 |
|---|---|---|
| Chọn bản đồ | [`_discover_graphs`](https://github.com/scabench-org/hound/blob/83ce761952b00d9090ac0911b5e618bf3753087f/analysis/graph_builder.py#L455-L617) chọn góc nhìn và đặt tên bản đồ đầu là `SystemArchitecture`. | Giữ hai trường `name`, `focus`. Tính cả bản đồ đầu vào giới hạn. |
| Dựng và bổ sung | [`_build_iteration`, `_update_graph`](https://github.com/scabench-org/hound/blob/83ce761952b00d9090ac0911b5e618bf3753087f/analysis/graph_builder.py#L618-L799) cập nhật từng bản đồ, đếm nút cô lập sau mỗi vòng. | Giữ bản đã kiểm tra trong bộ nhớ. Mỗi vòng chỉ nhận phần bổ sung. |
| Nối về code | [`DynamicNode`, `add_node`](https://github.com/scabench-org/hound/blob/83ce761952b00d9090ac0911b5e618bf3753087f/analysis/graph_builder.py#L25-L101) cho phép đường dẫn hoặc mã card trong `source_refs`, gộp tham chiếu khi trùng nút. | Chỉ nhận mã có trong file Card. Mỗi nút cần ít nhất một mã. |
| Lưu kết quả | [`_save_results`](https://github.com/scabench-org/hound/blob/83ce761952b00d9090ac0911b5e618bf3753087f/analysis/graph_builder.py#L1288) lưu từng bản đồ. | Gộp vào `graphs[]` theo thứ tự đã chọn. Dùng lại file Card của Quang Vinh. |

### Thứ tự triển khai

Đặt phần xử lý trong `packages/core/src/audit/graph/`, truyền `ModelGatewayPort` từ bên ngoài. Làm bước 1–2 trước để có thể thử bằng dữ liệu cố định, chưa cần gọi model thật.

1. **Đọc và kiểm tra đầu vào** (`graph-input.ts`). Dùng `CardsFileSchema` rồi `checkAuditArtifactLinks({ cards })`. Dừng nếu rỗng, trùng mã hoặc sai tham chiếu. Lập bảng tra theo đúng `card.id`. Chỉ nhận artifact của bước Card từ snapshot đã kiểm tra. Không quét lại thư mục contest, không đọc đáp án, báo cáo hay dữ liệu chấm điểm.
2. **Gộp thay đổi** (`graph-merge.ts`). Tạo bản nháp từ trạng thái hiện tại. Gộp nút trước, cạnh sau để cạnh có thể trỏ tới nút vừa thêm. Kiểm tra toàn bộ bản nháp trước khi thay bản đang giữ. Nếu sai, giữ nguyên bản cũ và trả vị trí trường sai.
3. **Chọn bản đồ** (`graph-discovery.ts`). Gửi danh sách card kèm mã, loại và chữ ký cho model. Yêu cầu danh sách có thứ tự, mỗi mục nêu một câu hỏi mô tả hệ thống. Ví dụ, kiến trúc chung mô tả các thành phần và quan hệ giữa chúng, vòng đời dữ liệu mô tả cách dữ liệu được tạo và cập nhật. Không chia mỗi contract thành một bản đồ. Chấp nhận chỉ một bản đồ nếu không có góc nhìn khác.
4. **Dựng từng bản đồ** (`graph-builder.ts`). Vòng đầu gửi `name`, `focus` và các card kèm mã và code. Nhận `nodes[]`, `edges[]`. Vòng sau gửi thêm trạng thái đã gộp và danh sách nút cô lập. Chỉ thêm quan hệ có căn cứ trong card. Nếu không có gì mới sau khi gộp, dừng riêng bản đồ đó. Không tạo cạnh chỉ để giảm số nút cô lập.
5. **Kiểm tra và ghi file** (`graph-check.ts`, `graph-runner.ts`). Tạo phần đầu file bằng code. Chạy `GraphsFileSchema`, đối chiếu `repo` và gọi `checkAuditArtifactLinks({ cards, graphs })`. Chỉ khi không có lỗi mới ghi file tạm rồi đổi tên trong cùng thư mục. Lệnh kiểm tra độc lập dùng lại các bước này ở chế độ chỉ đọc.
6. **Bàn giao**. Chạy trên Fjord, ghi số đo bên dưới, gửi nhóm đường dẫn cặp file cùng lần chạy. B1 đọc tên và góc nhìn. B2 tra nút bằng cặp `(graph.name, node.id)` rồi đối chiếu `cardIds` với file Card.

Các module trên đã được triển khai trong `packages/core/src/audit/graph/` và có test trong `packages/core/test/audit/graph/graph-modules.test.ts`; `architecture-docs/build.ts` dùng lại `graph-discovery` và `graph-builder`, còn `graph-runner` nối `build` với exporter handoff. CLI `graph export` vẫn là nơi ghi file atomic.

## Quy ước

Nguồn chuẩn là [audit-artifacts.ts](../../packages/protocol/src/audit-artifacts.ts#L155-L210). Không thêm trường thống kê vào các object strict của schema v1.

| Điểm | Cách làm |
|---|---|
| Bản đồ | Đầu tiên luôn là `SystemArchitecture`. Tên duy nhất, khớp `^[A-Za-z][A-Za-z0-9]*$`. So sánh focus sau khi bỏ khoảng trắng thừa và chuyển chữ thường. Khi nghiệm thu đọc lại để phát hiện hai cách diễn đạt cùng ý. |
| Nút | `id` duy nhất trong một bản đồ, `type`, `title`, `description` tuỳ chọn và `cardIds` không rỗng. Dùng `title`, tránh trường `label`. Chỉ mô tả cấu trúc và hành vi quan sát được. |
| Cạnh | `from` và `to` là mã nút trong cùng bản đồ. `type` nêu quan hệ có hướng. Schema cho phép `cardIds: []` trên cạnh. Đếm riêng các cạnh thiếu tham chiếu. |
| Trùng giữa các vòng | Cùng mã nút và cùng nội dung thì hợp các mã card. Cùng mã nhưng đổi loại, tiêu đề hoặc mô tả thì báo xung đột. Cạnh trùng bộ `(from, to, type)` thì hợp mã card. Giữ hai chiều riêng. |
| Mã sai | Không đoán theo tên hàm. Trả lỗi cho một lần sửa có giới hạn. Nếu vẫn sai thì dừng, không xuất file dở dang. |
| Thứ tự | Giữ thứ tự bản đồ. Sắp nút theo mã, cạnh theo bộ ba ở trên, mã card theo thứ tự từ điển. Cùng chuỗi phản hồi phải cho cùng kết quả. |
| Card cắt theo chữ | Giữ thông tin `method` trong cấu hình Graph. Thiếu dữ liệu quan hệ có nghĩa là chưa biết. Không kết luận quan hệ không tồn tại. |

Ví dụ một bản đồ tối thiểu dùng mã thật trong mẫu Fjord. Đây là một phần tử của `graphs[]` để thử schema và đếm nút cô lập.

```json
{
  "name": "SystemArchitecture",
  "focus": "Các thành phần của hệ thống và quan hệ giữa chúng",
  "nodes": [
    {
      "id": "auction",
      "type": "contract",
      "title": "FjordAuction",
      "cardIds": ["src/FjordAuction.sol:FjordAuction#header"]
    }
  ],
  "edges": []
}
```

### Cấu hình, chi phí và dùng lại kết quả

- Đề xuất `maxGraphs=4`, `rounds=2` tính cả vòng đầu, `maxRepairs=1` cho mỗi phản hồi sai. Với 4 bản đồ chạy đủ 2 vòng, cần 1 + 4 × 2 = 9 lượt gọi trước khi sửa, tối đa 18 lượt nếu mỗi lượt đều cần sửa một lần. Tách lỗi định dạng khỏi lỗi provider. Khi provider trả lỗi thì dừng và ghi loại lỗi đã làm sạch.
- Ghi cấu hình đã áp dụng vào mục `graph` trong `config.json` của lần chạy, giữ nguyên phần khác. Ghi `producer.stage = "graph"`, `producer.model` và các cờ dạng giá trị đơn trong `producer.flags`. Lưu giới hạn trên, cấu hình sinh của model, ngân sách token, phiên bản và digest prompt, phiên bản bộ gộp, phương pháp cắt card và digest đầu vào. Ghi số vòng thực tế từng bản đồ, token, chi phí nếu có và lý do dừng vào telemetry. Không ghi khoá, prompt thô hay toàn bộ phản hồi vào log.
- Trước mỗi lượt, ước tính cả prompt, card, bản đồ hiện tại và phần dành cho đầu ra. Nếu vượt cửa sổ model thì dừng và báo số token cần thiết. Giai đoạn 1 ưu tiên contest nhỏ, không âm thầm bỏ card.
- Dùng lại khi snapshot, repo, nội dung Card, schema và cấu hình sinh khớp. Tính digest từ nội dung chuẩn hoá của file Card bỏ riêng `runId`. Kiểm lại file trước khi dùng. Nếu chạy lại cùng contest với `runId` mới, chỉ dùng lại phần `graphs[]`, tạo header mới, giữ thông tin model và nguồn gốc, kiểm tra lại với Card mới. Không sửa artifact cũ. Nếu đích đã tồn tại nhưng không khớp thì dừng và báo cần thư mục lần chạy mới.

## Cách tính độ bao phủ

Báo theo từng bản đồ và toàn file. Khi gộp nhiều bản đồ, đếm nút theo cặp tên bản đồ và mã nút, đếm card theo mã duy nhất.

| Chỉ số | Cách tính | Tiêu chí |
|---|---|---|
| Nút có căn cứ | Số nút có ít nhất một mã và mọi mã đều hợp lệ / tổng số nút | 100%, bản đồ rỗng bị loại |
| Nút cô lập | Số nút không xuất hiện ở đầu nào của cạnh | Ghi trước và sau mỗi vòng, không ép về 0 |
| Cạnh thiếu tham chiếu | Số cạnh có `cardIds` rỗng / tổng số cạnh | Báo số đếm, ghi “không áp dụng” nếu không có cạnh |
| Card được nhắc tới | Số mã khác nhau trong nút hoặc cạnh / tổng số card đầu vào | Để biết phần nào chưa được mô tả, không ép 100% |
| Góc nhìn | Đọc từng cặp focus và đối chiếu các quan hệ thực tế | Không có hai bản đồ diễn đạt lại cùng một góc nhìn |

## Kết quả đo và nghiệm thu

[Mẫu Fjord](samples/2024-08-fjord.cards.json) có 57 card, tổng `tokenEstimate` là 10.307. Đây là số của đầu vào, chưa tính prompt và phản hồi. Trên file bàn giao thật [`runs/sample-fjord/graphs.json`](../../runs/sample-fjord/graphs.json) có 4 bản đồ, 36 nút, 60 cạnh, 45/57 card được tham chiếu, 0 nút cô lập và 0 cạnh thiếu nguồn; số đo từng bản đồ nằm trong [`coverage.json`](../../runs/sample-fjord/coverage.json) và [báo cáo nghiệm thu](graph-bao-an-status.md#báo-cáo-coverage-trên-graphsjson-bàn-giao). Số đo của module tài liệu độc lập được ghi riêng bên dưới.

| Ca thử | Kết quả cần đạt |
|---|---|
| Ví dụ một nút ở trên | 1/1 nút có căn cứ, 1 nút cô lập, 1/57 card được nhắc tới |
| Hai vòng với gateway giả | Vòng sau nối được nút cũ với nút mới. Phát lại cùng thay đổi không tăng số nút hoặc cạnh. |
| Sai tên bản đồ đầu, trùng tên, trùng focus, mã card bịa, cạnh mất đầu mút | Phát hiện đúng trường sai. Hết lượt sửa thì thoát mã 1, không công bố file mới. |
| Khác run, snapshot hoặc repo khi kiểm tra cặp file | Từ chối ngay cả khi các mã card trùng nhau |
| Đầu vào sai hoặc vượt ngân sách ngay lượt đầu | Không gọi model |
| Chạy Fjord rồi chạy lại cùng cấu hình | File qua kiểm tra, lần sau gọi model 0 lần. Đổi model, prompt hoặc nội dung Card thì không dùng lại kết quả cũ. |

Đặt test trong `packages/core/test/audit/graph/`. Dùng `ScriptedModelGateway` cho các ca tự động. Chạy `bun turbo typecheck` và `bun turbo test` trước khi bàn giao. Thử model thật trên Fjord riêng để đo chi phí và đọc lại nội dung từng bản đồ.

## Giới hạn

- Mã card tồn tại chỉ xác nhận có thể truy ngược về code. Khi nghiệm thu, mở card để kiểm tra tiêu đề nút và hướng cạnh có đúng nghĩa hay không.
- Sắp xếp ổn định giúp so sánh các lần chạy. Model thật vẫn có thể trả lời khác nhau. Khi đo độ biến thiên, dùng lần chạy độc lập và tắt dùng lại kết quả bằng cờ có ghi trong cấu hình.
- Để giai đoạn 2 đo số bản đồ và số vòng phù hợp, cũng như cách xử lý contest không vừa cửa sổ model.

## Chờ cả nhóm chốt

1. Có yêu cầu mọi cạnh đều có mã card ngay ở bước sinh hay giữ như schema v1 và chỉ thống kê cạnh thiếu mã?
2. Có dùng chung nơi lưu bản đồ giữa các lần chạy ngay trong giai đoạn 1 hay chỉ đọc lại trong cùng thư mục chạy?

## Module tài liệu kiến trúc độc lập

Phạm vi đã chọn cho bản chạy thật là tài liệu kiến trúc riêng, không gọi B1/B2 và không ghi file của pipeline. Dùng `packages/cli/src/architecture/` để ghép gateway có sẵn với lệnh độc lập.

1. Viết test ở `packages/cli/test/architecture.test.ts` cho Fjord, tham chiếu sai, giới hạn context và thay đổi giữa các vòng.
2. Trong `views.ts`, kiểm tra Card, chọn góc nhìn và gộp các thành phần cùng quan hệ có dẫn nguồn. Trong `build.ts` gọi gateway qua port, ghi số liệu từng lượt và giới hạn số lần sửa.
3. Trong `main.ts`, đọc cấu hình, kiểm tra cache và xuất `architecture.json`, `architecture.md` cùng cấu hình đã lọc. Kiểm tra bằng Bun, chạy thật trên Fjord, đọc lại kết quả và xác nhận chạy lại không phát sinh lượt model mới.

### Chạy module độc lập

Trong `.env`, đặt `ARCHITECTURE_PROVIDER=opencode-go`, `OPENCODE_GO_MODEL=claude-haiku-5-5` và điền `OPENCODE_GO_API_KEY` từ [OpenCode Go](https://opencode.ai/docs/console/go/). CLI dùng endpoint Go cố định và gửi mã phiên theo lần chạy. Đặt `PROVIDER_NAME=opencode-go` nếu cần chọn Go cho cấu hình CLI chung. Chỉ đặt `ARCHITECTURE_PROVIDER` thì các lệnh khác giữ provider hiện tại. Cấu hình CLI chung vẫn cần `DATABASE_URL`, lệnh dựng tài liệu không kết nối cơ sở dữ liệu.

```bash
bun run --cwd packages/cli architecture:build -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --out ../../docs/architecture/fjord
```

- Mặc định `--max-graphs 4 --rounds 2`. Mỗi tham số nhận từ 1 đến 4. Chỉ dùng file Card đã kiểm tra từ snapshot nguồn. Bước chọn góc nhìn gửi mã và loại card. Các vòng dựng gửi cả code của card cho nhà cung cấp đã chọn.
- Các số trong `sources` là vị trí card bắt đầu từ 1 trong file đầu vào. Đối chiếu mã và dòng ở cuối tài liệu Markdown. Kiểm tra tham chiếu chỉ xác nhận card tồn tại. Cần đọc lại vai trò và quan hệ do model mô tả.
- Chọn thư mục mới để chạy lại model. Nếu thư mục đã tồn tại, lệnh kiểm tra digest cấu hình, đầu vào và hai file kết quả. Nội dung khác thì dừng. Dữ liệu dùng lại chỉ áp dụng cho cùng file Card và cấu hình.
- `attempts` ghi lượt gọi trong lần dựng thành công, kể cả lần sửa. `costUsd: null` nghĩa là chưa xác định chi phí. Hạn mức thuê bao xem ở OpenCode Console.

### Kết quả chạy thật trên Fjord

Xem [tài liệu Mermaid](../architecture/fjord/architecture.md), [kết quả từng góc nhìn](../architecture/fjord/architecture.json) và [cấu hình](../architecture/fjord/config.json). OpenCode Go với `claude-haiku-5-5` đã xử lý 57 card. Có 33 mã card khác nhau được trích dẫn.

| Góc nhìn | Thành phần | Quan hệ |
|---|---:|---:|
| SystemArchitecture | 8 | 12 |
| AuctionLifecycle | 5 | 10 |
| StakingRewards | 9 | 12 |
| PointsDistribution | 6 | 8 |

Lần dựng thành công có 9 lượt gọi, 171.489 token đầu vào, 15.945 token đầu ra, tổng độ trễ model 71,597 giây. Số liệu này không tính các lần thử cấu hình trước đó. Lần đọc lại dùng cache, không gọi model.

### Graphify cho tài liệu độc lập

[Mở sơ đồ tương tác Fjord](../architecture/fjord/graphify-out/graph.html) · [Tra cứu 57 card](../architecture/fjord/graphify-out/coverage.md) · [Graph JSON](../architecture/fjord/graphify-out/graph.json)

Đã thử với [Graphify](https://github.com/Graphify-Labs/graphify) 0.9.133. Cài CLI bằng `uv tool install graphifyy==0.9.133`, thêm skill Codex bằng `graphify install --platform codex`. Lệnh dưới đây dùng Bun để đọc lại tài liệu đã có và gọi Graphify xuất HTML. Không gọi model hay quét repo. Trình duyệt tải vis-network từ unpkg khi mở HTML.

```bash
bun run --cwd packages/cli architecture:graphify -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --dir ../../docs/architecture/fjord
```

Lệnh kiểm tra digest của Card và tài liệu trước khi ghi lại bốn file trong `graphify-out/`. Các nhóm màu lấy từ bốn góc nhìn gốc. Bấm nút để đọc vai trò, mã card và số dòng. Chọn nhóm bên phải để lọc. Số sau dấu # trong quan hệ trỏ đến bảng card.

- 4 nút tên sơ đồ và 28 liên kết `contains` được thêm để điều hướng. Nhãn `EXTRACTED` chỉ phản ánh cấu trúc có sẵn của `architecture.json`.
- 28 thành phần và 42 quan hệ gốc giữ nguyên theo từng góc nhìn. Các quan hệ mang nhãn `INFERRED` vì do LLM mô tả. Graphify chưa đối chiếu chúng với AST Solidity.
- 33/57 card được dẫn. Các dòng chưa dẫn trong bảng tra cứu không được tính là nguồn mới.

### Dựng tài liệu với hai lớp nguồn

[So sánh trên Fjord](../architecture/fjord-slither/comparison.md) · [Bản đồ tương tác](../architecture/fjord-slither/graphify-out/graph.html)

```bash
bun run --cwd packages/cli architecture:build -- --slither \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --out ../../docs/architecture/fjord-slither

bun run --cwd packages/cli architecture:graphify -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --dir ../../docs/architecture/fjord-slither
```

Cờ `--slither` yêu cầu `method=slither` và dùng lại dữ liệu Card. Trước bước chọn góc nhìn, `facts.ts` gom các trường `calls`, `externalCalls`, `modifiers`, `inheritedBy`, `declaresState`, `readsState`, `writesState` theo contract, loại và tên đích. Dữ kiện này được gửi vào bước chọn góc nhìn và từng vòng dựng. Chỉ code gán nhãn nguồn. `extracted.links` chứa các quan hệ EXTRACTED. Mọi thành phần và quan hệ trong một view kế thừa nhãn INFERRED của view. `coverage` lưu danh sách số card theo từng lớp và hợp hai lớp.

Khi xuất Graphify với chế độ này, bỏ các cạnh điều hướng `contains` cũ. Kiểm tra lại lớp EXTRACTED từ Card trước khi hiển thị. Không truyền cờ thì giữ cách dựng và cache cũ. Dùng thư mục đầu ra mới để đo một lượt model độc lập.

### Kiểm tra dẫn chứng trong lúc dựng tài liệu

Cờ `--verify-evidence` bật prompt yêu cầu dẫn đúng thân hàm cho hành vi, giữ điều kiện của từng nhánh và phân biệt giao diện với phần triển khai. Khi tắt cờ, lệnh dùng prompt và khóa cache cũ.

Sau các vòng bổ sung của từng sơ đồ, builder đánh số toàn bộ node và cạnh rồi gọi riêng model với danh sách nhận định và code của các card. Model phải trả đúng một đánh giá cho mỗi số. Nó có thể giữ nguyên, thay bộ nguồn hoặc sửa câu kèm nguồn. Nếu không thể chứng minh một nhận định, phản hồi thiếu mục, trùng số, dẫn card ngoài phạm vi hoặc gộp mất cạnh thì lệnh yêu cầu sửa tối đa một lần. Hết lượt mà vẫn sai thì dừng trước khi ghi kết quả.

Trong `architecture.json`, `reviews[].checked` là số mục đã qua bước này. `reviews[].changes` lưu câu và dẫn chứng trước, sau chỉnh sửa. Số thứ tự trong `before.i` tính trên bản nháp trước khi sắp xếp lại. `attempts` ghi các lượt kiểm tra với hậu tố `/review`. Các sửa đổi chỉ áp dụng cho lớp INFERRED. Việc model tự kiểm tra không thay thế đánh giá ngữ nghĩa đối chiếu với code.

[Lần kiểm tra Fjord](../architecture/fjord-verified/semantic-review.md) · [35 chỉnh sửa](../architecture/fjord-verified/changes.md) · [Bản đồ](../architecture/fjord-verified/graphify-out/graph.html)

```bash
MODEL_REASONING_EFFORT=low MODEL_MAX_OUTPUT_TOKENS=8192 MODEL_TIMEOUT_MS=120000 \
  bun run --cwd packages/cli architecture:build -- --slither --verify-evidence \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --out ../../docs/architecture/fjord-verified

bun run --cwd packages/cli architecture:graphify -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --dir ../../docs/architecture/fjord-verified
```

Lệnh dựng với cùng đầu vào và thư mục đã có sẽ kiểm tra cache. Để đo một lần độc lập hãy chọn thư mục mới cho cả hai lệnh.

### Verification V2 cho tài liệu kiến trúc đã dựng

Chạy riêng trên thư mục V1 có architecture.json, architecture.md và config.json. Lệnh xác nhận digest của đầu vào và giữ thứ tự, ID cùng đầu mút. Model trong cấu hình đề xuất câu mới theo nhóm tối đa tám mục. Model do `--reviewer` chọn đối chiếu cả hai câu với mã nguồn, kể cả khi giữ nguyên câu cũ. Lượt cuối đọc bản nháp ở cả bốn góc nhìn và trích mã cho từng ý. CLI kiểm tra đoạn trích trong đúng card, ghi nguồn bổ sung theo tên vào `supplemental` và đánh dấu mục chưa xác nhận trong `pending`. Bảng chấm nằm ngoài đầu vào của các lượt này.

```bash
bun run --cwd packages/cli architecture:verify-v2 -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --input ../../docs/architecture/fjord-verified \
  --out ../../docs/architecture/fjord-v2 \
  --reviewer gpt-5.6-luna
bun run --cwd packages/cli architecture:graphify -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --dir ../../docs/architecture/fjord-v2
```

Chọn đường dẫn đầu ra mới ở cả hai lệnh để gọi lại model từ đầu. Khi chạy tiếp, CLI dùng kết quả từng nhóm hợp lệ trong thư mục có hậu tố `.partial`. Khi đã xuất xong, CLI kiểm tra cấu hình và digest trước khi dùng lại bản đã lưu.

[Bảng đối chiếu Fjord](../architecture/fjord-v2/semantic-review.md) ghi nhận 88/96 mục đủ căn cứ (91,67%). Đây là đánh giá hồi quy trên cùng 96 mục. Khớp trích dẫn tự động chưa đảm bảo câu diễn đạt đúng.

## Trạng thái triển khai giai đoạn 1 (module độc lập)

Module đã triển khai tại `packages/core/src/architecture-docs/` (logic thuần) và `packages/cli/src/architecture/` (cấu hình, gateway, file I/O). Lệnh dựng thực tế là `architecture:build`; các lệnh `architecture:verify-v2`, `architecture:verify-v3`, `architecture:graphify` giữ nguyên đường dẫn CLI cũ. V3 mặc định không đổi. Tùy chọn --cross-check kiểm tra thêm sự nhất quán của tài liệu.

### Cache, checkpoint, telemetry và cấu hình

- Danh tính cache gồm nội dung Card bỏ `runId`, `snapshotId`, `repo`, `method`, `schemaVersion`, model/provider/endpoint, prompt digest, phương pháp trích xuất, cờ `slither`/`verify-evidence`, cấu hình sinh (`temperature`, `effort`, `output`, `context`, `timeoutMs`, `outputField`, `rounds`, `maxGraphs`, `maxRepairs`), giá token khi dựng tài liệu. Policy cache và checkpoint được ghi riêng trong manifest, không tham gia khóa nội dung. Manifest ghi `policies` và digest cấu hình/kết quả/Markdown; output bị sửa bị từ chối. Cache hit không gọi model; `--no-cache` buộc chọn thư mục mới; manifest V1/V2/V3 cũ vẫn đọc được.
- Checkpoint lưu sau discovery, từng vòng/góc nhìn, kiểm tra dẫn chứng và từng bước Verification V2/V3. Envelope có digest; chạy tiếp bỏ qua bước hợp lệ, đánh dấu `fromCheckpoint`, không tính trùng token/chi phí; checkpoint hỏng hoặc lệch cấu hình bị từ chối và đổi cấu hình tạo chuỗi mới. Ghi atomic; chỉ công bố `architecture.json`, `architecture.md`, `config.json` khi mọi bước thành công, không để lại kết quả dở dang.
- Telemetry ghi cấp lần chạy (digest, model/provider, thời gian, wall-clock, số lượt gọi/thành công/thất bại, retry, cache/checkpoint hit, token, latency, `costUsd` hoặc `null` khi chưa định giá, status, stop reason), cấp góc nhìn (vòng, node/cạnh/isolate trước-sau, phần thêm mới, cập nhật trùng, card tham chiếu, lý do dừng) và cấp attempt (phase, step, attempt, model, token, latency, finish reason, nhóm lỗi chuẩn hoá). Lỗi được gắn telemetry an toàn, không lộ prompt/khoá/secret.
- Kiểm soát nghiên cứu: R1 — mọi cờ ảnh hưởng đầu ra nằm trong cấu hình/manifest; R2 — module chỉ nhận Card/snapshot/cấu hình, không đọc đáp án hay dữ liệu chấm điểm; R3 — không thay đổi phân chia contest hay tập dữ liệu đánh giá.

### Bàn giao protocol v1

- Exporter pure `architecture-docs/graphs.ts` ánh xạ view thành graph: `name`/`focus` giữ nguyên, component thành node `type: "component"` với `sources` (1-based) đổi sang `cards[].id`, link thành edge với `type: relation`; sắp nút theo id, cạnh theo `(from, to, type)`, mã card theo thứ tự từ điển và loại trùng. `createGraphHandoff` ghi manifest có mục `graph` (producer, settings, limits, generation, prompt, mergeVersion, extractionMethod, inputDigest, cardsDigest, cardCount, telemetry) và digest toàn bộ cặp file.
- CLI `graph export --cards FILE --input DIR --out DIR` (script `architecture:export`) đọc manifest nguồn, kiểm tra digest Card và `architecture.json`/`architecture.md`, xuất `cards.json`, `graphs.json`, `config.json`, `coverage.json` bằng thư mục tạm rồi đổi tên. Cache hit 0 lượt gọi khi mọi thứ khớp; file bị sửa, digest tính lại theo nội dung giả, cấu hình/model/Card đổi hoặc thư mục đích khác nội dung đều bị từ chối. `--no-cache` buộc thư mục mới.
- Artifact thật [`runs/sample-fjord`](../../runs/sample-fjord) xuất từ `docs/architecture/fjord-verified`: 4 bản đồ `SystemArchitecture`, `AuctionSubsystem`, `StakingSubsystem`, `PointsSubsystem`; 36/36 nút có căn cứ, 60/60 cạnh có nguồn, 45/57 card được nhắc, 0 nút cô lập. Trong lần kiểm tra này lệnh export trên thư mục đã có trả `Cache hit, 0 model calls`.
- Giới hạn dữ liệu cũ: `fjord-verified/architecture.json` không lưu telemetry từng vòng nên `config.json` của bàn giao suy ra `roundsExecuted` từ `attempts`; muốn có số nút/cạnh/cô lập trước-sau từng vòng phải dựng artifact mới có `telemetry.views[].rounds`. Chưa gửi/được B1/B2 xác nhận tiếp nhận.

### Lỗi và giới hạn

- Lỗi JSON/schema, Card rỗng/trùng mã, thiếu tham chiếu, trùng tên/focus, mã bịa, xung đột merge, output model thiếu/sai, vượt context, lỗi provider (`authentication`, `rate_limit`, `transport`, `invalid_request`), timeout, cache/checkpoint hỏng, lỗi file và gián đoạn đều dừng an toàn; không mock fallback, không âm thầm bỏ Card.
- Verification V3 giữ nguyên logic cũ; hai mục `3N8` và `3E14` vẫn là hạn chế đã biết theo bảng chấm (94/96). Không dùng mã mục làm quy tắc trong prompt.
- `docs/architecture/fjord-v3` là artifact V3 mặc định; các thư mục `fjord-v3-*` khác và `.partial` chỉ là lịch sử thử nghiệm. Không dùng chúng làm kết quả chuẩn.
- Kiểm tra lại cache không phải chạy model thật mới. Muốn đo độ biến thiên hay chi phí mới phải chọn thư mục đầu ra mới; kết quả có thể khác 94/96.
- Graphify chỉ kiểm tra/đối chiếu dữ liệu đã dựng, chưa đối chiếu AST Solidity độc lập.

### Kiểm thử

- `bun run --cwd packages/core test test/architecture-docs/ test/audit/graph/`: 49 pass, 0 fail.
- `bun run --cwd packages/cli test test/cli-graph.test.ts test/architecture-handoff.test.ts test/architecture-cli-runtime.test.ts test/architecture.test.ts test/architecture-graphify.test.ts test/verification-v2.test.ts test/verification-v3.test.ts test/config.test.ts`: 76 pass, 0 fail.
- `bun turbo typecheck --force`: 6/6 package đạt. `bun turbo test --force --concurrency=1`: 5/6 package qua (protocol 187, core 1364 pass/29 skip, server 73 pass/1 skip, llm 51, schema 2 pass/16 skip); CLI 150 pass/4 skip/1 fail ở test `--poc` Foundry ngoài Graph do thiếu `forge/solc 0.8.19` ghim cho `darwin-arm64`. Cần máy đủ toolchain trước khi ký toàn repo.

Chi tiết bàn giao và ma trận kiểm tra xem [bàn giao module](graph-module-review.md).
