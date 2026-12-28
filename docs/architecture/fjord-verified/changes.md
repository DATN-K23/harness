# Đối chiếu bản nháp và bản sau kiểm tra

Cùng 96 mục, bản nháp đạt 56/96 (58,33%), bản cuối đạt 80/96 (83,33%). Trong 35 mục được chỉnh, 25 mục chuyển sang Đủ, 1 mục mất mức Đủ và 9 mục không thay đổi trạng thái đạt hay chưa đạt. 61 mục giữ nguyên.

Khôi phục từ từng mục before trong reviews của [architecture.json](architecture.json). Đối chiếu mã dòng với [bảng chấm cuối](semantic-review.md). Mục giữ nguyên dùng cùng điểm. Tính theo nhận định, không theo số card được thêm. Đây là đánh giá hồi cứu của cùng trợ lý AI, không phải chấm mù.

| Mục | Mô tả trước | Card trước → sau | Điểm trước → sau | Nhận xét bản nháp |
|---|---|---|---|---|
| 1N2 | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | 1, 3, 5 → 1, 3, 5, 6 | Thiếu → Đủ | Thiếu #6 cho phân phối. |
| 1N3 | Token điểm thưởng, phân phối theo epoch cho người stake | 12, 15, 23 → 12, 16, 23, 24 | Thiếu → Đủ | Thiếu cách cộng điểm trên từng người ở #16. |
| 1N4 | Quản lý stake FJO, phần thưởng và stream Sablier | 25, 40, 42 → 40, 41, 46, 54 | Thiếu → Đủ | Thiếu thân hàm xử lý stream và thưởng. |
| 1N6 | Giao diện token ERC20 được gọi để chuyển token đấu giá | 5, 11 → 5, 6, 11 | Đủ → Đủ | #11 đã có lời gọi IERC20. |
| 1E1 | truyền địa chỉ FjordPoints và thông số đấu giá | 8, 11 → 2, 11 | Đủ → Đủ | #11 truyền các tham số, #8 lưu địa chỉ. |
| 1E6 | onlyStaking cho phép địa chỉ staking gọi | 15, 19 → 15, 19, 21, 22 | Thiếu → Đủ | Thiếu callback thực sự dùng onlyStaking. |
| 2N1 | Factory tạo hợp đồng đấu giá mới, giới hạn bởi onlyOwner | 7, 8 → 9, 11 | Thiếu → Đủ | Chưa dẫn createAuction. |
| 2N2 | Hợp đồng đấu giá nhận bid, kết thúc và phân phối token | 1, 2 → 1, 3, 5, 6 | Thiếu → Đủ | Mới có header và constructor. |
| 2N3 | Token FjordPoints được đấu giá nhận qua transferFrom và burn | 12 → 3, 5, 12 | Thiếu → Đủ | Chưa có lời gọi nhận và đốt. |
| 2N4 | Hợp đồng staking FJO, quản lý deposit, phần thưởng và stream vesting | 25, 26 → 25, 40, 41, 50 | Thiếu → Đủ | Chưa dẫn hàm stake, stream và thưởng. |
| 2N5 | Token FJO ERC20 với nguồn cung ban đầu gán cho người triển khai | 56 → 55, 56 | Đủ → Đủ | Constructor cho thấy ERC20, ký hiệu và _mint. |
| 2N6 | Token đấu giá được factory và hợp đồng đấu giá gọi chuyển | 5 → 5, 6, 11 | Thiếu → Đủ | Thiếu thao tác chuyển của factory. |
| 2N8 | Hợp đồng Sablier dùng để đọc stream và chuyển NFT vesting | 41, 44 → 41, 44 | Đủ → Đủ | Hai card đủ mô tả cách sử dụng. |
| 2E3 | transferFrom token đấu giá từ người gọi vào | 11 → 11 | Cần sửa → Đủ | Câu bị cụt, không nêu đích nhận. |
| 2E9 | onlyStaking giới hạn onStaked và onUnstaked | 15, 21 → 15, 21, 22 | Thiếu → Đủ | Thiếu onUnstaked. |
| 2E11 | chuyển FJO trả về khi unstake và claim | 42, 46 → 42, 46, 47 | Đủ → Đủ | #42 và #46 cho thấy hai loại chi trả. #47 bổ sung đường nhận muộn. |
| 2E14 | khai báo points theo giao diện IFjordPoints | 26, 57 → 25, 26, 57 | Đủ → Đủ | #26 ép kiểu và gán points, #57 khai báo interface. |
| 2E17 | gọi hook onStreamCanceled qua onlySablier | 31, 54 → 31, 54 | Chưa rõ → Đủ | Chưa có mã phía gửi callback. |
| 3N1 | Hợp đồng tạo đấu giá mới, chỉ chủ sở hữu được gọi | 7, 8, 11 → 7, 8, 9, 11 | Đủ → Đủ | #11 có onlyOwner, #9 bổ sung định nghĩa. |
| 3N2 | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | 1, 2, 3 → 2, 3, 6 | Thiếu → Đủ | Thiếu #6 cho phân phối. |
| 3N3 | Token điểm thưởng, cộng dồn điểm theo tuần cho người stake | 12, 13, 21, 23 → 12, 16, 21, 23 | Thiếu → Đủ | Thiếu phép cộng dồn điểm từng người ở #16. |
| 3N4 | Hợp đồng stake FJO, phân thưởng và nhận stream Sablier | 25, 26, 40 → 25, 40, 41, 48 | Thiếu → Đủ | Thiếu thân hàm nhận stream và phân bổ. |
| 3N5 | Token FJO, phát hành toàn bộ nguồn cung khi khởi tạo | 55, 56 → 55, 56 | Chưa rõ → Đủ | Không đủ dữ liệu để khẳng định toàn bộ nguồn cung cuối cùng. |
| 3N7 | Giao diện hook nhận stream Sablier mà FjordStaking hiện thực | 25, 54 → 25, 52, 54 | Cần sửa → Đủ | Hook nhận thông báo, không nhận chính stream. |
| 3N8 | Địa chỉ owner, gọi các hàm cấu hình của hợp đồng | 13, 18, 36 → 18, 19, 36, 37 | Đủ → Cần sửa | Mô tả vai trò owner chung chung, #18 và #36 đều cho thấy setter. Bản sửa dễ gây hiểu là cùng một tài khoản. |
| 3N11 | Người dùng stake, unstake, nhận thưởng và đặt giá | 24, 40 → 3, 40, 42, 46 | Thiếu → Đủ | Chưa dẫn đặt giá, rút stake và nhận phần thưởng. |
| 3E4 | chỉ địa chỉ staking được gọi onStaked | 15, 19 → 15, 19, 21 | Thiếu → Đủ | Thiếu #21. |
| 3E7 | gọi onStaked và onUnstaked sau mỗi giao dịch | 21, 22 → 40, 42, 44, 45 | Cần sửa → Thiếu | Phát biểu sau mỗi giao dịch quá rộng. Chưa có lời gọi từ bên staking. |
| 3E12 | đặt rewardAdmin và quản lý người gửi Sablier | 36, 37, 38 → 27, 37, 38, 39 | Thiếu → Đủ | Thiếu chiều xóa của thao tác quản lý người gửi. |
| 3E16 | gọi các hook onStream của FjordStaking | 31, 52 → 31, 52, 53, 54 | Chưa rõ → Chưa rõ | Chưa có mã bên gửi. |
| 4N3 | Token diem thuong cap nhat theo ky va nhan goi tu staking | 12, 13, 23 → 12, 15, 21, 23 | Thiếu → Đủ | Chưa dẫn đường vào từ staking. |
| 4E6 | chi cho phep staking goi qua onlyStaking | 15, 19 → 15, 19, 21, 22 | Thiếu → Đủ | Thiếu callback gắn modifier. |
| 4E8 | chuyển FJO khi stake unstake và nhận thưởng | 40, 42, 50 → 40, 42, 46, 47 | Thiếu → Đủ | Nạp thưởng chưa chứng minh nhận thưởng. |
| 4E11 | triển khai hook onStreamCanceled và onStreamWithdrawn | 25, 54 → 25, 52, 54 | Thiếu → Đủ | Thiếu #52. |
| 4E13 | gọi hook qua điều kiện onlySablier | 31, 54 → 31, 52, 54 | Chưa rõ → Đủ | Chỉ thấy phía nhận, không xác nhận hành động gọi phía ngoài. |
