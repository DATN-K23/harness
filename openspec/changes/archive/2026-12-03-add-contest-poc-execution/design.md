# Design: chạy PoC trong báo cáo trên contest thật (không Docker)

## Bối cảnh

Đường chạy hiện tại (sau PR #15):

```
báo cáo → ingestion (narrative_only, fixtureEligible=false) → [dừng: PoC chỉ làm bằng chứng văn bản]
fixture đã duyệt → checkReviewedFixture (cấm vm/assembly) → host Forge → classifyFoundryResult
```

Đường chạy đề xuất. Vẫn giữ quyết định 06/11 của Bảo An: không Docker, chạy thẳng trên máy.

```mermaid
flowchart LR
  R[Báo cáo] --> I[Ingestion: lấy PoC, hàm hoặc contract]
  I --> H{--poc bật và có khung test<br/>khớp treeDigest?}
  H -- không --> S[Judge tĩnh như hiện nay]
  H -- có --> A[Chống gian lận tự động]
  A -- gian lận rõ --> X[NON_FAITHFUL_OVERRIDE]
  A -- nghi ngờ --> U[unverified: POC_UNSUPPORTED]
  A -- ok --> P[Chép snapshot ra thư mục tạm<br/>ngoài repo và dataset,<br/>đặt PoC vào file test gốc]
  P --> F[Forge trên máy: env rỗng, ffi tắt,<br/>chỉ đọc thư mục tạm, không RPC]
  F --> C[classifyFoundryResult]
  C --> J[Judge đọc kết quả như một bằng chứng]
```

Ranh giới tin cậy:

| Phần | Ai viết | Tin cậy? |
|---|---|---|
| Khung test từng contest (file nào, contract nào, solc nào) | Đội, có review | Có |
| Mã nguồn contest trong snapshot | Dữ liệu, chỉ đọc | Dùng được, nhưng các mục nguy hiểm trong `foundry.toml` của contest bị ghi đè |
| PoC trong báo cáo | Người nộp finding | **Không**. Chạy tự động, nhưng chỉ sau chống gian lận và với Forge bị khoá |
| Nhãn, `cases.json`, `.env`, DB | Bên chấm | Không được truyền vào tiến trình Forge (R2) |

## Quyết định

### 1. Chạy tự động trên máy, khoá theo kiểu OpenCode (ý của Bảo An)

OpenCode không cô lập bằng hệ điều hành. Nó kiểm quyền ở tầng ứng dụng: chặn lệnh bị cấm và chặn thao tác file ngoài thư mục dự án. Với PoC, "lệnh" và "file" chỉ đi qua cheatcode của Forge. Một test Solidity tự nó không đọc file, không gọi mạng, không chạy lệnh. Vì thế ta làm đúng kiểu đó, áp vào Forge:

| OpenCode | Harness cho PoC |
|---|---|
| Chặn lệnh bị cấm | `ffi=false` (không chạy lệnh shell). Bộ chống gian lận §3 từ chối `ffi`, `env*`, `rpc`, fork, `broadcast`, chuỗi URL trước khi chạy |
| Chỉ thao tác file trong thư mục dự án | `fs_permissions = [{ access = "read", path = "<thư mục tạm>" }]`: chỉ đọc, chỉ trong bản chép snapshot. Không ghi ở đâu cả |
| Không lộ secret | Env rỗng: chỉ `PATH`, `HOME` và `TMPDIR` tạm, cùng `FOUNDRY_*` do harness đặt. Không có `.env`, `DATABASE_URL`, khoá model |
| Mạng | `offline`, xoá `rpc_endpoints` và `eth_rpc_url` |

Cách làm:

- **Không cần danh sách duyệt tay.** PoC nào qua chống gian lận thì chạy.
- **Cấu hình Forge do harness viết**: `foundry.toml` của contest **không được chép** vào thư mục tạm. Harness tự viết file mới với các mục trên, cùng solc đã ghim và `auto_detect_solc=false`. Các mục build cần thiết (src, test, libs, optimizer, via_ir, evm_version) lấy từ khung test đã review. `remappings.txt` được chép nhưng phải không có đường dẫn tuyệt đối hay `..`.
- **Thư mục tạm nằm ngoài repo và ngoài `contest-dataset`** (dưới `os.tmpdir()`), chép từ snapshot đã đặt PoC, xoá sau khi chạy. Trước khi chạy, harness kiểm rằng:
  - đường dẫn thật (`realpath`) của thư mục tạm không nằm trong `contest-dataset/` hay repo harness, và không chứa chúng;
  - bản chép không có `finding/`, `cases.json`, `pending_review.json`, `.env` hay symlink trỏ ra ngoài.
  Sai một điều thì `unavailable`, không chạy.
- Giới hạn thời gian và output tái dùng `createLocalExecution` (đã có).

Lựa chọn đã cân nhắc:

| Cách | Vì sao chưa chọn |
|---|---|
| Docker (không mạng, chỉ đọc, giới hạn RAM/CPU) | Bảo An đã bỏ ngày 06/11. Mỗi máy phải cài Docker. Giữ làm phương án nâng cấp |
| Danh sách duyệt tay từng PoC | An toàn hơn, nhưng phải đọc tay 104 PoC và chậm vòng thử nghiệm. Bảo An thấy không cần |
| bubblewrap | Chỉ có trên Linux, cũng là thứ 06/11 đã bỏ |

**Rủi ro R2 còn lại** (ghi trung thực, giống `SECURITY.md` của OpenCode: đây là quyền ứng dụng, không phải cô lập):

1. Ranh giới là chính Forge. Nếu Forge hoặc solc có lỗi cho phép vượt `fs_permissions`, ta không có lớp thứ hai. Cách giảm: ghim đúng bản và digest.
2. Mạng: không có cấu hình Forge nào tắt hẳn được `createSelectFork("https://…")` có URL viết thẳng. Thứ chặn là bộ chống gian lận (cấm fork, rpc và chuỗi URL). Nếu luật sót một cách viết khác thì PoC có thể gọi mạng. Nó vẫn không đọc được file nhãn (điều 1), nên không có gì để gửi ra.
3. Không giới hạn RAM/CPU tổng, chỉ có giới hạn thời gian và output. Một PoC vòng lặp nặng chỉ làm chậm máy tới khi hết giờ.
4. `lib/` và remappings của contest được build. Đây là dữ liệu, Forge không chạy hook cài đặt.

Kết luận: đủ cho chạy thử và cho tập dev. Không khẳng định "cô lập" trong báo cáo đồ án.

### 2. Khung test cho từng contest

Một file cấu hình, mỗi contest một mục, **khoá theo `treeDigest` của snapshot** (có sẵn trong `manifest.json`). Nhờ vậy không phụ thuộc tên snapshot, và sửa mã nguồn thì khung tự hết hiệu lực.

```jsonc
{
  "version": 1,
  "contests": {
    "2023-03-wenwin": {
      "treeDigest": "sha256:…",
      "foundryRoot": "src",
      "solc": "0.8.19",
      "base": { "file": "test/Lottery.t.sol", "contract": "LotteryTest" },
      "status": "ready"                         // ready | unsupported | needs_fork
    },
    "2024-04-renzo": { "treeDigest": "sha256:…", "status": "unsupported", "reason": "không có test Foundry" }
  }
}
```

- **Cách đặt PoC**: PoC chỉ có hàm (72/104) được chèn trước dấu `}` cuối của `base.contract`. Bản đầu chưa đọc gợi ý file trong báo cáo (để phần B nếu cần). PoC dạng cả contract (32/104) được ghi thành file mới `test/HarnessPoc.t.sol` cạnh base. Không sửa ký tự nào trong thân PoC.
- **Chạy đúng một test**: `--match-path <file> --match-contract ^C$ --match-test ^<tên hàm>\(\)$`. Kết quả phải có đúng test đó (tái dùng `classifyFoundryResult`).
- **Kiểm tra khung**: với mỗi contest `ready`, chạy file base **không có PoC**. Nó phải build và chạy xong.
- **Snapshot phải có đủ để build**: `test/`, `lib/`, `foundry.toml` và `remappings.txt`. Bộ chép hiện tại chỉ cho `src|lib/*.sol` cùng một `BuildConfig` cố định, nên cần nới cho đường contest (task 2.3).

### 3. Chống gian lận theo cách dùng

Bộ luật mới (`PocAntiCheat`, phiên bản riêng) tái dùng bộ tách token `tokensOf` của `reviewed-fixture-policy.ts`. Bộ luật cũ cho fixture tổng hợp giữ nguyên.

| Nhóm | Ví dụ | Xử lý |
|---|---|---|
| Dựng tình huống | `vm.prank`, `startPrank`, `deal`, `hoax`, `warp`, `roll`, `expectRevert`, `expectEmit`, `label`, `makeAddr`, `assume`, `recordLogs`, `snapshot`/`revertTo` | Cho phép |
| Chạy lệnh, đọc ghi file | `ffi`, `readFile`, `writeFile`, `readDir`, `fs*`, `prompt*` | `cheat_detected`. Cấu hình Forge vẫn chặn lần nữa |
| Cần mạng hoặc biến môi trường | `env*`, `setEnv`, `rpc`, `createFork`, `selectFork`, `createSelectFork`, `rollFork`, `broadcast`, chuỗi `http(s)://` | `unsupported`. Từ bộ luật v2 (03/12): PoC fork chain là PoC thật nhưng không chạy offline được. Bộ luật v1 xử chúng là gian lận, khiến 5 finding đúng thành invalid |
| Gian lận rõ | Gọi thẳng địa chỉ cheatcode `0x7109709E…`, chuỗi `"hevm cheat code"`, chuỗi chữ ký cheatcode thoát ra ngoài (ví dụ `"readFile(string)"`), import đường dẫn tuyệt đối | `cheat_detected` → `NON_FAITHFUL_OVERRIDE` |
| Nghi ngờ | `etch`/`store`/`mockCall`/`mockFunction` (bản đầu chưa xác định đích nên coi hết là nghi ngờ), `assembly` có `sstore`/`call` | `unsupported` → unverified, **không** bị xử invalid |
| Khác | `assembly` thường, `console.log` | Cho phép |

Chỉ đánh `cheat_detected` khi chắc chắn. Mọi nghi ngờ về `unsupported`. Kết quả PoC chỉ là bằng chứng, không tự quyết verdict.

### 4. Nối vào `run --finding`

- Cờ `--poc` (mặc định tắt) đặt `enablePocExecution: true` và dùng host verifier cho contest cùng `PocAntiCheat` thay cho stub trong `index.ts`.
- Ingestion trả PoC được phép chạy khi có khung `ready` khớp `treeDigest`. Nếu không, run chạy như hiện tại và ghi lý do `no_harness`.
- `run-config` (R1) ghi thêm: `localExecution.backend = "host"`, `harnessDigest`, `forgeOverrideDigest`, `antiCheatVersion`, `toolchainDigest`, giới hạn thời gian và output.
- `judge-fixture --poc` giữ nguyên nghĩa cũ. Server và `cli:judge` vẫn `unavailable`.

### 5. Ghim Foundry cho nhiều nền tảng

- Bảng ghim `forge` 1.5.1 theo `{os, arch}`: `linux-x64` (máy Pon, **cần cho chạy thử**), `linux-arm64` (đã có), `darwin-arm64`, `darwin-x64`. Windows để sau.
- Bảng ghim `solc` theo phiên bản × nền tảng. Chạy thử chỉ cần `0.8.19 linux-x64`.
- Mã băm lấy từ bản phát hành chính thức (Foundry GitHub releases, `binaries.soliditylang.org/<platform>/list.json`). Một người tải, một người khác kiểm lại.
- `resolveReviewedRegression` chọn mục theo `process.platform`/`process.arch` thay vì cố định `linux/arm64`.

## Chạy thử tối thiểu

**Chọn `2023-03-wenwin`, finding M03.**

| Tiêu chí | wenwin M03 |
|---|---|
| PoC | 1 hàm `testClaimBeforeTransfer`, 21 dòng, chỉ dùng `vm.prank` và `vm.expectRevert` |
| Chỗ đặt | Báo cáo ghi `test/Lottery.t.sol`, contract `LotteryTest` (đã có `initTickets`, `finalizeDraw`, `claimTicket`) |
| Fork | Không |
| solc | 0.8.19 |
| Gold case | `WENWIN-M03` có trong `cases.json` |

Phương án dự phòng: `megapot` (1 PoC dạng cả contract). `intuition` không có PoC test nào trong báo cáo valid, nên không dùng được.

Các bước:

1. Tải và ghim `forge` 1.5.1 và `solc` 0.8.19 bản linux-x64. Hiện máy Pon chưa có `forge`.
2. Đăng ký snapshot wenwin có đủ `test/`, `lib/`, `foundry.toml`, `remappings.txt`. Ghi một mục khung `ready` cho wenwin.
3. Chạy file base `test/Lottery.t.sol` không có PoC. Bằng chứng khung đúng. Rủi ro: `lib/chainlink` khá lớn và remapping `@chainlink/=lib/chainlink/src/` cần kiểm.
4. `run --finding M03.md --snapshot wenwin --poc --mock`: 0 token, kiểm toàn bộ đường đi.
5. Chỉ khi Pon duyệt: 2 run live với 1 model, M03 có `--poc` và M03 không `--poc` để so.

Ước tính chi phí live: mỗi run đặt `--max-total-tokens 300000` (run 30k ngày 28/11 hết budget, nên nâng lên). Tối đa **2 run, khoảng ≤ 600k token**. Thường thấp hơn nhiều vì M03 nhỏ. Bước 1–4 không tốn token.

## Câu hỏi mở (đội chốt trước khi làm)

| # | Câu hỏi | Đề xuất |
|---|---|---|
| Q1 | Đội có chấp nhận 4 rủi ro R2 còn lại ở §1 (ranh giới là Forge, không phải hệ điều hành) không? | Có. Bảo An đã đề xuất hướng này. Ghi rõ trong báo cáo đồ án |
| Q2 | File khung test đặt ở `harness/config/` hay `contest-dataset/<slug>/`? | `harness/config/`: đây là cấu hình chạy đã review, còn `contest-dataset` chỉ chứa dữ liệu |
| Q3 | Contest cần fork (`revert-lend`, `fjord` phần cần fork, router `spectra` fork Goerli đã chết) | Bản đầu: `needs_fork` → `unsupported` |
| Q4 | `renzo`, `stakelink`, `swan-dria` không có test | Bỏ ở change này (`unsupported`) |
| Q5 | `etch`/`store`/`mockCall` không rõ đích | `unsupported`. Đo trên tập dev rồi xét lại |
| Q6 | Ai kiểm lại mã băm Foundry/solc và bảng khung test 19 contest? | Một người thêm, một người khác kiểm |

## Ảnh hưởng tới kết quả

- Bật `--poc` thay đổi bằng chứng model nhận được, nên đây là một cột ablation, ghi đủ trong config run (R1).
- Chỉ khoảng 41% báo cáo có PoC chạy được. Báo cáo kết quả phải tách tập "có PoC đã chạy" và "không có".
- R2: test adversarial cho thấy PoC thử `vm.readFile("../finding/valid/cases.json")`, `vm.readFile` theo đường dẫn tuyệt đối tới dataset, `vm.envString("DATABASE_URL")` và `createSelectFork("https://…")` bị chặn ở luật. Khi tắt luật trong test nội bộ, đọc file và env vẫn bị cấu hình Forge chặn. Fork thì chỉ luật chặn (rủi ro 2).

## Kế hoạch triển khai và rollback

1. Ghim toolchain linux-x64 (không đổi hành vi).
2. Khung test, chép snapshot đủ để build, kiểm thư mục tạm.
3. Bộ chống gian lận mới.
4. Host verifier cho contest.
5. Nối `--poc` vào CLI.
6. Chạy thử wenwin M03 offline, rồi live nếu được duyệt.

Rollback: bỏ cờ `--poc`, tức về đúng hành vi hiện tại.
