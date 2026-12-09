# Tasks

Pon gõ "apply intent docs" (09/12/2026 19:53 UTC). Đã implement và kiểm offline. Không commit khi Pon chưa bảo.

## 1. Cờ (R1)
- [x] 1.1 Protocol, core, `VerificationChecks` `intentDocsOnly` (mặc định `off`); CLI `--intent-docs-only`; snapshot của run. Bằng chứng: test protocol, test runner, test CLI.

## 2. Hành vi
- [x] 2.1 Hạ `yes` thành `unclear` khi không phải mọi span đều là docs, cùng khối với `intentSourceNamesTarget`. Bằng chứng: unit test (README giữ, `.sol` hạ, trộn README và `.sol` hạ, không có span thì hạ); test runner bật/tắt.

## 3. Kiểm
- [x] 3.1 typecheck, test, demo, stress, `openspec validate`.
- [ ] 3.2 Đo 6 ca (script `.local/intent-docs-2026-12-10/run.sh`) có `yes` ở cửa sổ 200k (khoảng 1,0–1,2M token, chờ duyệt). Đã đo 2 lần bật và 2 lần tắt: 6/12 so với 7/12, chưa rõ. Chưa tick: cần đo trên tập val.
