# Design: judge-read-window-and-no-progress

## Quyết định

### 1. Cửa sổ endLine nằm ở lớp registry của run
- `withEndLineWindow(registry, toolOutputMaxLines)` bọc registry trong `runTools` (`run-stages.ts`), trước khi thêm tool submission.
- Tham số model gửi được giữ nguyên trong `tool.requested`/`tool_request`. Registry nhận `startLine = max(1, endLine - N + 1)`. Kết quả mang `lineRange` thật, nên trace vẫn đúng với cái đã đọc.
- `N` là `policy.toolOutputMaxLines`: cửa sổ vừa khít phần context engine hiển thị, nên không bị cắt.
- Chỉ áp khi có `endLine` nguyên ≥ 1 và không có `startLine`. Mọi trường hợp khác đi thẳng qua.
- Mô tả `read_file` thêm một câu khi cờ bật. Takeover dựng lại cùng definitions, nên digest ổn định.

### 2. no_progress ép trả lời một lần mỗi run
- Ở đầu vòng lặp `judge-runner.ts`: nếu điều kiện dừng là `no_progress_detected`, cờ bật và run chưa dùng lượt này, thì streak đặt lại và bước kế nhận `forceAnswer: true`.
- `judge-step.ts`: `forceAnswer` làm `directionForced` (hướng đang chờ) hoặc `verdictForced` (pha verdict) đúng, hoặc ép bước theo prompt max-steps khi không ở pha nào. Tool bị tắt và dùng lại prompt giới hạn sẵn có.
- Mỗi run chỉ một lần, để model lặp mãi vẫn kết thúc được. Lượt đã dùng không được ghi vào trace: takeover giữa chừng sẽ cho thêm một lượt. Chấp nhận được vì takeover hiếm và vẫn bị chặn bởi các limit khác.
- `no_progress` vẫn được ghi vào observedLimits (telemetry).

### 3. Mặc định
Schema, `JudgeRunner` gọi thẳng và CLI đều để `off` cho tới khi có số liệu live.

## Rủi ro

- Cửa sổ kết thúc ở `endLine` có thể không phải ý model khi nó muốn "từ đầu tới endLine". Với file dài, cách cũ vốn chỉ hiện 50 dòng đầu, nên không mất gì so với hiện tại.
- Bước ép trả lời có thể ra kết quả `incomplete`. Như vậy vẫn tốt hơn kết thúc không verdict.

## Cập nhật 10/12: bỏ cờ A

Sau khi gộp PR #16 (`toolOutputMaxLines` 2000, kết quả tool vào history nguyên vẹn), một lời gọi `read_file` chỉ có `endLine` đã thấy đủ dòng 1..endLine. Cửa sổ của cờ A khi đó trùng với cách đọc cũ, nên cờ thừa. Đã bỏ `readEndLineWindow` khỏi code, schema, CLI và test (change `judge-backlog-fixes`). Chỉ còn cờ B.
