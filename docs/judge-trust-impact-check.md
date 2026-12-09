# Kiểm cờ trustCheck / impactCheck của Judge

Change: `openspec/changes/judge-trust-and-impact-checks`. Plan: `.local/plans/ke-hoach-sua-judge-trust-impact.md`.

## Kiểm offline (07/12/2026, 0 token)

| Kiểm | Kết quả |
|---|---|
| `bun turbo typecheck` | 6/6 package đạt |
| protocol | 174 pass, 0 fail |
| core | 1125 pass, 2 skip, 1 fail: `disk-snapshot-e2e` (có từ trước, test ghi vào `/private` của macOS, bị `EACCES` trên Linux) |
| cli | 84 pass, 3 skip, 0 fail |
| llm | 50 pass, 0 fail |
| server | 73 pass, 1 skip, 0 fail |
| schema | 2 pass, 16 skip (không có Postgres), 0 fail |
| `bun run demo` | 6 kịch bản, kết quả như trước |
| stress | 100/100 run không crash, 0 vi phạm bất biến |

Test mới (`core/test/judge/trust-impact-checks.test.ts`, thêm vào `judge-runner.test.ts`, `protocol/test/run-config.test.ts`, `verdict.test.ts`, `cli-run.test.ts`):

| Nhóm | Nội dung |
|---|---|
| Hồi quy cờ off | prompt v2, digest prompt, tool `submit_verification`, parse và verdict y như cũ; model ghi thừa `trustedMisuse` cũng bị bỏ qua |
| Prompt v3 | bật cờ nào cũng ra v3, digest đổi; giữ "Never use blocked for"; không có từ attack/exploit |
| Parse | thiếu hoặc sai `trustedMisuse`/`actualImpact` → `unclear`; `actualSeverity` sai → bỏ qua |
| Trust | 1 hướng `yes` → `disputed`; 2 hướng `yes` → `TRUSTED_ROLE_REQUIRED` khi có `onlyOwner` trong dẫn chứng, không có thì unverified; model tự ghi code này không qua được |
| Impact | LOW/NONE/`none` → `IMPACT_OVERSTATED`; `lower` + MEDIUM → valid MEDIUM; `as_claimed`/`unclear`/thiếu → không đổi |
| Runner đầu-cuối | cờ off ghi `off` vào snapshot, không có `trustedMisuse` trong context; `impactCheck` on ra `IMPACT_OVERSTATED`; `trustCheck` on không có guard → unverified |

Chạy `--mock` qua CLI (snapshot 1 file, finding Sherlock-style):
- Có `--trust-check --impact-check`: note kết quả hai hướng có `trustedMisuse`, `actualImpact` (= `unclear` vì mock không trả), run completed.
- Không có cờ: note kết quả giống hệt trước change.

## Kiểm live (08/12/2026, glm-5.3-flash, 48 run, 6,06M token)

**Kết luận:** đạt cả 3 tiêu chí của plan §3.3 trên tập dev. Rủi ro chính: `impactCheck` làm rơi 1 bài valid của sukukfi (M02), vì model tự chấm impact là NONE.

**Quyết định 08/12 (Pon):** CLI bật `trustCheck` mặc định, tắt bằng `--no-trust-check`. `impactCheck` vẫn tắt và chờ thêm số liệu, vì cờ này làm rơi sukukfi-M02. Trust check sửa đúng 2 bài (wenwin-171, sukukfi-131) mà không làm rơi bài valid nào. Schema protocol và `JudgeRunner` gọi thẳng vẫn mặc định `off`.

| Tiêu chí §3.3 | Cờ off | Cờ on | Đạt? |
|---|---|---|---|
| (a) Invalid bị chấm valid, tập dev | 2/10 | 1/10 | đạt (giảm 50%) |
| (a) Invalid bị chấm valid, tính cả sukukfi | 5/14 | 2/14 | đạt (giảm 60%) |
| (b) Valid bị đánh rơi, tập dev | 1/10 | 1/10 (cùng bài titles-M04, run không vào được bước xác minh ở cả 2 cờ) | đạt |
| (b) Valid bị đánh rơi, tính cả sukukfi | 1/14 | 2/14 (thêm sukukfi-M02) | lệch 1 bài |
| (c) Run hỏng vì cờ mới | `validation_failed` 14 lần | 10 lần | đạt, 0 run hỏng |

Model có điền trường mới không: trong 28 run cờ on thì 27 run có kết quả hai hướng. `trustedMisuse` là `unclear` ở 2 run (basin-val-123, khi cả hai hướng incomplete; sukukfi-535). `actualImpact` và `actualSeverity` được điền ở cả 27 run.

### Tập chọn

Seed `random.Random(20261208)`. Luật chọn chốt trước khi chạy, ghi ở `.local/judge-trust-impact-2026-12-08/selection.json`. Thứ tự off/on xen kẽ. Không chạy lại run nào.

| Contest | Invalid | Valid |
|---|---|---|
| wenwin | 349, 171 | M01, M03 |
| fjord | 800, 487 | M02, M01 |
| basin | val-76, val-123 | H01, M02 |
| pooltogether | 64, 68 | M04, M07 |
| titles | 391, 373 | M04, M11 |

### Thay đổi do cờ

| Bài | Cờ off | Cờ on | Đúng hướng? |
|---|---|---|---|
| i-wenwin-171 | valid MEDIUM | invalid TRUSTED_ROLE_REQUIRED | đúng |
| i-basin-val-76 | valid MEDIUM | invalid IMPACT_OVERSTATED | đúng |
| i-pooltogether-68 | unverified | invalid IMPACT_OVERSTATED | đúng |
| i-wenwin-349 | unverified | invalid BENIGN_MECHANICS | đúng (đổi theo prompt v3, không do luật mới) |
| i-titles-373 | hết budget (context) | valid HIGH | sai |
| sukukfi-131 | valid | invalid TRUSTED_ROLE_REQUIRED | đúng |
| sukukfi-723 | valid | invalid IMPACT_OVERSTATED | đúng |
| sukukfi-535 | valid | valid MEDIUM (`trustedMisuse` = unclear) | vẫn sai |
| sukukfi-M02 (valid) | valid | unverified (backward ghi impact NONE) | sai |

Cột cờ off của sukukfi lấy từ đợt chạy 07/12. 10 bài valid của tập dev và các bài invalid không có trong bảng (fjord-487, fjord-800, basin-val-123, pooltogether-64, titles-391) cho cùng verdict ở cả hai cờ.

### Quan sát

- Ở titles-391 (invalid) và sukukfi-M02 (valid), hai hướng đã đồng ý valid và backward ghi impact LOW/NONE. Model tự trả verdict invalid, nhưng luật TV4 cũ giữ verdict lại thành unverified (vì không có consensus `agreed-invalid`). Luật mới chỉ đổi verdict valid. Nếu cho luật này nhận cả verdict invalid của model thì titles-391 sẽ đúng, nhưng M02 sẽ sai nặng hơn. Chưa sửa, cần đội quyết.
- sukukfi-535 vẫn ra valid: model ghi `trustedMisuse = unclear`, dù đường tấn công cần owner gọi `registerVault`.
- Token: off 2,37M, on 2,31M (20 run mỗi bên), sukukfi 1,38M. Cờ on không làm tốn thêm token.

Log thô ở `.local/judge-trust-impact-2026-12-08/`: `run-*.log`, `results.tsv`, `results.json`, `progress.txt`.

## Phân tích ca sai khi bật cờ (08/12, 0 token)

Có 7 run cờ on không khớp nhãn. Trong đó chỉ **1 ca invalid bị chấm valid mà nhãn đúng về kỹ thuật** (sukukfi-535) và **1 ca valid bị rơi do model** (sukukfi-M02). Năm ca còn lại do nhãn, do luật TV4 bảo thủ, hoặc do giới hạn của ingestion.

| Ca | Nhãn → Judge (cờ on / cờ off) | Model ghi gì | Luật | Nguyên nhân gốc |
|---|---|---|---|---|
| titles-373 | invalid → valid HIGH / hết budget | 2 hướng reachable/reconstructed, trust `no`, impact `as_claimed` HIGH: `mintBatch` chỉ thu phí cho 1 lần mint nhưng mint cho N người nhận | không luật nào áp | **(d) nhãn.** Cùng root cause với H-01 valid của contest. Bài bị Sherlock đánh `Excluded` / `Non-Reward` (báo cáo sơ sài, không PoC), không phải sai kỹ thuật |
| sukukfi-535 | invalid → valid MEDIUM / valid | trust `unclear` ở cả 2 hướng: "registering a vault that reverts is arguably off-intent but a healthy-then-broken vault needs no misuse" | luật trust cần cả 2 hướng `yes` (`verdict-policy.ts` `checkedVerdictDecision`); `unclear` không kích hoạt luật | **(b) prompt + thiếu ngữ cảnh.** KNOWN_ISSUES coi "admin mistakes" là invalid và trust gồm cả việc owner chọn vault để đăng ký. Prompt v3 chưa nói rõ trường hợp hợp đồng ngoài do admin đăng ký rồi trục trặc; README/KNOWN_ISSUES không có trong snapshot |
| sukukfi-M02 | valid → unverified / valid | backward: impact `none`, "intended ERC7540 Pending→Claimable→Claimed lifecycle"; model tự trả verdict invalid | consensus `agreed-valid` nên verdict invalid bị giữ lại thành unverified (`staticVerdictDecision`) | **(a) model lập luận sai**, có thể do biến động: cùng bài, run cờ off 07/12 ra valid. Câu hỏi về impact khiến model hạ impact |
| titles-391 | invalid → unverified / unverified | 2 hướng reachable; backward ghi `lower`/LOW và "documented intended behavior"; model trả invalid | như M02: không có `agreed-invalid` + guard nên không nhận invalid | **(c) luật TV4 bảo thủ.** "Thiết kế có chủ ý" không phải là guard trong mã, nên claim kiểu này không bao giờ ra invalid |
| pooltogether-64 | invalid → unverified / unverified | forward reachable (hàm view gọi được), backward blocked ("correct accounting") → `disputed` | disputed nên unverified | **(b)+(c).** Forward hiểu "reachable" là gọi được hàm, không phải claim đúng. Claim kiểu "thiếu tính năng" không có guard để chặn |
| basin-val-123 | invalid → unverified / unverified | cả 2 hướng incomplete: "~50 return branches, I could not read all of them" | inconclusive nên unverified | **(e) giới hạn đọc** (LUT dài), cộng (d): nhãn là "insufficient quality report" |
| titles-M04 | valid → unverified / unverified | không vào bước xác minh: ingestion `CLAIM_INCOMPLETE`, claim extraction `INSUFFICIENT_REPORT` (target `FeeManager.grantRoles` không có trong FeeManager) | không áp dụng | **(e) giới hạn ingestion.** Claim là thiếu hàm (kế thừa từ solady), mà resolver chỉ nhận hàm có thật trong contract |

Lưu ý khi đọc kết quả: unverified là chưa kết luận, không phải chấm sai thành valid. Với luật hiện tại, chỉ titles-373 và sukukfi-535 là invalid ra valid, và titles-373 đúng về kỹ thuật.

### 100% có khả thi không

Không, với Judge LLM chấm theo nhãn nền tảng. Các giới hạn cố hữu:
1. Nhãn mang tính chính sách: excluded vì chất lượng báo cáo, duplicate, known issue, admin mistake. Đúng/sai kỹ thuật không trùng hẳn với nhãn (titles-373, basin-123).
2. Biến động model: mỗi bài chỉ chạy 1 lần, đợt 05/12 đo được độ ổn định 19/20 (sukukfi-M02).
3. TV4 cố ý bảo thủ: invalid cần guard trong mã. Claim sai vì "thiết kế có chủ ý" hoặc "thiếu tính năng" vì thế chỉ ra được unverified (titles-391, pooltogether-64).

### Hướng có thể làm (chưa làm)

| Hướng | Kỳ vọng sửa | Rủi ro |
|---|---|---|
| Prompt v4: `trustedMisuse = yes` cả khi admin đăng ký hoặc cấu hình hợp đồng ngoài rồi hợp đồng đó trục trặc, và cả lỗi do admin nhầm | sukukfi-535 | dễ đánh rơi valid có điều kiện admin |
| Luật: trustCheck on và có hướng ghi `unclear` thì không cho ra valid | sukukfi-535 thành unverified | thêm unverified |
| Thêm trường `intendedBehavior` (trích tài liệu hoặc NatSpec); cả 2 hướng `yes` thì ra invalid `INTENDED_BEHAVIOR` | titles-391, pooltogether-64 | sukukfi-M02 sẽ thành invalid (tệ hơn unverified) |
| Đưa README/KNOWN_ISSUES vào snapshot cùng các trường mới | sukukfi-535, có thể cả 391 | lần thử 07/12 không có trường mới thì không đổi kết quả |
| Chạy 3 lần rồi bỏ phiếu | sukukfi-M02, các ca dao động | token ×3 |
| Model mạnh hơn | 535, M02, basin-123 (đọc hết LUT) | chi phí |
| Chạy PoC trong report (`--poc`) | basin-123 (PoC tự mâu thuẫn với claim) | phụ thuộc khung test |
| Ingestion nhận claim "thiếu hàm hoặc hàm kế thừa" | titles-M04 | đổi luật dựng claim |
| Đánh giá tách "đúng kỹ thuật" với "nhãn nền tảng" | titles-373 không còn tính là lỗi | cần gắn lại nhãn lý do reject |
