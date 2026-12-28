# Nghiệm thu Graph giai đoạn 1 của Bảo An

**Chưa nghiệm thu toàn bộ phần Graph của Bảo An.** Đã có cặp file bàn giao thực tế [`runs/sample-fjord/cards.json`](../../runs/sample-fjord/cards.json) và [`graphs.json`](../../runs/sample-fjord/graphs.json) đạt schema v1, cùng `config.json` và báo cáo `coverage.json`. Điểm ngữ nghĩa của bản 45 mục cũng chưa đạt mục tiêu bổ sung trên 95%. Chưa có xác nhận đã gửi hoặc nhận từ B1/B2.

Phạm vi theo [phân công §4.2](audit-phase-1-plan.md#42-graph-bảo-an), [lưu ý §2](audit-phase-1-notes.md#2-graph-bảo-an) và [plan chi tiết](graph-phase-1.md). Không tính công việc của B1, B2 hay B3 vào phần của An.

## Đối chiếu sáu bước trong plan

| Bước | Trạng thái | Bằng chứng và giới hạn |
|---|---|---|
| 1. Đọc Card | Đạt trong module độc lập | [graph-input.ts](../../packages/core/src/audit/graph/graph-input.ts) (qua [readCards](../../packages/core/src/architecture-docs/views.ts)) kiểm tra schema, tập rỗng và liên kết, đồng thời tạo bảng tra 1-based. Đã chạy từ 57 card Fjord có sẵn. Chưa có bằng chứng trong lần nghiệm thu này về nguồn snapshot ngoài thông tin trong file Card. |
| 2. Gộp thay đổi | Đạt | [graph-merge.ts](../../packages/core/src/audit/graph/graph-merge.ts) gộp trên bản sao, kiểm tra xung đột và đầu mút, loại trùng và sắp thứ tự. [Exporter](../../packages/core/src/architecture-docs/graphs.ts) chuyển kết quả sang `graphs.json` v1; `runs/sample-fjord/graphs.json` đã qua kiểm tra liên kết và thứ tự. |
| 3. Chọn góc nhìn | Đạt trên mẫu Fjord | [graph-discovery.ts](../../packages/core/src/audit/graph/graph-discovery.ts) gửi catalog, giới hạn và kiểm tra `SystemArchitecture` đứng đầu, tên/focus duy nhất. Ba focus phân biệt được khi đọc lại. Hai góc nhìn chuyên đề mô tả nghiệp vụ qua nhiều thành phần. Kiểm tra tự động chỉ phát hiện trùng chữ sau chuẩn hóa. |
| 4. Dựng nhiều vòng | Đạt phần kỹ thuật | [graph-builder.ts](../../packages/core/src/audit/graph/graph-builder.ts) theo dõi nút/cạnh/cô lập trước-sau, phần bổ sung trùng và lý do dừng; [build.ts](../../packages/core/src/architecture-docs/build.ts) dùng lại module này. [graph-runner.ts](../../packages/core/src/audit/graph/graph-runner.ts) ghép build với handoff. Exporter ghi telemetry từng vòng vào `config.json` khi nguồn có. Artifact Fjord cũ chỉ có `attempts`, nên `runs/sample-fjord/config.json` suy ra số vòng nhưng không có số nút/cạnh cô lập trước-sau từng vòng. |
| 5. Kiểm tra và ghi | Đạt | [CLI](../../packages/cli/src/commands/graph.ts) có `graph check` chỉ đọc và `graph export` ghi atomic thư mục bàn giao. Exporter chạy `GraphsFileSchema`, `checkAuditArtifactLinks` và `checkGraphs` trước khi ghi. [`runs/sample-fjord/graphs.json`](../../runs/sample-fjord/graphs.json) đạt [schema v1](../../packages/protocol/src/audit-artifacts.ts). |
| 6. Bàn giao | Đạt phần kỹ thuật | Cặp [`cards.json`](../../runs/sample-fjord/cards.json) và [`graphs.json`](../../runs/sample-fjord/graphs.json) cùng `runId`, `snapshotId`, `repo` đã qua `graph check`. Chưa có xác nhận đã gửi hoặc được B1/B2 tiếp nhận. [Ví dụ viết tay](samples/2024-08-fjord.example.graphs.json) vẫn chỉ có 1 nút cô lập, 0 cạnh và 1/57 card. |

## Đối chiếu tiêu chí bàn giao

- [x] **Đầu ra và CLI**. `architecture-docs/graphs.ts` xuất `graphs.json` đúng `GraphsFileSchema` v1; CLI `graph export` (và script `architecture:export`) ghi artifact bàn giao. `graph check` kiểm tra lại cặp file.
- [x] **Nguồn gốc và cấu hình**. `graphs.json` có `producer.stage = "graph"`, model và `flags`; `config.json` của lần chạy có mục `graph` ghi giới hạn, cấu hình sinh, prompt, phiên bản bộ gộp, phương pháp cắt card, digest đầu vào và telemetry an toàn. Manifest có digest để kiểm tra lại.
- [x] **Công bố file và xử lý lỗi**. Lệnh export ghi thư mục tạm rồi đổi tên atomic; từ chối input lệch digest, mã card sai, focus trùng, thứ tự/định dạng sai, digest cấu hình bị sửa và thư mục đích đã có nhưng khác nội dung. Test build/verify hiện có bao phủ lỗi provider, context, hết lượt sửa, checkpoint và không công bố file dở dang.
- [x] **Dùng lại kết quả theo contest**. Exporter xác nhận lại cache hit 0 lượt gọi cho cùng cấu hình, từ chối file bị sửa hoặc cấu hình/model/Card đổi, kể cả khi digest bị tính lại theo nội dung giả mạo. Cùng contest với `runId` mới xuất bản ghi bản đồ mới, giữ nguyên bản cũ. Cache dùng thư mục kết quả, không phải kho dùng chung giữa các contest.
- [x] **Số đo nghiệm thu protocol**. Đã đo trên [`runs/sample-fjord/graphs.json`](../../runs/sample-fjord/graphs.json) thật; xem bảng dưới và [`coverage.json`](../../runs/sample-fjord/coverage.json). Có nguồn nút/cạnh, nút cô lập cuối, card được nhắc và số vòng suy ra; chưa có số cô lập trước-sau từng vòng vì artifact nguồn cũ không lưu telemetry vòng. Không dùng số đo Graphify thay thế.
- [x] **Bàn giao cho nhóm**. Cặp [`cards.json`](../../runs/sample-fjord/cards.json) và [`graphs.json`](../../runs/sample-fjord/graphs.json) cùng `runId = sample-fjord`, `snapshotId = snaps_f5746984ab8afd46`, `repo = 2024-08-fjord` đã qua `graph check`. Chưa có xác nhận đã gửi hoặc được B1/B2 tiếp nhận.
- [ ] **Kiểm thử toàn repo**. `bun turbo typecheck --force` đạt 6/6 package. `bun turbo test --force --concurrency=1` đạt 5/6 package (protocol 187, core 1364 pass/29 skip, server 73 pass/1 skip, llm 51, schema 2 pass/16 skip); CLI 150 pass/4 skip/1 fail do test `--poc` Foundry ngoài Graph thiếu forge/solc 0.8.19 ghim cho darwin-arm64. Cần máy đủ toolchain để ký toàn repo.

## Kiểm tra riêng tài liệu Fjord

Đếm lại trực tiếp trên [V3 sau kiểm tra chéo](../architecture/fjord-manual-test-20261227/v3-cross-check/architecture.json). Mỗi nguồn phải có chỉ số nguyên trong khoảng 1–57. Số card toàn bộ là số chỉ số khác nhau trong hợp các tập nguồn.

| Góc nhìn | Nút có nguồn | Nút cô lập | Cạnh có nguồn | Card được nhắc | Nhận định đạt |
|---|---:|---:|---:|---:|---:|
| SystemArchitecture | 5/5 | 0 | 7/7 | 30/57 | 12/12 |
| StakingAndRewards | 6/6 | 0 | 7/7 | 30/57 | 12/13 |
| AuctionMechanism | 7/7 | 0 | 13/13 | 29/57 | 17/20 |
| Toàn bộ | 18/18 | 0 | 27/27 | 34/57 | 41/45 |

Ba focus lần lượt mô tả quan hệ giữa các hợp đồng, staking và thưởng theo epoch, phát hành và vận hành đấu giá. Hai góc nhìn chuyên đề có đối tượng chung với kiến trúc tổng thể nhưng trả lời câu hỏi khác nhau. Không thấy hai focus trùng nghĩa trên mẫu này.

Lớp Slither nhắc tới 56/57 card. Hợp hai lớp đạt 57/57. Plan yêu cầu mọi nút có nguồn hợp lệ và chỉ yêu cầu báo cáo tỷ lệ card được nhắc tới. Vì vậy 34/57 ở lớp suy luận không tự động làm trượt tiêu chí. Nguồn tồn tại cũng chưa chứng minh câu đúng nghĩa.

### Lệnh xuất và kiểm tra cặp bàn giao

```sh
bun run --cwd packages/cli architecture:export -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --input ../../docs/architecture/fjord-verified \
  --out ../../runs/sample-fjord

bun run cli:graph -- check \
  --cards runs/sample-fjord/cards.json \
  --graphs runs/sample-fjord/graphs.json
```

Lần chạy lại cùng lệnh export trên thư mục đã có trả `Cache hit, 0 model calls`. Lệnh không gọi model.

### Báo cáo coverage trên `graphs.json` bàn giao

Xuất từ [`docs/architecture/fjord-verified`](../architecture/fjord-verified/config.json) bằng `graph export`, không gọi lại model. Kết quả `graph check` khớp [`runs/sample-fjord/coverage.json`](../../runs/sample-fjord/coverage.json).

| Góc nhìn | Nút có căn cứ | Nút cô lập | Cạnh có nguồn | Card được nhắc |
|---|---:|---:|---:|---:|
| SystemArchitecture | 9/9 | 0 | 11/11 | 25/57 |
| AuctionSubsystem | 8/8 | 0 | 17/17 | 26/57 |
| StakingSubsystem | 11/11 | 0 | 19/19 | 42/57 |
| PointsSubsystem | 8/8 | 0 | 13/13 | 27/57 |
| Toàn bộ | 36/36 | 0 | 60/60 | 45/57 |

Mọi nút có ít nhất một mã card hợp lệ; mọi cạnh có ít nhất một mã card. Bốn focus khác nhau sau chuẩn hóa chữ và khoảng trắng. 12/57 card không được nhắc trong lớp suy luận này; tiêu chí chỉ báo cáo tỷ lệ, không ép 100%. Việc đối chiếu nghĩa của từng nút/cạnh vẫn cần đọc lại.

### Mục tiêu bổ sung trên 95%

[Đánh giá sau chạy](../architecture/fjord-manual-test-20261227/v3/semantic-review.md) ghi 17/18 nút và 24/27 cạnh đạt. Bốn mục còn mở dù danh sách pending của model đã rỗng.

| Mục | Điểm chưa đạt |
|---|---|
| 2E2 | Chưa phân biệt lúc nhận, trả và đốt điểm trong đấu giá. |
| 3N3 | Mô tả chưa rõ chủ thể đốt điểm và điều kiện xảy ra. |
| 3E9 | Nhầm giảm lượng stake với giảm điểm đã tích lũy khi unstake. |
| 3E13 | Có bằng chứng ghi nhận stake và nhận NFT, thiếu dẫn chứng cho hành động khóa riêng. |

Với cùng 45 mục, cần ít nhất 43/45 (95,56%), tăng ròng 2 mục. [Lượt kiểm tra chéo](graph-manual-test-report.md) giữ nguyên 45 câu. Nhánh chọn câu sửa chỉ có test giả trong lượt này. Bản biên tập thủ công không tính vào điểm tự động. Kết quả cũ 94/96 có hai mục còn mở là 3N8 và 3E14, thuộc tập khác nên không thể dùng để xác nhận kết quả mới.

## Quyết định còn chờ nhóm

1. Có bắt buộc mọi cạnh có mã card hay chấp nhận cạnh thiếu nguồn và thống kê theo schema v1?
2. Có dùng kho lưu chung giữa các lần chạy hay chỉ đọc lại trong cùng thư mục?

Việc tối ưu số góc nhìn, số vòng và xử lý contest vượt cửa sổ ngữ cảnh thuộc giai đoạn 2. Đối chiếu AST độc lập, xác nhận hóa đơn 9router và khả năng mở HTML không có CDN chưa được kiểm chứng, không phải tiêu chí bắt buộc của plan gốc.

## Bằng chứng kiểm thử cục bộ

Đã chạy lại hai nhóm test sau. Core đạt 54/54 (gồm 5 test mới cho `graph-input`, `graph-merge`, `graph-discovery`, `graph-builder`, `graph-runner`), CLI đạt 76/76, gồm test export thật, kiểm tra file ví dụ, cache bàn giao, từ chối file bị sửa/digest giả và cặp bàn giao thực tế. Đợt rà soát này không gọi lại LLM.

```sh
bun run --cwd packages/core test test/architecture-docs/ test/audit/graph/
bun run --cwd packages/cli test test/cli-graph.test.ts test/architecture-handoff.test.ts \
  test/architecture-cli-runtime.test.ts test/architecture.test.ts test/architecture-graphify.test.ts \
  test/verification-v2.test.ts test/verification-v3.test.ts test/config.test.ts
```
