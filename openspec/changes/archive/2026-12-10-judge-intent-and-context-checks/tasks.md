# Tasks

Pon bảo bắt đầu ngày 08/12/2026. Chỉ kiểm offline, không gọi model thật, không commit khi Pon chưa bảo.

## 1. Cờ và protocol (R1)

- [x] 1.1 `trustUnclearBlocksValid`, `intentCheck`, `missingFunctionClaims` trong config run, mặc định `off`. Reason code `INTENDED_BEHAVIOR` không có trong schema submission. `TargetSource` thêm `missing_function`. Bằng chứng: test protocol (snapshot cũ đọc ra off, digest off/on khác nhau).
- [x] 1.2 Core run-config, `judge-runner.ts` (ghi snapshot), `run-stages.ts` (truyền `missingFunctions`). Bằng chứng: test runner ghi cờ.

## 2. Prompt v4 và luật

- [x] 2.1 `forward/backward-verification.v4.txt`: trust rộng hơn, nghĩa của reachable, `intendedBehavior`. Không có từ attack/exploit. Bằng chứng: unit test.
- [x] 2.2 `bidirectional-verifier.ts`: chọn v4/v3/v2, parse trường intent (thiếu → `unclear`, source rỗng thì bỏ), luật `trustUnclearBlocksValid` trong `decideConsensus`. Bằng chứng: unit test, tắt cờ thì như cũ.
- [x] 2.3 `structured-output.ts`: thêm trường intent vào tool khi dùng v4. Bằng chứng: unit test.
- [x] 2.4 `readCitedSpans`, `composeIntentVerdict`, luật trong `judge-step.ts`. Bằng chứng: unit test resolve/không resolve, 3 test runner (bật, trích dẫn hỏng, tắt cờ).

## 3. Ngữ cảnh

- [x] 3.1 `SnapshotManager` `includeDocs`, `manifest.docs` (validate, serialize). Bằng chứng: test R2 (finding/, report, cases.json, test/findings, docs/judging bị loại), test manifest.
- [x] 3.2 `resolveMissingFunction` và fallback trong `SnapshotIngestion`. Bằng chứng: unit test kiểu titles-M04, test ingestion bật/tắt, kiểm offline trên snapshot `titles` thật.
- [x] 3.3 CLI: `--trust-unclear-blocks-valid`, `--intent-check`, `--missing-function-claims` (mặc định tắt), `repo add --include-docs` (in dòng `Docs:`). Bằng chứng: test parse CLI, chạy thử `--mock`.

## 4. Kiểm

- [x] 4.1 `bun turbo typecheck`, `bun turbo test`, demo, stress. Lỗi `disk-snapshot-e2e` (EACCES `/private`) có từ trước.
- [x] 4.2 `docs/judge-reports/judge-intent-context-check.md`: viết phần offline, phần live để trống.
- [x] 4.3 Chạy live 52 run (Pon duyệt 09/12), 6,47M token. Kết quả trong `docs/judge-reports/judge-intent-context-check.md`.

## 5. Quyết định 09/12 (Pon chọn "Bật mặc định + sửa luật intent", chỉ offline)

- [x] 5.1 CLI: mặc định bật `trustUnclearBlocksValid` (theo `trustCheck`), `missingFunctionClaims`, `repo add` nạp docs. Thêm `--no-trust-unclear-blocks-valid`, `--no-missing-function-claims`, `--no-include-docs`. `intentCheck` vẫn tắt. Bằng chứng: test CLI.
- [x] 5.2 Luật intent nhận cả `agreed-invalid`. `readCitedSpans` loại test/mock và ưu tiên đường dẫn đúng. Bằng chứng: unit test và test runner (agreed-invalid ra INTENDED_BEHAVIOR; cờ tắt vẫn cần guard).
- [x] 5.3 Ước tính lại trên 52 run (`.local/judge-intent-context-2026-12-08/recompute-intent.out`): pooltogether-64 sửa được, không valid nào bị ảnh hưởng.
- [x] 5.4 typecheck 6/6. Test chỉ còn lỗi cũ `disk-snapshot-e2e`. Demo, stress đạt.
