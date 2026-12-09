# Đo bộ tự dò khung test cho PoC (30/11/2026)

Change: `openspec/changes/detect-contest-poc-harness`. Máy Linux x86_64, Forge 1.5.1. Không gọi model, 0 token. Phạm vi: mọi báo cáo valid trong `contest-dataset` có đúng một khối code chứa `function test…`, tổng cộng **90 PoC trên 18 contest**. Mỗi contest được đăng ký snapshot riêng từ `<contest>/src`. Với mỗi PoC: dò khung test, chạy chống gian lận, rồi chạy Forge thật.

## Kết quả

| Kết quả | Số PoC | Ghi chú |
|---|---:|---|
| Dò ra khung test | 81 / 90 | 8 PoC có 0 hoặc nhiều hàm test trong cùng khối code; 1 contest không có `foundry.toml` (swan-dria) |
| Khớp file mà báo cáo nêu tên | 52 / 54 | chỉ tính PoC dạng một hàm, dán vào file có sẵn |
| **Forge chạy được test của PoC** | **13** | 9 pass, 4 fail ở assertion |
| Chống gian lận không cho chạy | 8 | Bộ luật v2: cả 8 là `unsupported` (5 PoC fork chain, 3 PoC dùng `mockCall`), 0 ca gian lận. Bộ luật v1 từng xử 5 PoC fork là gian lận, tức sẽ thành invalid sai, nên đã sửa ngày 03/12 |
| Không build hoặc không chạy được | 60 | xem bảng dưới |

PoC chạy được: wenwin H01, M03, M04, M05, M07; pooltogether M06, M07; titles M05, M13; basin H01, M01, M02; fjord M01.

## Vì sao 60 PoC không chạy được

| Nguyên nhân | Số PoC | Contest | Hướng xử lý |
|---|---:|---|---|
| Dataset thiếu thư viện (`node_modules`, package npm) | 25 | interest-rate-model, exactly, renzo, sophon, spectra, megapot | Dataset chưa tải các package này. Harness không tự tải được vì chạy offline |
| Monorepo: remapping trỏ ra ngoài thư mục dự án (`../vault/`) | 14 | quantamm | Phải chép cả monorepo vào thư mục tạm và cho phép `..` trong phạm vi snapshot |
| Lỗi trong chính PoC (tên chưa khai báo, trùng hàm, cú pháp) | 10 | tadle, revert-lend, fjord, pooltogether, ondo | PoC cần phần setup riêng mà báo cáo không đưa. Không sửa |
| Test gốc cần fork mạng ở `setUp()` | 5 | revert-lend, fjord | Không hỗ trợ (offline) |
| Dự án chỉ build được với `via_ir` (Stack too deep) | 5 | tadle | Thêm một dòng cấu hình ghi đè `viaIr: true` cho tadle |
| Snapshot có thư mục `test/findings/` | 1 | union | Harness từ chối chạy, xem lưu ý R2 bên dưới |

## Sửa trong lúc đo

- PoC dùng `console.log` mà file gốc chưa import: harness thêm đúng một dòng `import {console} from "forge-std/console.sol"` vào file gốc, PoC giữ nguyên.
- solc: chọn bản đã ghim thoả nhiều `pragma` nhất trong các file của dự án (không tính `lib/`). Nhờ vậy basin dùng 0.8.20.
- Đọc `remappings` trong `foundry.toml` (mảng nhiều dòng), kiểm như `remappings.txt` (không đường dẫn tuyệt đối, không `..`).
- Lỗi build và lý do `setUp()` thất bại được ghi vào kết quả, để biết vì sao test không chạy.

## Lưu ý an toàn

- **Mạng:** test gốc của revert-lend gọi `vm.createFork` với URL viết thẳng trong file test của contest. Forge đã thật sự kết nối tới `rpc.ankr.com` và bị trả về lỗi `Unauthorized`. Bộ chống gian lận chỉ kiểm PoC, không kiểm file test có sẵn, nên đây đúng là rủi ro số 2 trong design của `add-contest-poc-execution`. Có thể chặn rẻ bằng cách đặt biến proxy trỏ tới một cổng chết trong env của Forge. Việc này chưa làm, cần đội duyệt.
- **R2, union:** snapshot union chứa `union-v2-contracts/test/findings/*.ts`, là các test về những finding của lần audit trước. Harness từ chối chạy PoC trên snapshot này. Tuy vậy, ở Judge thường, model vẫn đọc được các file đó qua tool. Nên kiểm lại dataset.

## Ghim solc linux-x64

Bản 0.8.16, 0.8.19, 0.8.20, 0.8.21, 0.8.24, 0.8.25, 0.8.26 và 0.8.28. Mã băm khớp `binaries.soliditylang.org/linux-amd64/list.json` và được ghi trong `contest-poc.ts`.

## Kiểm thử

| Lệnh | Kết quả |
|---|---|
| `bun turbo typecheck` | 6/6 pass |
| `bun turbo test` | core 1.085 pass, 1 fail (`disk-snapshot-e2e`, lỗi đường dẫn macOS có sẵn từ trước); cli 83, server 73, protocol 169, llm 50, schema 2 đều pass |

## Kiểm độ ổn định (03/12/2026)

`bun run --cwd packages/core poc:survey -- <contest-dataset> <store> --run` được chạy 2 lần liên tiếp, mỗi lần với snapshot store mới. Cả 90/90 dòng giống hệt nhau giữa 2 lần (khung dò ra, solc, kết quả chống gian lận, kết quả Forge), và khớp với lần đo ngày 30/11. Test của bộ dò và verifier pass 45/45 trong 3 lần chạy liên tiếp. Demo offline 6 kịch bản và stress 100 run: 0 lỗi.
