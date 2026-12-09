# Design: đọc target từ tên hàm trần

## Độ đúng khi đo offline (05/12/2026)

Phần đo nằm ở phía chấm điểm và không thuộc harness. Mình so target luật chọn với trường `target_entrypoint` trong `cases.json`. Luật không đọc nhãn: nhãn chỉ được đem ra so sau khi luật đã chọn xong.

| Luật | Ra target | Có nhãn để so | Trùng nhãn | Khác nhãn |
|---|---:|---:|---:|---:|
| Luật hiện tại (tham chiếu có sẵn trong báo cáo) | 182 | 159 | 63 (40%) | 96 |
| Tên hàm trần, bản thử, chỉ hàm thay đổi state | 34 | 28 | 14 (50%) | 14 |
| Tên hàm trần, bản thử, tính cả view/pure | 40 | 32 | 13 (41%) | 19 |

Cách đọc bảng:
- "Khác nhãn" chưa chắc là sai. `target_entrypoint` là hàm mà kẻ tấn công gọi vào, còn target của claim là hàm mà báo cáo bàn tới. Hai thứ hay khác nhau, ngay cả với luật hiện tại. Ví dụ quantamm M01: luật chọn `setQuantAMMSwapFeeTake`, nhãn là `setQuantAMMUpliftFeeTake`.
- Luật hiện tại cũng chỉ trùng nhãn 40%. Nếu muốn target sát với entrypoint, đó là câu hỏi lớn hơn (Q2).
- Bỏ hàm view/pure làm luật bớt chọn nhầm (50% so với 41%), nên design dùng bản này.

## Quyết định

1. **Chỉ chạy khi luật hiện tại không ra target.** Thứ tự ưu tiên giữ nguyên: target ghi rõ → tham chiếu file/dòng → tên hàm trần.
2. **Chỉ nhận khi có đúng một contract khớp tên.** Mã trong `lib/`, test, mock, script và interface không tính, vì chúng không phải mã đang được kiểm. Hàm view/pure không tính.
3. **Thứ tự tên:** tên trong tiêu đề, rồi theo thứ tự xuất hiện trong thân. Không đọc tên trong khối code, vì PoC gọi rất nhiều hàm phụ.
4. **Cờ `bareNameTargets`:**

   | Giá trị | Khi nào dùng luật | Ảnh hưởng |
   |---|---|---|
   | `off` | không bao giờ | như hiện nay |
   | `fallback` | khi bước tách bằng model bị tắt hoặc model vẫn không ra target | không bớt lượt gọi model, nhưng cứu được run khỏi dừng sớm |
   | `first` | trước khi gọi model | bớt lượt gọi model (tối đa 34/253 báo cáo), nhưng target có thể khác target mà model chọn |

   **Mặc định cho run mới qua CLI: `fallback`** (đề xuất được áp dụng vì Pon bảo bắt đầu). `JudgeRunner` không đặt cờ thì là `off`.
5. **Nguồn target** (`targetSource`) được ghi vào `stage.finished` của ingestion và của claim_extraction.
6. **Chạy trên repo bất kỳ:** luật chỉ cần danh sách file `.sol` và nội dung của snapshot. Không có gì riêng cho dataset, nên dùng được với mọi repo đăng ký bằng `cli:repo add`.

## Câu hỏi cho đội

| # | Câu hỏi | Đề xuất |
|---|---|---|
| Q1 | Mặc định `fallback` hay `first`? | `fallback`. Chuyển sang `first` sau khi đo bằng model thật cho thấy target của luật không làm verdict tệ đi |
| Q2 | Target của claim nên là "hàm báo cáo bàn tới" hay "entrypoint kẻ tấn công gọi" (như `target_entrypoint`)? Luật hiện tại chỉ trùng nhãn 40% | Ghi nhận thành việc riêng, không đổi trong change này |

## Kiểm (0 token)

- Unit test: chỉ một contract khớp, trùng tên, tên chỉ có trong interface hoặc `lib/`, hàm view bị bỏ qua, tên trong tiêu đề được xét trước, khối code bị bỏ qua.
- Khảo sát 253 báo cáo trước và sau (`docs/`), kèm bảng so nhãn ở trên. Bảng này đo ở phía chấm, không đưa vào harness.
- Chạy offline `--mock` với wenwin M03 nguyên bản: ingestion ra target `Lottery.claimWinningTickets` mà không cần model.
