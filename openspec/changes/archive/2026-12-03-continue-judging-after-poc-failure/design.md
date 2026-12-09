# Design: PoC fail thì Judge vẫn chấm tiếp

## Luồng

```mermaid
flowchart LR
  V[Forge chạy PoC] --> P{passed?}
  P -- có --> T[execution_trace: passed] --> J[Model chấm]
  P -- không --> F{continueAfterPocFailure?}
  F -- tắt --> U[unverified / EXECUTION_FAILED<br/>như hiện nay]
  F -- bật --> T2[execution_trace: kết quả + lý do<br/>+ câu nhắc không chứng minh claim sai] --> J
```

## Quyết định

1. **Chỗ sửa nhỏ nhất**: trong `runStages`, ở nhánh `executed.outcome !== "passed"`. Khi cờ bật, trả `{ kind: "passed", ..., trace: <trace thất bại> }`. Bước sau (`stageEvidence`) đã biết cách đưa trace qua bộ lọc secret, cắt độ dài và ghi thành item `execution_trace`, nên không cần đường mới. Tên `kind: "passed"` nghĩa là "qua được các stage", không phải PoC pass. Mình sẽ ghi chú thích ở chỗ đó cho rõ.
2. **Trường hợp `executed === undefined`** (lỗi hạ tầng trước khi có kết quả) vẫn dừng như cũ, vì không có gì để làm bằng chứng.
3. **Nội dung trace thất bại** (do `contest-poc.ts` tạo):
   ```
   Foundry ran the submitted PoC LotteryTestCustom.testExploit in test/HarnessPoc.t.sol: assertion_failed.
   Forge reason: <reason của test, hoặc tối đa 6 dòng lỗi build>
   A PoC that does not pass does not show the claim false; judge the claim from the source.
   ```
   Đường dẫn thư mục tạm được thay bằng `<workspace>`. Trace của fixture tổng hợp (`foundry-fixture.ts`) giữ nguyên.
4. **Verdict sau khi chấm**: model có thể ra valid, invalid hoặc unverified như bình thường. Bằng chứng runtime (`runtimeEvidence`) vẫn chỉ ghi cho `passed`/`assertion_failed`, như hiện tại.
5. **Cờ (R1)**: `continueAfterPocFailure` trong `RunConfigSnapshotSchema`, `z.boolean().default(false)` để snapshot cũ đọc ra đúng hành vi cũ. CLI đặt `true` khi có `--poc`, trừ khi có `--poc-stop-on-failure`. Cờ đi vào config digest, nên hai cách chạy là hai profile khác nhau.

## Rủi ro

- Model có thể hiểu sai "PoC fail" thành "finding sai". Câu nhắc trong trace và prompt v2 đều nói ngược lại. Mình sẽ kiểm bằng một run offline có provider kịch bản. Kiểm bằng model thật cần duyệt live.
- Lỗi build có thể chứa đường dẫn host. Cách xử lý: thay thư mục tạm bằng `<workspace>`, sau đó trace vẫn đi qua bộ lọc secret.

## Kiểm (0 token)

- Unit test: cờ tắt thì kết quả `EXECUTION_FAILED` như cũ; cờ bật thì có item `execution_trace` chứa lý do, model kịch bản được gọi, và verdict là verdict của model.
- Chạy `run --finding M04.md --snapshot wenwin --poc --mock` (bản viết lại dạng Target/Root cause/Impact) để thấy run đi tiếp sau khi PoC fail.
