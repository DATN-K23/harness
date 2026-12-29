# Design: audit-b1-goal-generation

## Phạm vi các quyết định của B1 (11.1–11.7)

Các mục này chỉ mô tả B1 ở phiên bản bàn giao `ba86098`. Mục 11.1–11.5 liên quan đến cấu hình và hành vi của B1. Mục 11.6–11.7 ghi nhận vị trí mã nguồn và tên thay đổi trong OpenSpec. Việc B1 dùng cấu hình model chung không biến các lựa chọn này thành mặc định của cả Phase 1.

Ngày 27/12/2026, Nguyễn Lê Thế Vinh chốt 11.1–11.5 theo cấu hình hiện có tại `ba86098`. Quyết định áp dụng riêng cho B1, giữ nguyên mã nguồn và không phụ thuộc mốc kết thúc Phase 1. Thế Vinh phụ trách hai đợt thực nghiệm 5.3 và 5.4.

| # | Câu hỏi | Chọn (default) | Cờ |
|---|---|---|---|
| 11.1 | Constructor làm điểm vào | tắt | `includeConstructors=false` |
| 11.2 | Ngôn ngữ `question`/`action` | tiếng Anh | `goalLanguage=en` |
| 11.3 | Model B1 | Dùng cấu hình môi trường chung của Harness. Tên model thực tế được ghi trong `producer.model`, không cố định một tên model trong quyết định này. | `MODEL_NAME` |
| 11.4 | Trần | `maxEntries 8 / maxGoalsPerEntry 3 / maxGoalsTotal 10` | 3 cờ cùng tên |
| 11.5 | Dạng reply | JSON text, `toolsDisabled: true`, hỏi lại tối đa 1 lần | `maxRepairAttempts=1` |
| 11.6 | Chỗ scorer | `packages/core/src/eval/audit-goal-score.ts` | — |
| 11.7 | Tên change | `audit-b1-goal-generation` | — |

## Luồng

```
cards.json (+graphs.json)
  -> chọn hàm (Function + Coverage)  -> dựng luồng (Flow)
  -> mục tiêu E-NN / FLOW-NN
  -> mỗi mục tiêu: tách bước (1 call) -> sinh goal (1 call)
  -> bỏ trùng -> chia trần (vòng tròn, contract chưa có goal trước, luồng <= flowGoalShare)
  -> goals.json (GoalsFileSchema + checkAuditArtifactLinks phải sạch) + trace/goal/
```

## Đánh đổi

- **Chọn hàm bằng luật, không bằng model.** Rẻ, lặp lại được, giải thích được (`reasons` trong trace). Đổi lại có thể bỏ sót hàm ghi state "lạ"; scorer có `selectionCeiling` để đo trần này.
- **Ghi state qua bao đóng `calls` (độ sâu 3).** Bắt được hàm public chỉ gọi helper internal ghi state (vd wenwin `claimWinningTickets`).
- **Điểm cộng ghi state chung:** code cộng khi biến được ≥2 hàm điểm vào ghi (tức có ≥1 điểm vào khác), plan viết "≥2 điểm vào khác". Chọn ≥1 vì fixture wenwin cho thấy cặp `executeDraw`/`onRandomNumberFulfilled` chỉ chia nhau 1 biến. Đây là lệch có chủ ý so với plan.
- **Flow không có hop limit, chỉ có `flowTokenCap`** (Hop limit bị Pon loại trong sơ đồ). Lời gọi qua interface `ILottery.x` được nối về hàm thật khi chỉ có đúng 1 contract cài đặt.
- **Bước của luồng neo trong hàm đầu luồng** (không có `file` trong `ExecutionStep`), hàm khác ghi trong `calls`; file thật nằm trong trace.
- **Lint từ đánh giá** (`neutralLint`) trên `action`: tránh để B1 "đoán lỗi" làm lệch B3. Bật mặc định, tắt được.
- **Thứ tự cố định**: kết quả không phụ thuộc `concurrency` hay thứ tự card trong file (test chứng minh).
- **Lỗi một mục tiêu không làm hỏng cả khâu**: provider lỗi / reply sai sau khi hỏi lại / hết trần token thì bỏ mục tiêu, ghi `targetsSkipped`, `truncated`.

## R2 (không lộ nhãn)

- `runGoalStage` chỉ nhận card/graph; CLI `audit-goal` không có tham số nào trỏ tới dataset.
- `assertCodeOnlyCards` dừng nếu card đến từ `finding(s)/`, `report(s)/`, `cases.json`, `CASES_LOG.md`, `meta.json`.
- Test kiểm mọi request gửi model không chứa `target_entrypoint`, `required_functions`, `expected_root_cause`, `assumptions`.
- `parseGoalEvalCases` bỏ qua mọi trường ngoài `id`, `target_entrypoint`, `required_functions`.

## Hai mốc báo cáo thực nghiệm

[Phiếu kết quả B1](../../../../docs/audit/b1-phase-1.md) dùng Fjord làm mẫu đối chiếu với Card và Graph ở mục 5.3. Mục 5.4 ghi nhận đánh giá riêng trên tập dev. Ngày 28/12/2026 đã ghi nhận 6 contest, bao gồm Fjord, với 3 kết quả đầy đủ và 3 một phần. Cả sáu lần chạy đều là B1 độc lập. Bộ Graph Fjord tại `5d95843` chỉ được kiểm tra riêng. Chưa có xác nhận tiếp nhận từ B2.

### Ước tính cũ trên fixture Wenwin

8 hàm + 3 luồng = 11 mục tiêu, 22 lượt model, khoảng 93k token. Đây là ước tính trước thực nghiệm. Lần chạy Wenwin trong mục 5.4 ghi nhận 28 lượt gọi và 220.747 token.
