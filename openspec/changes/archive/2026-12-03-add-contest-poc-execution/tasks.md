# Tasks

Người phụ trách là đề xuất, đội chốt khi duyệt. **Không làm task nào trước khi Pon đồng ý trong thread.** Q1–Q6 trong `design.md` cần chốt trước nhóm 2 trở đi. Chỉ đánh dấu xong khi đã có bằng chứng chạy lại được.

Phần **A** là đường ngắn nhất để chạy thử wenwin M03. Phần **B** mở rộng ra 19 contest.

## 0. Cổng duyệt

- [x] 0.1 [Vinh NLT, G0] Pon đồng ý phần A. Đội chốt Q1–Q6 trước phần B.

## A. Chạy thử wenwin M03

- [x] A.1 [TV3, G1] Ghim `forge` 1.5.1 và `solc` 0.8.19 bản linux-x64 (mã băm từ bản phát hành chính thức, một người khác kiểm lại). Chọn mục theo `process.platform`/`process.arch` trong `reviewed-catalog.ts`. Bằng chứng: test chọn đúng mục, sai digest thì không spawn.
- [x] A.2 [TV5, G2] Loader cho `config/contest-poc-harness.json`, khoá theo `treeDigest`. Ghi một mục wenwin (`test/Lottery.t.sol`, `LotteryTest`, solc 0.8.19). Bằng chứng: test cho các trường hợp khớp, lệch digest và `unsupported`.
- [x] A.3 [TV2, G2] Host verifier cho contest. Chép snapshot (gồm `test/`, `lib/`, `foundry.toml`, `remappings.txt`) ra thư mục tạm dưới `os.tmpdir()`. Kiểm `realpath` nằm ngoài repo và dataset, và bản chép không có `finding/`, `cases.json`, `.env` hay symlink ra ngoài. Đặt PoC, chạy Forge với env rỗng, `ffi=false`, `fs_permissions` chỉ đọc thư mục tạm, offline, không rpc, solc đã ghim, chạy đúng một test, rồi xoá thư mục tạm. Test với một `foundry.toml` cố mở quyền. Tái dùng `createLocalExecution` và `classifyFoundryResult`. Bằng chứng: file base `test/Lottery.t.sol` không có PoC build và chạy được. Test cho hết thời gian, quá output và huỷ run.
- [x] A.4 [TV1, G2] Ingestion nhận PoC chỉ có hàm và đặt nó vào contract base mà không sửa thân PoC. Khi có khung `ready` thì cho `fixtureEligible`. Bằng chứng: trên M03, digest thân PoC trước và sau khi đặt không đổi.
- [x] A.5 [TV4, G3] `PocAntiCheat` phiên bản 1 theo bảng `design.md` §3, tái dùng `tokensOf`. Bằng chứng: mỗi dòng của bảng có ít nhất một ca test, M03 cho kết quả `ok`. Test R2: `vm.readFile` tới `cases.json` (đường dẫn tương đối và tuyệt đối), `vm.envString("DATABASE_URL")` và `createSelectFork("https://…")` bị luật chặn. Khi tắt luật thì đọc file và env vẫn bị Forge chặn.
- [x] A.6 [TV6, G5] Cờ `--poc` cho `run --finding`. Ghi `enablePocExecution`, `backend: host`, `harnessDigest`, `forgeOverrideDigest`, `antiCheatVersion` và `toolchainDigest` vào config, telemetry và snapshot của run (R1). `cli:judge` vẫn từ chối `--poc`. Bằng chứng: test bật/tắt, config digest khác nhau, `--mock --poc` chạy với verifier kịch bản.
- [x] A.7 [TV1, G6] Chạy thử offline `run --finding M03.md --snapshot wenwin --poc --mock`, 0 token. Forge thật chạy PoC M03. Ghi outcome, thời gian và digest vào `docs/`. Cùng với `bun turbo typecheck` và `bun turbo test` vẫn xanh.
- [x] A.8 [Vinh NLT] Chạy live M03 có và không có `--poc`. Pon đã duyệt chạy với Sonnet, Opus và Gemini, rồi bỏ Gemini vì Antigravity trả lỗi 401. Kết quả 4 run (485k token) nằm trong `docs/judge-reports/contest-poc-trial.md`.

Bằng chứng phần A (30/11/2026, linux x86_64): xem `docs/judge-reports/contest-poc-trial.md`. Phần A làm khác plan ở 4 chỗ:
- Chọn toolchain trong `reviewed-catalog.ts` (fixture tổng hợp) chưa sửa, vì fixture đó cần solc 0.8.31. Việc này để B.1.
- `foundry.toml` của contest không được chép. Harness tự viết file cấu hình thay vì ghi đè từng mục.
- `--mock --poc` chạy Forge thật, chỉ provider là kịch bản.
- Chưa đọc gợi ý file trong báo cáo, chỉ dùng file gốc của contest.

## B. Mở rộng (sau khi chốt Q1–Q6)

- B.2 (điền tay 22 dòng khung test) không làm, thay bằng change `detect-contest-poc-harness`: harness tự dò khung test từ snapshot, file cấu hình chỉ còn dùng để ghi đè.
- [x] B.3 [TV4] Chạy `PocAntiCheat` trên mọi PoC thật (90 PoC mà ingestion lấy ra được), đếm `ok`/`unsupported`/`cheat_detected`, đọc tay mọi ca `cheat_detected`. Kết quả đọc tay: cả 5 ca bộ luật v1 đánh gian lận đều là PoC fork chain thật, nên đã sửa sang bộ luật v2 (fork, env và URL trả `unsupported`). Hiện có 0 ca gian lận, 8 ca `unsupported`. Bằng chứng: `docs/judge-reports/contest-poc-detect-check.md`.
- [x] B.4 [TV6] Cập nhật help CLI và `packages/core/README.md` (mục "Report PoCs on contest snapshots").
- [x] B.5 [TV1] Demo offline 6 kịch bản và stress 100 run: 0 lỗi (03/12/2026). Nền tảng đã thử thật: linux x86_64. macOS và linux-arm64: chưa kiểm.

## Hoãn (ngoài phạm vi khi đóng change, 03/12/2026)

Các việc này để lại cho change sau, không tính là đã làm:
- Ghim `forge` cho `linux-arm64`, `darwin-arm64` và `darwin-x64` (trước là B.1). Hiện chỉ có linux-x64.
- State probe trên contest thật (trước là phần C: `injectStateProbes` cho PoC contest và `maxProbeRuns > 0` có cờ riêng).
