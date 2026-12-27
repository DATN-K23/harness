# Fjord · Vì sao Verification V2 còn 8 mục chưa đạt?

**Ưu tiên giữ nguyên câu đã đủ căn cứ và kiểm tra đúng câu sẽ xuất.** V2 sửa được 14/16 mục cũ nhưng làm giảm điểm 6/80 mục vốn đạt. Chỉ cần tránh 4 trong 6 lỗi mới, đồng thời giữ 14 mục đã sửa và không tạo lỗi khác, điểm sẽ đạt 92/96 (95,83%).

[Bảng chấm V1](../fjord-verified/semantic-review.md) · [Bảng chấm V2 và liên kết từng card](semantic-review.md) · [Dữ liệu từng bước](architecture.json) · [57 card Fjord](../../audit/samples/2024-08-fjord.cards.json)

## 1. Dấu vết trên toàn bộ 96 mục

| Trạng thái V1 | Chọn sửa | Chọn gốc | Để ngỏ | Đủ ở V2 | Chưa đạt ở V2 |
|---|---:|---:|---:|---:|---:|
| Đủ | 74 | 5 | 1 | 74 | 6 |
| Chưa đạt | 15 | 1 | 0 | 14 | 2 |
| Tổng | 89 | 6 | 1 | 88 | 8 |

- Cả tám mục chưa đạt đều qua quyết định chọn sửa. Tỷ lệ chọn sửa ở nhóm vốn đúng là 74/80 (92,50%), gần bằng 15/16 (93,75%) ở nhóm chưa đạt. Quyết định này phân biệt hai nhóm rất ít trên Fjord. Không thể coi nó là kết quả phát hiện lỗi.
- So sánh nguyên văn theo ID, lượt cuối thay 86/89 câu được chọn sửa, cả 6 câu được chọn giữ và 1 câu để ngỏ. Chỉ 1N2, 2E3 và 2E9 giữ nguyên bản nháp. Không câu xuất nào trùng nguyên văn V1. Thay chữ không đồng nghĩa thay nghĩa.
- Sau khi tính cả nguồn bổ sung, 20/96 mục mất ít nhất một card V1, 39/96 mất ít nhất một card từ lượt duyệt. Hợp hai tập là 50 mục, trong đó 43 vẫn đạt. Dùng danh sách nguồn bị bỏ để yêu cầu giải trình theo từng ý. Nếu tự động bác cả 50 câu sẽ bác nhầm nhiều câu đúng.

Cách đếm trong architecture.json là nối audit, publication và supplemental bằng id. Bản nháp lấy proposal.text khi pick là edit, còn lại lấy before.text. Nguồn cuối là hợp các card trong publication.parts.refs và supplemental.refs. So sánh riêng với before.sources và audit.parts.anchors. Nhãn V1 và V2 chỉ dùng sau khi chạy. Các con số mô tả một lần chạy, không giải thích được suy nghĩ bên trong model.

## 2. Sáu lỗi mới

### 1N2 · Điều kiện của hành động đốt bị bỏ từ bản đề xuất

V1 chỉ nói nhận điểm và phân phối token. Bản đề xuất thêm đốt điểm trong auctionEnd mà không gắn điều kiện. Cả lượt duyệt và mệnh đề cuối đều ghi đúng điều kiện có bid. Câu xuất giữ nguyên đề xuất, chỉ gắn điều kiện không có bid với việc chuyển token cho owner. Ở #5, nhánh totalBids bằng 0 trả về trước burn. Đây là lỗi đã có trước khi xuất và được cả hai lượt cho qua.

**Sửa tối thiểu** giữ mô tả V1. Nếu cần chi tiết, viết “Khi totalBids bằng 0, auctionEnd chuyển token đấu giá cho owner rồi kết thúc. Khi totalBids khác 0, hàm đốt số dư FjordPoints của hợp đồng.” Dẫn #3, #5, #6 cho mô tả tổng thể.

### 1N3 · Câu cuối đảo vai trò tên và ký hiệu

V1 mô tả điểm thưởng theo kỳ. Đề xuất thêm “ERC20 BJB”. Lượt duyệt phân biệt đúng hai trường. Chính lượt xuất viết “có tên BJB” dù mệnh đề đi kèm trích đúng ERC20("BjordBoint", "BJB") ở #13. Trích dẫn đúng nhưng mâu thuẫn với câu đọc được.

**Sửa tối thiểu** bỏ định danh phụ hoặc ghi “FjordPoints là token ERC20 có tên BjordBoint, ký hiệu BJB.” Giữ #12, #16, #23, #24 cho cơ chế điểm và thêm #13 nếu nêu tên.

### 1E10 · Hai hàm bị gộp chung danh sách thao tác

V1 liệt kê các lời gọi của cả quan hệ. Đề xuất gắn chung danh sách với hai ngữ cảnh. Lượt duyệt và mệnh đề cuối tách đúng các hàm, nhưng câu xuất lại gộp. Cách viết khiến người đọc hiểu cả hai đường đều gọi đủ ba phương thức.

**Câu đề xuất** “Khi nhận NFT, stakeVested gọi isStream, getAsset và transferFrom. Khi rút hết, _unstakeVested gọi transferFrom để trả NFT cho chủ stream.” #41 xác nhận chiều vào, #44 xác nhận chiều ra và điều kiện isFullUnstaked.

### 2E17 · Mở rộng ra ngoài phạm vi rồi nhầm đơn vị

V1 chỉ mô tả bên được phép gọi hook, đúng theo #31 và #54. Đề xuất mở rộng sang tính lượng rút với cụm “số tiền của NFT”. Lượt cuối đổi thành “số lượng NFT”. #54 so sánh senderAmount với nftData.amount. #41 lưu lượng stake vào NFTData.amount, không đếm NFT. Mệnh đề cuối chỉ nêu tên biến nên không phát hiện lỗi dịch đơn vị.

**Sửa tối thiểu** giữ câu V1 về onlySablier. Nếu giữ chi tiết, bổ sung “Hook gọi _unstakeVested với giá trị nhỏ hơn giữa senderAmount và lượng stake ghi cho stream.” Dẫn thêm #41 để chứng minh đơn vị.

### 3N3 · Mất hai nguồn ở hai bước khác nhau

V1 và đề xuất dẫn #12, #16, #21, #23. Lượt duyệt thêm #15 và #22 nhưng bỏ #16. Lượt cuối bỏ tiếp #12, dù vẫn nói một tuần. #23 dùng EPOCH_DURATION, #12 mới định nghĩa giá trị. #21 và #22 gắn modifier, #16 mới thực hiện phép cộng điểm chờ.

**Sửa tối thiểu** giữ câu V2 và thêm lại #12, #16 vào đúng hai ý. Tập nguồn cần có cho câu hiện tại là #12, #15, #16, #21, #22, #23.

### 3E4 · Giữ tên modifier nhưng làm mất bằng chứng về người gọi

V1, đề xuất và lượt duyệt đều có #15. Lượt cuối chỉ dẫn #21 cho onlyStaking và #16 cho cập nhật điểm. Cơ chế bổ sung tìm được #17 nhưng câu không nêu tên onlyStaking nên không phục hồi #15. Tên modifier ở #21 chưa chứng minh phép so sánh msg.sender với staking.

**Sửa tối thiểu** bổ sung #15 cho điều kiện người gọi, giữ #16, #17, #21 cho các modifier và thứ tự. Nếu chỉ cần giới hạn người gọi thì giữ nguyên câu V1.

## 3. Hai mục cũ chưa được sửa dứt điểm

| Mục | Diễn biến | Đề xuất |
|---|---|---|
| 1E8 | Lượt duyệt đã tìm thấy #25. Lượt cuối chỉ giữ #26, #40. Nguồn bổ sung khôi phục ký hiệu ở #56 nhưng không có #25. | Dẫn cả #25, #26, #40, #56. Ghi “FjordStaking lưu địa chỉ ERC20 truyền vào constructor làm fjordToken và dùng token này khi stake. FJO là tài sản dự kiến.” Không khẳng định địa chỉ triển khai. |
| 3E14 | Bản đề xuất và lượt duyệt đã tách đúng RewardAdmin gọi addReward và FjordStaking gọi token. Câu cuối lại gán safeTransferFrom cho địa chỉ quản trị, dù mệnh đề cuối vẫn ghi đúng chủ thể. | Ghi “RewardAdmin gọi addReward và là nguồn FJO. FjordStaking gọi safeTransferFrom để nhận FJO từ người gọi.” Dẫn #28, #50, #56. Nếu cạnh chỉ biểu diễn lời gọi trực tiếp, chuyển sang duyệt cấu trúc vì đầu mút hiện tại chỉ phù hợp với vai trò nguồn tài sản. |

## 4. Vì sao lớp kiểm tra hiện tại cho qua?

1. [Prompt sửa và duyệt](../../../packages/cli/src/architecture/verification-v2.ts#L17) yêu cầu đề xuất đầy đủ cho mọi mục. Lượt chọn ưu tiên câu giàu thông tin, chưa yêu cầu chỉ ra lỗi cụ thể trước khi mở rộng phạm vi. 1N2 và 2E17 cho thấy chi phí của thông tin phụ.
2. [Lượt xuất](../../../packages/cli/src/architecture/verify-v2.ts#L164) nhận bản gốc, bản nháp và ngữ cảnh chéo nhưng không nhận bản đồ từng ý với nguồn từ lượt duyệt. Model được phép viết lại cả câu lẫn bằng chứng. [Bước ghi kết quả](../../../packages/cli/src/architecture/verify-v2.ts#L191) thay thế cả hai. Lượt duyệt đúng chưa đảm bảo câu được xuất đúng.
3. [certify](../../../packages/cli/src/architecture/verification-v2.ts#L119) xác nhận trích đoạn xuất hiện trong card. Không có phép kiểm tra hai chiều giữa text và parts. Có thể mô tả đúng trong parts nhưng sai ở text, hoặc có tên hàm mà thiếu định nghĩa.
4. [Nguồn bổ sung](../../../packages/cli/src/architecture/verification-v2.ts#L138) tìm theo tên duy nhất xuất hiện trong câu. Cách này không truy ra tất cả điều kiện, hằng số và đơn vị được diễn giải bằng tiếng Việt.

## 5. Thử nghiệm tiếp theo để vượt 95%

**Ưu tiên 1 — giữ nguyên mặc định.** Trước khi đề xuất, đánh giá riêng từng ý gốc với code. Chỉ cho phép giữ nguyên, bổ sung nguồn, sửa một đoạn có căn cứ hoặc chuyển người đọc duyệt. Nếu chỉ thiếu nguồn thì khóa nguyên văn. Nếu giữ nguyên thì khóa cả câu và nguồn cần thiết qua lượt xuất. Chỉ bổ sung ý mới khi cần để sửa sai hoặc ngăn hiểu nhầm.

**Ưu tiên 2 — duyệt chính câu xuất.** Gắn mỗi hành động với chủ thể, đối tượng, điều kiện, đơn vị và nguồn. Tách tên khỏi ký hiệu và nguồn tài sản khỏi bên gọi. Sau lần viết cuối, cho lượt đọc độc lập trích lại các ý chỉ từ câu sắp xuất rồi đối chiếu với code và các ý cần giữ. Trả quyết định chọn câu kèm đoạn sai, không sinh thêm bản văn thứ ba. Nếu không phương án nào đạt, đánh dấu chờ duyệt và vẫn tính trong mẫu số.

**Ưu tiên 3 — bảo toàn dẫn chứng theo ý.** Khi bỏ một nguồn, yêu cầu chứng minh ý tương ứng đã có nguồn thay thế hoặc đã được loại có lý do. Theo từ nơi dùng đến định nghĩa hằng số, thân modifier và nơi gán giá trị nếu câu nêu đơn vị. Kiểm tra lại phần bị ảnh hưởng. Tránh nối tất cả nguồn một cách máy móc.

| Kịch bản giả định trên 96 mục | Đủ | Tỷ lệ |
|---|---:|---:|
| V2 hiện tại | 88 | 91,67% |
| Chỉ khắc phục ba mục thiếu nguồn 1E8, 3N3, 3E4 | 91 | 94,79% |
| Khắc phục ba mục trên và nhầm tên ở 1N3 | 92 | 95,83% |
| Ngăn cả sáu lỗi mới, giữ nguyên hai lỗi cũ | 94 | 97,92% |

Đây là phép tính nếu các mục khác không đổi. Ngưỡng tối thiểu là tăng ròng bốn mục. Nên đặt mục tiêu thử nghiệm 94/96 để còn dư địa hai mục. Không chọn câu theo nhãn V1 khi chạy.

**Cách đo** cố định đầu vào V1, model, nhiệt độ và giới hạn đầu ra. Chạy đối chứng V2, sau đó thêm lần lượt ba thay đổi trên bằng cờ cấu hình riêng và ghi vào snapshot. Chấm mù cả 96 mục sau từng bước, theo dõi số lỗi sửa được, lỗi mới, ý gốc bị mất, mục chờ duyệt và token. Chạy lặp ít nhất ba lần, báo từng lần và mức thấp nhất. Kiểm tra thêm một contest chưa dùng để chỉnh prompt, tách theo toàn contest. Giữ bảng chấm ngoài prompt, checkpoint và log chạy. Không dùng số card Fjord làm quy tắc chung.
