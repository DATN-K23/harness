# Card (giai đoạn 1)

Đọc snapshot của một contest, cắt mỗi hàm, mỗi modifier và phần đầu mỗi contract thành một card, ghi ra `cards.json`. Không gọi model. Schema giữ nguyên `schemaVersion: 1`.

Mẫu để thử các phần sau: [`samples/2024-08-fjord.cards.json`](samples/2024-08-fjord.cards.json) (57 card).

## Cách chạy

```bash
# Một lần: cài Slither, 13 bản solc và thư viện còn thiếu của các contest (cần mạng và python3; Linux x64)
bun run --cwd packages/core cards:prepare -- --all-repos     # hoặc --repo <contest>

# Một contest, từ snapshot có sẵn
bun run --cwd packages/core cards:build -- --store <thư-mục-snapshot> --snapshot <id> --repo <contest> --run-id <id> --out <file> [--scope <file> --scope-digest sha256:<hex>]

# Cả dataset (chỉ đọc src/, không đọc finding/)
bun run --cwd packages/core cards:survey -- <contest-dataset> <thư-mục-snapshot> --out <thư-mục>
```

Đường dẫn tương đối trong các lệnh trên tính từ `packages/core` (do `--cwd`), nên dùng đường dẫn tuyệt đối cho chắc.

Công cụ nằm ở `~/.local/share/harness/toolchain` (đổi bằng `HARNESS_TOOLCHAIN_DIR`), khoảng 690 MB nếu cài cho mọi contest. Chạy lại `cards:prepare` thì phần còn đúng được giữ, phần sai, cũ hoặc hỏng được cài lại. `cards:build` không dùng cache hỏng mà báo cần chạy lại `cards:prepare`.

`cards:survey` trả exit code 1 nếu có contest lỗi hoặc chưa chạy tới. Kết quả cũ của các contest trong lần chạy bị xoá trước khi bắt đầu; `summary.json` ghi contest nào thành công, lỗi, chưa xử lý, thiếu file.

## Cách làm

1. Chọn file trong phạm vi (`scope.ts`).
2. solc biên dịch, chỉ lấy cây cú pháp (`solc.ts`).
3. Slither trả biến đọc/ghi và hàm được gọi (`slither_facts.py`). Đây là phần Python duy nhất, vì Slither là thư viện Python. Tham chiếu trực tiếp mà Slither bỏ sót (biến cục bộ trùng tên biến state…) được bù từ cây cú pháp (`ast-refs.ts`).
4. TypeScript cắt card, nối dữ liệu, tự kiểm rồi ghi file (`ast-cards.ts`, `card-builder.ts`).
5. Project không biên dịch được thì cắt theo chữ (`text-cards.ts`).

## Quy ước

| Điểm | Cách làm |
|---|---|
| Phạm vi | Có `scope.txt` thì dùng; dòng nào không đọc được hoặc file nào không có thì tính là thiếu. Không có thì suy đoán: thư mục code chính, bỏ test/mock/script và thư viện chép vào repo. `flags` ghi `scopeSource`, `scopeRuleVersion`, `scopeDigest`; suy đoán thì có thêm cảnh báo. |
| Thư viện | Bản khai báo lấy từ lockfile của contest, nằm trong `config/audit-card-deps/<tên>/package.json`. `bun.lock` cạnh đó khoá cả thư viện gián tiếp kèm mã băm. Chỉ dùng để biên dịch, không vào snapshot. `flags` ghi bản khai báo (`dependencyDeclared`), bản compiler thực sự đọc (`dependencyUsed`), digest lockfile và digest file nguồn. |
| Contest nhiều project | Một `cards.json`, đường dẫn tính từ gốc snapshot. Method từng project ở `flags["method:<project>"]`; project ở gốc snapshot tên là `.`. File nằm ngoài mọi project được gộp thành một project ở gốc. Lời gọi và kế thừa giữa các project vẫn nối được. Chỉ cần một project cắt theo chữ là cả file ghi `method: "text"`. |
| Interface | Một card `#header` chứa cả interface. Đếm riêng, không tính vào bao phủ hàm. |
| Mã card | Chữ ký ABI không có khoảng trắng: `Vault.deposit((uint128,address),address)`. Modifier không có `()`: `Owned.onlyOwner`. |
| Trùng mã card | Báo lỗi, liệt kê các hàm trùng rồi dừng. |
| Biến state khai báo sau hàm đầu tiên | Có tên trong `declaresState`, không có trong `code` của card `#header`, có cảnh báo. |

**Tự kiểm trước khi ghi file** (sai là dừng): `code` trùng y file gốc; số hàm và interface đủ so với cây cú pháp; ngoặc cân; không trùng mã; hàm `view`/`pure` không ghi state; mọi mã trong `calls`, `modifiers` có thật.

**Kiểm tra đầu vào** (sai là dừng):
- **R2:** đường dẫn giống file đáp án hoặc dữ liệu chấm điểm (`finding/`, `report/`, `labels/`, `scores/`, `cases.json`, `meta.json`…) bị từ chối với mọi loại file, kể cả `.sol` và kể cả trong `lib/`. Kiểm khi tạo snapshot và kiểm lại khi đọc. Chỉ có 6 tài liệu thư viện đã xem tận nơi được phép (3 báo cáo Certora của OpenZeppelin, 1 file của account-abstraction, 2 file Go của Chainlink), và phải khớp cả đường dẫn lẫn SHA-256. Contest mới bị chặn nhầm thì đọc file đó rồi thêm vào `reviewedLibraryFiles` trong `packages/core/src/source/answer-paths.ts`, dùng chung với Judge.
- **Snapshot:** thư mục snapshot và `manifest.json` không được là symlink; mọi file phải khớp manifest, không thừa, không thiếu. solc và Slither chỉ thấy bản sao của nội dung đã kiểm.
- **File không đọc được:** mã snapshot tính cả danh sách file bị bỏ qua (symlink, quá lớn, nhị phân), nên cùng một repo luôn ra cùng độ bao phủ, dù store cũ hay mới. Snapshot tạo bằng cách khác không có bảo đảm này: `flags.snapshotGapsVerified` là `false`, và có cảnh báo khi phạm vi là suy đoán.
- **Mã snapshot:** `snap_` tính nội dung file; `snapr_` tính thêm danh sách đáp án bị bỏ ra (Card từ chối); `snaps_` tính thêm file không đọc được. Vì vậy cùng một repo luôn được chấp nhận hoặc từ chối như nhau ở mọi store. Mã tự đặt không được trùng dạng mã hệ thống sinh, trừ khi đúng bằng mã đó.
- **`--scope`:** thay `scope.txt` của snapshot bằng một file bên ngoài. File không được nằm trong thư mục đáp án (kể cả qua symlink) và chỉ được chứa đường dẫn `.sol`. Kết quả ghi `scopeSource: "override"`, `scopeOverrideDigest` và một cảnh báo; mục không có trong snapshot chỉ hiện số dòng, không hiện nội dung. Thêm `--scope-digest sha256:…` để bắt buộc đúng file đã duyệt. Mỗi dòng đúng một đường dẫn, không kèm ghi chú hay dấu đầu dòng; dòng có hai đường dẫn bị từ chối. Với `scope.txt` có sẵn trong snapshot, dòng như vậy được báo là thiếu nên độ bao phủ không còn 100%. File thiếu được đếm một lần dù bị liệt kê nhiều dòng hay viết khác kiểu (`./src/C.sol`, `src//C.sol`); số dòng hiện ra là dòng đầu tiên.
- **Tên file không được hỗ trợ:** mã card trong schema v1 không chứa được khoảng trắng, `:` hay `\` trong đường dẫn. File thuộc phạm vi có tên như vậy làm lệnh dừng ngay, trước khi biên dịch, và báo rõ tên file; không tự bỏ qua để khỏi mất code. Cách xử lý: đổi tên file, hoặc dùng `--scope` với danh sách không có file đó. File ngoài phạm vi không bị ảnh hưởng. Quy tắc lấy trực tiếp từ `CardIdSchema` nên không lệch với schema.

## Cách tính độ bao phủ

Ba chỉ số tách riêng, có trong `flags`:

| Chỉ số | Cách tính |
|---|---|
| File (`scopeFiles…`) | File đã xử lý / file thuộc phạm vi, tính cả file thiếu |
| Hàm (`functions…`) | Hàm và modifier có card / tổng số trong **các file đã xử lý**, không tính hàm trong interface |
| Interface (`interfaces…`) | Interface có card chứa trọn khai báo / tổng số trong các file đã xử lý |

Chỉ nói "bao phủ đủ contest" khi chỉ số file cũng đủ.

## Kết quả đo (23 contest)

| Chỉ số | Khảo sát ban đầu (bản thử) | Đã kiểm chứng (23/12/2026, sau khi sửa lỗi) |
|---|---|---|
| Contest dùng được Slither | 22/23 (chainlink lỗi) | 23/23 |
| File trong phạm vi được xử lý | không đo | 547/547 |
| Hàm và modifier có card | 4.762/4.762 | 3.755/3.755 |
| Interface có card | 357 | 199/199 |
| Tổng số card | 5.603 | 4.338 |

Hai cột không so trực tiếp được: bản thử chưa dùng `scope.txt` và còn tính cả thư viện chép vào repo. **Chỉ dùng cột bên phải làm số liệu.** Chạy hai lần ra 23 file giống hệt nhau. 10 contest có `scope.txt`, 12 contest suy đoán phạm vi, 1 contest (quantamm) lấy theo cấu hình. Với 13 contest sau, mẫu số của chỉ số file là danh sách do harness chọn, không phải danh sách chính thức.

## Giới hạn

- 13 contest không có `scope.txt`: phạm vi là suy đoán hoặc theo cấu hình, chưa có danh sách chính thức để đối chiếu.
- Môi trường gốc không tái lập được hoàn toàn: phiên bản thư viện gián tiếp do `bun.lock` của harness khoá, có thể khác lockfile của contest. Hiện không contest nào biên dịch thư viện gián tiếp; nếu có, file sẽ có cảnh báo `dependency:`.
- 51 hàm có assembly: dữ liệu đọc/ghi state có thể thiếu. File có cảnh báo.
- 14 hàm (napier 10; tadle, union, exactly, quantamm mỗi contest 1) có câu lệnh Slither không đọc được, đa số là `revert Errors.X()`. Phần còn lại của hàm vẫn được giữ và bù từ cây cú pháp, nhưng `externalCalls` hoặc ghi state qua con trỏ ngay trong câu lệnh đó có thể thiếu. File có cảnh báo `slither:` nêu tên hàm.
- Gọi hàm qua biến kiểu hàm không có trong `calls`. Hai thư viện trùng tên được dùng chung trong một contract thì Slither có thể nối thêm nhầm một hàm trùng tên.
- 2 hàm dài hơn 4.096 token (đều ở basin); B2 cần xử lý.
- Cắt theo chữ không có biến state và `calls`. Mã card có thể khác bản Slither khi kiểu tham số nằm trong thư viện không có trong repo; kiểu nào chưa chắc thì được nêu trong cảnh báo.
- Hàm và struct ngoài contract không có card vì schema chưa có mã cho chúng; file có cảnh báo. Trong dataset không có hàm nào như vậy trong phạm vi.
- `cards:prepare` mới có digest solc cho Linux x64. Máy khác dùng `cards.json` dựng sẵn.

## Chờ cả nhóm chốt

1. Có thêm `method` riêng cho từng project vào schema không (hiện ghi trong `flags`).
2. Mã card khi hai hàm trùng chữ ký ABI. Dataset có 6 nhóm trùng, đều trong OpenZeppelin chép vào repo ondo, ngoài phạm vi.
