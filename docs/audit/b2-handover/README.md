# B2 · Biên bản bàn giao và chạy tích hợp

Đức Toàn · 29/12/2026 · **Đã chạy tích hợp thực tế B2 trên bộ Fjord (`runs/sample-fjord`) với `goals.json` (B1) và model thật `ocg/deepseek-v4.1-flash` qua 9router.**

## 1. Kết quả chạy tích hợp thực tế (`runs/sample-fjord`)

- **Revision nền:** `origin/dev@3964b697f6188710018b4ece7aefe3db43c95712` (cộng thêm phần lưu file B2 ở `packages/core/src/audit/bundle-file.ts` và `packages/core/src/audit/bundle-builder.ts`).
- **Định danh chung:** `repo = 2024-08-fjord`, `runId = sample-fjord`, `snapshotId = snaps_f5746984ab8afd46`.
- **Đầu vào:**
  - `runs/sample-fjord/cards.json`: 57 card.
  - `runs/sample-fjord/graphs.json`: 4 góc nhìn (`SystemArchitecture`, `StakingSubsystem`, `AuctionSubsystem`, `PointsSubsystem`).
  - `runs/sample-fjord/goals.json`: Do chưa có `goals.json` của Thế Vinh trong cây Git (`b1-phase-1.md` ghi lưu nội bộ), đã chạy lệnh `bun run packages/cli/src/index.ts audit-goal --run runs/sample-fjord` với model `ocg/deepseek-v4.1-flash` qua 9router (`http://127.0.0.1:20128/v1`). Kết quả: 10 goal (`G-01`..`G-10`), `targetsSkipped = 0`, `modelCalls = 24`, `totalTokens = 189103`, `truncated = false`, `graphsProvided = true`.
- **Cấu hình B2 và phát hiện ngân sách token:**
  - Với `tokenBudget` mặc định `4096`, B2 dừng với `BundleBudgetError` ở các goal cross-contract (`G-08`: 4.278 token, `G-09`: 5.005 token, `G-10`: 4.510 token) vì riêng `focusCardIds` + modifier + header của `FjordStaking` (2.529 token) và `FjordPoints` (870 token) đã vượt 4.096 token.
  - Chạy lại với `tokenBudget = 8192` (cờ cấu hình của B2), `rrfK = 1`, `maxStateCardsPerVariable = 5`, `maxStateDegree = 12`, `maxOutputTokens = 4096`, `profileId = "ocg/deepseek-v4.1-flash"`.
- **Kết quả B2 (`runs/sample-fjord/bundles.json`):**
  - Thời gian chạy: 45,999 giây.
  - Xếp hạng Graph: 14/14 lượt thành công (`graphRankFailureCount = 0`, `totalRejectedNodes = 0`).
  - Đầu ra: 10/10 bundle (`G-01`..`G-10`), 32 card bị loại do ngân sách (`budgetOmissionsCount = 32`), `checkAuditArtifactLinks` trả về `[]` (0 lỗi liên kết).
  - Kích thước từng bundle: `G-01` (29 card, 7.705 tok), `G-02` (22 card, 3.472 tok), `G-03` (34 card, 7.732 tok), `G-04` (11 card, 2.712 tok), `G-05` (28 card, 7.650 tok), `G-06` (21 card, 6.064 tok), `G-07` (32 card, 8.174 tok), `G-08` (34 card, 7.748 tok), `G-09` (35 card, 7.728 tok), `G-10` (38 card, 7.921 tok).

## 2. Kiểm tra cơ chế lưu file B2

- `packages/core/src/audit/bundle-file.ts`:
  - `resolveBundleDirectory(runId, runsDir)` kiểm tra `runId` an toàn (không chứa ký tự đường dẫn không hợp lệ) và trỏ tới `<runsDir>/<runId>`.
  - `writeBundlesFile(directory, artifact)` kiểm tra thư mục không phải symlink, ghi ra file tạm `.bundles-<uuid>.tmp` với quyền `0o600`, rồi `rename` nguyên tử sang `<runsDir>/<runId>/bundles.json`.
- `packages/core/src/audit/bundle-builder.ts`:
  - `buildAuditBundles` validate schema đầu vào (`CardsFileSchema`, `GraphsFileSchema`, `GoalsFileSchema`), validate `BundlesFileSchema` đầu ra, chạy `checkAuditArtifactLinks` (không lỗi) rồi mới gọi `writeBundlesFile` để lưu `runs/<runId>/bundles.json`.

## 3. Kiểm chứng

- `bun test packages/core/test/audit/bundle-builder.test.ts`: **30/30 pass** (114 `expect()`).
- Chạy tích hợp thực tế trên `runs/sample-fjord`: **10/10 bundle**, **14/14 graph rank thành công**, **0 lỗi liên kết**.
- File kết quả: `runs/sample-fjord/bundles.json` (446.635 byte).

## 4. Các file smoke trước đó (28/12/2026)

Các file trong thư mục `docs/audit/b2-handover/` (`run-smoke.ts`, `inputs/`, `output/sample-fjord/`) là bản chạy smoke với gateway mock từ trước khi có `goals.json` và model thật.
