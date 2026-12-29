# Design: judge-intent-docs-only

## Quyết định

### 1. Chỗ áp
Áp trong cùng khối của `intentSourceNamesTarget` ở `judge-step.ts`, ngay sau khi parse kết quả hướng. Chỉ đọc spans một lần (`readCitedSpans`) rồi áp từng luật theo cờ. Luật mới chỉ cần `filePath` của các span.

```ts
const docsOnly = spans.length > 0 && spans.every((span) => DocExtensions.test(span.filePath))
if (intentDocsOnly === "on" && !docsOnly) answered = { ...answered, intendedBehavior: "unclear" }
```

### 2. Tiêu chí docs
- `/\.(?:md|markdown|txt|rst|adoc)$/i`. File test và mock vốn đã bị `readCitedSpans` loại.
- Dùng "mọi span là docs" chứ không phải "có ít nhất một span là docs". Nếu một hướng trích cả README lẫn đoạn code, phần code không được tính là bằng chứng ý đồ, và README đi kèm có thể chỉ là phụ.
- Không nhận NatSpec. Đổi lại sẽ mất trường hợp comment code ghi ý đồ thật (vd `WellUpgradeable.sol:53-59` ở basin-44). Đây là đánh đổi có chủ ý: comment nằm cạnh chính đoạn code bị báo lỗi.

### 3. Tương tác với `intentSourceNamesTarget`
Hai luật độc lập, cùng hạ về `unclear`. Bật cả hai nghĩa là docs phải vừa là file docs vừa nhắc tên đích. Bản thân `intentDocsOnly` đã chặn sukukfi-M02 (200k). Tên đích chặn sukukfi-M02 (32k, KNOWN_ISSUES chung chung). Không luật nào chặn titles-M04.

### 4. Ảnh hưởng dự kiến (theo 12 run có `yes`)
| Ca | Nguồn | Có cờ | Dự kiến |
|---|---|---|---|
| sukukfi-M02 (200k) | code 790-812 | hạ `unclear` | có thể từ unverified lên valid (đúng nhãn) |
| titles-M04 (200k) | README:34-38 | giữ `yes` | **không đổi** (vẫn invalid, sai) |
| basin-44 (200k) | code `WellUpgradeable.sol:58-63` | hạ `unclear` | consensus vẫn agreed-invalid (cả hai blocked), verdict invalid nhiều khả năng giữ nguyên; cần đo |
| pooltogether-179 | code `PrizeVault.sol` | hạ `unclear` | như basin-44 |
| basin-36 | code `Stable2.sol` | hạ (tên đích đã hạ một phần) | không đổi (disputed) |
| titles-391 | README:84-86 | giữ | không đổi |
| wenwin-484 | test file | đã bị loại khỏi spans nên hạ | consensus không đổi; cần đo |

Hiện `intentCheck` tắt mặc định, nên chưa run invalid nào đúng nhờ luật INTENDED_BEHAVIOR. Các ca invalid trên đúng nhờ consensus agreed-invalid. Hạ `yes` xuống `unclear` chỉ đổi điều model đọc ở pha verdict, không đổi consensus. Rủi ro mất ca đúng là thấp nhưng phải đo.

## Đo
6 ca có `yes`: sukukfi-M02, titles-M04, basin-44, pooltogether-179, titles-391 (titles-docs), wenwin-484. Chạy ở cửa sổ 200k, bật `intentDocsOnly` cùng hai cờ của `judge-backlog-fixes`. Ước tính khoảng 1,0–1,2M token (trung bình khoảng 170k mỗi run ở 200k). So verdict với đợt 200k.

## Kết quả đo (10/12)
Mỗi ca chạy 2 lần bật và 2 lần tắt. Đúng nhãn: bật 6/12, tắt 7/12. Cờ chỉ hạ intent 1 lần trong 12 run bật, và nhiễu giữa các lần chạy lớn hơn độ chênh, nên chưa kết luận được. Giữ tắt mặc định, giữ change mở. Chi tiết ở `docs/judge-reports/judge-intent-docs-only-check.md`.

## Kết quả đo trên tập val (28/12/2026)
Chạy ghép cặp 20 ca val × 3 lần cho bật và tắt cờ (`ocg/glm-5.3-flash`, cửa sổ 200k, snapshot sạch `val-decent-clean`): bật 0/20 bỏ phiếu (3/60 run), tắt 2/20 (8/60). Cả hai nhánh có 34/60 run `schema_repair_exhausted` do model hiện trả reasoning dài chạm trần output 2048 token; cờ không kích hoạt lần nào. Rà bản val 10–11/12 (tắt cờ): chỉ 3/60 run có `intendedBehavior: yes`, cả 3 đều trích `.sol` và vốn đã ra `invalid` đúng nhãn; 57 run còn lại cờ không thể đổi kết quả. **Kết luận: không có bằng chứng cải thiện; giữ `intentDocsOnly` tắt mặc định và đóng change.** Chi tiết ở [báo cáo validation ngày 28/12](../../../../docs/judge-reports/judge-intent-docs-only-val-check.md).
