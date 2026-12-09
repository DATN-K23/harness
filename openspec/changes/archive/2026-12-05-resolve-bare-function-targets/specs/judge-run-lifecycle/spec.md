# Judge Run Lifecycle Delta

## ADDED Requirements

### Requirement: Target từ tên hàm trần
Khi luật hiện tại không tìm được target và cờ `bareNameTargets` cho phép, ingestion SHALL thử các tên hàm mà báo cáo nhắc ngoài khối code, theo thứ tự tiêu đề rồi đến thân. Tên đầu tiên mà mã của repo (không tính `lib/`, `node_modules/`, test, mock, script và interface) khai báo ở đúng một contract hoặc library, dưới dạng hàm external/public không phải view/pure, SHALL thành target. Tên trùng ở nhiều contract hoặc không có trong mã SHALL NOT thành target. Luật SHALL chỉ dựa vào báo cáo và snapshot mã, không bao giờ dựa vào nhãn. `bareNameTargets` SHALL là `off`, `fallback` hoặc `first`, được ghi vào config của run (snapshot cũ đọc ra `off`), và nguồn của target SHALL được ghi vào event.

#### Scenario: Tên hàm chỉ có ở một contract
- **GIVEN** báo cáo chỉ nhắc `` `claimWinningTickets()` ``, và mã của repo chỉ có `Lottery.claimWinningTickets` là hàm external có tên đó
- **WHEN** ingestion chạy với `bareNameTargets: first`
- **THEN** target là `Lottery.claimWinningTickets`, nguồn là `bare_name`, và không có lượt gọi model nào để tách claim

#### Scenario: Tên hàm trùng ở hai contract
- **GIVEN** báo cáo chỉ nhắc `` `withdraw()` `` và có hai contract đều khai báo `withdraw` external
- **WHEN** ingestion chạy
- **THEN** luật không chọn target, và run đi tiếp theo cờ (gọi model, hoặc dừng unresolved nếu model bị tắt)

#### Scenario: Cờ tắt giữ hành vi cũ
- **GIVEN** `bareNameTargets: off`
- **WHEN** báo cáo chỉ nhắc tên hàm trần
- **THEN** ingestion cho kết quả giống hệt trước change
