# Proposal: Judge không chấm valid khi lỗi cần vai trò tin cậy hoặc impact bị thổi phồng

> Trạng thái: Pon đã duyệt plan (07/12/2026) và bảo tạo change rồi implement. Chỉ kiểm offline. Chạy live cần duyệt riêng.
> Plan gốc: `.local/plans/ke-hoach-sua-judge-trust-impact.md`.

## Why

Trên sukukfi có 3 trong 4 bài invalid bị chấm valid/HIGH (131, 535, 723, log 07/12, glm-5.3-flash). Thêm `KNOWN_ISSUES.md` vào snapshot cũng không đổi kết quả. Đọc mã thấy ba nguyên nhân:

1. Prompt hướng v2 bảo model không được coi việc tin admin là điều chặn đường tấn công (`blocked`). Model vì thế kết luận "điều kiện admin thỏa được" (bài 535).
2. Kết quả hai hướng chỉ có `reachability`/`reconstruction` và `explanation`. Không có trường nào về vai trò tin cậy hay impact, nên luật TV4 không có gì để dựa vào.
3. Không có luật nào hạ verdict khi impact thật thấp hơn impact report nêu (bài 723: model tự ghi tiền không bị khoá, nhưng vẫn kết luận MEDIUM).

## Phục vụ câu hỏi nghiên cứu nào

RQ1 (precision của Judge). Judge cũng là bước kiểm chứng của Audit Mode, nên bớt valid sai ở Judge thì bớt finding sai ở Audit.

## What Changes

1. **Prompt hướng v3** (`forward-verification.v3`, `backward-verification.v3`). Giữ nguyên luật `blocked` chỉ dành cho check có trong mã. Hai hướng thêm `trustedMisuse` (`yes`|`no`|`unclear`, kèm tên vai trò và dòng modifier trong explanation). Hướng backward thêm `actualImpact` (`as_claimed`|`lower`|`none`) và `actualSeverity` (`HIGH`|`MEDIUM`|`LOW`|`NONE`) theo một thang mức độ chung.
2. **Luật TV4 mới**, mỗi luật có cờ riêng (R1):
   - `trustCheck=on`: cả hai hướng `yes` → `invalid / TRUSTED_ROLE_REQUIRED`, chỉ nhận khi dẫn chứng có check vai trò (`citesGuard`). Chỉ một hướng `yes` → consensus `disputed`, không bao giờ ra valid.
   - `impactCheck=on`: `actualSeverity` LOW/NONE (hoặc `actualImpact=none`) → `invalid / IMPACT_OVERSTATED`. `lower` nhưng còn HIGH/MEDIUM → giữ valid, `severity` lấy theo `actualSeverity`.
3. **Cờ `trustCheck`, `impactCheck`** (`off`|`on`) trong config run, snapshot cũ đọc ra `off`. CLI: `trustCheck` mặc định `on` (tắt bằng `--no-trust-check`), `impactCheck` mặc định `off` (bật bằng `--impact-check`). Quyết định ngày 08/12 sau đợt kiểm live (xem design §Quyết định 8).
4. Hai reason code invalid mới chỉ harness đặt: `TRUSTED_ROLE_REQUIRED`, `IMPACT_OVERSTATED`.

## Không làm

- Không sửa `judge-system.v2`. Luật nằm ở TV4 nên giữ được so sánh off/on sạch.
- Không tự đưa README hay `KNOWN_ISSUES.md` vào snapshot.
- Không sửa nhánh PoC (Tier 1). Không đổi nhãn hay dataset.
- Không chạy model thật.

## Capabilities

### Modified

- `judge-run-lifecycle`: prompt hướng v3 theo cờ, luật trust và impact, hai reason code mới.
- `cli-run-entrypoint`: `--no-trust-check` (trust check bật mặc định), `--impact-check`.

## Ảnh hưởng

- `packages/core/src/prompts/` (2 prompt v3), `judge/bidirectional-verifier.ts`, `judge/verdict-policy.ts`, `judge/structured-output.ts`, `judge/adjudication-step.ts`, `runner/judge-step.ts`, `runner/judge-runner.ts`, `runner/run-stages.ts`, `runner/run-config.ts`.
- `packages/protocol` (cờ, reason code), `packages/cli` (cờ CLI).
- Cờ off: prompt, digest prompt, tool schema và verdict giữ y như cũ. Config digest của run mới có thêm hai trường `off` (R1).
