# CLI Run Entrypoint Delta

## ADDED Requirements

### Requirement: Cờ kiểm intent, trust unclear, hàm thiếu và tài liệu của snapshot
Từ 09/12/2026, `run --finding` SHALL bật `trustUnclearBlocksValid` mặc định khi `trustCheck` bật (với `--no-trust-check` cờ này SHALL là `off`), và SHALL bật `missingFunctionClaims` mặc định. `--no-trust-unclear-blocks-valid` và `--no-missing-function-claims` SHALL tắt từng cờ; các cờ dương SHALL vẫn được nhận và không đổi gì. `intentCheck` SHALL tắt mặc định và bật bằng `--intent-check`. Giá trị các cờ SHALL được ghi vào config của run (R1). Default của schema config (snapshot cũ) và của `JudgeRunner` gọi thẳng SHALL vẫn là `off`. `repo add` SHALL nạp tài liệu công khai mặc định (`includeDocs`), SHALL tắt nó khi có `--no-include-docs`, và SHALL in dòng `Docs:` khi có tài liệu được nhận.

#### Scenario: Mặc định
- **WHEN** người dùng chạy `run --finding f.md --snapshot s`
- **THEN** config run ghi `trustCheck: on`, `trustUnclearBlocksValid: on`, `missingFunctionClaims: on`, `intentCheck: off`, và hai hướng dùng prompt v4

#### Scenario: Tắt các cờ mới
- **WHEN** người dùng chạy `run --finding f.md --snapshot s --no-trust-unclear-blocks-valid --no-missing-function-claims`
- **THEN** config run ghi hai cờ là `off` và hai hướng dùng prompt v3 như trước

#### Scenario: Tắt trust check
- **WHEN** người dùng chạy `run --finding f.md --snapshot s --no-trust-check`
- **THEN** config run ghi `trustCheck: off` và `trustUnclearBlocksValid: off`

#### Scenario: Snapshot có tài liệu mặc định
- **WHEN** người dùng chạy `repo add ./repo --include-root src`
- **THEN** snapshot có thêm README, KNOWN_ISSUES và `docs/*.md`, và output in dòng `Docs:`; với `--no-include-docs` thì chỉ có `src`
