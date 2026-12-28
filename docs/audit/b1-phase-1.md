# B1 · Báo cáo thực nghiệm Phase 1

Nguyễn Lê Thế Vinh · 28/12/2026 · **Đã có báo cáo B1 độc lập. Chờ Đức Toàn xác nhận đã nhận kết quả Fjord.**

B1 tạo **59 goal trên 6 contest dev**, trong đó có Fjord. Ba contest hoàn thành đầy đủ và ba contest hoàn thành một phần. Cả sáu tiến trình đều kết thúc với mã 0, nhưng chỉ **53/58 mục tiêu** có trạng thái `ok`. Đây là tỷ lệ xử lý của B1. Điểm đối chiếu với 50 case nằm riêng ở mục 5.4.

Báo cáo dựa trên các file đã lưu. Bản Graph mới của Bảo An được kiểm tra riêng sau đợt chạy. Chưa có kết quả đo B1 tích hợp Graph hoặc B2.

## Dữ liệu thực nghiệm đi kèm

Hai file JSON của mỗi contest được sao chép nguyên văn từ kết quả chuẩn của hai tiến trình. File chạy ghi số goal, số mục bỏ qua, lượt gọi, token và trạng thái cắt ngắn. File chấm chứa điểm tổng hợp, đã đối chiếu với trường `metrics` trong báo cáo chấm nội bộ. Để xác định phiên bản, dùng tên contest và bảng định danh ở mục 5.4.

| Contest | Kết quả chạy | Điểm tổng hợp |
|---|---|---|
| 2024-08-fjord | [run.stdout.json](b1-2026-12-28/fjord/run.stdout.json) | [score.stdout.json](b1-2026-12-28/fjord/score.stdout.json) |
| 2023-03-wenwin | [run.stdout.json](b1-2026-12-28/wenwin/run.stdout.json) | [score.stdout.json](b1-2026-12-28/wenwin/score.stdout.json) |
| 2024-07-basin | [run.stdout.json](b1-2026-12-28/basin/run.stdout.json) | [score.stdout.json](b1-2026-12-28/basin/score.stdout.json) |
| 2024-03-pooltogether | [run.stdout.json](b1-2026-12-28/pooltogether/run.stdout.json) | [score.stdout.json](b1-2026-12-28/pooltogether/score.stdout.json) |
| 2024-04-titles | [run.stdout.json](b1-2026-12-28/titles/run.stdout.json) | [score.stdout.json](b1-2026-12-28/titles/score.stdout.json) |
| 2025-11-megapot | [run.stdout.json](b1-2026-12-28/megapot/run.stdout.json) | [score.stdout.json](b1-2026-12-28/megapot/score.stdout.json) |

Các file này phục vụ kiểm tra số liệu. Dữ liệu từng goal, nhãn từng case, lịch sử trao đổi với model và các bản chạy nháp chỉ lưu nội bộ.

## Phiên bản và cấu hình chạy

- Mã nguồn bắt đầu từ `ba86098`. Bản chạy có sửa cách chuyển tên model cho gateway. [Commit 267bf0c](https://github.com/DATN-K23/harness/commit/267bf0c) lưu thay đổi và test hồi quy sau thực nghiệm. Nhật ký không ghi Git SHA tại thời điểm chạy.
- Kiểm tra sau thực nghiệm trên bản mã `267bf0c` gồm 43/43 test B1 đạt và typecheck đạt 6/6 package. Phạm vi 43 test gồm core, scorer và CLI của B1.
- **Model:** `ocg/deepseek-v4.1-flash` qua 9router local, truyền bằng `MODEL_NAME` khi chạy (không sửa `.env`). Tên model thực tế được ghi trong `producer.model` của cả 6 lần chạy.
- **Cấu hình B1:** mặc định đã chốt 11.1–11.5: `includeConstructors=false`, `goalLanguage=en`, `maxEntries=8`, `maxGoalsPerEntry=3`, `maxGoalsTotal=10`, `maxRepairAttempts=1`, `maxOutputTokens=8192`, `maxStageTokens=300000`, `temperature=0`, `concurrency=2`, `targeting=function,coverage,flow`, `knowledgeGrounding=none`. Đầy đủ cờ nằm trong `producer.flags`.
- Cả sáu thư mục chạy đều thiếu `graphs.json` và ghi `graphsProvided=false`.
- B1 sinh kết quả trước khi chấm. Bước chấm riêng đọc `cases.json` của từng contest để đo B1. Không dùng điểm trong báo cáo này để kết luận chất lượng B2.
- **Hồ sơ nội bộ:** `runs/b1-2026-12-28/<contest>/` gồm `cards.json`, `goals.json`, `trace/goal/trace.json`, `trace/goal/calls.json`, `eval/goal-eval.json`, `run-meta.json`. Không đính nhật ký thô vào tài liệu chia sẻ. Các lần chạy nháp bị hạn mức model giữa chừng nằm riêng ở `runs/b1-2026-12-28/archive-free/`, không tính vào số liệu dưới đây.

## 5.3 · Mẫu bàn giao chung với Card và Graph

Fjord (`2024-08-fjord`) là mẫu chung để nhóm đối chiếu hồ sơ của ba phần. Cùng tên contest chưa đủ để kết luận ba phần đã chạy cùng nhau.

| Phần | Bằng chứng hiện có | Phạm vi xác nhận |
|---|---|---|
| Card · Quang Vinh | [Mẫu Fjord](samples/2024-08-fjord.cards.json) gồm 57 card | 6 header, 10 modifier, 41 function. Dựng lại bằng `cards:survey` cho ra đúng 57 card và cùng `snapshotId` `snaps_f5746984ab8afd46`; bản dùng để chạy B1 là bản mẫu này (`runId=sample-fjord`). |
| Graph · Bảo An | [Bộ Fjord tại 5d95843](https://github.com/DATN-K23/harness/tree/5d95843/runs/sample-fjord) do module Graph xuất | `cards.json` và `graphs.json` qua schema v1, khớp cả ba định danh và không có lỗi liên kết. Có 4 góc nhìn, 36 nút và 60 cạnh. Bản này được kiểm tra riêng. |
| B1 · Thế Vinh | `runs/b1-2026-12-28/fjord/goals.json` | **B1 độc lập** (không dùng Graph): 10 goal, 0 mục bị bỏ qua, không cắt ngắn. |

Cả ba bản Card ở nhánh An, thư mục mẫu và thư mục thực nghiệm Fjord đều có cùng Git blob `7287da810ec3b475cb794219983f29a8c79e6089`. Thứ tự 57 card vì vậy cũng trùng nhau. Graph tham chiếu 45/57 card. Kiểm tra liên kết cho biết tham chiếu có hợp lệ hay không, chưa đánh giá nội dung của từng nút và cạnh.

### Phiếu kết quả B1 trên Fjord

| Thông tin | Giá trị ghi nhận |
|---|---|
| Ngày thực hiện, phiên bản B1 và người thực hiện | Nguyễn Lê Thế Vinh chạy local ngày 28/12/2026 theo giờ Việt Nam. Thay đổi mã nguồn được lưu sau đó ở `267bf0c`. |
| Bộ Card thực tế, repo, runId và snapshotId | `docs/audit/samples/2024-08-fjord.cards.json` (57 card, method `slither`), repo `2024-08-fjord`, `runId=sample-fjord`, `snapshotId=snaps_f5746984ab8afd46`; `cards.json` và `goals.json` khớp cả ba định danh |
| Tình trạng sử dụng Graph và nguồn của file Graph | **B1 độc lập**: không có `graphs.json` trong thư mục run, `graphsProvided=false`; không dùng ví dụ Graph viết tay |
| Model và cấu hình thực tế | `ocg/deepseek-v4.1-flash`; cấu hình mặc định 11.1–11.5 ghi trong `producer.flags` |
| Số kết quả, số mục bị bỏ qua và tình trạng cắt ngắn | 10 goal; `targetsSkipped=0`; `truncated=false`; 11/11 mục tiêu `ok` → **đầy đủ** |
| Số lượt gọi, token, chi phí và thời gian | 28 lượt gọi; 111.172 prompt + 119.164 completion = 230.336 token; 359,54 giây; chi phí: chưa có số liệu (model ngoài bảng giá harness, `costUsd=0` là unpriced, không phải đã thanh toán 0) |
| Kết quả `goals.json` và báo cáo đã loại thông tin nhạy cảm | `runs/b1-2026-12-28/fjord/goals.json`; báo cáo chấm `runs/b1-2026-12-28/fjord/eval/goal-eval.json`; nhật ký nội bộ `runs/b1-2026-12-28/fjord/trace/goal/trace.json` và `calls.json` |
| Trạng thái bàn giao cho Đức Toàn | Chưa xác nhận (chưa có xác nhận đã gửi/nhận) |

**Chấm điểm tham khảo trên Fjord** (scorer, 5 case trong phạm vi, không đưa cho B1): `selectionCeiling=0.60`, `entryHit=0.20`, `focusHit=0.60`, `focusRequiredRecall=0.60`, `contractCoverage=1.00`, `flowHit=1.00`, `onTargetRate=0.70`. Báo cáo chấm không mang repo/runId/snapshotId (điểm review 27/12 vẫn còn); hồ sơ được lưu cùng thư mục run và đối chiếu thủ công với `run-meta.json`.

## 5.4 · Đánh giá riêng trên tập dev

**Trạng thái:** Đã chạy đủ 6 contest dev ngày 28/12/2026, cùng model `ocg/deepseek-v4.1-flash` và cùng cấu hình mặc định. Kết quả: **3 đầy đủ, 3 một phần, 0 chưa có dữ liệu** (mẫu số 6). Fjord dùng cùng một lần chạy với mục 5.3 nên chỉ tính một lần trong tổng.

| Contest | Card | Lượt gọi | Token (prompt + completion = total) | Thời gian (giây) | Goal | Bỏ qua | Cắt ngắn | Trạng thái | runId / snapshotId |
|---|---:|---:|---|---:|---:|---:|---|---|---|
| 2024-08-fjord | 57 | 28 | 111.172 + 119.164 = 230.336 | 359,54 | 10 | 0 | Không | Đầy đủ | `sample-fjord` / `snaps_f5746984ab8afd46` |
| 2023-03-wenwin | 107 | 28 | 102.563 + 118.184 = 220.747 | 372,16 | 10 | 0 | Không | Đầy đủ | `cards-2023-03-wenwin` / `snaps_bf357d925db68530` |
| 2024-07-basin | 30 | 7 | 22.204 + 24.564 = 46.768 | 93,72 | 9 | 0 | Không | Đầy đủ | `cards-2024-07-basin` / `snaps_702bbd4e8d25417a` |
| 2024-03-pooltogether | 67 | 27 | 96.120 + 102.618 = 198.738 | 321,96 | 10 | 1 | Không | Một phần | `cards-2024-03-pooltogether` / `snaps_7cbb9b858ffe32b8` |
| 2024-04-titles | 90 | 31 | 154.947 + 147.541 = 302.488 | 453,54 | 10 | 2 | Có | Một phần | `cards-2024-04-titles` / `snaps_1cae22fbc88dac98` |
| 2025-11-megapot | 157 | 25 | 125.874 + 106.280 = 232.154 | 332,53 | 10 | 2 | Không | Một phần | `cards-2025-11-megapot` / `snaps_42562178b50e11b2` |
| **Tổng** | — | **146** | **612.880 + 618.351 = 1.231.231** | **1.933,45** | **59** | **5** | **1 contest** | **3 đầy đủ / 3 một phần / 0 chưa có** | — |

Tổng 1.933,45 giây là tổng thời gian của sáu tiến trình, có những tiến trình chạy song song. Chi phí bằng tiền chưa xác định do model nằm ngoài bảng giá của harness.

### Mức hoàn thành theo mục tiêu

Một mục tiêu có thể tạo nhiều goal. Việc đạt 10 goal vẫn có thể đi kèm mục tiêu bị bỏ qua.

| Contest | Đã xử lý / tổng | Phản hồi không hợp lệ | Hết ngân sách token của B1 |
|---|---:|---:|---:|
| Fjord | 11/11 | 0 | 0 |
| Wenwin | 11/11 | 0 | 0 |
| Basin | 3/3 | 0 | 0 |
| PoolTogether | 10/11 | 1 | 0 |
| Titles | 9/11 | 1 | 1 |
| Megapot | 9/11 | 2 | 0 |
| **Tổng** | **53/58** | **4** | **1** |

Riêng Titles ghi nhận 302.488 token so với ngân sách 300.000 và `truncated=true`. Cả 5 mục bị bỏ qua đều thuộc sáu lần chạy đã chọn thống kê. Các lần nháp dừng vì hạn mức nhà cung cấp đã được loại riêng.

### Chấm điểm trên tập dev (scorer, tách khỏi B1)

Đối chiếu theo từng contest cho thấy 50 mã `caseId` trong sáu báo cáo khớp với `id` ở `contest-dataset/<contest>/finding/valid/cases.json`. Không có mã trùng trong cùng contest và không có case ngoài phạm vi. Các số được làm tròn tối đa 4 chữ số thập phân. Bảng giữ nguyên `null` khi scorer không trả về điểm cho chỉ số đó.

| Contest | inScopeCases | selectionCeiling | entryHit | focusHit | focusRequiredRecall | contractCoverage | flowHit | onTargetRate |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 2024-08-fjord | 5 | 0,60 | 0,20 | 0,60 | 0,60 | 1,00 | 1,00 | 0,70 |
| 2023-03-wenwin | 8 | 0,125 | 0,125 | 0,25 | 0,252 | 0,75 | 0,286 | 0,50 |
| 2024-07-basin | 3 | 0,333 | 0,333 | 0,333 | 0,333 | 0,00 | 0,00 | 0,556 |
| 2024-03-pooltogether | 9 | 0,667 | 0,667 | 0,667 | 0,50 | 1,00 | null | 0,70 |
| 2024-04-titles | 16 | 0,4375 | 0,4375 | 0,4375 | 0,344 | 1,00 | 1,00 | 0,80 |
| 2025-11-megapot | 9 | 0,556 | 0,333 | 0,333 | 0,302 | 1,00 | 0,75 | 0,60 |

## Giới hạn của số liệu hiện có

- Số token lấy từ trace. Giá trị `costUsd=0` biểu thị chưa có đơn giá, nên chưa thể báo cáo chi phí thực trả.
- Mỗi contest có một lần chạy được tính vào bảng. Chưa đo độ dao động giữa các lần chạy.
- File `eval/goal-eval.json` thiếu `repo`, `runId` và `snapshotId`. Đã đối chiếu mã case theo thư mục. Riêng file điểm chưa đủ để xác nhận phiên bản đầu vào nếu có nhiều lần chạy trên cùng contest.
- Cả sáu lần chạy đều có `graphsProvided=false`. Chưa đo được ảnh hưởng của Graph đến kết quả B1.
- Ước tính khoảng 93.000 token trong [tài liệu thiết kế](../../openspec/changes/archive/2026-12-28-audit-b1-goal-generation/design.md) là của bản xem trước Wenwin cũ, không dùng thay số đo trên. Số 57 card và điểm 94/96 kiến trúc không đo chất lượng B1.
- [Checklist OpenSpec](../../openspec/changes/archive/2026-12-28-audit-b1-goal-generation/tasks.md) theo dõi hai mốc riêng; nghiệm thu bàn giao cho Đức Toàn và nghiệm thu toàn pipeline thuộc phần tích hợp chung của nhóm.
