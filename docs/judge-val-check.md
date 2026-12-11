# Đo Judge trên tập val (phương án b)

> Ngày 10–11/12/2026. Nhánh `judge-trust-intent-readwindow` (`7f8e472`), mặc định CLI (`intentDocsOnly` tắt), cửa sổ 200k, model `glm-5.3-flash`.
> Pon duyệt "b là được" (10/12 13:32 UTC) và "chạy lại thử coi" (11/12 02:00 UTC). Log và script ở `.local/val-2026-12-10/`.

## Tóm tắt

- 20 ca (mỗi contest 2 valid và 2 invalid) × 3 lần = 60 run. Tổng **5.434.484 token**, trung bình **90,6k mỗi run**, thấp hơn mức ước tính 130k.
- **Bỏ phiếu đa số: đúng 11/20.**
  - Valid: đúng 9/10 (precision 9/10, recall 9/10).
  - Invalid: chỉ đúng 2/10. 1 ca bị nhận là valid; 7 ca ra unverified hoặc hoà.
- **Tính từng run: đúng 34/60.** 22 run ra unverified. Riêng 38 run có kết luận thì đúng 34 (89%).
- **Độ ổn định:** 12/20 ca có cả 3 lần cùng kết luận.
- **Điểm yếu chính:** Judge hiếm khi nói *invalid*. Với claim sai, hai hướng xác minh thường bất đồng (`disputed`), hoặc report quá sơ sài để trích được claim, nên kết quả rơi về unverified chứ không phải invalid. Khi Judge đã kết luận thì kết luận đó gần như luôn đúng.
- So sơ bộ với tập dev ở 200k: dev đúng 6/11 (55%), val đúng 11/20 (55%) theo bỏ phiếu. Tập dev là các ca khó đã chọn để soi lỗi, nên hai con số chỉ so được phần nào.

## Theo contest (bỏ phiếu)

| Contest | Đúng | Precision valid | Recall valid | Unverified/hoà | Ổn định 3/3 |
|---|---|---|---|---|---|
| decent | 2/4 | 2/3 | 2/2 | 1 | 3/4 |
| napier-update | 2/4 | 2/2 | 2/2 | 2 | 3/4 |
| sophon | 1/4 | 1/1 | 1/2 | 3 | 1/4 |
| stakelink | 3/4 | 2/2 | 2/2 | 1 | 3/4 |
| swan-dria | 3/4 | 2/2 | 2/2 | 1 | 2/4 |
| **Tổng** | **11/20** | **9/10** | **9/10** | **8** | **12/20** |

## Từng ca

| Ca | Nhãn | 3 lần | Bỏ phiếu |
|---|---|---|---|
| decent-H01 | valid | valid ×3 | valid ✓ |
| decent-H02 | valid | valid ×3 | valid ✓ |
| decent-i25 | invalid | valid ×3 | **valid ✗**: "không kiểm giá trị trả về của call", lỗi có thật nhưng nền tảng loại (bot report hoặc đã biết) |
| decent-i38 | invalid | unverified, unverified, invalid | chưa kết luận |
| napier-H01 | valid | valid ×3 | valid ✓ |
| napier-M01 | valid | valid, unverified, valid | valid ✓ |
| napier-i41 | invalid | unverified ×3 | chưa kết luận |
| napier-i11 | invalid | unverified ×3 | chưa kết luận |
| stakelink-H01 | valid | valid ×3 | valid ✓ |
| stakelink-M01 | valid | valid ×3 | valid ✓ |
| stakelink-i335 | invalid | unverified, không verdict (hết context), unverified | chưa kết luận |
| stakelink-i1106 | invalid | invalid ×3 | invalid ✓ |
| swan-dria-H02 | valid | valid ×3 | valid ✓ |
| swan-dria-H03 | valid | valid ×3 | valid ✓ |
| swan-dria-i10 | invalid | invalid, invalid, unverified | invalid ✓ (TRUSTED_ROLE_REQUIRED) |
| swan-dria-i65 | invalid | invalid, unverified, valid | hoà |
| sophon-H01 | valid | valid, không verdict (hết lượt sửa schema), valid | valid ✓ |
| sophon-H02 | valid | valid, không verdict (hết lượt sửa schema), unverified | chưa kết luận |
| sophon-i15 | invalid | unverified, invalid, unverified | chưa kết luận |
| sophon-i174 | invalid | unverified ×3 | chưa kết luận |

## Vì sao ra unverified (22 run)

| Nguyên nhân | Run | Nhãn |
|---|---|---|
| Hai hướng bất đồng (`disputed`) | 9 | 7 invalid, 2 valid |
| Dừng trước bước xác minh: report không đủ để trích claim (`INSUFFICIENT_REPORT`) | 6 | invalid |
| Hai hướng cùng nói tái dựng được, nhưng verdict không ra valid | 3 | invalid |
| Hết lượt sửa schema (`schema_repair_exhausted`) | 2 | valid (sophon) |
| Hết context (`context_budget`) | 1 | invalid |
| Hai hướng cùng nói bị chặn, nhưng verdict không ra invalid | 1 | invalid |

## Lỗi kỹ thuật (audit 300 lời gọi tool)

- Sai schema ở lần đầu: 52 lần trong 40 run. Hầu hết sửa được; 2 run hết lượt sửa.
- Claim thiếu trường (`CLAIM_INCOMPLETE`): 15 run, và model trích claim cứu được phần lớn. 6 run không cứu được (`INSUFFICIENT_REPORT`).
- Tool: 3 lần grep không ra kết quả, 1 lần đọc file ngoài snapshot, 13 lần đọc chỉ có dòng cuối. Không lặp và không sai đường dẫn hàng loạt.
- Hạ tầng: hai lần chạy đầu hỏng cả 60 run (0 token), vì container `9router` giữ DNS cũ sau khi đổi mạng. Sửa bằng `docker restart 9router`. Lần chạy thứ ba bị ngắt ở run thứ 51 khi phiên đóng, rồi được chạy tiếp; không run nào bị chạy hai lần.

## Việc nên làm tiếp

1. **Claim invalid ra unverified thay vì invalid.** Đây là chỗ mất điểm lớn nhất (7/10 ca invalid). Cần xem các run `disputed`: hướng nào nói tái dựng được, và vì sao pha verdict không chọn invalid. Có thể thêm luật: khi tranh chấp và hướng xuôi bị chặn thì nghiêng về invalid. Cần có plan và chờ duyệt.
2. **Report sơ sài** (`INSUFFICIENT_REPORT`): lúc chấm nên coi là invalid hay tách riêng? Đây là câu hỏi về cách đo, cần nhóm chốt.
3. **decent-i25:** lỗi có thật nhưng nằm ngoài phạm vi hoặc là lỗi đã biết. Judge không biết danh sách bot report và known issues; có thể đưa các file đó vào snapshot dưới dạng docs.
4. Sai schema ở lần đầu vẫn nhiều (52 lần), dù đã có `directionRepairHint`.
5. Split val (decent, napier, stakelink, swan-dria, sophon) lấy theo plan đề xuất 06/12, chưa được ghi thành file trong repo. Cần ghi lại để đáp ứng R3.
