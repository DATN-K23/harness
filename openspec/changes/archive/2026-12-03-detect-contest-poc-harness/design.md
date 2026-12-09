# Design: tự dò khung test cho PoC

## Luồng

```mermaid
flowchart LR
  R[Báo cáo + PoC] --> C{Có dòng cấu hình<br/>khớp treeDigest?}
  C -- có --> E[Dùng dòng cấu hình<br/>source = config]
  C -- không --> D[Bộ dò<br/>source = detected]
  D -- không ra --> N[no_harness: PoC không chạy]
  D -- ra --> E2[Khung test]
  E --> V[Chống gian lận + Forge<br/>như change trước]
  E2 --> V
```

Việc dò chạy trong CLI, trước khi run bắt đầu. Nhờ vậy kết quả dò được đóng băng trong config của run (R1), và verifier không phải đổi gì.

## Thuật toán (phiên bản 1)

1. **Thư mục gốc Foundry**: mọi `foundry.toml` trong snapshot, trừ những file nằm trong `lib/`.
2. **Đọc `[profile.default]`**: `src`, `test`, `libs`, `solc_version`/`solc`, `optimizer`, `optimizer_runs`, `via_ir`, `evm_version`. Chỉ đọc các mục này, mục khác bỏ qua. Vẫn là harness tự viết `foundry.toml` như change trước.
3. **Contract test ứng viên**: mọi contract trong các file `.sol` thuộc thư mục test của từng gốc. Với mỗi contract, ghi lại tên, có `abstract` không, danh sách contract cha (`is A, B`), các tên khai báo ở cấp contract (hàm, modifier, biến trạng thái, event, error, struct), và có hàm `test…` không. Tên khai báo được gộp cả từ contract cha nằm trong thư mục test, theo đệ quy.
4. **PoC chỉ là một hàm**:
   - Điểm của một contract là số định danh trong PoC có trùng tên khai báo của contract đó (gồm cả cha).
   - Chỉ xét contract không `abstract` và có ít nhất một hàm `test…`.
   - Contract nằm trong file mà báo cáo nêu tên (ví dụ "Place the following test in test/unit/unstake.t.sol") và có điểm > 0 thì được chọn trước. Sau đó xét điểm cao nhất, rồi contract có nhiều test hơn, rồi đường dẫn theo thứ tự chữ cái.
   - Điểm cao nhất bằng 0 thì trả `no_match`.
5. **PoC là cả contract**: nếu báo cáo nêu một file `.t.sol` mà thư mục chứa nó có sẵn trong snapshot, PoC được ghi vào đúng đường dẫn đó (để các import tương đối còn đúng). File đó chỉ được ghi đè khi nó đã khai báo cùng tên contract, như file PoC mẫu của megapot. Ngược lại, PoC được ghi thành `<thư mục test>/HarnessPoc.t.sol`. Nếu có nhiều gốc Foundry, chọn gốc có nhiều tên contract trong `src` trùng với định danh trong PoC nhất.
6. **solc**: lấy từ `foundry.toml`. Không có thì chọn bản đã ghim thoả nhiều `pragma` nhất trong các file của dự án (không tính `lib/` và `node_modules/`); hoà thì lấy bản mới hơn. Một dự án ghim cứng nhiều bản khác nhau vẫn có thể có file không build được.
7. **remappings**: đọc cả `remappings.txt` lẫn mảng `remappings` trong `foundry.toml`. Remapping có đường dẫn tuyệt đối hoặc `..` thì từ chối.
8. **console**: PoC dùng `console` hoặc `console2` mà file gốc chưa import thì harness thêm đúng một dòng import vào file gốc. PoC giữ nguyên.

Lý do `no_harness` được ghi ra màn hình và vào config của run: `no_foundry`, `no_test_contract`, `no_match`, `no_toolchain`, `ambiguous_poc`.

## Ghi vào config (R1)

`localExecution` (backend `host`) có thêm trường:

```jsonc
"harness": { "source": "detected", "detectorVersion": 1, "foundryRoot": "", "solc": "0.8.19",
             "file": "test/Lottery.t.sol", "contract": "LotteryTest" }
```

Trường `harness` cũng nằm trong `policyDigest`. Hai run dò ra khung khác nhau vì thế có profile khác nhau.

## Đo trên dữ liệu thật

Script đo nằm trong scratchpad, không vào repo. Script đăng ký snapshot từng contest vào một thư mục tạm, rồi với mỗi báo cáo valid có PoC: dò, chống gian lận, chạy Forge. Ghi lại các tỉ lệ:

| Chỉ số | Cách đo |
|---|---|
| Dò ra | bộ dò trả về khung |
| Khớp gợi ý | trong các báo cáo có nêu tên file, file dò ra trùng với file được nêu |
| Chạy được | Forge build xong và chạy đúng test của PoC (pass hoặc fail đều tính) |
| Pass | test của PoC pass |

"Chạy được" mới là thước đo đúng của bộ dò. Pass/fail còn phụ thuộc chính PoC.

## Rủi ro

- Chấm điểm theo trùng tên có thể chọn nhầm contract khi nhiều contract test cùng kế thừa một base. Hoà điểm thì dùng gợi ý trong báo cáo, sau đó số liệu "khớp gợi ý" cho biết mức sai.
- Dự án cần `via_ir` hoặc build nặng có thể vượt 300 giây. Khi đó kết quả là `timed_out` và verdict unverified, không bị xử sai.
