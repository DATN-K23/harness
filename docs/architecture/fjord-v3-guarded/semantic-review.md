# Fjord · Đối chiếu V3 có kiểm tra câu xuất

Đối chiếu sau khi chạy với [57 card](../../audit/samples/2024-08-fjord.cards.json), [tài liệu](architecture.md) và [kết quả](architecture.json). Bảng xét cả nguồn trong cột bổ sung của tài liệu. `Chờ` vẫn nằm trong mẫu số và không tính đạt. Điểm yêu cầu câu đúng nghĩa và có nguồn cho các ý chính; tên biến chỉ chứng minh vai trò dự kiến, không chứng minh địa chỉ triển khai.

Đây là một lượt đọc mã của người thực hiện, chưa có người chấm độc lập. Mỗi dòng dưới đây xét riêng một mục, kể cả khi hai góc nhìn nói cùng hành động.

**84/96 đủ (87,50%)**, 8 chờ và 4 cần sửa. So với bảng V3 đã lưu (94/96), có 1 mục cải thiện (3N8) và 11 mục từ đạt sang không đạt: 1E8, 2N4, 2E13, 2E16, 3N10, 3E6, 3E10, 3E11, 3E12, 4N6, 4N7. Chênh lệch là −10,42 điểm phần trăm. Đây là đối chiếu với nhãn V3 đã lưu; cách xử lý mục chờ và danh tính triển khai có thể nghiêm hơn lần chấm trước.

| Mã | Kết quả | Đối chiếu mã |
|---|---|---|
| 1N1 | Đủ | #9 kiểm tra owner; #11 tạo phiên qua onlyOwner. |
| 1N2 | Đủ | #3 nhận điểm, #5 và #6 xử lý token đấu giá. |
| 1N3 | Đủ | #12 định nghĩa kỳ, #16 và #23 tính điểm, #24 mint khi nhận. |
| 1N4 | Đủ | #25 khai báo tài sản và stream, #40, #41, #46 thể hiện các thao tác. |
| 1N5 | Đủ | #55, #56 xác nhận ký hiệu và lượng mint. |
| 1N6 | Đủ | #2 ép kiểu IERC20; #5, #6 và #11 chuyển token. |
| 1N7 | Đủ | #57 khai báo, #21, #22 hiện thực, #40 và #42 gọi. |
| 1N8 | Đủ | #25 chỉ ra kiểu; #41 và #44 kiểm tra và chuyển NFT. |
| 1N9 | Đủ | #25 kế thừa giao diện, #52 và #54 override hook. |
| 1E1 | Đủ | #11 truyền địa chỉ và tham số; #2 nhận chúng. |
| 1E2 | Đủ | #11 dùng new với salt. |
| 1E3 | Đủ | #11 chuyển từ msg.sender đến auctionAddress. |
| 1E4 | Đủ | #3 nhận điểm; #5 chỉ đốt khi totalBids khác 0. |
| 1E5 | Đủ | #5 trả owner ở nhánh không bid; #6 trả bidder sau khi ended. |
| 1E6 | Đủ | #15 kiểm tra địa chỉ; #19 đặt địa chỉ; #21 và #22 dùng modifier. |
| 1E7 | Đủ | #12 kế thừa #57, #21 và #22 hiện thực. |
| 1E8 | Chờ | #26 nhận địa chỉ ERC20, #40 sử dụng; không xác nhận địa chỉ đó là FJO. |
| 1E9 | Đủ | #40 và #42 gọi hai callback. |
| 1E10 | Đủ | #41 gọi isStream, getAsset, transferFrom; #44 chuyển ra. |
| 1E11 | Đủ | #25 và #54 thể hiện hook được triển khai. |
| 2N1 | Đủ | #9 định nghĩa onlyOwner, #11 áp dụng khi tạo. |
| 2N2 | Đủ | #3, #5 và #6 thể hiện vòng đời phiên. |
| 2N3 | Đủ | #1, #3 và #5 xác nhận kiểu, nhận và đốt điểm. |
| 2N4 | Chờ | #25, #40, #41, #50 cho thấy staking và stream; cần phân biệt tài sản cấu hình với FJO. |
| 2N5 | Đủ | #55 và #56 xác nhận ERC20, ký hiệu và người nhận mint. |
| 2N6 | Đủ | #5, #6, #11 gọi transfer hoặc transferFrom. |
| 2N7 | Đủ | #57 khai báo, #21 và #22 hiện thực, #40 và #42 gọi; không suy diễn bên gửi khác. |
| 2N8 | Đủ | #41 và #44 đọc stream và chuyển NFT; #25 xác nhận kiểu. |
| 2E1 | Đủ | #11 tạo FjordAuction với các tham số. |
| 2E2 | Đủ | #8 lưu địa chỉ; #11 truyền vào constructor, không gọi trực tiếp điểm. |
| 2E3 | Đủ | #11 chuyển từ người gọi đến hợp đồng mới. |
| 2E4 | Đủ | #5 trả về nếu không có bid, sau đó mới burn. |
| 2E5 | Đủ | #3 gọi transferFrom từ bidder. |
| 2E6 | Đủ | #4 chuyển lại điểm khi unbid hợp lệ. |
| 2E7 | Đủ | #5 cho phép tại thời điểm kết thúc hoặc sau đó; nhánh totalBids bằng 0 trả owner. |
| 2E8 | Đủ | #6 kiểm tra ended và số bid trước khi chuyển claimable. |
| 2E9 | Đủ | #15 định nghĩa onlyStaking, #21 và #22 áp dụng. |
| 2E10 | Đủ | #40–#45 thể hiện hai callback và đường gọi qua hàm nội bộ. |
| 2E11 | Đủ | #25, #26, #42, #45–#47 và #56 bổ sung cho vai trò token dự kiến và các đường trả. |
| 2E12 | Đủ | #40 thể hiện thứ tự; #25, #26 và #56 bổ sung kiểu và ký hiệu dự kiến. |
| 2E13 | Chờ | #50 chuyển từ msg.sender; cần #28 để xác nhận vai trò và không khẳng định địa chỉ token cụ thể. |
| 2E14 | Đủ | #25 khai báo IFjordPoints, #26 gán, #57 định nghĩa giao diện. |
| 2E15 | Đủ | #41 đọc và nhận NFT, #44 trả NFT khi rút hết. |
| 2E16 | Chờ | Câu đề xuất chứa số L tạm. Bộ kiểm tra giữ câu gốc chờ duyệt; #12, #21, #22 và #57 đủ cho ý hiện thực. |
| 2E17 | Đủ | #31 kiểm tra người gọi; #54 áp dụng cho hook. |
| 3N1 | Đủ | #9, #11 giới hạn tạo phiên; #8 đặt owner. |
| 3N2 | Đủ | #3 nhận điểm và #6 phân phối token. |
| 3N3 | Đủ | #12, #16, #21, #23, #24 xác nhận kỳ, tích lũy và mint. |
| 3N4 | Đủ | #25, #26, #40, #41, #48, #50 và #56 hỗ trợ vai trò dự kiến của token và phần thưởng. |
| 3N5 | Đủ | #55, #56 xác nhận FJO và 100 triệu khi khởi tạo. |
| 3N6 | Đủ | #12, #21, #22, #40, #42 và #57 xác nhận giao diện và bên gọi. |
| 3N7 | Đủ | #25 và #52–#54 thể hiện kế thừa và override. |
| 3N8 | Đủ | #13, #18, #26, #27, #36 cho thấy hai trường owner được gán riêng; có thể trùng địa chỉ nhưng không bắt buộc. |
| 3N9 | Đủ | #26 gán rewardAdmin, #28 và #50 giới hạn addReward. |
| 3N10 | Cần sửa | #25, #26, #41, #44 cho thấy cách dùng giao diện tại địa chỉ cấu hình, chưa xác nhận dịch vụ triển khai. |
| 3N11 | Đủ | #3, #40, #42, #46 và #47 thể hiện các thao tác người dùng. |
| 3E1 | Đủ | #11 dùng new và salt. |
| 3E2 | Đủ | #8 lưu địa chỉ, #11 truyền khi tạo phiên. |
| 3E3 | Đủ | #3 nhận qua transferFrom; #5 chỉ burn khi totalBids khác 0. |
| 3E4 | Đủ | #15 so sánh msg.sender với staking, #21 áp dụng. |
| 3E5 | Đủ | #12 và #57 xác nhận kế thừa. |
| 3E6 | Chờ | #26 nhận địa chỉ cấu hình, #40 dùng; không xác nhận token triển khai là FJO. |
| 3E7 | Đủ | #40–#45 thể hiện callback trực tiếp và qua _unstakeVested. |
| 3E8 | Đủ | #25, #52–#54 thể hiện triển khai hook. |
| 3E9 | Đủ | #41 và #44 thể hiện các lời gọi. |
| 3E10 | Chờ | #10 và #11 cho thấy setOwner và createAuction; giữ nguyên chờ theo kết quả tự động. |
| 3E11 | Chờ | #19 và #20 cho thấy hai hàm cấu hình; kết quả tự động chưa duyệt. |
| 3E12 | Chờ | #27, #37–#39 cho thấy các thao tác owner; kết quả tự động chưa duyệt. |
| 3E13 | Đủ | #28 kiểm tra rewardAdmin, #50 áp dụng modifier. |
| 3E14 | Cần sửa | #50 chuyển từ msg.sender, #28 giới hạn caller, #25 dùng SafeTransferLib cho ERC20 và #26 nhận địa chỉ cấu hình. Không chứng minh địa chỉ là FjordToken hay FJO. |
| 3E15 | Đủ | #31, #54 xác nhận phía nhận; không có mã phía gửi. |
| 3E16 | Đủ | #31, #52–#54 xác nhận ba hook và giới hạn người gọi. |
| 3E17 | Đủ | #3 và #4 khai báo bid và unbid. |
| 3E18 | Đủ | #24 mint điểm khi có điểm chờ. |
| 3E19 | Đủ | #40, #42, #46 khai báo các thao tác. |
| 4N1 | Đủ | #8 đặt owner, #9 và #11 giới hạn và chuyển token. |
| 4N2 | Đủ | #3 nhận điểm, #5 chỉ đốt ở nhánh có bid. |
| 4N3 | Đủ | #12, #15–#17, #20–#24 xác nhận kỳ, điều kiện và modifier. |
| 4N4 | Đủ | #40–#45 thể hiện các callback và đường gọi. |
| 4N5 | Đủ | #56 mint 100 triệu FJO cho msg.sender. |
| 4N6 | Cần sửa | Nguồn xuất chỉ có #57 khai báo callback; cần #40 và #42 để chứng minh phía staking sử dụng. |
| 4N7 | Cần sửa | #41 và #44 chỉ cho thấy gọi qua biến sablier; #25 và #26 xác nhận kiểu và địa chỉ cấu hình, chưa xác nhận triển khai bên ngoài. |
| 4N8 | Đủ | #25, #31, #52, #54 chỉ chứng minh phía nhận; câu đã nêu giới hạn này. |
| 4E1 | Đủ | #11 tạo hợp đồng với salt. |
| 4E2 | Đủ | #8 và #11 lưu và truyền địa chỉ. |
| 4E3 | Đủ | #5 kiểm tra thời điểm, trạng thái ended và totalBids. |
| 4E4 | Đủ | #1 và #3 xác nhận kiểu và chuyển điểm từ bidder. |
| 4E5 | Đủ | #4 trả điểm cho người unbid hợp lệ. |
| 4E6 | Đủ | #15, #19, #21 và #22 xác nhận giới hạn người gọi. |
| 4E7 | Đủ | #25, #26 khai báo và gán points. |
| 4E8 | Đủ | #25, #26, #40, #42, #45–#47 và #56 bổ sung vai trò token và các đường chuyển. |
| 4E9 | Đủ | #40–#45 và #54 thể hiện các đường gọi, kể cả qua hàm nội bộ. |
| 4E10 | Đủ | #41 đọc stream, #44 chuyển NFT ra. |
| 4E11 | Đủ | #53 trong cột nguồn bổ sung xác nhận hook onStreamRenounced; #25, #52, #54 xác nhận phần còn lại. |
| 4E12 | Đủ | #12 và #57 xác nhận kế thừa giao diện. |
| 4E13 | Đủ | #31 kiểm tra người gọi, #52–#54 áp dụng modifier. |

## Sửa thủ công cần xem xét

- 3N8 đã phân biệt hai vai trò owner. Địa chỉ có thể bằng nhau nhưng mỗi hợp đồng lưu và đổi riêng.
- 3E14 vẫn cần sửa: “RewardAdmin gọi addReward. FjordStaking dùng SafeTransferLib để chuyển tài sản từ người gọi vào hợp đồng qua địa chỉ token đã cấu hình.” #25, #26, #28, #50. Đây là đề xuất của người đọc, chưa được áp dụng vào đầu ra tự động.
- 2E16 cần bỏ số L tạm; 4N7 nên nói rõ lời gọi qua giao diện được cấu hình.
