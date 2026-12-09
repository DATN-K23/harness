# Proposal: đọc target từ tên hàm trần bằng luật

> Trạng thái: **plan chờ Pon hỏi đội**. Chưa sửa code. Chỉ kiểm offline, không gọi model thật.

## Why

Bước dựng claim cần một target `Contract.function` có thật trong mã. Luật hiện tại chỉ nhận target khi báo cáo ghi rõ `Contract.function`, có link tới file và dòng, hoặc ghi `File.sol:function`. Nhiều báo cáo chỉ nhắc tên hàm trần, ví dụ wenwin M03 chỉ ghi `claimWinningTickets()`. Khi đó run phải nhờ model tách target. Bước gọi model tốn token và từng làm run dừng sớm (xem `stabilize-claim-extraction`).

Đo offline trên 253 báo cáo valid, với snapshot mã của chính từng contest:

| | Số báo cáo |
|---|---:|
| Luật hiện tại tìm được target | 182 |
| Luật hiện tại không tìm được target | 71 |
| Trong 71: luật tên hàm trần (bản thử) tìm được đúng một contract có hàm đó | 34 |
| Trong 71: tên hàm có ở nhiều contract (trùng tên) | 10 |
| Trong 71: có tên hàm nhưng không có trong mã | 20 |
| Trong 71: báo cáo không nhắc tên hàm nào | 7 |

Luật chỉ dựa vào **mã của repo đang chấm** và chữ trong báo cáo. Vì vậy nó dùng được cho Judge trên repo bất kỳ ngoài dataset. Nó không đọc nhãn (R2).

## Phục vụ câu hỏi nghiên cứu nào

RQ1 (độ chính xác, chi phí, độ ổn định). Ít lượt gọi model hơn thì ít biến động và ít token hơn. Audit Mode không dùng bước này, vì Audit không có báo cáo đầu vào.

## What Changes

1. **Luật tên hàm trần** trong ingestion. Luật chỉ chạy khi luật hiện tại không ra target:
   - Lấy tên hàm mà báo cáo nhắc. Tên trong tiêu đề xét trước, rồi đến phần thân.
   - Chỉ tính các dạng `` `name` ``, `` `name(...)` `` và `name(` trong văn bản, bỏ qua khối code.
   - Tra trong mã của repo, chỉ tính các hàm external/public không phải view/pure, nằm trong contract hoặc library. Không tính interface, `lib/`, `node_modules/`, `test/`, `mocks/`, `script/`.
   - Tên đầu tiên thuộc **đúng một** contract thì thành target. Tên trùng ở nhiều contract hoặc không có trong mã thì bỏ qua và xét tên tiếp theo.
2. **Cờ `bareNameTargets`** trong config run (R1), có ba giá trị:
   - `off`: như hiện nay.
   - `fallback`: chỉ dùng luật khi bước tách bằng model bị tắt hoặc vẫn không ra target.
   - `first`: dùng luật trước khi gọi model.

   Snapshot cũ đọc ra `off`. CLI có `--bare-name-targets`.
3. **Ghi nguồn của target**: `explicit`, `reference`, `bare_name` hoặc `model`, ghi vào event của ingestion để biết target đến từ đâu.

## Không làm

- Không đoán khi tên hàm trùng ở nhiều contract. Trường hợp đó vẫn để model.
- Không đổi luật hiện tại cho các báo cáo đã có target.
- Không chạy model thật.

## Capabilities

### Modified

- `judge-run-lifecycle`: thêm luật tên hàm trần cho target, có cờ và ghi nguồn.

## Ảnh hưởng

- `packages/core/src/ingestion/target-resolver.ts` (luật mới), `snapshot-ingestion.ts` (gọi luật theo cờ).
- `packages/protocol` (cờ và nguồn target), `packages/cli` (cờ CLI).
- Run mới có config digest khác run cũ (R1).
