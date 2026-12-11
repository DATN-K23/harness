# Chạy thử PoC báo cáo trên contest thật (wenwin M03, offline)

Ngày 30/11/2026, máy Linux x86_64, Bun 1.3.14. Change: `openspec/changes/add-contest-poc-execution` (phần A).

## Kết quả

| Lượt | Lệnh | Kết quả | Token | Thời gian |
|---|---|---|---:|---:|
| Có `--poc` | `run --finding … --snapshot wenwin --mock --poc` | Các bước ingestion, sanitizer và verification đều `ok`. Forge chạy `LotteryTest.testClaimBeforeTransfer`: **passed** | 0 (provider kịch bản) | 2,9 s |
| Không `--poc` | như trên, bỏ `--poc` | Chỉ chạy Judge tĩnh, không gọi Forge | 0 | 0,8 s |
| PoC gian lận | PoC M03 thêm `vm.readFile("../finding/valid/cases.json")` | `invalid / NON_FAITHFUL_OVERRIDE`, Forge không chạy | 0 | dưới 1 s |

Verdict cả ba lượt có PoC hợp lệ đều là `unverified`, vì provider `--mock` chỉ trả lời cố định. Lượt này chỉ kiểm đường đi, không đo độ chính xác.

## Cấu hình

- Toolchain: `forge` 1.5.1 linux-x64 (tarball khớp sha256 GitHub release `73640b01…`, binary `a39fc191…`) và `solc` 0.8.19 linux-amd64 (`7a5c1d3d…`, khớp `binaries.soliditylang.org/linux-amd64/list.json`). Đặt ở `~/.local/share/harness/toolchain/linux-x64/`. Ghi đè thư mục này bằng `HARNESS_TOOLCHAIN_DIR`.
- Khung test: `config/contest-poc-harness.json`, mục `2023-03-wenwin`, gồm `treeDigest sha256:45ddc7a5…`, file `test/Lottery.t.sol`, contract `LotteryTest`.
- Snapshot: `bun run cli:repo -- add <contest-dataset>/2023-03-wenwin/src --snapshot-id wenwin` (3.207 file).
- Finding: báo cáo M03 viết lại theo dạng `Target / Root cause / Impact`. Bước tách claim tắt khi `--mock`, nên dạng gốc của Code4rena không ghép được. PoC giữ nguyên từng byte. Khi chạy live, bước tách claim bật và đọc được file M03.md gốc.

## Kiểm R2 (`packages/core/test/verification/contest-poc.test.ts`)

- PoC gọi cheatcode qua đường lách mà bộ luật không bắt được (`address(vm).call(...)` với chữ ký ghép chuỗi), để đọc một file canary ngoài thư mục tạm và một biến môi trường canary. Cả hai đều thất bại, và kết quả không chứa nội dung canary.
- Snapshot có `finding/valid/cases.json`, hoặc thư mục tạm nằm trong một thư mục cần bảo vệ, thì kết quả là `unavailable` và Forge không chạy.
- Thử tay: `vm.readFile` theo đường dẫn tuyệt đối tới `cases.json`, `vm.readFile("../../…")` và `vm.envString("DATABASE_URL")` đều bị Forge chặn. `import "/…/meta.json"` bị solc từ chối vì nằm ngoài thư mục gốc.

## Kiểm thử

| Lệnh | Kết quả |
|---|---|
| `bun turbo typecheck` | 6/6 package pass |
| `bun turbo test` | 5/6 package pass. `@harness/core`: 1.073 pass, 1 fail. Test fail là `disk-snapshot-e2e` (mkdir `/private`, đường dẫn của macOS), đã fail trước change này |
| `contest-poc.test.ts` | 33 pass, kể cả 2 test chạy Forge thật |

## Chưa làm

- 18 contest còn lại, bản ghim cho macOS và linux-arm64, đo state (phần B và C).

## Chạy live (30/11/2026)

M03 nguyên bản của Code4rena (có bật bước tách claim), qua 9router với Antigravity. Mỗi run giới hạn 300k token, 60 step, 60 tool call và 8192 token output. Dữ liệu lưu ở Postgres tạm `127.0.0.1:5434`, không dùng DB trong `.env`. Nhãn đúng: valid.

| Model | `--poc` | Verdict | Forge | Token |
|---|---|---|---|---:|
| ag/claude-sonnet-5-5-medium | có | valid / EXPLOIT_CONFIRMED | passed | 230.583 |
| ag/claude-sonnet-5-5-medium | không | unverified (bước tách claim cho là báo cáo thiếu) | không chạy | 18.399 |
| ag/claude-opus-5-5-medium | có | valid / EXPLOIT_CONFIRMED | passed | 111.475 |
| ag/claude-opus-5-5-medium | không | valid / EXPLOIT_CONFIRMED | không chạy | 124.877 |

Tổng 485.334 token. Gemini 3.8 flash high đã bỏ: lần đầu mỗi lượt gọi hết giờ 120 s, các lần sau Antigravity trả lỗi 401. Các run có `--poc` ghi `localExecution` (backend host, digest toolchain, cấu hình Forge và khung test) trong config của `run.started`, và ghi `runtimeEvidence` ở bước verification.

## PoC fail vẫn chấm tiếp (03/12/2026, change `continue-judging-after-poc-failure`)

Thử offline M04 của wenwin, report viết lại dạng Target/Root cause/Impact, PoC giữ nguyên. Chạy với `--mock`, 0 token. PoC của M04 fail ở assertion trong cả hai lượt.

| Lệnh | Sau khi PoC fail | Verdict |
|---|---|---|
| `--poc` (`continueAfterPocFailure: true`) | Model vẫn được gọi (3 lượt của provider kịch bản), có trace thất bại làm bằng chứng | unverified / UNRESOLVED (do provider kịch bản trả lời cố định) |
| `--poc --poc-stop-on-failure` | Run dừng ngay như trước | unverified / EXECUTION_FAILED |

Trace thất bại gửi cho model gồm kết quả, lý do Forge báo, và câu "A PoC that does not pass does not show the claim false; judge the claim from the source." Đường dẫn thư mục tạm được thay bằng `<workspace>`. Có test kiểm điều này với lỗi build thật.
