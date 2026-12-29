# Fjord · Kiểm tra ngữ nghĩa lớp INFERRED

**41/69 mô tả có đủ căn cứ ngay trong bộ card model dẫn (59,4%).** Với 18 mục khác, có thể bổ sung chứng cứ từ chính file Card. Bảy mục cần sửa hoặc giới hạn cách diễn đạt. Ba mục vượt quá những gì mã nguồn trong mẫu xác nhận được.

[Graph được chấm](architecture.json) · [Tài liệu đã sinh](architecture.md) · [57 card nguồn](../../audit/samples/2024-08-fjord.cards.json) · [Độ bao phủ](comparison.md)

| Nhóm | Tổng | Đủ | Thiếu | Cần sửa | Chưa rõ | Tỷ lệ đủ |
|---|---:|---:|---:|---:|---:|---:|
| SystemArchitecture | 23 | 16 | 5 | 2 | 0 | 69,6% |
| AuctionFlow | 9 | 6 | 2 | 1 | 0 | 66,7% |
| StakingPointsFlow | 10 | 5 | 5 | 0 | 0 | 50,0% |
| TokenDependencies | 27 | 14 | 6 | 4 | 3 | 51,9% |
| **Tất cả** | 69 | 41 | 18 | 7 | 3 | 59,4% |
| Riêng node | 30 | 16 | 12 | 1 | 1 | 53,3% |
| Riêng edge | 39 | 25 | 6 | 6 | 2 | 64,1% |

## Cách chấm

Đọc từng node và cạnh theo đúng thứ tự trong bốn view. Mỗi lần xuất hiện tính một mục vì từng view có thể dẫn các card khác nhau. Không tính 32 quan hệ EXTRACTED. Đây là một lượt đối chiếu do trợ lý AI thực hiện trên một bản Graph, chưa có người chấm độc lập.

- **Đủ** — Các card đã dẫn cho thấy hành vi chính hoặc khai báo được mô tả. Card thêm ở nhóm này chỉ làm rõ bối cảnh. Tên biến và giao diện xác nhận vai trò dự kiến trong mã, không xác nhận địa chỉ triển khai.
- **Thiếu** — Có ít nhất một ý chính cần card khác trong bộ 57 card. Khai báo, chú thích hoặc tên modifier riêng lẻ chưa chứng minh hành vi cụ thể của hàm khác.
- **Cần sửa** — Mô tả bỏ điều kiện ảnh hưởng tới kết quả, gộp vai trò gây hiểu nhầm hoặc trích sai đối tượng. Không hiểu cả bảy mục là bảy phát biểu sai hoàn toàn.
- **Chưa rõ** — Thiếu phần cài đặt bên ngoài. Không suy ra tính chất thư viện hoặc thời điểm gọi từ tên và phía nhận.

Đánh giá theo hành vi có trong code, không đánh giá an toàn hợp đồng. Các tên như ERC20Lib có thể là nhóm khái niệm. Với cạnh đi tới nhóm, kiểm tra xem thao tác có khớp thành phần cụ thể trong nhóm hay không. Quan hệ dùng thể bị động được đọc theo nghĩa của cả câu.

## Điểm cần sửa trước

1. **1E6 và 4E4** — Card 3 chuyển điểm. Card 5 hoàn token đấu giá cho owner nếu không có bid. Card 6 chuyển token đấu giá cho người claim có bid. Phân biệt đúng loại token, người nhận và điều kiện.
2. **1E5, 2E5 và 4E5** — Cùng lược bỏ nhánh trả về sớm trong auctionEnd. Ba dòng phản ánh cùng một điểm diễn đạt.
3. **4N2 và 4E7** — Tách vai trò chuẩn ERC20, giao diện IERC20, phần mở rộng ERC20Burnable và thư viện hỗ trợ chuyển token.
4. **4N11, 4E6 và 4E16** — Chỉ mô tả lời gọi hoặc chữ ký quan sát được khi không có phần cài đặt bên ngoài.

## Đối chiếu từng mục

Mã 1N3 là node thứ ba ở view thứ nhất. E biểu thị cạnh. Cột mô tả giữ nguyên câu của model, gồm cả tiếng Anh và tiếng Việt không dấu. Số card liên kết thẳng tới dòng code trong file JSON. Cột bổ sung ghi nguồn để kiểm tra hoặc sửa, không cộng vào điểm ban đầu.

### 1. SystemArchitecture

#### Node

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 1N1 | AuctionFactory | Hop dong tao va cap von cho cac hop dong dau gia, chi chu so huu | [7](../../audit/samples/2024-08-fjord.cards.json#L240), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | [9](../../audit/samples/2024-08-fjord.cards.json#L286) | #11 có onlyOwner, triển khai bằng new và cấp token bằng transferFrom. #9 xác nhận nghĩa của modifier. Quyền giới hạn ở thao tác tạo phiên. |
| 1N2 | ERC20Burnable | Mo rong ERC20 co ham burn dung cho FjordPoints va dau gia | [5](../../audit/samples/2024-08-fjord.cards.json#L169), [12](../../audit/samples/2024-08-fjord.cards.json#L362) | Đủ | [1](../../audit/samples/2024-08-fjord.cards.json#L46) | #12 kế thừa ERC20Burnable, #5 gọi burn trên token điểm. #1 xác nhận kiểu biến. Chỉ kết luận về cách Fjord sử dụng lớp này. |
| 1N3 | FjordAuction | Hop dong dau gia nhan FjordPoints va phan phoi token dau gia | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Thiếu | [6](../../audit/samples/2024-08-fjord.cards.json#L208) | #3 nhận điểm, #5 chốt tỷ lệ hoặc hoàn token. Thêm #6 để chứng minh chuyển token cho người đặt giá. |
| 1N4 | FjordPoints | Token diem thuong, tich luy diem theo staking va cho phep claim | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [21](../../audit/samples/2024-08-fjord.cards.json#L595), [24](../../audit/samples/2024-08-fjord.cards.json#L706) | Thiếu | [16](../../audit/samples/2024-08-fjord.cards.json#L461), [23](../../audit/samples/2024-08-fjord.cards.json#L669) | #21 cập nhật stake, #24 mint điểm chờ. Phép tính điểm theo stake nằm ở #16 và tỷ lệ phân phối ở #23. |
| 1N5 | FjordStaking | Hop dong staking FJORD va stream Sablier, quan ly phan thuong theo epoch | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [50](../../audit/samples/2024-08-fjord.cards.json#L1554) | Thiếu | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [48](../../audit/samples/2024-08-fjord.cards.json#L1480) | #25 khai báo các biến, #40 stake thường, #50 nạp thưởng. Thêm stakeVested và phần cập nhật rewardPerToken theo epoch. |
| 1N6 | FjordToken | Token FJO ERC20 duoc mint khi khoi tao | [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | Đủ | [55](../../audit/samples/2024-08-fjord.cards.json#L1692) | #56 gọi constructor ERC20 với ký hiệu FJO rồi _mint cho người triển khai. #55 bổ sung khai báo kế thừa. |
| 1N7 | IERC20 | Giao dien ERC20 cho token dau gia va chuyen token | [5](../../audit/samples/2024-08-fjord.cards.json#L169), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | [1](../../audit/samples/2024-08-fjord.cards.json#L46) | #11 ép kiểu IERC20 để gọi transferFrom. #5 gọi transfer trên auctionToken, có kiểu IERC20 ở #1. |
| 1N8 | IFjordPoints | Giao dien callback diem khi stake va unstake | [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #57 khai báo đủ hai chữ ký onStaked và onUnstaked. |
| 1N9 | ISablierV2Lockup | Giao dien hop dong vesting Sablier duoc staking su dung | [41](../../audit/samples/2024-08-fjord.cards.json#L1167) | Đủ | [25](../../audit/samples/2024-08-fjord.cards.json#L738) | #41 đọc thông tin stream và chuyển NFT qua sablier. #25 xác nhận chính xác kiểu ISablierV2Lockup. |
| 1N10 | ISablierV2LockupRecipient | Giao dien callback nhan su kien stream Sablier cho staking | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [52](../../audit/samples/2024-08-fjord.cards.json#L1610) | Đủ | [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | #25 khai báo kế thừa và #52 có callback override. #52 có thân trống, #54 là ví dụ callback có xử lý. |

#### Edge

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 1E1 | AuctionFactory → FjordAuction | tao instance moi bang deploy | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 trực tiếp tạo new FjordAuction. |
| 1E2 | AuctionFactory → FjordPoints | truyen dia chi FjordPoints cho dau gia | [8](../../audit/samples/2024-08-fjord.cards.json#L262), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #8 lưu địa chỉ đầu vào. #11 truyền fjordPoints vào constructor. Không xác nhận địa chỉ triển khai cụ thể. |
| 1E3 | AuctionFactory → IERC20 | goi transferFrom token dau gia | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 gọi IERC20(auctionToken).transferFrom với đích là auctionAddress. |
| 1E4 | FjordAuction → ERC20Burnable | goi balanceOf va burn diem dau gia | [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Đủ | [1](../../audit/samples/2024-08-fjord.cards.json#L46) | #5 gọi balanceOf rồi burn trên cùng biến fjordPoints. #1 xác nhận kiểu ERC20Burnable. Không khẳng định balanceOf được định nghĩa tại lớp con. |
| 1E5 | FjordAuction → FjordPoints | nhan bid va dot diem khi ket thuc | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Cần sửa | — | Tách hai thời điểm. #3 nhận điểm khi bid. #5 chỉ gọi burn khi totalBids khác 0, nhánh bằng 0 trả về sớm. |
| 1E6 | FjordAuction → IERC20 | goi transfer token dau gia cho chu so huu | [5](../../audit/samples/2024-08-fjord.cards.json#L169), [6](../../audit/samples/2024-08-fjord.cards.json#L208) | Cần sửa | — | #5 chuyển toàn bộ cho owner chỉ khi totalBids bằng 0. #6 chuyển phần claim cho msg.sender có bid. Tách hai quan hệ với hai người nhận. |
| 1E7 | FjordPoints → ERC20Burnable | ke thua mo rong burnable | [12](../../audit/samples/2024-08-fjord.cards.json#L362) | Đủ | — | #12 liệt kê ERC20Burnable trong danh sách kế thừa. |
| 1E8 | FjordPoints → FjordStaking | chi staking duoc goi callback diem | [15](../../audit/samples/2024-08-fjord.cards.json#L440), [21](../../audit/samples/2024-08-fjord.cards.json#L595) | Thiếu | [22](../../audit/samples/2024-08-fjord.cards.json#L632) | #15 kiểm tra địa chỉ staking. #21 có onlyStaking nhưng chỉ là onStaked. Thêm #22 cho onUnstaked. |
| 1E9 | FjordPoints → IFjordPoints | trien khai giao dien | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #12 khai báo triển khai IFjordPoints. #57 định nghĩa giao diện. |
| 1E10 | FjordStaking → FjordToken | chuyen nhan token FJO | [26](../../audit/samples/2024-08-fjord.cards.json#L783), [40](../../audit/samples/2024-08-fjord.cards.json#L1123) | Thiếu | [42](../../audit/samples/2024-08-fjord.cards.json#L1225), [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | #26 gán ERC20 từ tham số, #40 nhận token. Thêm #42 cho chiều chuyển ra. #56 xác nhận ký hiệu FJO của token dự kiến. |
| 1E11 | FjordStaking → IFjordPoints | goi callback onStaked va onUnstaked | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225) | Đủ | — | #40 gọi points.onStaked, #42 gọi points.onUnstaked. |
| 1E12 | FjordStaking → ISablierV2Lockup | doc va chuyen NFT stream vesting | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [44](../../audit/samples/2024-08-fjord.cards.json#L1306) | Đủ | — | #41 đọc stream và chuyển NFT vào. #44 chuyển NFT về khi rút hết. |
| 1E13 | FjordStaking → ISablierV2LockupRecipient | thuc thi callback nhan su kien stream | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Đủ | — | #25 kế thừa giao diện nhận sự kiện. #54 triển khai onStreamCanceled với override. |

### 2. AuctionFlow

#### Node

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 2N1 | AuctionFactory | Owner-restricted factory that deploys auction contracts and funds them | [7](../../audit/samples/2024-08-fjord.cards.json#L240), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | [9](../../audit/samples/2024-08-fjord.cards.json#L286) | #11 có onlyOwner, new và transferFrom. #9 giải thích cụ thể giới hạn trên createAuction. |
| 2N2 | AuctionToken | External ERC20 token transferred to auctions and claimed by bidders | [6](../../audit/samples/2024-08-fjord.cards.json#L208), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 chuyển ERC20 vào phiên. #6 chuyển phần được nhận cho người có bid. |
| 2N3 | FjordAuction | Bidding contract that accepts points, ends the auction and distributes tokens | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [2](../../audit/samples/2024-08-fjord.cards.json#L76) | Thiếu | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169), [6](../../audit/samples/2024-08-fjord.cards.json#L208) | #1 và #2 chỉ cho thấy cấu trúc, tham số và mục đích. Cần thân bid, auctionEnd, claimTokens để xác nhận cả ba hành vi. |
| 2N4 | FjordPointsToken | External ERC20Burnable token used for bids, withdrawals and burning | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Thiếu | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [4](../../audit/samples/2024-08-fjord.cards.json#L137) | #1 xác định kiểu, #5 chứng minh burn. Bổ sung #3 nhận điểm và #4 trả điểm khi rút bid. |

#### Edge

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 2E1 | AuctionFactory → AuctionToken | transfers auction tokens to new auction | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 dùng transferFrom để chuyển token từ người tạo sang hợp đồng vừa triển khai. |
| 2E2 | AuctionFactory → FjordAuction | deploys with salt and constructor arguments | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 ghi rõ salt và bốn đối số constructor. |
| 2E3 | AuctionFactory → FjordPointsToken | stores points token address for deployment | [7](../../audit/samples/2024-08-fjord.cards.json#L240), [8](../../audit/samples/2024-08-fjord.cards.json#L262) | Đủ | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | #7 khai báo fjordPoints, #8 lưu địa chỉ. #11 bổ sung chỗ sử dụng khi tạo phiên. |
| 2E4 | FjordAuction → AuctionToken | transfers claimable tokens to bidders | [5](../../audit/samples/2024-08-fjord.cards.json#L169), [6](../../audit/samples/2024-08-fjord.cards.json#L208) | Đủ | — | #6 lấy bids của người gọi, tính claimable và chuyển token. #5 thiết lập multiplier khi có bid. |
| 2E5 | FjordAuction → FjordPointsToken | transfers bids and burns contract balance | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Cần sửa | — | #3 chuyển điểm vào khi bid. #5 đốt số dư điểm chỉ sau khi vượt qua nhánh totalBids bằng 0. Không mô tả là luôn đốt. |

### 3. StakingPointsFlow

#### Node

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 3N1 | AuctionFactory | Hop dong tao FjordAuction moi va chuyen token dau gia vao do | [7](../../audit/samples/2024-08-fjord.cards.json#L240), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 tạo phiên và gọi transferFrom vào auctionAddress trong cùng hàm. |
| 3N2 | FjordAuction | Hop dong dau gia nhan FjordPoints va phan phoi token dau gia | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [3](../../audit/samples/2024-08-fjord.cards.json#L105) | Thiếu | [6](../../audit/samples/2024-08-fjord.cards.json#L208) | #3 chứng minh nhận điểm. #1 mô tả ý định phân phối. Thêm #6 để xác nhận token thực sự được chuyển cho người đặt giá. |
| 3N3 | FjordPoints | Token diem thuong ERC20 phan phoi diem theo ty le stake | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [13](../../audit/samples/2024-08-fjord.cards.json#L392) | Thiếu | [16](../../audit/samples/2024-08-fjord.cards.json#L461), [23](../../audit/samples/2024-08-fjord.cards.json#L669) | #12 khai báo biến, #13 khởi tạo. #23 tính điểm trên mỗi token, #16 nhân theo stake của từng người. |
| 3N4 | FjordStaking | Hop dong quan ly stake FJO, phan thuong va NFT stream vesting | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [26](../../audit/samples/2024-08-fjord.cards.json#L783) | Thiếu | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [48](../../audit/samples/2024-08-fjord.cards.json#L1480) | #25 và #26 là khai báo và cấu hình. Thêm các hàm xử lý stake thường, NFT và phần thưởng theo epoch. |
| 3N5 | IFjordPoints | Giao dien cho FjordStaking goi cap nhat stake cua nguoi dung | [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Thiếu | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225) | #57 chỉ định nghĩa giao diện. Thêm các lời gọi trên points để xác nhận bên sử dụng là FjordStaking. |

#### Edge

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 3E1 | AuctionFactory → FjordAuction | tao FjordAuction bang new | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 dùng new FjordAuction với salt. |
| 3E2 | FjordAuction → FjordPoints | chuyen, burn va kiem tra so du FjordPoints | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Đủ | — | #3 chuyển điểm qua transferFrom. #5 gọi balanceOf và burn ở nhánh có bid. Đây là danh sách thao tác, không phải thứ tự thực hiện. |
| 3E3 | FjordPoints → FjordStaking | gioi han ham onStaked theo dia chi staking | [15](../../audit/samples/2024-08-fjord.cards.json#L440), [19](../../audit/samples/2024-08-fjord.cards.json#L539) | Thiếu | [21](../../audit/samples/2024-08-fjord.cards.json#L595) | #15 định nghĩa onlyStaking, #19 đặt địa chỉ. Chỉ #21 mới cho thấy onStaked gắn modifier đó. |
| 3E4 | FjordStaking → IFjordPoints | goi onStaked va onUnstaked | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [42](../../audit/samples/2024-08-fjord.cards.json#L1225) | Đủ | — | #40 và #41 gọi onStaked. #42 gọi onUnstaked. |
| 3E5 | IFjordPoints → FjordPoints | duoc FjordPoints ke thua | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Đủ | — | #12 liệt kê IFjordPoints trong danh sách kế thừa, #57 khai báo interface. Cạnh dùng thể bị động nên chiều ngược với 1E9 vẫn đúng. |

### 4. TokenDependencies

#### Node

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 4N1 | AuctionFactory | Tạo hợp đồng đấu giá mới và chuyển token đấu giá vào đó | [7](../../audit/samples/2024-08-fjord.cards.json#L240), [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 vừa tạo phiên vừa chuyển token cho phiên. |
| 4N2 | ERC20Lib | Chuẩn ERC20 và các giao diện chuyển token bên ngoài | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | Cần sửa | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [11](../../audit/samples/2024-08-fjord.cards.json#L334), [25](../../audit/samples/2024-08-fjord.cards.json#L738) | ERC20Lib là nhóm khái niệm do model đặt. #12 và #56 không định nghĩa một thư viện tên này. Nên tách ERC20, IERC20, ERC20Burnable và SafeTransferLib theo vai trò. |
| 4N3 | FjordAuction | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Thiếu | [6](../../audit/samples/2024-08-fjord.cards.json#L208) | #1 và #3 cho thấy nhận điểm. #5 chốt phiên, #6 mới chuyển phần phân phối cho người đặt giá. |
| 4N4 | FjordPoints | Token điểm thưởng, theo dõi stake và phân bổ điểm theo epoch | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [23](../../audit/samples/2024-08-fjord.cards.json#L669) | Đủ | [21](../../audit/samples/2024-08-fjord.cards.json#L595), [22](../../audit/samples/2024-08-fjord.cards.json#L632) | #12 có số stake từng người và tổng stake. #23 cập nhật tỷ lệ theo số tuần. #21 và #22 bổ sung cơ chế thay đổi stake. |
| 4N5 | FjordStaking | Quản lý stake FJO, stake NFT stream và phần thưởng | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [40](../../audit/samples/2024-08-fjord.cards.json#L1123) | Thiếu | [41](../../audit/samples/2024-08-fjord.cards.json#L1167), [48](../../audit/samples/2024-08-fjord.cards.json#L1480) | #25 khai báo và #40 xử lý stake thường. Thêm #41 cho NFT và #48 cho cập nhật thưởng. |
| 4N6 | FjordToken | Token FJO kiểu ERC20 được mint khi khởi tạo | [55](../../audit/samples/2024-08-fjord.cards.json#L1692), [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | Đủ | — | #55 là khai báo kế thừa ERC20. #56 đặt ký hiệu FJO và mint khi khởi tạo. |
| 4N7 | IFjordPoints | Giao diện callback stake cho hợp đồng FjordPoints | [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Thiếu | [12](../../audit/samples/2024-08-fjord.cards.json#L362) | #57 khai báo callback nhưng không nêu bên triển khai. Thêm #12 để gắn IFjordPoints với FjordPoints. |
| 4N8 | RewardAdmin | Địa chỉ quản trị được phép thêm phần thưởng vào staking | [28](../../audit/samples/2024-08-fjord.cards.json#L834), [50](../../audit/samples/2024-08-fjord.cards.json#L1554) | Đủ | — | #28 kiểm tra rewardAdmin, #50 gắn onlyRewardAdmin vào addReward. |
| 4N9 | SablierLockup | Hợp đồng Sablier lockup cung cấp stream NFT | [41](../../audit/samples/2024-08-fjord.cards.json#L1167) | Đủ | [25](../../audit/samples/2024-08-fjord.cards.json#L738) | #41 dùng API stream và nhận NFT bằng transferFrom. #25 xác định kiểu giao diện. Chỉ xác nhận từ phía sử dụng. |
| 4N10 | SablierRecipientHooks | Nhóm hàm callback nhận sự kiện stream từ Sablier | [31](../../audit/samples/2024-08-fjord.cards.json#L897), [52](../../audit/samples/2024-08-fjord.cards.json#L1610), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Đủ | [53](../../audit/samples/2024-08-fjord.cards.json#L1635) | #31 giới hạn bên gọi, #52 và #54 có hai callback. #53 là callback còn lại. #52 và #53 không có xử lý trong thân hàm. |
| 4N11 | SafeMathLib | Thư viện phép toán số học có kiểm tra tràn | [2](../../audit/samples/2024-08-fjord.cards.json#L76) | Chưa rõ | [1](../../audit/samples/2024-08-fjord.cards.json#L46) | #2 gọi add, #1 khai báo using SafeMath. Không có thân thư viện để xác nhận cơ chế kiểm tra tràn. Chỉ nên nói dùng SafeMath.add. |

#### Edge

| Mã | Đối tượng | Mô tả gốc | Card gốc | Đánh giá | Card bổ sung | Đối chiếu |
|---|---|---|---|---|---|---|
| 4E1 | AuctionFactory → ERC20Lib | chuyển token đấu giá vào hợp đồng mới | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 ép kiểu IERC20 và chuyển vào auctionAddress. Đích cụ thể là IERC20 trong nhóm ERC20Lib. |
| 4E2 | AuctionFactory → FjordAuction | khởi tạo hợp đồng đấu giá mới | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | Đủ | — | #11 trực tiếp khởi tạo phiên bằng new. |
| 4E3 | AuctionFactory → FjordPoints | truyền địa chỉ token điểm | [7](../../audit/samples/2024-08-fjord.cards.json#L240), [8](../../audit/samples/2024-08-fjord.cards.json#L262) | Thiếu | [11](../../audit/samples/2024-08-fjord.cards.json#L334) | #7 và #8 chỉ khai báo và lưu địa chỉ. #11 mới chứng minh việc truyền địa chỉ vào phiên. |
| 4E4 | FjordAuction → ERC20Lib | chuyển token đấu giá qua giao diện ERC20 | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Cần sửa | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [6](../../audit/samples/2024-08-fjord.cards.json#L208) | #3 chuyển token điểm, không phải token đấu giá. #5 chuyển token đấu giá về owner khi không có bid. Dùng #1 cho kiểu IERC20, #6 cho nhánh claim. |
| 4E5 | FjordAuction → FjordPoints | nhận và đốt FjordPoints trong đấu giá | [3](../../audit/samples/2024-08-fjord.cards.json#L105), [5](../../audit/samples/2024-08-fjord.cards.json#L169) | Cần sửa | — | #3 nhận điểm khi bid. Sửa mô tả thành đốt số dư điểm khi kết thúc phiên có bid theo #5. |
| 4E6 | FjordAuction → SafeMathLib | dùng phép tính an toàn | [1](../../audit/samples/2024-08-fjord.cards.json#L46), [2](../../audit/samples/2024-08-fjord.cards.json#L76) | Chưa rõ | — | #1 và #2 chứng minh việc gọi SafeMath.add. Tính chất an toàn của phép tính không thể kiểm chứng từ tên thư viện. Đổi thành dùng SafeMath.add để tính auctionEndTime. |
| 4E7 | FjordPoints → ERC20Lib | kế thừa mint và burn ERC20 | [12](../../audit/samples/2024-08-fjord.cards.json#L362), [24](../../audit/samples/2024-08-fjord.cards.json#L706) | Cần sửa | [5](../../audit/samples/2024-08-fjord.cards.json#L169) | #12 kế thừa cả ERC20 và ERC20Burnable. #24 gọi _mint nội bộ. Tránh diễn đạt ERC20 cơ sở cung cấp cả mint và burn. #5 minh họa phía sử dụng burn. |
| 4E8 | FjordStaking → ERC20Lib | chuyển FJO khi stake và nhận thưởng | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [46](../../audit/samples/2024-08-fjord.cards.json#L1401) | Đủ | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [47](../../audit/samples/2024-08-fjord.cards.json#L1440) | #40 nhận token khi stake, #46 trả khi claim sớm. #47 bổ sung đường nhận sau thời gian chờ. #25 cho biết dùng SafeTransferLib. |
| 4E9 | FjordStaking → FjordToken | sử dụng FJO làm tài sản stake | [26](../../audit/samples/2024-08-fjord.cards.json#L783), [40](../../audit/samples/2024-08-fjord.cards.json#L1123) | Thiếu | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [56](../../audit/samples/2024-08-fjord.cards.json#L1711) | #26 gán ERC20 từ địa chỉ cấu hình. #40 dùng token này khi stake. Thêm #25 và #56 cho danh tính FJO dự kiến. Không xác nhận địa chỉ triển khai. |
| 4E10 | FjordStaking → IFjordPoints | gọi callback khi stake và rút | [40](../../audit/samples/2024-08-fjord.cards.json#L1123), [42](../../audit/samples/2024-08-fjord.cards.json#L1225) | Đủ | — | #40 gọi onStaked và #42 gọi onUnstaked. |
| 4E11 | FjordStaking → SablierLockup | kiểm tra và nhận stream NFT | [41](../../audit/samples/2024-08-fjord.cards.json#L1167) | Đủ | — | #41 kiểm tra stream và gọi transferFrom với tokenId bằng stream ID. |
| 4E12 | FjordStaking → SablierRecipientHooks | triển khai callback Sablier | [25](../../audit/samples/2024-08-fjord.cards.json#L738), [52](../../audit/samples/2024-08-fjord.cards.json#L1610) | Đủ | [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | #25 kế thừa giao diện, #52 có callback override dù thân trống. #54 là ví dụ có logic thực thi. |
| 4E13 | FjordToken → ERC20Lib | kế thừa chuẩn ERC20 | [55](../../audit/samples/2024-08-fjord.cards.json#L1692) | Đủ | — | #55 khai báo trực tiếp FjordToken is ERC20. Đích cụ thể trong nhóm là ERC20. |
| 4E14 | IFjordPoints → FjordPoints | được hiện thực bởi | [57](../../audit/samples/2024-08-fjord.cards.json#L1734) | Thiếu | [12](../../audit/samples/2024-08-fjord.cards.json#L362) | #57 chỉ khai báo interface. #12 mới thể hiện FjordPoints triển khai interface này. |
| 4E15 | RewardAdmin → FjordStaking | thêm phần thưởng vào staking | [28](../../audit/samples/2024-08-fjord.cards.json#L834), [50](../../audit/samples/2024-08-fjord.cards.json#L1554) | Đủ | — | #28 và #50 chứng minh quyền nạp và thao tác nhận token thưởng. |
| 4E16 | SablierLockup → SablierRecipientHooks | gọi hook khi stream thay đổi | [31](../../audit/samples/2024-08-fjord.cards.json#L897), [54](../../audit/samples/2024-08-fjord.cards.json#L1660) | Chưa rõ | [52](../../audit/samples/2024-08-fjord.cards.json#L1610), [53](../../audit/samples/2024-08-fjord.cards.json#L1635) | #31 xác định bên được phép gọi, #54 là phía nhận khi hủy. Không có code bên Sablier để xác nhận việc gửi callback khi stream thay đổi. Chỉ mô tả các hook phía nhận. |
