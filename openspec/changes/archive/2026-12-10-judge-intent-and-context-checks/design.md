# Design: judge-intent-and-context-checks

## Bối cảnh

Đợt live 08/12 (glm-5.3-flash, 48 run) còn 7 bài sai. Proposal liệt kê từng bài và hướng xử lý. Change này thêm 4 cơ chế, mỗi cái một cờ, đều mặc định tắt, để đợt live sau so được off/on từng cờ.

## Quyết định

### 1. Chọn prompt: v4 > v3 > v2
- Bật `trustUnclearBlocksValid` hoặc `intentCheck` thì dùng v4. Ngược lại, bật `trustCheck` hoặc `impactCheck` thì dùng v3. Không bật cờ nào thì dùng v2.
- v4 là v3 cộng các sửa đổi trong proposal, nên hai cờ v3 vẫn chạy y như cũ trên v4.
- Lệch so với ghi chú gốc: không thêm cờ riêng cho "prompt v4". Định nghĩa trust rộng hơn và nghĩa của "reachable" chỉ đi kèm hai cờ mới, để tránh một cờ không gắn với luật nào. Muốn đo riêng tác động của prompt thì so `trustCheck` (v3) với `trustCheck+trustUnclearBlocksValid` (v4).
- Digest prompt hướng theo bản được dùng.

### 2. `trustUnclearBlocksValid` chỉ chạy khi `trustCheck=on`
Luật nằm trong `decideConsensus`: hai hướng reachable/reconstructed mà một hướng trust `unclear` thì ra `disputed`. Nếu `trustCheck` tắt, model không được hỏi về trust có nghĩa, nên luật này không làm gì.

### 3. `intentCheck` chạy trước verdict của model
- Vị trí: trong `judge-step.ts`, ngay sau khi đọc trạng thái hai hướng, trước `decideWithoutModel`. Luật chạy khi consensus đã có và khác `agreed-invalid`. Kết quả invalid có guard đã được xử lý bằng luật TV4 cũ.
- Điều kiện: cả hai hướng `intendedBehavior: yes` và `readCitedSpans` đọc được ít nhất 1 đoạn từ `intendedBehaviorSource` của mỗi hướng. Đường dẫn phải resolve trong snapshot, khoảng dòng dưới 80, tối đa 8 tham chiếu.
- Verdict do harness dựng (`composeIntentVerdict`): `invalid / FAIL / INTENDED_BEHAVIOR`, confidence MEDIUM, bằng chứng là các đoạn harness đọc kèm digest. Kết luận không bao giờ chỉ dựa vào ý kiến của model.
- Thiếu trích dẫn hoặc trích dẫn không resolve được: bỏ qua luật, chạy tiếp như cờ tắt.
- Tài liệu có thể là README/docs (khi snapshot tạo bằng `--include-docs`), NatSpec hoặc comment trong mã.

### 4. `--include-docs` và R2
- Chỉ nhận `.md` ở gốc repo hoặc dưới `docs/`. Thư mục chỉ được duyệt nếu là `docs/...`.
- Mọi đoạn đường dẫn chứa một trong các mảnh `finding`, `report`, `judg`, `adjudic`, `ground`, `label`, `score`, hoặc tên `cases.json`, đều bị loại. Luật hard-deny sẵn có (report, discussion, secret) vẫn chạy trước.
- Danh sách nằm trong `manifest.docs` (sắp xếp), nên mỗi run truy được tài liệu nào model có thể đọc (R1). Snapshot khác nhau thì ID khác nhau.

### 5. `missingFunctionClaims`
- Đây là fallback sau `resolveTarget` và bare-name. Với mỗi tham chiếu `Contract.function`, nếu mã của dự án (bỏ lib, test, mock, script) có `contract`/`abstract contract` tên đó mà không khai báo hàm đó, thì nhận target là chính contract đó.
- Lệch so với ghi chú gốc: không bắt buộc tìm thấy hàm trong lib. Claim "contract thiếu hàm X" vẫn đúng hình dạng kể cả khi không lib nào có X. Interface và contract chỉ có trong lib không được nhận.
- Kiểm offline trên snapshot `titles` thật: `FeeManager.grantRoles` có `target_not_found` khi cờ tắt, và `narrative_only` với `missing_function` khi cờ bật.

### 6. Những thứ để cho lúc chạy, không viết thành code
- **Model mạnh hơn** (basin-123: model không đọc hết LUT): chọn bằng `--model` lúc chạy, ghi trong config run.
- **`--poc`**: đã có cờ. Bật cho bài có PoC khi muốn Tier 1.
- Hai lựa chọn này nằm trong đề xuất bộ live, không đổi mã.

### 7. Cờ off giữ y như cũ
Test kiểm prompt, digest, tool `submit_verification`, cách parse và consensus khi tắt cờ, với cả trường hợp chỉ bật `trustCheck`.

### 8. Quyết định 09/12/2026 sau đợt live 52 run (Pon chọn "Bật mặc định + sửa luật intent")
- **Mặc định CLI:**
  - `trustUnclearBlocksValid` bật, nên CLI dùng prompt v4. Cờ này đi theo `trustCheck`: với `--no-trust-check` nó tắt, nên v2 giữ nguyên.
  - `missingFunctionClaims` bật.
  - `repo add` nạp docs mặc định. Tắt bằng `--no-include-docs`, `--no-trust-unclear-blocks-valid`, `--no-missing-function-claims`.
  - Default schema và `JudgeRunner` gọi thẳng vẫn `off` (R1, snapshot cũ).
  - Lý do: tập A đúng 4/6 (so với 2/6); tập B ít invalid→valid hơn (1 so với 2); không valid nào ra invalid.
- **`intentCheck` vẫn mặc định tắt.** Luật vừa đổi và chưa có số liệu live sau khi sửa. Ước tính lại thấy luật mới bắn trên 3 run, đều là invalid, nhưng mẫu nhỏ.
- **Luật intent nhận cả `agreed-invalid`.** Hành vi có chủ đích không cần guard trong mã. Đợt live cho thấy mọi ca hai hướng cùng `yes` đều là agreed-invalid (pooltogether-64, titles-391), nên điều kiện cũ làm luật không bao giờ bắn.
- **Trích dẫn từ test/mock không phải tài liệu.** Test cho thấy mã làm gì, không cho thấy ý định (wenwin-484 trích `*.t.sol`).
- **Đường dẫn khớp đúng một tệp được ưu tiên** (chỉ trong `readCitedSpans`). `README.md` là README ở gốc dù có README lồng bên trong. Không đổi `withReferencedEvidence`, nên khi cờ tắt mọi thứ giữ nguyên.
- **Ước tính lại trên 52 run (0 token):**
  - pooltogether-64: unverified → invalid INTENDED_BEHAVIOR.
  - titles-391, pooltogether-179: vẫn invalid, đổi reason code.
  - wenwin-484: không đổi, vì trích dẫn từ test bị loại.
  - Không run valid nào có `yes` ở cả 2 hướng.

## Rủi ro

- Model có thể trích bừa một dòng có thật để được `INTENDED_BEHAVIOR`. Hạn chế bằng cách đòi cả hai hướng đồng ý, mỗi hướng phải trích dẫn đọc được, và đoạn đọc được hiện trong verdict để người kiểm duyệt. Đợt live phải đo số valid bị rơi vì luật này.
- `--include-docs` đưa thêm văn bản dự án vào. README có thể nêu ý đồ sai so với mã. Đó là thông tin công khai lúc audit, không phải nhãn (R2 vẫn giữ).
- `missingFunctionClaims` có thể nhận claim về hàm đánh máy sai. Bước xác minh hai hướng sau đó vẫn kiểm.
