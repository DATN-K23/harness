# Tasks

Pon bảo bắt đầu ngày 07/12/2026. Chỉ kiểm offline, không gọi model thật, không commit khi Pon chưa bảo.

## 1. Prompt và parse

- [x] 1.1 `forward-verification.v3.txt`, `backward-verification.v3.txt`; thêm tên vào `prompts/index.ts`. Bằng chứng: test prompt v3 chứa trường mới, giữ "Never use blocked for", không có từ attack/exploit.
- [x] 1.2 `bidirectional-verifier.ts`: chọn v2/v3 theo cờ, parse trường mới (thiếu → `unclear`), digest theo bản dùng. Bằng chứng: unit test.

## 2. Luật

- [x] 2.1 `decideConsensus`: trustCheck on và đúng 1 hướng `yes` → `disputed`. Bằng chứng: unit test.
- [x] 2.2 `verdict-policy.ts` `checkedVerdictDecision`: TRUSTED_ROLE_REQUIRED, IMPACT_OVERSTATED, hạ severity. `judge-step.ts` dùng cho verdict của model và verdict dựng từ consensus. Bằng chứng: unit test đủ tổ hợp, test runner đầu-cuối.
- [x] 2.3 `structured-output.ts`: `submit_verification` thêm trường mới khi dùng v3. Bằng chứng: unit test.

## 3. Cờ (R1)

- [x] 3.1 Protocol: `trustCheck`, `impactCheck` trong config run (snapshot cũ → `off`), 2 reason code mới, loại khỏi schema submission. Bằng chứng: test schema.
- [x] 3.2 Core run-config, `judge-runner.ts`, `run-stages.ts`, `adjudication-step.ts`; CLI `--trust-check`, `--impact-check` (lúc đầu mặc định off). Bằng chứng: test runner ghi cờ vào snapshot, test CLI.

## 4. Kiểm

- [x] 4.1 `bun turbo typecheck`, `bun turbo test`, demo, stress.
- [x] 4.2 Chạy `--mock` qua CLI với hai cờ bật và tắt.
- [x] 4.3 Ghi `docs/judge-reports/judge-trust-impact-check.md` phần kiểm offline.
- [x] 4.4 Live bản gọn 48 run (08/12, 6,06M token), kết quả ở `docs/judge-reports/judge-trust-impact-check.md`.
- [x] 4.5 Mặc định CLI theo quyết định 08/12: `trustCheck` on (`--no-trust-check` để tắt), `impactCheck` off. Bằng chứng: test CLI.
