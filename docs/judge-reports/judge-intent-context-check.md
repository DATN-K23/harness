# Kiểm change judge-intent-and-context-checks

> Change: `openspec/changes/judge-intent-and-context-checks/`. Bắt đầu 08/12/2026, kiểm offline ngày 09/12/2026. Chưa chạy model thật.
> Nguồn: mục "Phân tích ca sai" trong `docs/judge-reports/judge-trust-impact-check.md`.

## Tóm tắt

- Change thêm 4 cơ chế, mỗi cái một cờ, mặc định tắt (R1): `trustUnclearBlocksValid`, `intentCheck`, `missingFunctionClaims`, và `repo add --include-docs`.
- Tắt cờ thì prompt, digest, tool schema và verdict không đổi (có test).
- Offline: typecheck 6/6 gói. Test chỉ có 1 lỗi, là lỗi cũ `disk-snapshot-e2e`. Demo và stress đều đạt. titles-M04 vượt được ingestion trên snapshot thật.
- Chưa biết chạy live có sửa được các bài sai hay không: cần duyệt đợt live (đề xuất ở cuối).

## Cơ chế và bài nhắm tới

| Cờ | Làm gì | Bài nhắm |
|---|---|---|
| `trustUnclearBlocksValid` (cần `trustCheck`) | Prompt v4 với trust rộng hơn (gồm admin cấu hình sai hoặc nhầm). Có hướng trả trust `unclear` thì kết quả agreed-valid thành `disputed`, không ra valid | sukukfi-535 |
| `intentCheck` | Prompt v4 có `intendedBehavior` + `intendedBehaviorSource`. Hai hướng cùng `yes` và harness đọc được dòng trích dẫn của cả hai → `invalid / INTENDED_BEHAVIOR` | titles-391, pooltogether-64 (và M02, xem rủi ro) |
| `--include-docs` (lúc `repo add`) | Snapshot giữ README, KNOWN_ISSUES, `docs/*.md`. Không bao giờ giữ finding/report/cases.json (R2). Danh sách ghi trong `manifest.docs` | sukukfi-535, 391: cho `intentCheck` thứ để trích |
| `missingFunctionClaims` | Ingestion nhận claim về hàm contract không khai báo (`targetSource: missing_function`) | titles-M04 |
| (lúc chạy) `--model` mạnh hơn, `--poc` | Không đổi code | basin-123 |

Không làm: chạy 3 lần bỏ phiếu, tách nhãn kỹ thuật/nền tảng (titles-373).

## Kiểm offline (09/12, 0 token)

| Kiểm | Kết quả |
|---|---|
| `bun turbo typecheck` | 6/6 gói đạt |
| `bun turbo test --continue` | protocol 174, llm 50, schema 2, server 73, cli 84, core 1142: tất cả pass, trừ 1 fail. Fail là `disk-snapshot-e2e` (EACCES mkdir `/private`, đường dẫn macOS), có từ trước change |
| `bun run demo` | 4 kịch bản completed như cũ |
| `stress` | 100/100 run không crash, 0 vi phạm bất biến |
| Test mới | `core/test/judge/intent-context-checks.test.ts` (10 test). Thêm 4 test runner (TV4), 1 test ingestion, 1 test R2 `includeDocs`, 1 test manifest, mở rộng test protocol và CLI |
| Tắt cờ = như cũ | prompt, digest, tool `submit_verification` giống hệt. Chỉ bật `trustCheck` thì vẫn là v3, trust `unclear` vẫn ra agreed-valid |
| R2 `--include-docs` | Giữ `README.md`, `KNOWN_ISSUES.md`, `docs/a.md`, `docs/sub/b.md`. Loại `docs/findings/x.md`, `docs/judging.md`, `report.md`, `findings.md`, `finding/valid/*`, `cases.json`, `test/findings.md`, `other/c.md` |
| titles-M04 trên snapshot `titles` thật | report `Target: FeeManager.grantRoles`. Cờ tắt: `incomplete / target_not_found`. Cờ bật: `narrative_only`, target `FeeManager.grantRoles` |
| CLI `--mock` | `repo add --include-docs` in `Docs: README.md, docs/a.md` (`finding/valid/cases.json` bị deny). `run --mock` với cả 4 cờ: completed |

## Rủi ro cần đo khi live

- `intentCheck` có thể đánh rơi valid. sukukfi-M02 từng bị model ghi "intended lifecycle": bài này có thể từ unverified thành invalid. Luật đòi cả hai hướng đồng ý và đòi trích dẫn đọc được, nhưng vẫn phải đếm.
- Prompt v4 rộng hơn về trust: valid có điều kiện admin có thể thành disputed.

## Đề xuất đợt live (chưa chạy, chờ duyệt)

Model `ocg/glm-5.3-flash` như 08/12. Mỗi bài chạy 1 lần.

- **"off"** = mặc định CLI hiện tại (`trustCheck` on, cờ mới tắt).
- **"on"** = `--trust-unclear-blocks-valid --intent-check --missing-function-claims` trên snapshot tạo bằng `--include-docs`.

| Bộ | Bài | Run |
|---|---|---|
| A. Bài sai đã biết | sukukfi-535, sukukfi-M02, titles-391, pooltogether-64, basin-val-123, titles-M04 (bỏ titles-373: lỗi nhãn) | 6 × off/on = 12 |
| B. Dev mới, chưa thấy | 5 contest dev (wenwin, fjord, basin, pooltogether, titles), seed mới, loại các bài đã chọn 08/12; 2 valid + 2 invalid mỗi contest | 20 × off/on = 40 |
| Tổng | | **52 run** |

- Ước tính: 110–160k token/run (đợt 08/12 trung bình ~126k), nên tổng khoảng **5,7–8,3M token** (~6,6M).
- Bản rút gọn: B lấy 1+1 mỗi contest, còn 32 run, khoảng 4M token.
- Tuỳ chọn thêm: basin-123 chạy với model mạnh hơn hoặc `--poc`, +2 run.

## Kết quả live (09/12/2026)

> 52 run theo danh sách đã chốt, model `ocg/glm-5.3-flash`, Postgres tạm. Log: `.local/judge-intent-context-2026-12-08/` (`results.tsv`, `results.json`, `run-*.log`).
> Tổng **6,47M token**. 50 run thật; 2 run của titles-M02 bị CLI từ chối trước khi tạo run ("unsafe or malformed metadata", 0 token).
> "off" = mặc định CLI (`trustCheck` on). "on" = thêm `--trust-unclear-blocks-valid --intent-check --missing-function-claims` và snapshot `--include-docs`.

### Kết luận

- **Tập A (6 ca sai đã biết): đúng nhãn 2/6 ở off, 4/6 ở on.** Không còn invalid bị chấm valid ở on (off còn 1: sukukfi-535).
- **Tập B (20 bài mới):**
  - invalid bị chấm valid: 2 → 1;
  - valid giữ được: 8 → 7 (pooltogether-M01 rơi thành unverified);
  - không có valid nào ra invalid.
- **Luật `INTENDED_BEHAVIOR` chưa bắn lần nào.** Mọi ca hai hướng cùng `intendedBehavior: yes` đều đã là agreed-invalid, mà luật cố ý bỏ qua agreed-invalid (design §3). Phần cải thiện đến từ prompt v4 và từ docs: model tự kết luận blocked.
- `trustUnclearBlocksValid` cũng chưa đổi kết quả nào: không ca agreed-valid nào có trust `unclear`.
- Mẫu nhỏ, mỗi bài 1 lần, model dao động (basin-123 off: 08/12 ra unverified, 09/12 ra invalid). Chênh lệch 1 bài chưa đủ để kết luận chắc.

### Tập A

| Ca | Nhãn | off | on | Ghi chú on |
|---|---|---|---|---|
| sukukfi-535 | invalid | **valid** MEDIUM | invalid TRUSTED_ROLE_REQUIRED | v4: cả 2 hướng trust `yes` (admin đăng ký vault) |
| titles-391 | invalid | unverified | invalid BENIGN_MECHANICS | 2 hướng blocked, intent `yes` trích `README.md:84-86` |
| pooltogether-64 | invalid | unverified (disputed) | unverified (agreed-invalid) | intent `yes` cả 2 hướng, trích README:30-31; luật intent bỏ qua agreed-invalid, TV4 đòi guard |
| basin-val-123 | invalid | invalid | invalid | cả 2 chế độ đọc hết LUT lần này |
| sukukfi-M02 | valid | valid | valid | intent `unclear`, không bị rơi |
| titles-M04 | valid | unverified (ingestion) | unverified (agreed-invalid) | ingestion nhận `missing_function`; 2 hướng blocked |

### Tập B

| | off | on |
|---|---|---|
| Invalid (10) → valid (sai) | 2 (titles-157, wenwin-234) | 1 (titles-157) |
| Invalid → invalid | 3 (fjord-395, pooltogether-179, wenwin-484) | 3 (cùng bài) |
| Invalid → unverified | 4 (basin-36, fjord-671, pooltogether-205, titles-421) | 5 (thêm wenwin-234) |
| Invalid → run hỏng | 1 (basin-44, `schema_repair_exhausted`) | 1 (basin-44) |
| Valid (10) → valid | 8 | 7 |
| Valid → unverified | 1 (titles-M09, ingestion) | 2 (titles-M09; pooltogether-M01 inconclusive) |
| Valid → invalid | 0 | 0 |
| Valid bị từ chối input | 1 (titles-M02) | 1 (titles-M02) |
| `INTENDED_BEHAVIOR` | – | 0 |

- Ở on, wenwin-234 thành unverified không phải nhờ cờ: consensus vẫn agreed-valid, model tự trả invalid nên bị giữ lại thành unverified.
- titles-157 (invalid → valid MEDIUM) ở cả 2 chế độ: trust `no`, intent `no`. Không cờ nào chạm tới.
- Trích dẫn intent có lúc trỏ vào mã hoặc test (wenwin-484 trích `test/StakedTokenLock.t.sol`) và có lần là `file:0-0` (không resolve). Luật intent mà nhận agreed-invalid thì phải chặn trích dẫn trong test.

### Ước tính (0 token) nếu luật intent nhận cả agreed-invalid

Ca on có cả 2 hướng `yes`:
- pooltogether-64 → invalid (sửa thêm 1 ca A);
- titles-391, pooltogether-179, wenwin-484 → vẫn invalid (đổi reason code).

Không valid nào có `yes` ở cả 2 hướng. Đây là thay đổi code, cần duyệt.

### Đề xuất mặc định (chỉ đề xuất)

| Cờ | Đề xuất | Lý do |
|---|---|---|
| `trustUnclearBlocksValid` (kéo theo prompt v4) | Bật | Prompt v4 sửa sukukfi-535 và titles-391, không làm valid nào ra invalid |
| `intentCheck` | Bật, kèm sửa nhận agreed-invalid + bỏ trích dẫn trong test | Hiện chưa bắn lần nào; cái lợi đến từ prompt v4 |
| `missingFunctionClaims` | Bật | Có hại: không thấy. titles-M04 qua được ingestion nhưng chưa ra valid |
| `--include-docs` | Bật khi tạo snapshot | Model trích README ở 391 và 64; kiểm R2 sạch |

Còn lại cần hướng khác:
- titles-157, titles-M04 cần model mạnh hơn hoặc `--poc`;
- basin-44 hỏng vì model trả sai schema;
- titles-M02 bị từ chối input, cần xem riêng.

## Quyết định 09/12/2026

Pon chọn "Bật mặc định + sửa luật intent". Chỉ sửa code và test offline, không chạy live.

### Mặc định CLI mới

Default của schema và của `JudgeRunner` gọi thẳng vẫn `off`.

| Cờ | Mặc định CLI | Tắt bằng |
|---|---|---|
| `trustUnclearBlocksValid` (prompt v4) | on khi `trustCheck` on | `--no-trust-unclear-blocks-valid` (`--no-trust-check` cũng tắt nó) |
| `missingFunctionClaims` | on | `--no-missing-function-claims` |
| `repo add` nạp docs | on | `--no-include-docs` |
| `intentCheck` | **off** | bật bằng `--intent-check` |

`intentCheck` vẫn tắt vì luật vừa đổi và chưa có số liệu live sau khi sửa.

### Sửa luật intent

- Nhận cả consensus `agreed-invalid`: hành vi có chủ đích không cần guard trong mã.
- Không coi trích dẫn từ test hoặc mock là tài liệu (`test/`, `tests/`, `mocks/`, `Mock*.sol`, `*.t.sol`, `*.test.*`, `*.spec.*`).
- Ưu tiên đường dẫn khớp đúng một tệp. Trước đây `README.md` không resolve được khi repo có README lồng bên trong, vì khớp nhiều tệp.

### Ước tính lại trên 52 run (0 token)

Script: `.local/judge-intent-context-2026-12-08/recompute-intent.ts`.

| Run (on) | Hiện tại | Luật mới |
|---|---|---|
| pooltogether-64 (invalid) | unverified | **invalid INTENDED_BEHAVIOR** (sửa được) |
| titles-391 (invalid) | invalid BENIGN_MECHANICS | invalid INTENDED_BEHAVIOR |
| pooltogether-179 (invalid) | invalid BENIGN_MECHANICS | invalid INTENDED_BEHAVIOR |
| wenwin-484 (invalid) | invalid BENIGN_MECHANICS | không đổi (trích dẫn từ test bị loại) |

Không run valid nào có `intendedBehavior: yes` ở cả 2 hướng, nên không valid nào bị ảnh hưởng.

Nếu bật thêm `intentCheck`, tập A sẽ đúng 5/6 (titles-M04 vẫn unverified).

### Kiểm offline

- typecheck 6/6.
- Test: core 1145 pass, chỉ còn lỗi cũ `disk-snapshot-e2e`; cli 84, protocol 174, llm 50, server 73, schema 2 đều pass.
- Demo 4 kịch bản như cũ. Stress 100/100 không crash.
