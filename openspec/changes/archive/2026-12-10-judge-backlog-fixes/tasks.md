# Tasks

Pon bảo làm ngày 09/12/2026 (UTC). Kiểm offline; chạy live cần duyệt. Không commit khi Pon chưa bảo.

## 1. Cờ (R1)

- [x] 1.1 Protocol `intentSourceNamesTarget`, `directionRepairHint` (mặc định `off`); core run-config, `VerificationChecks`, snapshot của run; CLI `--intent-source-names-target`, `--direction-repair-hint`. Bằng chứng: test protocol, test runner (snapshot), test CLI.

## 2. Hành vi

- [x] 2.1 `directionRepairHint` trong `judge-step.ts`. Bằng chứng: unit test (verdict/không verdict, forward/backward); test runner (bật thì có thông báo dạng JSON, tắt thì thông báo cũ).
- [x] 2.2 `spansNameTarget` và áp trước `concludeDirection`. Bằng chứng: unit test dạng M02 (nguyên tắc chung ra false) và dạng M04 (có nhắc FeeManager ra true, giới hạn đã ghi); test runner (dòng không nhắc tên thì luật intent bị bỏ qua, có nhắc thì vẫn INTENDED_BEHAVIOR).
- [x] 2.3 Regex kiểm metadata `:(?!:)`. Bằng chứng: unit test `TitlesCore::createEdition`; quét contest-dataset (50 xuống 43).
- [x] 2.4 Bỏ `readEndLineWindow`; cập nhật change `judge-read-window-and-no-progress`.

## 3. Kiểm

- [x] 3.1 typecheck 6/6, test (chỉ còn lỗi cũ `disk-snapshot-e2e`), demo, stress, `openspec validate`.
- [x] 3.2 Đợt 10 ca ở cửa sổ 200k, bật hai cờ mới: đúng nhãn 6/11 (đợt 32k là 3/10). Kết quả ở `docs/judge-reports/read-file-no-progress-check.md`.
- [x] 3.3 Bật mặc định ở CLI (`--no-direction-repair-hint`, `--no-intent-source-names-target`). Bằng chứng: test CLI.
