# Fjord · Vì sao Verification còn bỏ sót 16 nhận định?

**Ưu tiên kiểm tra lại cả những câu model đã duyệt.** Trong 61 câu được giữ nguyên, 13 câu chưa đạt theo [bảng chấm](semantic-review.md). Nếu chỉ kiểm tra lại 35 câu đã sửa, ngay cả khi sửa đúng cả ba câu còn lỗi trong nhóm đó, điểm tối đa cũng chỉ là 83/96 (86,46%).

Phân tích này dùng [kết quả dựng](architecture.json), [lịch sử 35 thay đổi](changes.md), [cấu hình](config.json) và [57 card](../../audit/samples/2024-08-fjord.cards.json). Các phương án sửa bên dưới chưa được áp dụng vào bản gốc. Không có lượt sinh Graph mới trong phép phân tích này.

## 1. Dấu vết của bước kiểm tra

| Kết quả kiểm tra | Số mục | Đủ sau đối chiếu | Chưa đạt |
|---|---:|---:|---:|
| Giữ nguyên | 61 | 48 | 13 |
| Thay nguồn hoặc mô tả | 35 | 32 | 3 |
| Tổng | 96 | 80 | 16 |

Trong 40 mục chưa đạt ở bản nháp, 25 mục được sửa thành Đủ, 13 mục được cho qua, 2 mục có sửa nhưng vẫn chưa đạt. Một trong 56 mục ban đầu đạt bị sửa thành chưa đạt. Như vậy 15 lỗi cũ và 1 lỗi mới tạo thành 16 mục cuối. Tỷ lệ phát hiện mục cần sửa là 27/40 (67,50%). Tỷ lệ sửa thành công trên nhóm lỗi đã phát hiện là 25/27 (92,59%). Không dùng 32/35 làm tỷ lệ sửa thành công vì 7 mục vốn đã đạt vẫn được sửa và giữ mức Đủ.

| Góc nhìn | Tổng | Đã sửa | Bỏ qua mục chưa đạt | Sửa rồi vẫn chưa đạt, kể cả lỗi mới |
|---|---:|---:|---:|---:|
| SystemArchitecture | 20 | 6 | 3 | 0 |
| AuctionSubsystem | 25 | 12 | 1 | 0 |
| StakingSubsystem | 30 | 12 | 6 | 3 |
| PointsSubsystem | 21 | 5 | 3 | 0 |

Bốn lượt review đều kết thúc với `stop`, không thử lại. Vì [review.ts](../../../packages/cli/src/architecture/review.ts) bắt buộc đủ số thứ tự, từ chối `unsupported` và lưu mọi quyết định khác `ok` vào `changes`, có thể suy ra 13 mục giữ nguyên đã được duyệt. Không có bằng chứng phản hồi bị cắt trong lần chạy thành công. Không có nhật ký giải thích riêng từng quyết định, nên các nguyên nhân nhận thức của model chỉ là giả thuyết.

## 2. Đối chiếu đủ 16 mục

Mã khớp với [bảng 96 mục và liên kết tới code](semantic-review.md). Số sau dấu # là vị trí card, bắt đầu từ 1. Đây là cách sửa cho tài liệu kiến trúc. Không dùng các số card hoặc câu mẫu làm đáp án trong prompt.

| Mục | Verification | Vấn đề và hướng chỉnh | Nguồn nên đối chiếu |
|---|---|---|---|
| 1E4 | Cho qua | Tách việc nhận điểm khi bid và đốt số dư khi kết thúc **nếu tổng bid khác 0**. | #3, #5 |
| 2E4 | Cho qua | Chỉ mô tả đốt số dư ở nhánh còn bid. Có dẫn đúng hàm nhưng thiếu điều kiện. | #5 |
| 3E3 | Cho qua | Nhận điểm lúc đặt giá. Chỉ đốt khi kết thúc phiên có tổng bid khác 0. | #3, #5 |
| 4N2 | Cho qua | Node cũng phải giữ điều kiện như cạnh. Mô tả phiên dùng điểm để đặt giá và chỉ đốt điểm khi còn bid. | #2, #3, #5 |
| 4E3 | Cho qua | Thêm điều kiện cho hành động đốt. Không cần thêm card. | #5 |
| 1E5 | Cho qua | Phân biệt hoàn token cho owner khi không có bid với chuyển phần claim cho bidder ở lệnh nhận riêng. Đối chiếu hai câu đúng 2E7 và 2E8. | #5, #6 |
| 1E8 | Cho qua | Constructor nhận địa chỉ ERC20 làm tài sản stake. FJO là tên tài sản dự kiến, không xác nhận địa chỉ triển khai. | #25, #26, #40, #56 |
| 3E6 | Cho qua | Cùng vấn đề định danh với 1E8. Tách ý về cấu hình ERC20 và ý về ký hiệu của FjordToken. | #25, #26, #40, #56 |
| 3N6 | Cho qua | #57 chỉ khai báo hai phương thức. Cần khai báo kế thừa của FjordPoints để nói về bên hiện thực. | #12, #57 |
| 4N6 | Cho qua | #57 không cho biết ai dùng interface. Thêm hai lời gọi từ FjordStaking. | #40, #42, #57 |
| 3E8 | Cho qua | #25 xác nhận kế thừa, chưa chứng minh thân hook. Dẫn thêm hàm override, tương tự 1E11. | #25, #54 |
| 3E7 | Sửa chưa đủ | Bản sửa liệt kê bốn thao tác nhưng chỉ dẫn bốn card. #43 mới nối hàm công khai unstakeVested với hàm nội bộ #44. Giữ đủ năm dẫn chứng cho câu này. | #40, #42, #43, #44, #45 |
| 3N8 | Phát sinh sau sửa | Ghi rõ OwnerAccount là tên nhóm vai trò. FjordPoints và FjordStaking quản lý owner riêng, chưa xác định có trùng địa chỉ hay không. | #14, #18, #27, #36 |
| 3E14 | Cho qua | #50 cho thấy FjordStaking gọi safeTransferFrom. RewardAdmin là nguồn token. Nếu giữ hai đầu cạnh thì diễn đạt quan hệ nguồn tài sản, không gọi đó là cạnh gọi hàm. | #28, #50 |
| 3E15 | Cho qua | Chỉ xác nhận onStreamCanceled phía nhận giới hạn bên gọi theo địa chỉ sablier. Hành vi phát callback ở Sablier chưa xác minh. Xem 2E17. | #31, #54 |
| 3E16 | Sửa chưa đủ | Thêm #53 và #54 vẫn chỉ bổ sung phía nhận. Ghi rõ ba hook nhận từ địa chỉ được phép, hai thân hàm trống. Không kết luận thời điểm dịch vụ ngoài gọi. | #31, #52, #53, #54 |

Có năm mục về điều kiện đốt điểm ở bốn sơ đồ. Chúng chiếm 31,25% trong 16 mục, nhưng phản ánh cùng một quy tắc. Sáu mục về đấu giá có thể chỉnh bằng chính nguồn hiện có. Hai mục Sablier cần thu hẹp câu khẳng định và giữ ghi chú phần chưa biết. Thêm card phía nhận không thể chứng minh phía gửi.

## 3. Những giới hạn có thể kiểm chứng trong implementation

1. [Prompt và schema](../../../packages/cli/src/architecture/review.ts#L5-L29) đã nhắc điều kiện, vai trò, phạm vi mã và định danh. Tuy nhiên, phản hồi `ok` chỉ có số thứ tự và nhãn. Không có dẫn chứng theo từng ý để kiểm tra trước khi chấp nhận.
2. [Builder](../../../packages/cli/src/architecture/build.ts#L71-L92) kiểm tra từng view riêng. Model nhận toàn bộ code nhưng không thấy cách các view khác đã mô tả cùng quan hệ. 2E7 và 2E8 đã phân biệt hai người nhận, trong khi 1E5 vẫn gộp. 2E17 và 4E13 chỉ mô tả quyền gọi, trong khi 3E15 và 3E16 khẳng định hành vi bên ngoài.
3. Prompt hướng dẫn 1–4 card cho mỗi mục. Schema chỉ kiểm tra tối thiểu một card. Đây là sức ép từ prompt, không phải giới hạn cứng trong code. 3E7 là ví dụ cần năm card nếu giữ nguyên câu. Không đủ chứng cứ để kết luận giới hạn này chắc chắn gây ra lỗi.
4. [Hàm review](../../../packages/cli/src/architecture/review.ts#L35) kiểm tra mã mục, nguồn hợp lệ, định dạng và số cạnh. Không có lượt đánh giá ngữ nghĩa mới cho câu vừa sửa. Vì vậy 3N8 có thể phát sinh và 3E7, 3E16 có thể còn thiếu.
5. Model có thể sửa câu và nguồn nhưng không thể thay đầu mút. Khi một quan hệ chỉ đúng nếu đổi chủ thể, nên đưa về bước biên tập cấu trúc. Không âm thầm đổi câu thành một nội dung không liên quan. Cũng cần phân biệt thiếu mã bên ngoài với phản hồi JSON sai, vì thử lại không tạo ra chứng cứ chưa có.

## 4. Đề xuất thử nghiệm ưu tiên chất lượng tài liệu

### A. Kiểm tra từng mệnh đề, kể cả kết luận đồng ý

Dùng một lượt độc lập cho mỗi mục hoặc mỗi nhóm nhỏ cùng chủ đề. Bên kiểm tra nhận câu, hai đầu quan hệ và code của card, không nhận kết luận cũ. Trả về từng ý, số card, dòng hoặc đoạn mã ngắn có thể đối chiếu, điều kiện áp dụng và trạng thái đủ, thiếu, mâu thuẫn hoặc ngoài phạm vi. Không yêu cầu chuỗi suy luận. Mã kiểm tra xác nhận đoạn trích thực sự có trong card. Kiểm tra có trích dẫn chưa chứng minh ý nghĩa, nên vẫn cần lượt đọc đối chiếu.

Khi câu nói về tên hoặc địa chỉ, phân biệt vai trò dự kiến, kiểu khai báo và đối tượng triển khai. Khi nói về tương tác, phân biệt nơi gọi, nguồn tài sản, người nhận, điều kiện và phần chỉ quan sát được ở một phía. Bỏ trần bốn nguồn, thay bằng yêu cầu mỗi nguồn hỗ trợ một ý xác định.

### B. Đọc chéo các sơ đồ rồi duyệt lại bản sửa

Nhóm các câu cùng nói về một hành động, kể cả node và edge ở các view khác nhau. Đối chiếu lại với code thay vì bỏ phiếu theo câu lặp nhiều nhất. Giữ riêng chiều quan hệ và dạng chủ động hoặc bị động. Nếu hai câu bất đồng, chuyển sang một lượt kiểm tra riêng với các nguồn liên quan.

Một lượt cuối đọc lại cả câu mới lẫn câu ban đầu với code, không nhận nhãn của lượt trước. Chỉ nhận bản sửa nếu bằng chứng tốt hơn và không mất ý đúng. Với mục còn bất đồng, ghi rõ cần người đọc xác nhận. Đề xuất thử thêm một model độc lập nếu có sẵn. Không giảm mẫu số bằng cách xóa, gộp, hoặc tự động cho điểm Đủ đối với mục ngoài phạm vi.

### C. Đo hiệu quả theo từng bước

Giữ 96 mã gốc làm tập hồi quy. Lần lượt so sánh bản hiện tại, bản thêm kiểm tra từng ý, bản thêm đọc chéo và bản thêm duyệt lại. Giữ model, dữ liệu, nhiệt độ và ngân sách đầu ra cố định trong mỗi phép so sánh. Không đưa bảng chấm vào prompt. Đánh giá mù bởi người đọc khác nếu có thể. Ghi cả số lỗi sửa được, số lỗi mới, mức đầy đủ nội dung và số câu bị thu hẹp. Nếu tách một câu thành nhiều câu, chỉ tính đạt cho mã gốc khi tất cả ý cần giữ đều có căn cứ.

| Kịch bản trên 96 mục | Đủ | Tỷ lệ |
|---|---:|---:|
| Hiện tại | 80 | 83,33% |
| Chỉ sửa đúng 5 mục lặp về điều kiện đốt | 85 | 88,54% |
| Sửa đúng cả 6 mục về đấu giá | 86 | 89,58% |
| Thêm 1 mục, không làm hỏng mục đang đạt | 87 | 90,63% |
| Mục tiêu có dự phòng, tăng ròng 10 mục | 90 | 93,75% |

Các dòng sau hiện tại là kịch bản số học, chưa phải kết quả chạy. Mục tiêu có dự phòng có thể thử với sáu mục đấu giá, ba mục phân biệt khai báo và sử dụng (3N6, 4N6, 3E8), cùng đường gọi thiếu nguồn ở 3E7. Để tránh kết luận quá mức từ năm câu lặp, báo thêm kết quả theo nhóm ý nghĩa và kiểm tra trên tài liệu khác chưa dùng để chỉnh prompt.

**Lưu ý về thang chấm.** 1E8 và 3E6 bị yêu cầu chứng cứ cho tên FJO trong cấu hình, còn 2E11–2E13 chấp nhận FJO như tên vai trò khi mô tả chuyển token. Cần thống nhất ranh giới này trước lần chấm mới. Giữ nguyên điểm 80/96 cho lần phân tích hiện tại để không đổi mốc giữa chừng.
