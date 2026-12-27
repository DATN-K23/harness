# Nghiệm thu Graph giai đoạn 1 của Bảo An

**Chưa hoàn thành toàn bộ nhiệm vụ.** Đã kiểm tra được tài liệu kiến trúc Fjord và lệnh đọc cặp file có sẵn. Chưa có cặp file đầu ra thực tế đạt yêu cầu bàn giao. Điểm ngữ nghĩa của bản 45 mục cũng chưa đạt mục tiêu bổ sung trên 95%.

Phạm vi theo [phân công §4.2](audit-phase-1-plan.md#42-graph-bảo-an), [lưu ý §2](audit-phase-1-notes.md#2-graph-bảo-an) và [plan chi tiết](graph-phase-1.md). Không tính công việc của B1, B2 hay B3 vào phần của An.

## Đối chiếu sáu bước trong plan

| Bước | Trạng thái | Bằng chứng và giới hạn |
|---|---|---|
| 1. Đọc Card | Đạt trong module độc lập | [readCards](../../packages/core/src/architecture-docs/views.ts) kiểm tra schema, tập rỗng và liên kết. Đã chạy từ 57 card Fjord có sẵn. Chưa có bằng chứng trong lần nghiệm thu này về nguồn snapshot ngoài thông tin trong file Card. |
| 2. Gộp thay đổi | Đạt trong module độc lập | [merge](../../packages/core/src/architecture-docs/views.ts) gộp trên bản sao, kiểm tra xung đột và đầu mút, loại trùng và sắp thứ tự. Kết quả dùng định dạng tài liệu riêng. Chưa nghiệm thu trên đầu ra protocol. |
| 3. Chọn góc nhìn | Đạt trên mẫu Fjord | Ba focus phân biệt được khi đọc lại. Kiến trúc chung đứng đầu. Hai góc nhìn chuyên đề mô tả nghiệp vụ qua nhiều thành phần. Kiểm tra tự động chỉ phát hiện trùng chữ sau chuẩn hóa. |
| 4. Dựng nhiều vòng | Đạt trong module độc lập | [Build](../../packages/core/src/architecture-docs/build.ts) theo dõi nút cô lập, thay đổi và lý do dừng. Đã có lần chạy thật và đo lại từ dữ liệu lưu. Chưa có kết quả tương đương để nghiệm thu trên file bàn giao. |
| 5. Kiểm tra và ghi | Một phần | [CLI](../../packages/cli/src/commands/graph.ts) có lệnh kiểm tra chỉ đọc. Bản dựng thật và bản Graphify đều bị từ chối tại schemaVersion. Chưa có đầu ra thực tế đạt [schema v1](../../packages/protocol/src/audit-artifacts.ts#L201). |
| 6. Bàn giao | Chưa đạt | Chưa có đường dẫn cặp Card và Graph thực tế cùng lần chạy đã qua kiểm tra. [Ví dụ viết tay](samples/2024-08-fjord.example.graphs.json) chỉ có 1 nút cô lập, 0 cạnh và 1/57 card. |

## Những tiêu chí chưa thể ký xác nhận

- [ ] **Đầu ra và CLI**. Chưa có file `graphs.json` thực tế đạt protocol. `graph build` tạo tài liệu. Lệnh `graphs:build` trong plan là đề xuất. Đổi tên file không làm thay đổi schema.
- [ ] **Nguồn gốc và cấu hình**. Chưa có bằng chứng cho metadata của file bàn giao và mục `graph` trong cấu hình chung của lần chạy. Manifest của tài liệu chỉ xác nhận cấu hình của tài liệu.
- [ ] **Công bố file và xử lý lỗi**. Chưa kiểm chứng ở cấp file bàn giao các ca hai vòng, phát lại không nhân đôi, xung đột, sai tham chiếu, hết lượt sửa, vượt ngân sách và không để lại file dở dang. Test riêng của module tài liệu và checker không bao phủ toàn bộ chuỗi này.
- [ ] **Dùng lại kết quả theo contest**. Cache của tài liệu đã chạy lại với 0 lượt gọi. Chưa có bằng chứng tương ứng cho cặp file bàn giao cùng lần chạy hoặc khác runId, cũng như các ca thay đổi dữ liệu và cấu hình.
- [ ] **Số đo nghiệm thu protocol**. Chưa có số liệu từng bản đồ và toàn file trên kết quả bàn giao thật, gồm nguồn của nút và cạnh, nút cô lập trước và sau mỗi vòng, số card khác nhau và đánh giá focus. Không dùng số đo Graphify thay thế.
- [ ] **Bàn giao cho nhóm**. Chưa có cặp file thật đã xác nhận cùng run, snapshot và repo để ghi nhận bàn giao. Không có xác nhận đã gửi nhóm.
- [ ] **Kiểm thử toàn repo**. Lần chạy toàn repo gần nhất đạt 11/12 tác vụ, typecheck đạt 6/6. Một test CLI Foundry ngoài Graph chưa qua do thiếu bản forge/solc 0.8.19 ghim cho darwin-arm64. Đây là điều kiện kiểm thử chung, không phải lỗi đã xác định của Graph.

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

Đã chạy lại hai nhóm test sau. Core đạt 45/45, CLI đạt 72/72, gồm cả kiểm tra file ví dụ và từ chối tài liệu sai định dạng. Đợt rà soát này không gọi lại LLM.

```sh
bun run --cwd packages/core test test/architecture-docs/ test/audit/graph/
bun run --cwd packages/cli test test/cli-graph.test.ts test/architecture-cli-runtime.test.ts \
  test/architecture.test.ts test/architecture-graphify.test.ts test/verification-v2.test.ts \
  test/verification-v3.test.ts test/config.test.ts
```
