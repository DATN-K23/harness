# CLI Run Entrypoint Delta

## ADDED Requirements

### Requirement: Cờ trust check và impact check cho run --finding
`run --finding` SHALL bật `trustCheck` mặc định và SHALL tắt nó khi có `--no-trust-check`. `run --finding` SHALL để `impactCheck` tắt mặc định và SHALL bật nó khi có `--impact-check`. `--trust-check` SHALL vẫn được nhận và không đổi gì. Giá trị của hai cờ SHALL được ghi vào config của run (R1). Default của schema config (snapshot cũ) và của `JudgeRunner` gọi thẳng SHALL vẫn là `off`.

#### Scenario: Mặc định
- **WHEN** người dùng chạy `run --finding f.md --snapshot s`, không có cờ nào
- **THEN** config run ghi `trustCheck: on` và `impactCheck: off`, và hai hướng dùng prompt v3

#### Scenario: Tắt trust check, bật impact check
- **WHEN** người dùng chạy `run --finding f.md --snapshot s --no-trust-check --impact-check`
- **THEN** config run ghi `trustCheck: off` và `impactCheck: on`

#### Scenario: Tắt cả hai cờ
- **WHEN** người dùng chạy `run --finding f.md --snapshot s --no-trust-check`
- **THEN** config run ghi hai cờ là `off`, và prompt, tool và verdict giống hệt trước change
