# Fjord · Đối chiếu Verification V3 với V2

**94/96 mục đủ căn cứ (97,92%)**, tăng 6,25 điểm phần trăm so với 88/96. V3 giữ 82 câu gốc V1 và thay 14 câu. So với V2, 7 mục được cải thiện, 1 mục vẫn chưa đạt và 1 mục giảm điểm.

[Câu thực tế, card và dòng mã](architecture.md) · [Cấu hình và lượt gọi](config.json) · [Chấm V2](../fjord-v2/semantic-review.md) · [Bản đầu vào V1](../fjord-verified/architecture.md) · [Mã nguồn trong 57 card](../../audit/samples/2024-08-fjord.cards.json)

| Nhóm | V2 | V3 | Tỷ lệ V3 |
|---|---:|---:|---:|
| SystemArchitecture | 16/20 | 20/20 | 100,00% |
| AuctionSubsystem | 24/25 | 25/25 | 100,00% |
| StakingSubsystem | 27/30 | 28/30 | 93,33% |
| PointsSubsystem | 21/21 | 21/21 | 100,00% |
| Node | 33/36 | 35/36 | 97,22% |
| Edge | 55/60 | 59/60 | 98,33% |
| Tổng | 88/96 | 94/96 | 97,92% |

## Điều gì thay đổi?

Đạt lại ở 1N2, 1N3, 1E8, 1E10, 2E17, 3N3, 3E4. Sáu lỗi V2 phát sinh trên câu V1 đúng đều tránh được nhờ giữ nguyên văn và giữ các nguồn cũ. 1E8 có thêm bằng chứng khai báo và ký hiệu. Các card bổ sung là chỉ dẫn đọc, chỉ tính khi nội dung thực sự hỗ trợ câu.

- **3N8 giảm điểm so với V2.** V3 giữ mô tả gốc khiến người đọc có thể hiểu hai owner luôn là cùng một tài khoản. Nên viết “FjordPoints và FjordStaking mỗi hợp đồng có owner riêng để gọi các hàm cấu hình. Hai địa chỉ có thể khác nhau.”
- **3E14 vẫn cần sửa.** V3 đã phân biệt RewardAdmin với bên thực hiện nhưng gọi safeTransferFrom là hàm của FjordToken. #25 dùng SafeTransferLib cho ERC20. Nên viết “Khi RewardAdmin gọi addReward, FjordStaking dùng SafeTransferLib để chuyển FJO từ người gọi vào hợp đồng.” Hai câu đề xuất chưa được đưa vào kết quả chấm.

## Các bước trong lần thử

| Phiên bản trung gian | Giữ | Sửa | Chờ duyệt |
|---|---:|---:|---:|
| Đề xuất, rà soát và chọn | 62 | 32 | 2 |
| Đọc lại phạm vi khối mã, chọn giữa ba câu | 56 | 36 | 4 |
| Đánh giá riêng câu gốc và bổ sung khai báo | 88 | 8 | 0 |
| Đối chiếu các góc nhìn | 82 | 14 | 0 |

Trước bước đối chiếu chéo, 91/96 đạt (94,79%). Ngoài 3N8 và 3E14, các câu 1E4, 3E3, 4E3 vẫn thiếu điều kiện ở #5. Bước cuối xét 7 mục đang có bất đồng và trùng chủ thể với một mục đã sửa ở góc nhìn khác. Sáu câu thay đổi gồm 1N9, 1E4, 2E7, 2E8, 3E3, 4E3. Ba mục được cải thiện cùng mô tả một hành động nên không coi chúng là ba phát hiện độc lập. Hai bước đầu chỉ thống kê quyết định và số mục chờ, không gán điểm dựa trên số câu được duyệt.

OpenCode Go dùng claude-haiku-5-5 và gpt-5.6-luna. Tổng 68 lượt gồm 7 lần thử lại, 866.042 token vào, 105.336 token ra, tổng 971.378. Không có đơn giá. Các bước kế tiếp dùng lại checkpoint của các bước đã chạy. 52/57 card có trong cột nguồn, 53/57 nếu tính cả khai báo bổ sung. Không cộng lớp EXTRACTED vào phép đo tài liệu này.

## Phương pháp và giới hạn

Đây là đánh giá hồi quy bằng AI trên cùng 96 mã của V1 đã dùng để chạy V2. Không đọc điểm trong lệnh xác minh. Khi chấm sau chạy, đối chiếu các câu mới và nguồn thay đổi với mã. Với câu giữ nguyên, kiểm tra các nguồn V1 vẫn còn và dùng lại nhận xét V1 nếu còn phù hợp. Mỗi mục phải đúng và có dẫn chứng cho các ý chính. Với FJO, phân biệt ký hiệu dự kiến và địa chỉ triển khai. Đánh giá nghĩa của câu trong ngữ cảnh chủ thể, không chấm chính tả. Một số nguồn phụ có thể dư, ví dụ #2 trong 1E8. Điểm không đo độ chính xác của từng trích dẫn.

Quy trình được điều chỉnh sau khi xem các bản trung gian trên Fjord. Đây là một lần thử có dùng lại dữ liệu trong phát triển, chưa chấm mù độc lập hoặc kiểm tra trên contest mới. Không suy ra hiệu năng tổng quát hay độ ổn định giữa các lần chạy.

## Đối chiếu từng mã

| Mã | Chủ thể | V2 | V3 | Văn bản so với V1 | Nhận xét |
|---|---|---|---|---|---|
| 1N1 | AuctionFactory | Đủ | Đủ | Giữ | #9 xác định owner, #11 áp dụng onlyOwner khi tạo phiên. |
| 1N2 | FjordAuction | Cần sửa | Đủ | Giữ | #3 nhận điểm, #5 chốt tỷ lệ và #6 chuyển token cho bidder. |
| 1N3 | FjordPoints | Cần sửa | Đủ | Giữ | #12 định nghĩa kỳ, #23 tính điểm trên mỗi token, #16 cộng điểm, #24 mint khi claim. |
| 1N4 | FjordStaking | Đủ | Đủ | Giữ | #40 stake, #41 nhận stream, #46 trả thưởng sớm, #54 xử lý hủy. #25 bổ sung tên các giao diện. |
| 1N5 | FjordToken | Đủ | Đủ | Giữ | #56 đặt ký hiệu FJO với 18 chữ số thập phân và mint 100 triệu đơn vị token. |
| 1N6 | IERC20 | Đủ | Đủ | Giữ | #11 dùng IERC20.transferFrom, #5 và #6 dùng transfer. #1 bổ sung kiểu của auctionToken. |
| 1N7 | IFjordPoints | Đủ | Đủ | Giữ | #57 khai báo hai callback stake và unstake. |
| 1N8 | ISablierV2Lockup | Đủ | Đủ | Giữ | #41 kiểm tra stream và chuyển NFT vào, #44 chuyển ra khi rút hết. #25 xác nhận kiểu. |
| 1N9 | ISablierV2LockupRecipient | Đủ | Đủ | Sửa | #25 và #52–54 xác nhận triển khai hook, chưa có mã bên gửi. |
| 1E1 | AuctionFactory → FjordAuction | Đủ | Đủ | Giữ | #11 truyền địa chỉ, thời lượng và số token. #2 tiếp nhận các tham số đó. |
| 1E2 | AuctionFactory → FjordAuction | Đủ | Đủ | Giữ | #11 dùng new với salt. |
| 1E3 | AuctionFactory → IERC20 | Đủ | Đủ | Giữ | #11 gọi transferFrom với đích auctionAddress. |
| 1E4 | FjordAuction → FjordPoints | Đủ | Đủ | Sửa | #3 nhận điểm, #5 chỉ đốt khi tổng bid khác 0. |
| 1E5 | FjordAuction → IERC20 | Đủ | Đủ | Sửa | #5 trả cho owner khi tổng bid bằng 0, #6 trả cho bidder khi claim. |
| 1E6 | FjordPoints → FjordStaking | Đủ | Đủ | Giữ | #15 kiểm tra địa chỉ đã đặt ở #19. Cả #21 và #22 đều áp dụng modifier. |
| 1E7 | FjordPoints → IFjordPoints | Đủ | Đủ | Giữ | #12 liệt kê IFjordPoints, #57 khai báo giao diện. |
| 1E8 | FjordStaking → FjordToken | Thiếu | Đủ | Giữ | #25 khai báo, #26 gán, #40 sử dụng, #56 xác nhận ký hiệu dự kiến. |
| 1E9 | FjordStaking → IFjordPoints | Đủ | Đủ | Giữ | #40 và #42 lần lượt gọi hai callback. |
| 1E10 | FjordStaking → ISablierV2Lockup | Cần sửa | Đủ | Giữ | #41 gọi đủ ba hàm. #44 bổ sung chiều trả NFT khi rút hết. |
| 1E11 | FjordStaking → ISablierV2LockupRecipient | Đủ | Đủ | Giữ | #25 chỉ ra giao diện, #54 định nghĩa onStreamCanceled với override. |
| 2N1 | AuctionFactory | Đủ | Đủ | Giữ | #9 xác định quyền, #11 gắn modifier lên createAuction. |
| 2N2 | FjordAuction | Đủ | Đủ | Giữ | #3 nhận bid, #5 kết thúc, #6 phân phối. #1 mô tả dữ liệu phiên. |
| 2N3 | FjordPoints | Đủ | Đủ | Giữ | #3 gọi transferFrom, #5 có lệnh burn, #12 cho biết kiểu token. Đây là mô tả các thao tác có sử dụng. |
| 2N4 | FjordStaking | Đủ | Đủ | Giữ | #25 khai báo, #40 quản lý deposit, #41 xử lý stream, #50 nạp thưởng. #48 bổ sung cách tính theo epoch. |
| 2N5 | FjordToken | Đủ | Đủ | Giữ | #55 kế thừa ERC20, #56 mint cho msg.sender trong constructor. |
| 2N6 | IERC20 | Đủ | Đủ | Giữ | #11 gọi chuyển từ factory. #5 và #6 gọi chuyển từ phiên. IERC20 là kiểu giao diện của token. |
| 2N7 | IFjordPoints | Đủ | Đủ | Giữ | #57 có đúng hai chữ ký. |
| 2N8 | ISablierV2Lockup | Đủ | Đủ | Giữ | #41 đọc trạng thái, #41 và #44 thao tác với NFT. #25 bổ sung kiểu biến sablier. |
| 2E1 | AuctionFactory → FjordAuction | Đủ | Đủ | Giữ | #11 gọi new với đối số constructor. |
| 2E2 | AuctionFactory → FjordPoints | Đủ | Đủ | Giữ | #8 lưu địa chỉ, #11 truyền khi khởi tạo phiên. |
| 2E3 | AuctionFactory → IERC20 | Đủ | Đủ | Giữ | #11 ghi rõ nguồn msg.sender và đích auctionAddress. |
| 2E4 | FjordAuction → FjordPoints | Đủ | Đủ | Sửa | #5 có nhánh trả về trước khi đốt. Câu mới đã nêu đúng điều kiện. |
| 2E5 | FjordAuction → FjordPoints | Đủ | Đủ | Giữ | #3 chuyển từ người gọi tới hợp đồng bằng transferFrom. |
| 2E6 | FjordAuction → FjordPoints | Đủ | Đủ | Giữ | #4 chuyển lại điểm cho msg.sender khi unbid hợp lệ. |
| 2E7 | FjordAuction → IERC20 | Đủ | Đủ | Sửa | #5 kiểm tra thời gian, trạng thái và nhánh không có bid. |
| 2E8 | FjordAuction → IERC20 | Đủ | Đủ | Sửa | #6 xác nhận ended, số bid và cách tính claimable. |
| 2E9 | FjordPoints → FjordStaking | Đủ | Đủ | Giữ | #15 kiểm tra bên gọi, #21 và #22 đều có onlyStaking. |
| 2E10 | FjordStaking → FjordPoints | Đủ | Đủ | Giữ | #40 và #42 chứng minh hai lời gọi qua biến points. Đích cụ thể phụ thuộc cấu hình. |
| 2E11 | FjordStaking → FjordToken | Đủ | Đủ | Giữ | #42 trả stake, #46 trả thưởng sớm và #47 hoàn tất nhận thưởng. #56 đối chiếu ký hiệu token dự kiến. |
| 2E12 | FjordStaking → FjordToken | Đủ | Đủ | Giữ | #40 gọi safeTransferFrom từ người stake vào hợp đồng trên biến fjordToken. |
| 2E13 | FjordStaking → FjordToken | Đủ | Đủ | Giữ | #50 gọi safeTransferFrom để nhận thưởng trên biến fjordToken. |
| 2E14 | FjordStaking → IFjordPoints | Đủ | Đủ | Giữ | #25 khai báo, #26 ép kiểu và gán, #57 là interface tương ứng. |
| 2E15 | FjordStaking → ISablierV2Lockup | Đủ | Đủ | Giữ | #41 đọc và nhận NFT. #44 có thao tác chuyển ra khi rút hết. |
| 2E16 | IFjordPoints → FjordPoints | Đủ | Đủ | Giữ | #12 khai báo kế thừa giao diện trong #57. Câu đã chỉ rõ bên hiện thực. |
| 2E17 | ISablierV2Lockup → FjordStaking | Cần sửa | Đủ | Giữ | #31 và #54 xác nhận giới hạn bên được phép gọi. Không suy diễn hành vi gửi của dịch vụ ngoài. |
| 3N1 | AuctionFactory | Đủ | Đủ | Giữ | #7 và #8 xác định owner, #9 và #11 giới hạn quyền tạo phiên. |
| 3N2 | FjordAuction | Đủ | Đủ | Giữ | #2 lưu hai token, #3 nhận điểm và #6 chuyển token đấu giá. |
| 3N3 | FjordPoints | Thiếu | Đủ | Giữ | #12 định nghĩa tuần, #16 tính theo stake, #21 tăng stake và #23 tính kỳ. |
| 3N4 | FjordStaking | Đủ | Đủ | Giữ | #25 khai báo, #40 nhận stake, #41 nhận stream, #48 phân bổ phần thưởng. #46 minh họa chi trả. |
| 3N5 | FjordToken | Đủ | Đủ | Giữ | #55 và #56 xác nhận chuẩn, tên, số lượng mint và người nhận. |
| 3N6 | IFjordPoints | Đủ | Đủ | Giữ | #57 khai báo, #12 kế thừa, #21 và #22 hiện thực hai phương thức. |
| 3N7 | ISablierRecipient | Đủ | Đủ | Giữ | #25 khai báo kế thừa. #52 và #54 là các hook override, trong đó #52 để trống. |
| 3N8 | OwnerAccount | Đủ | Cần sửa | Giữ | #13, #18, #26, #36 cho thấy hai owner được gán và thay đổi riêng. Câu gộp dễ gây hiểu nhầm. |
| 3N9 | RewardAdmin | Đủ | Đủ | Giữ | #28 kiểm tra rewardAdmin và #50 dùng onlyRewardAdmin. |
| 3N10 | SablierLockup | Đủ | Đủ | Giữ | #41 và #44 xác nhận cách Fjord sử dụng API Sablier từ phía gọi. |
| 3N11 | User | Đủ | Đủ | Giữ | #3 đặt giá, #40 stake, #42 rút, #46 có đường nhận thưởng sớm. |
| 3E1 | AuctionFactory → FjordAuction | Đủ | Đủ | Giữ | #11 triển khai bằng new với salt. |
| 3E2 | AuctionFactory → FjordPoints | Đủ | Đủ | Giữ | #8 lưu địa chỉ và #11 truyền vào phiên. |
| 3E3 | FjordAuction → FjordPoints | Đủ | Đủ | Sửa | #3 nhận khi đặt giá, #5 chỉ đốt khi còn bid. |
| 3E4 | FjordPoints → FjordStaking | Thiếu | Đủ | Giữ | #15 xác nhận địa chỉ, #19 đặt địa chỉ và #21 áp dụng onlyStaking. |
| 3E5 | FjordPoints → IFjordPoints | Đủ | Đủ | Giữ | #12 liệt kê giao diện #57. |
| 3E6 | FjordStaking → FjordToken | Đủ | Đủ | Giữ | #25, #26 xác nhận kiểu và cấu hình. #56 ở cột bổ sung xác nhận ký hiệu dự kiến. |
| 3E7 | FjordStaking → IFjordPoints | Đủ | Đủ | Giữ | #43 nối đường gọi tới #44. #40, #42, #45 chứng minh ba thao tác còn lại. |
| 3E8 | FjordStaking → ISablierRecipient | Đủ | Đủ | Giữ | #25 và #52–54 cho thấy khai báo lẫn hiện thực callback. |
| 3E9 | FjordStaking → SablierLockup | Đủ | Đủ | Giữ | #41 có cả isStream, getAsset và transferFrom. #44 bổ sung chiều trả. |
| 3E10 | OwnerAccount → AuctionFactory | Đủ | Đủ | Giữ | #10 và #11 đều có onlyOwner. Hiểu nguồn là vai trò owner riêng của factory. |
| 3E11 | OwnerAccount → FjordPoints | Đủ | Đủ | Giữ | #19 và #20 là hai setter có onlyOwner tại FjordPoints. |
| 3E12 | OwnerAccount → FjordStaking | Đủ | Đủ | Giữ | #27 định nghĩa quyền, #37 đặt admin, #38 và #39 thêm hoặc xóa người gửi. |
| 3E13 | RewardAdmin → FjordStaking | Đủ | Đủ | Giữ | #28 xác định quyền của #50. |
| 3E14 | RewardAdmin → FjordToken | Cần sửa | Cần sửa | Sửa | #28 và #50 phân biệt người cấp tài sản với bên gọi. #25 chỉ ra SafeTransferLib. Cụm của FjordToken chưa chuẩn. |
| 3E15 | SablierLockup → FjordStaking | Đủ | Đủ | Sửa | #31 và #54 giới hạn phát biểu ở phía nhận. |
| 3E16 | SablierLockup → ISablierRecipient | Đủ | Đủ | Sửa | #31, #52–54 xác nhận ba hook và điều kiện caller phía nhận. |
| 3E17 | User → FjordAuction | Đủ | Đủ | Giữ | #3 và #4 là hai hàm external phục vụ đặt và rút bid. |
| 3E18 | User → FjordPoints | Đủ | Đủ | Giữ | #24 mint cho người gọi khi có điểm chờ. |
| 3E19 | User → FjordStaking | Đủ | Đủ | Giữ | #40, #42 và #46 là các hàm external tương ứng. |
| 4N1 | AuctionFactory | Đủ | Đủ | Giữ | #8 đặt owner, #9 kiểm tra và #11 tạo phiên rồi chuyển token. |
| 4N2 | FjordAuction | Đủ | Đủ | Sửa | #3 nhận điểm, #5 đốt số dư khi thời gian cho phép và còn bid. |
| 4N3 | FjordPoints | Đủ | Đủ | Giữ | #12 định nghĩa chu kỳ, #23 phân phối, #15 và #21 xác nhận callback từ staking. |
| 4N4 | FjordStaking | Đủ | Đủ | Giữ | #25 khai báo points, #40 và #42 gọi hai callback. |
| 4N5 | FjordToken | Đủ | Đủ | Giữ | #56 xác nhận ký hiệu, số lượng và địa chỉ nhận. |
| 4N6 | IFjordPoints | Đủ | Đủ | Giữ | #57 khai báo, #40 và #42 xác nhận bên sử dụng. |
| 4N7 | ISablierV2Lockup | Đủ | Đủ | Giữ | #41 và #44 chứng minh cách sử dụng từ phía Fjord. #25 đối chiếu tên giao diện. |
| 4N8 | ISablierV2LockupRecipient | Đủ | Đủ | Sửa | #25, #31, #52–54 cho thấy phía nhận và giới hạn quan sát. |
| 4E1 | AuctionFactory → FjordAuction | Đủ | Đủ | Giữ | #11 có new và salt. |
| 4E2 | AuctionFactory → FjordPoints | Đủ | Đủ | Giữ | #8 gán địa chỉ rồi #11 truyền vào constructor. |
| 4E3 | FjordAuction → FjordPoints | Đủ | Đủ | Sửa | #5 xác nhận thời điểm và điều kiện. |
| 4E4 | FjordAuction → FjordPoints | Đủ | Đủ | Giữ | #1 khai báo token điểm, #3 gọi transferFrom. |
| 4E5 | FjordAuction → FjordPoints | Đủ | Đủ | Giữ | #4 dùng transfer để hoàn điểm khi rút bid hợp lệ. |
| 4E6 | FjordPoints → FjordStaking | Đủ | Đủ | Giữ | #15 và #19 xác định địa chỉ staking, #21 và #22 áp dụng giới hạn trên hai callback. |
| 4E7 | FjordStaking → FjordPoints | Đủ | Đủ | Giữ | #25 khai báo biến, #26 gán qua constructor. |
| 4E8 | FjordStaking → FjordToken | Đủ | Đủ | Giữ | #40 nhận stake, #42 trả stake, #46 và #47 chuyển thưởng tương ứng hai cách claim. |
| 4E9 | FjordStaking → IFjordPoints | Đủ | Đủ | Giữ | #40 và #42 gọi hai hàm trong giao diện #57. |
| 4E10 | FjordStaking → ISablierV2Lockup | Đủ | Đủ | Giữ | #41 gọi isStream, getAsset và transferFrom. #44 bổ sung thao tác chuyển ra. |
| 4E11 | FjordStaking → ISablierV2LockupRecipient | Đủ | Đủ | Giữ | #25 khai báo giao diện, #52 và #54 xác nhận cả hai hàm override. |
| 4E12 | IFjordPoints → FjordPoints | Đủ | Đủ | Giữ | #12 liệt kê giao diện #57, phù hợp với thể bị động của quan hệ. |
| 4E13 | ISablierV2Lockup → ISablierV2LockupRecipient | Đủ | Đủ | Sửa | #31, #52–54 xác nhận cả ba hook áp dụng onlySablier. |

## Chạy lại

Cấu hình OpenCode Go trong môi trường của CLI. Từ gốc repo, dùng lệnh sau để xác minh bản đã lưu. Đổi thư mục đầu ra sang một đường dẫn mới chưa có checkpoint để chạy LLM lại từ đầu.

```bash
bun run --cwd packages/cli architecture:verify-v3 -- \
  --cards ../../docs/audit/samples/2024-08-fjord.cards.json \
  --input ../../docs/architecture/fjord-verified \
  --out ../../docs/architecture/fjord-v3 \
  --reviewer gpt-5.6-luna
```

Lệnh ghi architecture.md và config.json. Bảng chấm semantic-review.md được lập riêng sau khi chạy. Các nhóm đã hoàn thành nằm trong thư mục .partial tương ứng khi cần chạy tiếp. CLI xác nhận digest đầu vào, cấu hình và kết quả đã lưu. Đầu ra dành riêng cho đọc tài liệu.
