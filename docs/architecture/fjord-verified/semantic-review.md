# Fjord · Đánh giá sau bước kiểm tra dẫn chứng

**80/96 mục đủ căn cứ (83,33%)**, so với 41/69 (59,42%) ở lần trước. Chênh lệch 23,91 điểm phần trăm tính từ phân số gốc.

[Bản đồ tương tác](graphify-out/graph.html) · [Tài liệu sau kiểm tra](architecture.md) · [Dữ liệu và lịch sử chỉnh sửa](architecture.json) · [Bản chấm lần trước](../fjord-slither/semantic-review.md)

| Nhóm | Tổng | Đủ | Thiếu | Cần sửa | Chưa rõ | Tỷ lệ đủ |
|---|---:|---:|---:|---:|---:|---:|
| SystemArchitecture | 20 | 17 | 1 | 2 | 0 | 85,0% |
| AuctionSubsystem | 25 | 24 | 0 | 1 | 0 | 96,0% |
| StakingSubsystem | 30 | 21 | 4 | 3 | 2 | 70,0% |
| PointsSubsystem | 21 | 18 | 1 | 2 | 0 | 85,7% |
| **Tất cả** | 96 | 80 | 6 | 8 | 2 | 83,3% |
| Riêng node | 36 | 32 | 2 | 2 | 0 | 88,9% |
| Riêng edge | 60 | 48 | 4 | 6 | 2 | 80,0% |

## So sánh cùng thang chấm

| Chỉ số | Bản trước | Bản mới |
|---|---:|---:|
| Đủ | 41 | 80 |
| Thiếu | 18 | 6 |
| Cần sửa | 7 | 8 |
| Chưa rõ | 3 | 2 |
| Tổng mục INFERRED | 69 | 96 |
| Đủ hoặc chỉ cần thêm nguồn | 59/69 | 86/96 |
| Số card model dẫn | 30/57 | 45/57 |
| Card trên cả hai lớp | 57/57 | 57/57 |
| Lượt gọi, gồm thử lại | 9 | 13 |
| Token theo gateway | 204109 | 320321 |
| Độ trễ cộng dồn (giây) | 73,063 | 171,977 |

Riêng bước kiểm tra dùng 4 lượt và 107414 token. Model đề nghị chỉnh 35 mục trong 4 sơ đồ. Chỉ tính lượt dựng hoàn tất. Chi phí thuê bao không được gateway báo bằng USD.

## Phương pháp

Chấm theo từng lần xuất hiện của node và cạnh INFERRED trên bản đã ghi, không tính dữ kiện Slither tự động. Đủ khi các nguồn đã dẫn chứng minh các ý chính. Thiếu khi cần thêm card có sẵn. Cần sửa khi mô tả hoặc nguồn dẫn gây hiểu sai. Chưa rõ khi thiếu phần triển khai ngoài mẫu. Tên biến chỉ cho thấy vai trò dự kiến, không xác nhận địa chỉ triển khai. Các card bổ sung ở mục Đủ là tùy chọn.

Model tự kiểm tra bằng một yêu cầu mới dùng code và danh sách nhận định của từng sơ đồ. Trợ lý AI đọc lại kết quả cuối và đối chiếu với code riêng, không dùng nhãn tự chấm của model để tính điểm. Chưa có người chấm độc lập. Hai bản có thể khác góc nhìn, số mục và mức chi tiết. Đây là so sánh hai sản phẩm tài liệu, không chứng minh quan hệ nhân quả.

## Ghi chú thực nghiệm

Cùng 96 mục, bản nháp đạt 56/96 (58,33%), bản cuối đạt 80/96 (83,33%). Trong 35 mục được chỉnh, 25 mục chuyển sang Đủ, 1 mục mất mức Đủ và 9 mục không thay đổi trạng thái đạt hay chưa đạt. 61 mục giữ nguyên. [Xem 35 thay đổi](changes.md).

Chạy với OpenCode Go và claude-haiku-5-5, nhiệt độ 0, bốn góc nhìn, hai vòng. Bản cũ dùng 4.096 token đầu ra, timeout 60 giây và mức suy luận mặc định. Bản mới dùng 8.192, 120 giây và low. Hai lần thử chưa hoàn tất vì phản hồi bị ngắt không nằm trong số token trên. Bản nháp và bản cuối trong cùng lần chạy dùng chung cấu hình.

Ví dụ, 1N2 đã bổ sung card 6 cho việc chuyển token đến bidder. 2E9 đã bổ sung card 22 cho onUnstaked. Ngược lại, các mục 1E4, 2E4, 3E3, 4N2 và 4E3 vẫn lặp lại cùng một thiếu sót về điều kiện đốt điểm. 3E15 và 3E16 vẫn khẳng định hành vi của phía ngoài bộ card. Các mục lặp không phải quan sát độc lập.

## Đối chiếu từng mục

Mã 1N3 chỉ node thứ ba của sơ đồ thứ nhất. E chỉ cạnh. Số card liên kết đến trường code trong JSON đầu vào. Cột bổ sung không tính vào điểm.

### 1. SystemArchitecture

#### Node

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 1N1 | AuctionFactory | Tạo hợp đồng đấu giá mới, chỉ chủ sở hữu được gọi | [9](../../audit/samples/2024-08-fjord.cards.json#L286), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #9 xác định owner, #11 áp dụng onlyOwner khi tạo phiên. |
| 1N2 | FjordAuction | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169), [6](../../audit/samples/2024-08-fjord.cards.json#L208) | Đủ | — | #3 nhận điểm, #5 chốt tỷ lệ và #6 chuyển token cho bidder. |
| 1N3 | FjordPoints | Token điểm thưởng, phân phối theo epoch cho người stake | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [16](../../audit/samples/2024-08-fjord.cards.json#L461), [23](../../audit/samples/2024-08-fjord.cards.json#L669), [24](../../audit/samples/2024-08-fjord.cards.json#L706) | Đủ | — | #12 định nghĩa kỳ, #23 tính điểm trên mỗi token, #16 cộng điểm, #24 mint khi claim. |
| 1N4 | FjordStaking | Quản lý stake FJO, phần thưởng và stream Sablier | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [46](../../audit/samples/2024-08-fjord.cards.json#L1401), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Đủ | [25](../../audit/samples/2024-08-fjord.cards.json#L738) | #40 stake, #41 nhận stream, #46 trả thưởng sớm, #54 xử lý hủy. #25 bổ sung tên các giao diện. |
| 1N5 | FjordToken | Token FJO, mint 100 triệu khi triển khai | [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | Đủ | [55](../../audit/samples/2024-08-fjord.cards.json#L1692) | #56 đặt ký hiệu FJO với 18 chữ số thập phân và mint 100 triệu đơn vị token. |
| 1N6 | IERC20 | Giao diện token ERC20 được gọi để chuyển token đấu giá | [5](../../audit/samples/2024-08-fjord.cards.json#L169), [6](../../audit/samples/2024-08-fjord.cards.json#L208), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | [1](../../audit/samples/2024-08-fjord.cards.json#L46) | #11 dùng IERC20.transferFrom, #5 và #6 dùng transfer. #1 bổ sung kiểu của auctionToken. |
| 1N7 | IFjordPoints | Giao diện cập nhật điểm khi stake và unstake | [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #57 khai báo hai callback stake và unstake. |
| 1N8 | ISablierV2Lockup | Giao diện Sablier mà FjordStaking gọi để kiểm tra và chuyển stream | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [44](../../audit/samples/2024-08-fjord.cards.json#L1306) | Đủ | [25](../../audit/samples/2024-08-fjord.cards.json#L738) | #41 kiểm tra stream và chuyển NFT vào, #44 chuyển ra khi rút hết. #25 xác nhận kiểu. |
| 1N9 | ISablierV2LockupRecipient | Giao diện hook Sablier mà FjordStaking triển khai | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Đủ | — | #25 khai báo kế thừa, #54 override callback hủy. |

#### Edge

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 1E1 | AuctionFactory → FjordAuction | truyền địa chỉ FjordPoints và thông số đấu giá | [2](../../audit/samples/2024-08-fjord.cards.json#L76), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 truyền địa chỉ, thời lượng và số token. #2 tiếp nhận các tham số đó. |
| 1E2 | AuctionFactory → FjordAuction | tạo hợp đồng đấu giá bằng new có salt | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 dùng new với salt. |
| 1E3 | AuctionFactory → IERC20 | transferFrom token đấu giá sang hợp đồng mới | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 gọi transferFrom với đích auctionAddress. |
| 1E4 | FjordAuction → FjordPoints | nhận FjordPoints khi đặt giá, đốt khi kết thúc | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Cần sửa | — | #3 nhận điểm, nhưng #5 chỉ gọi burn khi tổng bid khác 0. Cần ghi rõ điều kiện. |
| 1E5 | FjordAuction → IERC20 | transfer token đấu giá khi kết thúc và claim | [5](../../audit/samples/2024-08-fjord.cards.json#L169), [6](../../audit/samples/2024-08-fjord.cards.json#L208) | Cần sửa | — | #5 chỉ trả token về owner khi không có bid. #6 chuyển cho bidder khi claim. Câu hiện tại dễ hiểu là luôn chuyển ở cả hai bước. |
| 1E6 | FjordPoints → FjordStaking | onlyStaking cho phép địa chỉ staking gọi | [15](../../audit/samples/2024-08-fjord.cards.json#L440), [19](../../audit/samples/2024-08-fjord.cards.json#L539), [21](../../audit/samples/2024-08-fjord.cards.json#L595), [22](../../audit/samples/2024-08-fjord.cards.json#L632) | Đủ | — | #15 kiểm tra địa chỉ đã đặt ở #19. Cả #21 và #22 đều áp dụng modifier. |
| 1E7 | FjordPoints → IFjordPoints | triển khai giao diện IFjordPoints | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #12 liệt kê IFjordPoints, #57 khai báo giao diện. |
| 1E8 | FjordStaking → FjordToken | nhận địa chỉ token FJO làm tài sản stake | [26](../../audit/samples/2024-08-fjord.cards.json#L783), [40](../../audit/samples/2024-08-fjord.cards.json#L1123) | Thiếu | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | #26 nhận một địa chỉ ERC20 và #40 dùng token này. Cần thêm mô tả ở #25 và ký hiệu FJO ở #56 để gắn tên tài sản dự kiến. |
| 1E9 | FjordStaking → IFjordPoints | gọi onStaked khi stake và onUnstaked khi rút | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225) | Đủ | — | #40 và #42 lần lượt gọi hai callback. |
| 1E10 | FjordStaking → ISablierV2Lockup | gọi isStream, getAsset và transferFrom stream | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [44](../../audit/samples/2024-08-fjord.cards.json#L1306) | Đủ | — | #41 gọi đủ ba hàm. #44 bổ sung chiều trả NFT khi rút hết. |
| 1E11 | FjordStaking → ISablierV2LockupRecipient | triển khai hook onStreamCanceled | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Đủ | — | #25 chỉ ra giao diện, #54 định nghĩa onStreamCanceled với override. |

### 2. AuctionSubsystem

#### Node

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 2N1 | AuctionFactory | Factory tạo hợp đồng đấu giá mới, giới hạn bởi onlyOwner | [9](../../audit/samples/2024-08-fjord.cards.json#L286), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #9 xác định quyền, #11 gắn modifier lên createAuction. |
| 2N2 | FjordAuction | Hợp đồng đấu giá nhận bid, kết thúc và phân phối token | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169), [6](../../audit/samples/2024-08-fjord.cards.json#L208) | Đủ | — | #3 nhận bid, #5 kết thúc, #6 phân phối. #1 mô tả dữ liệu phiên. |
| 2N3 | FjordPoints | Token FjordPoints được đấu giá nhận qua transferFrom và burn | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169), [12](../../audit/samples/2024-08-fjord.cards.json#L362) | Đủ | — | #3 gọi transferFrom, #5 có lệnh burn, #12 cho biết kiểu token. Đây là mô tả các thao tác có sử dụng. |
| 2N4 | FjordStaking | Hợp đồng staking FJO, quản lý deposit, phần thưởng và stream vesting | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [50](../../audit/samples/2024-08-fjord.cards.json#L1554) | Đủ | [48](../../audit/samples/2024-08-fjord.cards.json#L1480) | #25 khai báo, #40 quản lý deposit, #41 xử lý stream, #50 nạp thưởng. #48 bổ sung cách tính theo epoch. |
| 2N5 | FjordToken | Token FJO ERC20 với nguồn cung ban đầu gán cho người triển khai | [55](../../audit/samples/2024-08-fjord.cards.json#L1692), [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | Đủ | — | #55 kế thừa ERC20, #56 mint cho msg.sender trong constructor. |
| 2N6 | IERC20 | Token đấu giá được factory và hợp đồng đấu giá gọi chuyển | [5](../../audit/samples/2024-08-fjord.cards.json#L169), [6](../../audit/samples/2024-08-fjord.cards.json#L208), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | [1](../../audit/samples/2024-08-fjord.cards.json#L46) | #11 gọi chuyển từ factory. #5 và #6 gọi chuyển từ phiên. IERC20 là kiểu giao diện của token. |
| 2N7 | IFjordPoints | Giao diện callback onStaked và onUnstaked cho điểm thưởng | [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #57 có đúng hai chữ ký. |
| 2N8 | ISablierV2Lockup | Giao diện ISablierV2Lockup được FjordStaking dùng để đọc trạng thái stream và chuyển NFT vesting | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [44](../../audit/samples/2024-08-fjord.cards.json#L1306) | Đủ | [25](../../audit/samples/2024-08-fjord.cards.json#L738) | #41 đọc trạng thái, #41 và #44 thao tác với NFT. #25 bổ sung kiểu biến sablier. |

#### Edge

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 2E1 | AuctionFactory → FjordAuction | tạo hợp đồng đấu giá mới với tham số | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 gọi new với đối số constructor. |
| 2E2 | AuctionFactory → FjordPoints | truyền địa chỉ FjordPoints khi khởi tạo | [8](../../audit/samples/2024-08-fjord.cards.json#L262), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #8 lưu địa chỉ, #11 truyền khi khởi tạo phiên. |
| 2E3 | AuctionFactory → IERC20 | AuctionFactory gọi transferFrom để chuyển token đấu giá từ người gọi sang hợp đồng đấu giá mới | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 ghi rõ nguồn msg.sender và đích auctionAddress. |
| 2E4 | FjordAuction → FjordPoints | burn số dư FjordPoints khi kết thúc đấu giá | [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Cần sửa | — | #5 có nhánh trả về sớm khi totalBids bằng 0. Câu cần giới hạn ở phiên có bid. |
| 2E5 | FjordAuction → FjordPoints | nhận FjordPoints từ người bid qua transferFrom | [3](../../audit/samples/2024-08-fjord.cards.json#L105) | Đủ | — | #3 chuyển từ người gọi tới hợp đồng bằng transferFrom. |
| 2E6 | FjordAuction → FjordPoints | trả FjordPoints cho người bid khi unbid | [4](../../audit/samples/2024-08-fjord.cards.json#L137) | Đủ | — | #4 chuyển lại điểm cho msg.sender khi unbid hợp lệ. |
| 2E7 | FjordAuction → IERC20 | chuyển token cho owner khi không có bid | [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Đủ | — | #5 kiểm tra totalBids bằng 0 trước khi chuyển cho owner. |
| 2E8 | FjordAuction → IERC20 | chuyển token theo claimable cho bidder | [6](../../audit/samples/2024-08-fjord.cards.json#L208) | Đủ | — | #6 tính claimable và chuyển cho người gọi có bid. |
| 2E9 | FjordPoints → FjordStaking | onlyStaking giới hạn onStaked và onUnstaked | [15](../../audit/samples/2024-08-fjord.cards.json#L440), [21](../../audit/samples/2024-08-fjord.cards.json#L595), [22](../../audit/samples/2024-08-fjord.cards.json#L632) | Đủ | — | #15 kiểm tra bên gọi, #21 và #22 đều có onlyStaking. |
| 2E10 | FjordStaking → FjordPoints | gọi onStaked và onUnstaked khi stake và unstake | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225) | Đủ | [25](../../audit/samples/2024-08-fjord.cards.json#L738) | #40 và #42 chứng minh hai lời gọi qua biến points. Đích cụ thể phụ thuộc cấu hình. |
| 2E11 | FjordStaking → FjordToken | chuyển FJO trả về khi unstake và claim | [42](../../audit/samples/2024-08-fjord.cards.json#L1225), [46](../../audit/samples/2024-08-fjord.cards.json#L1401), [47](../../audit/samples/2024-08-fjord.cards.json#L1440) | Đủ | [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | #42 trả stake, #46 trả thưởng sớm và #47 hoàn tất nhận thưởng. #56 đối chiếu ký hiệu token dự kiến. |
| 2E12 | FjordStaking → FjordToken | nhận FJO qua safeTransferFrom khi stake | [40](../../audit/samples/2024-08-fjord.cards.json#L1123) | Đủ | [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | #40 gọi safeTransferFrom từ người stake vào hợp đồng trên biến fjordToken. |
| 2E13 | FjordStaking → FjordToken | nhận FJO thưởng qua addReward | [50](../../audit/samples/2024-08-fjord.cards.json#L1554) | Đủ | [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | #50 gọi safeTransferFrom để nhận thưởng trên biến fjordToken. |
| 2E14 | FjordStaking → IFjordPoints | khai báo points theo giao diện IFjordPoints | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [26](../../audit/samples/2024-08-fjord.cards.json#L783), [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #25 khai báo, #26 ép kiểu và gán, #57 là interface tương ứng. |
| 2E15 | FjordStaking → ISablierV2Lockup | đọc trạng thái stream và chuyển NFT vesting | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [44](../../audit/samples/2024-08-fjord.cards.json#L1306) | Đủ | [25](../../audit/samples/2024-08-fjord.cards.json#L738) | #41 đọc và nhận NFT. #44 có thao tác chuyển ra khi rút hết. |
| 2E16 | IFjordPoints → FjordPoints | FjordPoints kế thừa giao diện IFjordPoints | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #12 khai báo kế thừa giao diện trong #57. Câu đã chỉ rõ bên hiện thực. |
| 2E17 | ISablierV2Lockup → FjordStaking | Hook onStreamCanceled của FjordStaking giới hạn gọi bởi onlySablier, chỉ cho phép msg.sender là địa chỉ sablier | [31](../../audit/samples/2024-08-fjord.cards.json#L897), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Đủ | — | #31 và #54 xác nhận giới hạn bên được phép gọi. Không suy diễn hành vi gửi của dịch vụ ngoài. |

### 3. StakingSubsystem

#### Node

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 3N1 | AuctionFactory | Hợp đồng tạo đấu giá mới, chỉ chủ sở hữu được gọi | [7](../../audit/samples/2024-08-fjord.cards.json#L240), [8](../../audit/samples/2024-08-fjord.cards.json#L262), [9](../../audit/samples/2024-08-fjord.cards.json#L286), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #7 và #8 xác định owner, #9 và #11 giới hạn quyền tạo phiên. |
| 3N2 | FjordAuction | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | [2](../../audit/samples/2024-08-fjord.cards.json#L76), [3](../../audit/samples/2024-08-fjord.cards.json#L105), [6](../../audit/samples/2024-08-fjord.cards.json#L208) | Đủ | — | #2 lưu hai token, #3 nhận điểm và #6 chuyển token đấu giá. |
| 3N3 | FjordPoints | Token điểm thưởng, cộng dồn điểm theo tuần cho người stake | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [16](../../audit/samples/2024-08-fjord.cards.json#L461), [21](../../audit/samples/2024-08-fjord.cards.json#L595), [23](../../audit/samples/2024-08-fjord.cards.json#L669) | Đủ | — | #12 định nghĩa tuần, #16 tính theo stake, #21 tăng stake và #23 tính kỳ. |
| 3N4 | FjordStaking | Hợp đồng stake FJO, phân thưởng và nhận stream Sablier | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [48](../../audit/samples/2024-08-fjord.cards.json#L1480) | Đủ | [46](../../audit/samples/2024-08-fjord.cards.json#L1401) | #25 khai báo, #40 nhận stake, #41 nhận stream, #48 phân bổ phần thưởng. #46 minh họa chi trả. |
| 3N5 | FjordToken | Token FJO, mint 100000000 token cho người triển khai trong constructor | [55](../../audit/samples/2024-08-fjord.cards.json#L1692), [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | Đủ | — | #55 và #56 xác nhận chuẩn, tên, số lượng mint và người nhận. |
| 3N6 | IFjordPoints | Giao diện cập nhật stake và unstake cho FjordPoints | [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Thiếu | [12](../../audit/samples/2024-08-fjord.cards.json#L362) | #57 chỉ khai báo hai hàm. Thêm #12 để chứng minh giao diện này được FjordPoints hiện thực. |
| 3N7 | ISablierRecipient | Giao diện ISablierV2LockupRecipient mà FjordStaking hiện thực | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [52](../../audit/samples/2024-08-fjord.cards.json#L1610), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Đủ | — | #25 khai báo kế thừa. #52 và #54 là các hook override, trong đó #52 để trống. |
| 3N8 | OwnerAccount | Owner của FjordPoints và FjordStaking, gọi các hàm cấu hình | [18](../../audit/samples/2024-08-fjord.cards.json#L512), [19](../../audit/samples/2024-08-fjord.cards.json#L539), [36](../../audit/samples/2024-08-fjord.cards.json#L1013), [37](../../audit/samples/2024-08-fjord.cards.json#L1040) | Cần sửa | [14](../../audit/samples/2024-08-fjord.cards.json#L419), [27](../../audit/samples/2024-08-fjord.cards.json#L813) | Hai hợp đồng có biến owner và setter riêng. Nên ghi đây là nhóm vai trò riêng của từng hợp đồng, không mặc định cùng một tài khoản. |
| 3N9 | RewardAdmin | Địa chỉ quản trị phần thưởng, được phép gọi addReward | [28](../../audit/samples/2024-08-fjord.cards.json#L834), [50](../../audit/samples/2024-08-fjord.cards.json#L1554) | Đủ | — | #28 kiểm tra rewardAdmin và #50 dùng onlyRewardAdmin. |
| 3N10 | SablierLockup | Dịch vụ Sablier mà FjordStaking dùng để đọc và chuyển stream | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [44](../../audit/samples/2024-08-fjord.cards.json#L1306) | Đủ | — | #41 và #44 xác nhận cách Fjord sử dụng API Sablier từ phía gọi. |
| 3N11 | User | Người dùng stake, unstake, nhận thưởng và đặt giá | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225), [46](../../audit/samples/2024-08-fjord.cards.json#L1401) | Đủ | — | #3 đặt giá, #40 stake, #42 rút, #46 có đường nhận thưởng sớm. |

#### Edge

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 3E1 | AuctionFactory → FjordAuction | tạo mới bằng lệnh new với salt | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 triển khai bằng new với salt. |
| 3E2 | AuctionFactory → FjordPoints | truyền địa chỉ FjordPoints khi tạo đấu giá | [8](../../audit/samples/2024-08-fjord.cards.json#L262), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #8 lưu địa chỉ và #11 truyền vào phiên. |
| 3E3 | FjordAuction → FjordPoints | nhận và đốt FjordPoints khi đặt giá và kết thúc | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Cần sửa | — | #3 nhận điểm, #5 chỉ đốt khi còn bid. Bổ sung điều kiện dừng sớm. |
| 3E4 | FjordPoints → FjordStaking | chỉ địa chỉ staking được gọi onStaked | [15](../../audit/samples/2024-08-fjord.cards.json#L440), [19](../../audit/samples/2024-08-fjord.cards.json#L539), [21](../../audit/samples/2024-08-fjord.cards.json#L595) | Đủ | — | #15 xác nhận địa chỉ, #19 đặt địa chỉ và #21 áp dụng onlyStaking. |
| 3E5 | FjordPoints → IFjordPoints | hiện thực giao diện IFjordPoints | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #12 liệt kê giao diện #57. |
| 3E6 | FjordStaking → FjordToken | dùng địa chỉ token FJO được truyền vào | [26](../../audit/samples/2024-08-fjord.cards.json#L783), [40](../../audit/samples/2024-08-fjord.cards.json#L1123) | Thiếu | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | #26 nhận địa chỉ token ERC20, #40 dùng khi stake. Thêm #25 và #56 để xác nhận tên tài sản dự kiến. |
| 3E7 | FjordStaking → IFjordPoints | FjordStaking gọi onStaked khi stake và onUnstaked khi unstake, unstakeVested, unstakeAll | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225), [44](../../audit/samples/2024-08-fjord.cards.json#L1306), [45](../../audit/samples/2024-08-fjord.cards.json#L1354) | Thiếu | [43](../../audit/samples/2024-08-fjord.cards.json#L1272) | #44 là hàm nội bộ. Cần #43 để nối unstakeVested với _unstakeVested. #40, #42 và #45 đủ cho ba hàm còn lại. |
| 3E8 | FjordStaking → ISablierRecipient | hiện thực hook ISablierV2LockupRecipient | [25](../../audit/samples/2024-08-fjord.cards.json#L738) | Thiếu | [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | #25 chỉ cho thấy khai báo kế thừa. Để chứng minh hiện thực hook cần thêm ít nhất một hàm override như #54. |
| 3E9 | FjordStaking → SablierLockup | gọi isStream, getAsset và transferFrom | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [44](../../audit/samples/2024-08-fjord.cards.json#L1306) | Đủ | — | #41 có cả isStream, getAsset và transferFrom. #44 bổ sung chiều trả. |
| 3E10 | OwnerAccount → AuctionFactory | đổi owner và gọi createAuction | [10](../../audit/samples/2024-08-fjord.cards.json#L307), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | [9](../../audit/samples/2024-08-fjord.cards.json#L286) | #10 và #11 đều có onlyOwner. Hiểu nguồn là vai trò owner riêng của factory. |
| 3E11 | OwnerAccount → FjordPoints | đặt staking và setPointsPerEpoch | [19](../../audit/samples/2024-08-fjord.cards.json#L539), [20](../../audit/samples/2024-08-fjord.cards.json#L566) | Đủ | [14](../../audit/samples/2024-08-fjord.cards.json#L419) | #19 và #20 là hai setter có onlyOwner tại FjordPoints. |
| 3E12 | OwnerAccount → FjordStaking | đặt rewardAdmin và thêm hoặc xóa người gửi Sablier được ủy quyền | [27](../../audit/samples/2024-08-fjord.cards.json#L813), [37](../../audit/samples/2024-08-fjord.cards.json#L1040), [38](../../audit/samples/2024-08-fjord.cards.json#L1067), [39](../../audit/samples/2024-08-fjord.cards.json#L1094) | Đủ | — | #27 định nghĩa quyền, #37 đặt admin, #38 và #39 thêm hoặc xóa người gửi. |
| 3E13 | RewardAdmin → FjordStaking | gọi addReward với quyền rewardAdmin | [28](../../audit/samples/2024-08-fjord.cards.json#L834), [50](../../audit/samples/2024-08-fjord.cards.json#L1554) | Đủ | — | #28 xác định quyền của #50. |
| 3E14 | RewardAdmin → FjordToken | chuyển FJO qua transferFrom khi nạp thưởng | [50](../../audit/samples/2024-08-fjord.cards.json#L1554) | Cần sửa | [28](../../audit/samples/2024-08-fjord.cards.json#L834) | #50 cho thấy FjordStaking gọi safeTransferFrom lấy token từ msg.sender. RewardAdmin là nguồn token, không phải bên trực tiếp gọi token. Ghi rõ vai trò và bên gọi. |
| 3E15 | SablierLockup → FjordStaking | gọi hook onStreamCanceled của FjordStaking | [31](../../audit/samples/2024-08-fjord.cards.json#L897), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Chưa rõ | — | #31 và #54 chỉ cho biết phía nhận giới hạn caller. Không có thân hàm phía Sablier để xác nhận nó thực sự phát callback. |
| 3E16 | SablierLockup → ISablierRecipient | gọi các hook onStream của FjordStaking | [31](../../audit/samples/2024-08-fjord.cards.json#L897), [52](../../audit/samples/2024-08-fjord.cards.json#L1610), [53](../../audit/samples/2024-08-fjord.cards.json#L1635), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Chưa rõ | — | #52 đến #54 xác nhận hook phía nhận. #31 xác nhận địa chỉ được phép gọi, không chứng minh hành vi phía ngoài. |
| 3E17 | User → FjordAuction | gọi bid và unbid trên đấu giá | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [4](../../audit/samples/2024-08-fjord.cards.json#L137) | Đủ | — | #3 và #4 là hai hàm external phục vụ đặt và rút bid. |
| 3E18 | User → FjordPoints | gọi claimPoints để nhận điểm | [24](../../audit/samples/2024-08-fjord.cards.json#L706) | Đủ | — | #24 mint cho người gọi khi có điểm chờ. |
| 3E19 | User → FjordStaking | gọi stake, unstake và claimReward | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225), [46](../../audit/samples/2024-08-fjord.cards.json#L1401) | Đủ | — | #40, #42 và #46 là các hàm external tương ứng. |

### 4. PointsSubsystem

#### Node

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 4N1 | AuctionFactory | Factory chỉ owner gọi để tạo hợp đồng đấu giá mới và chuyển token đấu giá | [8](../../audit/samples/2024-08-fjord.cards.json#L262), [9](../../audit/samples/2024-08-fjord.cards.json#L286), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #8 đặt owner, #9 kiểm tra và #11 tạo phiên rồi chuyển token. |
| 4N2 | FjordAuction | Dau gia dung diem thuong de dat gia va dot diem khi ket thuc | [2](../../audit/samples/2024-08-fjord.cards.json#L76), [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Cần sửa | — | #2 và #3 xác nhận token và thao tác đặt giá. #5 chỉ đốt khi còn bid. |
| 4N3 | FjordPoints | Token diem thuong cap nhat theo ky va nhan goi tu staking | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [15](../../audit/samples/2024-08-fjord.cards.json#L440), [21](../../audit/samples/2024-08-fjord.cards.json#L595), [23](../../audit/samples/2024-08-fjord.cards.json#L669) | Đủ | — | #12 định nghĩa chu kỳ, #23 phân phối, #15 và #21 xác nhận callback từ staking. |
| 4N4 | FjordStaking | Hop dong staking goi diem thuong khi stake va unstake | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225) | Đủ | — | #25 khai báo points, #40 và #42 gọi hai callback. |
| 4N5 | FjordToken | Token FJO được mint 100 triệu cho người triển khai khi khởi tạo | [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | Đủ | — | #56 xác nhận ký hiệu, số lượng và địa chỉ nhận. |
| 4N6 | IFjordPoints | Giao dien cho staking cap nhat diem cua nguoi dung | [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Thiếu | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225) | #57 chỉ có chữ ký. Cần #40 và #42 để chứng minh bên gọi là staking. |
| 4N7 | ISablierV2Lockup | Hợp đồng Sablier được FjordStaking gọi để đọc stream và chuyển NFT | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [44](../../audit/samples/2024-08-fjord.cards.json#L1306) | Đủ | [25](../../audit/samples/2024-08-fjord.cards.json#L738) | #41 và #44 chứng minh cách sử dụng từ phía Fjord. #25 đối chiếu tên giao diện. |
| 4N8 | ISablierV2LockupRecipient | Giao diện hook nhận thông báo stream từ Sablier | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [52](../../audit/samples/2024-08-fjord.cards.json#L1610), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Đủ | — | #25 khai báo giao diện nhận, #52 và #54 có hook override. Không suy ra #52 thực hiện xử lý. |

#### Edge

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 4E1 | AuctionFactory → FjordAuction | tạo hợp đồng đấu giá mới bằng new với salt | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 có new và salt. |
| 4E2 | AuctionFactory → FjordPoints | truyền địa chỉ FjordPoints khi tạo đấu giá | [8](../../audit/samples/2024-08-fjord.cards.json#L262), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #8 gán địa chỉ rồi #11 truyền vào constructor. |
| 4E3 | FjordAuction → FjordPoints | dot diem con lai khi ket thuc dau gia | [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Cần sửa | — | #5 chỉ gọi burn ở nhánh có bid. Cần ghi điều kiện thay vì nêu chung khi kết thúc. |
| 4E4 | FjordAuction → FjordPoints | nhan diem dat gia qua transferFrom | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [3](../../audit/samples/2024-08-fjord.cards.json#L105) | Đủ | — | #1 khai báo token điểm, #3 gọi transferFrom. |
| 4E5 | FjordAuction → FjordPoints | tra lai diem khi unbid | [4](../../audit/samples/2024-08-fjord.cards.json#L137) | Đủ | — | #4 dùng transfer để hoàn điểm khi rút bid hợp lệ. |
| 4E6 | FjordPoints → FjordStaking | chi cho phep staking goi qua onlyStaking | [15](../../audit/samples/2024-08-fjord.cards.json#L440), [19](../../audit/samples/2024-08-fjord.cards.json#L539), [21](../../audit/samples/2024-08-fjord.cards.json#L595), [22](../../audit/samples/2024-08-fjord.cards.json#L632) | Đủ | — | #15 và #19 xác định địa chỉ staking, #21 và #22 áp dụng giới hạn trên hai callback. |
| 4E7 | FjordStaking → FjordPoints | luu tham chieu diem qua constructor | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [26](../../audit/samples/2024-08-fjord.cards.json#L783) | Đủ | — | #25 khai báo biến, #26 gán qua constructor. |
| 4E8 | FjordStaking → FjordToken | chuyển FJO khi stake, unstake và nhận thưởng qua claim | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225), [46](../../audit/samples/2024-08-fjord.cards.json#L1401), [47](../../audit/samples/2024-08-fjord.cards.json#L1440) | Đủ | — | #40 nhận stake, #42 trả stake, #46 và #47 chuyển thưởng tương ứng hai cách claim. |
| 4E9 | FjordStaking → IFjordPoints | goi onStaked va onUnstaked | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225), [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #40 và #42 gọi hai hàm trong giao diện #57. |
| 4E10 | FjordStaking → ISablierV2Lockup | kiểm tra stream lấy tài sản và chuyển NFT | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [44](../../audit/samples/2024-08-fjord.cards.json#L1306) | Đủ | — | #41 gọi isStream, getAsset và transferFrom. #44 bổ sung thao tác chuyển ra. |
| 4E11 | FjordStaking → ISablierV2LockupRecipient | triển khai hook onStreamCanceled và onStreamWithdrawn | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [52](../../audit/samples/2024-08-fjord.cards.json#L1610), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Đủ | — | #25 khai báo giao diện, #52 và #54 xác nhận cả hai hàm override. |
| 4E12 | IFjordPoints → FjordPoints | FjordPoints ke thua giao dien | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #12 liệt kê giao diện #57, phù hợp với thể bị động của quan hệ. |
| 4E13 | ISablierV2Lockup → ISablierV2LockupRecipient | hook của FjordStaking chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier qua onlySablier | [31](../../audit/samples/2024-08-fjord.cards.json#L897), [52](../../audit/samples/2024-08-fjord.cards.json#L1610), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Đủ | [53](../../audit/samples/2024-08-fjord.cards.json#L1635) | #31 định nghĩa onlySablier, #52 và #54 minh họa áp dụng. #53 bổ sung hook còn lại. Nhận định chỉ nói về điều kiện bên nhận. |
