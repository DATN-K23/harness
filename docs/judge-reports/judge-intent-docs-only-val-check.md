# Đánh giá `judge-intent-docs-only` trên tập validation

> Ngày 28/12/2026. Change: [Hồ sơ OpenSpec đã đóng](../../openspec/changes/archive/2026-12-28-judge-intent-docs-only/). Mã Judge tương đương `7f8e472` (không đổi mã Judge kể từ đợt val 10–11/12). Model `ocg/glm-5.3-flash` qua 9router, cửa sổ 200k, CLI mặc định + `--intent-docs-only` khi bật. Log và script: `.local/val-intent-docs-only-2026-12-28/`.

## Tóm tắt

- **Kết luận:** Không có bằng chứng `intentDocsOnly` cải thiện kết quả trên tập validation. Giữ cờ **tắt mặc định**; đóng task 3.2 và archive change.
- **Kết quả chính (chạy ghép cặp 28/12, 20 ca × 3 lần mỗi nhánh):**
  - Bật cờ: bỏ phiếu đúng **0/20**, từng run đúng **3/60**.
  - Tắt cờ: bỏ phiếu đúng **2/20**, từng run đúng **8/60**.
  - Cả hai nhánh đều có **34/60 run `schema_repair_exhausted`** do model hiện trả reasoning dài chạm trần output 2048 token khi trả JSON. Cờ không kích hoạt lần nào (`intendedBehavior: yes` = 0 ở cả hai nhánh). Với tỷ lệ lỗi này, chưa thể quy chênh lệch giữa 3/60 và 8/60 cho tác động của cờ.
- **Đối chiếu bản val 10–11/12 (tắt cờ, 60 run):** đúng 11/20 theo bỏ phiếu, 34/60 theo từng run. Rà toàn bộ 60 run: chỉ **3 run** có `intendedBehavior: yes` (5 kết quả hướng), tất cả trích file `.sol`: `stakelink-i1106` r1, `stakelink-i1106` r2, `decent-i38` r3. Cả 3 run đều đã ra `invalid` đúng nhãn. 57 run còn lại cờ không thể đổi kết quả; với 3 run kia, cờ chỉ có thể hạ `yes` thành `unclear` (không tạo thêm ca đúng mới, chỉ có nguy cơ làm yếu kết luận).
- **Giới hạn:** Đợt 28/12 bị model drift so với 10–11/12: cùng cấu hình `maxOutputTokens=2048` nhưng model hiện sinh reasoning dài, 42–44/60 run có ít nhất một lượt `answer (length)`. Vì vậy phép so sánh trực tiếp ON/OFF 28/12 chỉ dùng được để xác nhận cờ không cho thấy cải thiện, không đủ cho ước lượng nhân quả mạnh. Không đổi mặc định; nếu sau này muốn đo lại, cần model/trần output ổn định trước.

## Thiết kế và dữ liệu

Bảng kết quả ngày 28/12 lấy từ `results-on-off.json` trong thư mục nội bộ của đợt đo. Đã đối chiếu 120 mã lượt chạy với nhật ký tương ứng. Bản trung gian `results-summary.json` dùng lại 48 lượt từ đợt trước ở nhóm tắt cờ nên không dùng cho bảng này.

- Tập val: 20 ca (chia theo nguyên contest `decent`, `napier-update`, `stakelink`, `swan-dria`, `sophon`; mỗi contest 2 valid + 2 invalid), dùng `selection-b.tsv` và đúng script/tham số đợt val 10–11/12: `--model ocg/glm-5.3-flash --max-total-tokens 300000 --max-steps 60 --max-tool-calls 60 --timeout 1800000`.
- **R2 snapshot:** snapshot `val-decent` cũ bị mã hiện tại từ chối vì chứa `bot-report.json` và `bot-report.md`. Đã dựng `val-decent-clean` (3394 file, 2 file bị loại) bằng `repo add`. Bốn snapshot còn lại (`val-napier`, `val-stakelink`, `val-swan-dria`, `val-sophon`) hợp lệ và giữ nguyên. Cả hai nhánh ON/OFF đều dùng cùng bộ snapshot này.
- Chạy 60 run bật cờ (20 ca × 3 lần) và 60 run tắt cờ (20 ca × 3 lần), 3 tiến trình song song, cửa sổ 200k được kiểm tra ở mỗi run (trừ run dừng trước bước context).
- Tổng token: bật **6.433.502**; tắt **6.457.327** (tổng 12.890.829). Mỗi mã lượt chạy chỉ được tính một lần trong tổng số 120 lượt.

## Kết quả chạy ghép cặp 28/12

| Contest | Bật: bỏ phiếu / từng run | Tắt: bỏ phiếu / từng run |
|---|---|---|
| 2024-01-decent | 0/4 · 0/12 | 0/4 · 1/12 |
| 2024-05-napier-update | 0/4 · 1/12 | 0/4 · 1/12 |
| 2024-05-sophon | 0/4 · 1/12 | 1/4 · 2/12 |
| 2024-09-stakelink | 0/4 · 1/12 | 0/4 · 1/12 |
| 2024-10-swan-dria | 0/4 · 0/12 | 1/4 · 3/12 |
| **Tổng** | **0/20 · 3/60** | **2/20 · 8/60** |

| Chỉ số | Bật cờ | Tắt cờ |
|---|---:|---:|
| Kết thúc `completed` | 24/60 | 25/60 |
| `failed` / `schema_repair_exhausted` | 34/60 | 34/60 |
| `budget_exhausted` / `context_budget` | 2/60 | 1/60 |
| Số run có `answer (length)` | 44/60 | 42/60 |
| Tổng lượt `answer (length)` | 124 | 117 |
| Trong đó `intendedBehavior: yes` | 0 | 0 |

Bỏ phiếu đa số của cả hai nhánh gần như toàn bộ `unresolved` (bật 20/20, tắt 18/20). Nguyên nhân lỗi được xác nhận trong log và `model_attempts`: các lượt trả kết quả hướng/verdict có `completion_tokens = 2048` (chạm trần `MODEL_MAX_OUTPUT_TOKENS=2048`) nên không có JSON; 3 lượt sửa đều thất bại. Thử một run `napier-H01` với `--max-output-tokens 8192` vẫn hết lượt vì model sinh reasoning 4044/3419/3683/8192 token trước khi trả JSON. Đợt val 10–11/12 chỉ có 7/60 run có `answer (length)` với cùng cấu hình, nên đây là thay đổi hành vi của model/endpoint hiện tại, không phải do `intentDocsOnly`.

## Rà bản val 10–11/12 (tắt cờ) — cờ tác động được bao nhiêu?

| Nội dung | Số lượng |
|---|---:|
| Run val | 60 |
| Run có ít nhất một `intendedBehavior: yes` | 3 (`stakelink-i1106` r1, `stakelink-i1106` r2, `decent-i38` r3) |
| Kết quả hướng có `intendedBehavior: yes` | 5 |
| Nguồn trích của 5 kết quả `yes` | tất cả là file `.sol` (`OperatorVCS.sol`, `UniSwapper.sol`) |
| Verdict của 3 run đó | cả 3 đều `invalid` (đúng nhãn `invalid`) |
| Run còn lại cờ có thể đổi | 0/57 |

Với tắt cờ, toàn bộ 60 run có `intendedBehavior` gồm 45 `no`, 58 `unclear`, 5 `yes`. Cờ chỉ hạ `yes` trích không phải docs xuống `unclear`; vì 57 run không có `yes`, cờ không thể cải thiện ca nào trong số đó, và 3 run còn lại vốn đã đúng nhãn nên cờ chỉ có thể làm giảm hoặc giữ nguyên kết quả. Kết quả 28/12 không cho thấy ngoại lệ nào.

## Việc đã làm

- Đã ghi kết quả đo vào [mục 3.2 của checklist](../../openspec/changes/archive/2026-12-28-judge-intent-docs-only/tasks.md).
- Đã cập nhật [tài liệu thiết kế](../../openspec/changes/archive/2026-12-28-judge-intent-docs-only/design.md).
- Archive change `judge-intent-docs-only` (sau khi đủ 3.1, 3.2).
- Mặc định `intentDocsOnly = off` ở mọi lớp giữ nguyên; không sửa mã nguồn.
