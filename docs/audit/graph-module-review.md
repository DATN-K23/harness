# Module tài liệu kiến trúc · Bàn giao

**Chưa nghiệm thu toàn bộ phần Graph của Bảo An.** Xem [đối chiếu từng bước và các mục còn mở](graph-bao-an-status.md).

Xem [báo cáo kiểm thử Fjord trên 9router](graph-manual-test-report.md) và [bảng chấm 45 mục](../architecture/fjord-manual-test-20261227/v3/semantic-review.md). Bản chạy này đạt 41/45 (91,11%). Lượt `--cross-check` qua Gemini trực tiếp giữ nguyên 45 câu, điểm vẫn là 41/45.

## CLI và định dạng đầu ra

Chạy từ thư mục gốc của repo.

```sh
bun run cli:graph -- --help
bun run cli:graph -- check \
  --cards docs/audit/samples/2024-08-fjord.cards.json \
  --graphs docs/audit/samples/2024-08-fjord.example.graphs.json
```

`check` chỉ đọc hai file, kiểm tra schema và liên kết giữa các bản ghi rồi in thống kê JSON. Lệnh trả mã 1 khi kiểm tra thất bại. Mẫu Fjord hợp lệ có 1 node, 0 edge và tham chiếu 1/57 card.

`build`, `verify-v2`, `verify-v3` và `graphify` chạy cục bộ qua CLI chính. Các bước dựng và kiểm chứng có thể gọi LLM khi chưa có cache. Đầu ra tài liệu `architecture.json` và dữ liệu hiển thị `graphify-out/graph.json` của Fjord không đáp ứng `GraphsFileSchema`. CLI chưa xuất `graphs.json` theo protocol.

## Trạng thái hiện tại

Module độc lập `architecture-docs` đã hỗ trợ sinh tài liệu kiến trúc từ file Card, xuất Markdown/Mermaid/Graphify, kiểm tra dẫn chứng, Verification V2/V3 cũ, cache, checkpoint, telemetry và tách core/CLI.

Không gọi lại model để tạo điểm hay sửa artifact chuẩn. Các thư mục chuẩn hiện có:

- `docs/architecture/fjord`: bản dựng V1 (4 góc nhìn, 28 thành phần, 42 quan hệ).
- `docs/architecture/fjord-verified`: V1 kèm kiểm tra dẫn chứng (4 góc nhìn, 36 thành phần, 60 quan hệ, 35 chỉnh sửa).
- `docs/architecture/fjord-v2`: Verification V2, 88/96 mục đủ căn cứ (91,67%).
- `docs/architecture/fjord-v3`: Verification V3 cũ, 94/96 mục (97,92% theo bảng chấm đã lưu), `config.json` ghi 68 lượt gọi, 866.042 token đầu vào, 105.336 token đầu ra, 971.378 token tổng và 7 lượt thử lại. Đây là artifact V3 mặc định duy nhất.

Các thư mục `fjord-v3-*-certified`, `*-final`, `*-guarded`, `*-refined`, `*-reviewed` và các thư mục `.partial` tương ứng chỉ là lịch sử thử nghiệm, không dùng làm kết quả mặc định và không bị sửa/xoá. Lần chạy V3 mới có thể cho kết quả khác 94/96.

## Đối chiếu kế hoạch

| Hạng mục | Trạng thái |
|---|---|
| Đọc và kiểm tra Card, discovery, builder, merge | Done: schema chặt, mã Card/đầu mút/xung đột/trùng tên/trùng focus đều bị từ chối |
| EXTRACTED và INFERRED | Done: lớp nguồn, loại suy luận, coverage và dẫn nguồn theo Card |
| Markdown, Graphify và tra cứu nguồn | Done: bảng Card, Mermaid từng góc nhìn, Graphify xuất JSON/coverage/HTML |
| Verification V1, V2, V3 cũ | Done về cơ chế; giữ nguyên thuật toán, prompt và thứ tự V3; còn hạn chế đã biết `3N8`, `3E14` |
| Cache, checkpoint, telemetry | Done: khoá cache đầy đủ, tái sử dụng cache 0 lượt gọi, checkpoint theo bước, telemetry an toàn |
| Tách core và CLI | Done: core thuần dữ liệu/xác minh; CLI ghép cấu hình, gateway, file I/O và công bố atomic |
| Graph schema v1 cho B1/B2 | Ngoài phạm vi module tài liệu độc lập; không sửa pipeline/artifact của B1/B2 |
| Đánh giá contest mới và độ biến thiên | Chưa thực hiện trong giai đoạn 1; không tự thêm bước tinh chỉnh/chứng nhận/guard mới |

## Kiến trúc hiện tại

```mermaid
flowchart LR
  CLI["@harness/cli/architecture<br/>đối số, .env, file I/O, gateway"] --> IO["io.ts + checkpoint.ts<br/>atomic write, file checkpoint"]
  CLI --> CORE["@harness/core/architecture-docs<br/>build, views, facts, review, render, graphify"]
  CORE --> V23["verification-v2/v3 + session<br/>task runner, checkpoint, telemetry"]
  CORE --> CACHE["cache.ts<br/>manifest + digest cũ/mới"]
  CORE --> TEL["telemetry.ts<br/>run/view/attempt"]
  CORE --> SNAP["SourceSnapshot / Card<br/>không có ground truth"]
  CLI --> GW["ModelGatewayPort<br/>RealModelGateway hoặc test double"]
```

- `packages/core/src/architecture-docs/` không import `@harness/llm`, Node/Bun API hay `process`; chỉ nhận `ModelGatewayPort`, dữ liệu Card, cấu hình và callback checkpoint.
- `packages/cli/src/architecture/` làm composition root: đọc `.env`/đối số, tạo `RealModelGateway`, đọc/ghi file, kiểm tra cache, quản lý `.partial`, công bố atomic khi thành công.
- Các file cũ trong `packages/cli/src/architecture/` là re-export mỏng giữ đường dẫn tương thích.

### File và test mới/cập nhật

- Core: `cache.ts`, `telemetry.ts`, `build.ts`, `session.ts`; test `architecture-cache.test.ts`, `architecture-build-checkpoint-telemetry.test.ts`, `architecture-domain-and-v3-regression.test.ts`, `architecture-session.test.ts`.
- CLI: `io.ts`, `checkpoint.ts`, `main.ts`, `verify-v2.ts`, `verify-v3.ts`, `graphify.ts`, `cache.ts`, `telemetry.ts`; test `architecture-cli-runtime.test.ts` (cùng các test `architecture*.test.ts`, `verification-v2.test.ts`, `verification-v3.test.ts`).

## Cache, checkpoint, telemetry và lỗi

### Cache và cấu hình (R1)

- Khoá cache gồm: nội dung Card bỏ `runId`, `snapshotId`, `repo`, `method`, `schemaVersion`, model, provider, endpoint, prompt digest, phiên bản/phương pháp trích xuất, cờ `slither`/`verify-evidence`, cấu hình sinh (temperature, effort, output/max tokens, context, timeout, output field, rounds, maxGraphs, maxRepairs), giá token khi dựng tài liệu. Policy cache và checkpoint được ghi riêng trong manifest, không tham gia khóa nội dung.
- Manifest `config.json` ghi `policies: { cachePolicy, checkpointPolicy }` và digest của cấu hình, kết quả, Markdown. Kiểm tra lại digest nội dung, cấu hình và output trước khi báo cache hit.
- Cache hit trả 0 lượt gọi model và ghi `cacheHits: 1` trong telemetry. `--no-cache` từ chối ghi đè thư mục đã có và yêu cầu thư mục mới.
- Vẫn đọc/kiểm tra được manifest cũ V1 (kể cả dạng chỉ có `digest`), V2 và V3; V2/V3 kiểm tra thêm digest đầu vào cha, prompt/code/scope và cấu hình sinh. Output bị sửa hoặc digest lệch bị từ chối.
- Các khóa `.env` ảnh hưởng đầu ra (`MODEL_MAX_OUTPUT_TOKENS`, `MODEL_TIMEOUT_MS`, `MODEL_REASONING_EFFORT`, endpoint) được đưa vào cấu hình cache V2/V3; đổi chúng làm cache cũ không còn hợp lệ.

### Checkpoint và phục hồi

- Checkpoint được ghi sau discovery, từng vòng/góc nhìn, bước kiểm tra dẫn chứng và từng bước Verification V2/V3.
- Khoá checkpoint gồm digest định danh (input/cấu hình/model/prompt/endpoint/effort/context/output/cờ), phase, stepIndex và digest trạng thái; dữ liệu bọc trong envelope có digest.
- Khi chạy tiếp, bước đã có được đọc lại, kiểm tra digest và parse; con trỏ `fromCheckpoint` đánh dấu lượt cũ. Lượt hiện tại và lượt lịch sử được tách trong telemetry, không tính trùng token/chi phí.
- Checkpoint hỏng, thiếu, sai cấu hình hoặc không parse được bị từ chối (`Checkpoint mismatch`); đổi cấu hình/đầu vào không dùng lại chuỗi cũ. Ghi file dùng temp + rename; kết quả cuối chỉ được công bố khi toàn bộ bước thành công, không có file dở dang.
- Thư mục `.partial` được giữ để phục hồi; không tự động trở thành artifact cuối.

### Telemetry và lỗi

- Run-level: `runId`, digest đầu vào/cấu hình, model/provider, thời gian bắt đầu/kết thúc, wall-clock, tổng/thành công/thất bại lượt gọi, retry, cache hit, checkpoint hit, token, latency, `costUsd` (hoặc `null` khi chưa định giá), status, stop reason.
- View-level: tên, số vòng, node/cạnh/isolate trước-sau, thành phần/quan hệ thêm mới, cập nhật trùng, card được tham chiếu, lý do dừng.
- Attempt-level: phase, step, attempt, model, token, latency, finish reason, nhóm lỗi chuẩn hoá (`price` không có thì `costUsd: null`).
- Lỗi đầu vào/schema/JSON, Card rỗng/trùng/mất tham chiếu, trùng tên/focus, mã bịa, xung đột merge, output model thiếu/sai, vượt context, lỗi provider (`authentication`, `rate_limit`, `transport`, `invalid_request`), timeout, cache/checkpoint hỏng, lỗi file và gián đoạn đều dừng an toàn. Không mock fallback, không âm thầm bỏ Card, không ghi đáp án/báo cáo chấm điểm, không in khoá hay prompt thô.
- Lỗi được chuẩn hoá và gắn telemetry an toàn khi thất bại; thông báo provider chỉ giữ nhóm lỗi và mã trạng thái.

## Kiểm soát nghiên cứu

| Quy tắc | Cách tuân thủ trong module |
|---|---|
| R1 — cấu hình | Mọi hành vi ảnh hưởng output nằm trong `settings`/manifest; policy cache và checkpoint được ghi rõ; mặc định V3 giữ nguyên |
| R2 — cô lập ground truth | Không đọc/ghi `GroundTruthLabel`, báo cáo chấm điểm hay metadata điểm; chỉ nhận `cards.json`, snapshot/Card và cấu hình; giới hạn đầu vào được kiểm tra ở biên; secret được làm sạch |
| R3 — chia theo contest | Module độc lập chỉ xử lý một file Card của một contest; không tạo/sửa split train/validation/test hay kho dữ liệu đánh giá |

## Kiểm thử và bằng chứng

- `bun run --cwd packages/core test test/architecture-docs/`: 38 pass, 0 fail.
- `bun run --cwd packages/cli test test/architecture-cli-runtime.test.ts test/architecture.test.ts test/architecture-graphify.test.ts test/verification-v2.test.ts test/verification-v3.test.ts test/config.test.ts`: 69 pass, 0 fail.
- `bun turbo typecheck --force`: 6/6 package thành công.
- `bun turbo test --force`: core/llm/protocol/schema/server qua; CLI chỉ còn 1 test ngoài phạm vi `--poc ... Foundry snapshot without a config line` lỗi do thiếu `forge/solc 0.8.19` được ghim cho `darwin-arm64`, không liên quan module tài liệu.
- Test CLI xác nhận `architecture:verify-v3` trên `docs/architecture/fjord-v3` là cache hit 0 lượt gọi; `architecture:verify-v2` trên `fjord-v2` là cache hit; đổi generation settings hoặc output bị sửa bị từ chối; build bị ngắt phục hồi từ `.partial` không công bố file dở dang.

## Giới hạn còn lại

- V3 giữ nguyên thuật toán cũ; `3N8` và `3E14` vẫn còn theo bảng chấm đã lưu (94/96). Bật --cross-check để đối chiếu node và cạnh trong cùng góc nhìn.
- Cache replay / checkpoint replay chỉ đọc lại kết quả đã lưu; không phải chạy model thật mới. Đợt 9router có artifact riêng. Chọn thư mục mới để đo độc lập.
- Graphify hiển thị đúng dữ liệu có trong `architecture.json`; nhãn `EXTRACTED`/`INFERRED` chưa phải đối chiếu AST Solidity độc lập.
- Artifact chuẩn `fjord`, `fjord-verified`, `fjord-v2`, `fjord-v3` và các thư mục thử nghiệm được giữ nguyên, không ghi đè.
- Chưa có đánh giá đa contest, độ biến thiên hay tích hợp Graph schema v1 cho B1/B2.

## Chạy lại

```bash
# Kiểm tra cache V3 trên artifact chuẩn (0 lượt gọi model)
ARCHITECTURE_PROVIDER=opencode-go MODEL_MAX_OUTPUT_TOKENS=8192 ARCHITECTURE_TIMEOUT_MS=120000 bun run --cwd packages/cli architecture:verify-v3 -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --input ../../docs/architecture/fjord-verified \
  --out ../../docs/architecture/fjord-v3 \
  --reviewer gpt-5.6-luna

# Dựng mới: chọn một thư mục chưa tồn tại
bun run --cwd packages/cli architecture:build -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --out "../../runs/architecture-$(date +%Y%m%d-%H%M%S)"

bun turbo typecheck
bun turbo test
```

Kết quả chạy thật mới có thể khác 94/96; lịch sử thử nghiệm xem tại [kế hoạch Graph](graph-phase-1.md) và `docs/architecture/fjord-v3-guarded/semantic-review.md`.
