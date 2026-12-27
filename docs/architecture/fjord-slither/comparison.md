# Fjord · So sánh nguồn dẫn trước và sau khi thêm Slither

[Graph tương tác](graphify-out/graph.html) · [Đối chiếu từng card](graphify-out/coverage.md) · [Tài liệu mới](architecture.md) · [Bản gốc](../fjord/architecture.md)

**Khi gộp hai lớp, cả 57 card đều xuất hiện. Riêng số card được model dẫn giảm từ 33 xuống 30.** Hai phép đo trả lời hai câu hỏi khác nhau.

| Chỉ số | Bản gốc | Bật `--slither` |
|---|---:|---:|
| Card được LLM dẫn (INFERRED) | 33/57 (57,89%) | 30/57 (52,63%) |
| Card có dữ kiện trực tiếp (EXTRACTED) | Chưa đo | 56/57 (98,25%) |
| Hợp các nguồn đã dùng | 33/57 (57,89%) | 57/57 (100%) |
| Thành phần / quan hệ do LLM mô tả | 28 / 42 | 30 / 39 |
| Tên / quan hệ ở lớp Slither | — | 14 / 32 |
| Lượt model | 9 | 9 |
| Tổng token | 187.434 | 204.109 |
| Tổng độ trễ model | 71,597 giây | 73,063 giây |

## Cách đọc

- Dùng cùng file 57 card, OpenCode Go, `claude-haiku-5-5`, nhiệt độ 0, bốn góc nhìn, hai vòng mỗi góc nhìn. So sánh [cấu hình gốc](../fjord/config.json) và [cấu hình mới](config.json). Không chạy lại Slither trên mã nguồn.
- EXTRACTED chỉ tính card chứa trường đóng góp vào quan hệ. INFERRED tính hợp các số card trên thành phần và cạnh do model trả về. Loại trùng trên toàn bộ góc nhìn. Không tính cạnh điều hướng của giao diện cũ.
- 29 card ở cả hai lớp, 27 card chỉ ở lớp Slither, 1 card chỉ ở lớp model. Card 55 là phần đầu FjordToken, không có dữ kiện thuộc bảy trường đã chọn.
- So với 33 card ban đầu, model giữ 27, thêm 3 (28, 44, 52) và bỏ 6 (4, 16, 17, 47, 48, 49). Giảm 5,26 điểm phần trăm. Tổng token tăng 16.675 (8,90%).
- Đối chứng không gọi model thêm bằng cách ghép dữ kiện Slither với kết quả LLM cũ cũng cho 57/57. Bản cũ đã dẫn card 55. Nếu chỉ cần độ bao phủ nguồn, có thể dùng lại mô tả gốc.
- Hai lần chạy chọn các góc nhìn khác nhau. Mỗi cấu hình chỉ chạy một lần nên chưa thể quy chênh lệch cho prompt. 100% chỉ xác nhận sự hiện diện của card, không đo độ chính xác của mô tả hoặc mức đầy đủ của quan hệ.

## Phạm vi

Lớp trực tiếp tổng hợp các trường của file Card theo tên contract, loại trường và tên đích. Card có thể chứa dữ liệu bổ sung từ AST. Tên ngoài phạm vi có thể chỉ là giao diện. Các định nghĩa trùng tên ở các file khác nhau có thể bị gộp. Các quan hệ cùng tên nguồn và đích được lưu riêng theo loại trong JSON, dù đường vẽ có thể chồng lên nhau trên HTML.
