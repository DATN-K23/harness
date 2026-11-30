# TV2 — Context & Memory: Khảo sát harness mã nguồn mở và kế hoạch thiết kế

> Track: **TV2 — Context & Memory** (2 thành viên)
> Ngày soạn: 04/10/2026 · Cập nhật: 30/11/2026
> Trạng thái: **Đã chốt các quyết định ở mục [0](#0-cập-nhật-30112026-các-quyết-định-đã-chốt)**; phần còn lại giữ nguyên bản đề xuất ban đầu. Hợp đồng của engine: `docs/tv2-context-engine-contract.md`.

## Mục lục

0. [Cập nhật 30/11/2026: các quyết định đã chốt](#0-cập-nhật-30112026-các-quyết-định-đã-chốt)
1. [Tóm tắt](#tóm-tắt)
2. [Bài toán của TV2, suy luận từ đầu](#1-bài-toán-của-tv2-suy-luận-từ-đầu)
3. [Các harness mã nguồn mở quản lý token thế nào](#2-các-harness-mã-nguồn-mở-quản-lý-token-thế-nào)
4. [Thiết kế riêng: Context Engine 6 lớp](#3-thiết-kế-riêng-context-engine-6-lớp)
5. [Phân công](#4-phân-công)
6. [Câu hỏi cần chốt với nhóm](#5-câu-hỏi-cần-chốt-với-nhóm)
7. [Tài liệu tham khảo](#tài-liệu-tham-khảo)

---

## Tóm tắt

- Không harness nào trong số được khảo sát đếm token chính xác lúc quyết định. Chúng ước lượng khoảng 4 ký tự = 1 token, rồi lấy số token thật do provider trả về sau mỗi lần gọi.
- Chúng giảm context theo thứ tự rẻ trước, đắt sau: **cắt output của tool → ẩn kết quả tool cũ → tóm tắt bằng LLM**.
- Bài báo NeurIPS 2025 *The Complexity Trap* cho thấy chỉ cần ẩn kết quả tool cũ là chi phí giảm khoảng một nửa, mà chất lượng ngang tóm tắt bằng LLM.
- Đề xuất cho nhóm:
  - Lấy cách **ẩn tất định** (deterministic) làm cơ chế giảm tải chính.
  - Kiểm tra ngân sách **trước** mỗi lần gọi model.
  - Dùng **một cửa sổ context chung** cho mọi provider.

---

## 0. Cập nhật 30/11/2026: các quyết định đã chốt

Sau hai tháng chạy Judge thật (nado, megapot, H03 với Gemini, Claude, GPT, DeepSeek), TV2 chốt lại cách engine giảm tải. Hai thay đổi lớn so với bản đề xuất:

1. **Đọc file thoải mái.** Không cắt kết quả tool theo số dòng nữa. Kết quả tool vào lịch sử **nguyên văn**, chỉ có một chốt an toàn cho trường hợp bất thường.
2. **Chỉ dọn khi vượt ngưỡng.** Dưới ngưỡng thì request gửi đi **nguyên văn**, không cắt, không ẩn. Vượt ngưỡng thì dọn một lần theo lô, trên bản gửi đi, lịch sử gốc giữ nguyên.

### 0.1 Bảng quyết định

| # | Chủ đề | Quyết định | Lý do |
|---|---|---|---|
| D1 | Cửa sổ thí nghiệm chung `W_exp` | **200k token** (đếm bằng o200k), áp cho mọi provider | Bằng cửa sổ nhỏ nhất trong các model thương mại đang cân nhắc (mục 0.2); model luôn thấy đủ code khi Judge |
| D2 | Nhánh thí nghiệm của TV2 | **48k token** | Ở 200k, Judge gần như không vượt ngưỡng (run nado dài nhất: khoảng 21k token mỗi lượt), nên ablation S0–S4 cần một cửa sổ nhỏ để cơ chế dọn thật sự chạy |
| D3 | Ngưỡng dọn | Vượt **80%** của `W_exp − phần chừa output` thì dọn **xuống 60%** | Dọn theo lô: mỗi lần dọn có tác dụng trong nhiều bước sau, phần đầu context giữ ổn định để tận dụng cache (mục 2.3 ý 6) |
| D4 | Đọc file | **Bỏ** cắt 50 dòng / 4.000 token khi đưa kết quả vào lịch sử. **Giữ** giới hạn cứng của `read_file` (2.000 dòng / 100 KB). **Thêm** trần an toàn: một kết quả tool không vượt **25% `W_exp`**; chạm trần thì giữ phần đầu kèm "đọc tiếp từ dòng N" | Corpus 670 file `.sol` nguồn (5 contest, không tính `lib/`, `test/`, `mocks/`): trung vị 2 KB, p90 14 KB, p99 69 KB; chỉ 2 file dài hơn 2.000 dòng và 3 file lớn hơn 100 KB (lớn nhất `Precompiles.sol` 177 KB, toàn bytecode). Cắt 50 dòng làm chiều forward của một run nado mất 32 bước chỉ để đọc từng khúc |
| D5 | Thứ tự dọn khi vượt ngưỡng | **b0** ẩn bản đọc trùng (đoạn nằm trọn trong một lần đọc mới hơn), kết quả lỗi, kết quả tìm kiếm rỗng → **b1** ẩn kết quả tool cũ nhất cho tới khi xuống 60% → **c** tóm tắt LLM (nếu bật) → **d** dừng `context_budget` | **Ẩn trước, không cắt nửa vời:** cắt một kết quả cũ có thể mất đúng dòng `require` chặn đường tấn công, model sẽ thấy "không có guard"; ẩn hẳn thì model biết đoạn đó đang bị ẩn và đọc lại được y nguyên nhờ snapshot bất biến (mục 2.3) |
| D6 | Mặc định của cờ | Trần an toàn: **bật**. b0 (`supersede_reads`, `drop_empty`): **bật**. b1 (`obs_masking`): **bật**. Tóm tắt LLM (`llm_compaction`): **tắt** | Các bước dọn giờ chỉ chạy khi tràn, nên bật mặc định không đổi gì ở run ngắn. Tóm tắt LLM tốn thêm một lượt gọi và không tất định; dành cho Audit |
| D7 | Phần chừa cho output | **4k** cho model thường, **8–16k** cho model suy luận (`--reasoning-effort`) | Token suy nghĩ thường tính vào phần output; 4.096 có thể hết giữa chừng ở mức `max` |
| D8 | Quy tắc dừng sớm khi đã ẩn | Dòng đang bị ẩn **không** được tính là "đã thấy" | Nếu không, model đọc lại một đoạn vì nó đã bị ẩn sẽ bị coi là "không có gì mới", và ba lần như vậy buộc model kết luận (`isEvidenceSaturated`) |

Mỗi bước dọn có cờ riêng và được ghi vào run snapshot (R1), nên vẫn chạy được đủ các chiến lược S0–S4 ở mục 3.3.

### 0.2 Cửa sổ của các model (catalog models.dev, 30/11/2026)

| Nhóm | Model | Context | Output tối đa |
|---|---|---|---|
| Đang dùng | `opencode/deepseek-v4.1-flash` | 1.000k | 384k |
| | `opencode/big-pickle` | **200k** | 32k |
| | `google/gemini-3.8-flash` | 1.048k | 65k |
| | `anthropic/claude-sonnet-4-6` | 1.000k | 128k |
| | `openai/gpt-5.6-terra`, `gpt-6-luna` | 1.050k | 128k |
| Nhỏ, rẻ | `anthropic/claude-haiku-4-5` | **200k** | 64k |
| | `openai/gpt-5-mini` | 400k | 128k |
| | `google/gemini-3.5-flash-lite` | 1.048k | 65k |
| Open-source nhỏ | `qwen3-30b-a3b`, `qwen2.5-coder-32b` | 32k | |
| | `qwq-32b` | 24k | |

Hệ quả:

- `W_exp` = 200k vừa với mọi model thương mại trên. Với model có đúng 200k (big-pickle, claude-haiku-4-5), kiểm tra an toàn theo model (`ước lượng o200k × 1,2 + phần chừa output ≤ giới hạn model`) dừng ở khoảng 163k, sau ngưỡng dọn (khoảng 157k), nên engine luôn dọn trước khi phải dừng.
- **Không đưa model 24–32k vào thí nghiệm chính.** Áp chung thì `W_exp` phải hạ xuống khoảng 24k, quá nhỏ cho Judge; kết quả sẽ phản ánh model nhỏ nhất chứ không phản ánh chính model. Nếu cần, chạy thành nhánh riêng và ghi rõ trong báo cáo.
- Router (9router, gói free) có thể giới hạn thấp hơn số chính thức. Giới hạn thật của model chạy được khai báo qua `MODEL_MAX_CONTEXT_TOKENS`; đổi sang model nhỏ thì phải đổi biến này.

### 0.3 Hiện trạng triển khai (30/11/2026)

Đã có (commit của nhánh `feat/context-calibrated-masking`, merge `a9a3b94`):

- CLI Judge và server dùng chung `ProductionContextEngine`, đếm token bằng o200k (policy `cli-judge-v3`, `judge-local-v2`).
- Ước lượng `tokenEstimate: "calibrated"`: số prompt token thật của request trước cộng phần thay đổi; lệch khoảng 1–5% so với số thật.
- Ẩn kết quả tool cũ (`--obs-masking`, mặc định tắt) và tóm tắt LLM (`--llm-compaction`, mặc định tắt, ngưỡng 0,8, tối đa 2 lần).
- Mỗi request chỉ một system message; system item xuất hiện sau đi dưới dạng user message (route Codex của 9router và Gemini bỏ system message giữa chừng).
- Đọc bị cắt chỉ ghi nhận đúng các dòng model thấy (`shownLineRange`).

Các quyết định ở 0.1 được triển khai trên nhánh `feat/context-overflow-only` (policy `cli-judge-v4`, `judge-local-v3`):

| Quyết định | Triển khai |
|---|---|
| D1 `W_exp` 200k | `SharedContextWindowTokens = 200_000` (core), dùng cho CLI và server. Giới hạn model lấy từ `MODEL_MAX_CONTEXT_TOKENS` (mặc định 200k), thay cho số 128k gán cứng trước đây; chỉ dùng để kiểm tra an toàn |
| D2 nhánh 48k | Cờ CLI `--context-window <tokens>`, ghi vào run snapshot (`windowLimitTokens`) |
| D3 ngưỡng 80% → 60% | Trường mới `ContextPolicy.reductionTarget` (0,6). Có trường này thì engine chỉ dọn khi vượt `compactionThreshold`; không có (snapshot cũ) thì giữ hành vi cũ |
| D4 đọc thoải mái | `toolOutputMaxTokens` = 25% cửa sổ (50k), `toolOutputMaxLines` = giới hạn của `read_file` (2.000), nên thực tế chỉ còn chốt an toàn |
| D5 thứ tự | `reduceOnOverflow` (`core/src/context/context-view.ts`): bản đọc bị đọc lại trọn (`superseded`), lỗi (`dropped_empty`), rồi kết quả cũ nhất (`masked`) tới khi xuống 60%. Kết quả đã ẩn giữ nguyên ẩn ở các bước sau, nên request chỉ đổi khi vượt ngưỡng lần nữa. Kết quả tìm kiếm rỗng ngắn hơn ghi chú nên không bị ẩn |
| D6 mặc định | `enableObsMasking`, `enableSupersedeReads`, `enableDropEmpty` bật; tắt cả ba bằng `--no-obs-masking` (thay cho `--obs-masking` cũ). `--llm-compaction` vẫn tắt mặc định |
| D7 phần chừa output | Chỉ cảnh báo: có `--reasoning-effort` mà output dưới 8.192 token thì CLI in một dòng nhắc; không tự đổi giá trị |
| D8 dừng sớm | `isEvidenceSaturated` nhận danh sách kết quả mà request vừa gửi đang ẩn; đọc lại các dòng đó được tính là bằng chứng mới |

Engine vẫn giữ nguyên tắc "không tự nhớ gì" (hợp đồng, mục 2): để kết quả đã ẩn giữ nguyên ẩn ở các bước sau, mỗi lần `prepare` engine **phát lại các bước trước** từ chính lịch sử (các mục có `turn` tới từng bước), bước nào vượt ngưỡng thì ẩn thêm trên phần các bước trước đã ẩn. Ước tính cho quyết định ẩn: khi provider đã trả `usage` cho các bước trước (và policy dùng `tokenEstimate: calibrated`), engine lấy **số prompt token thật** của bước gần nhất làm mốc, cộng phần thay đổi đếm bằng o200k; bước chưa có số thật (bước đầu, provider không trả usage, lịch sử vừa bị compaction viết lại) thì đếm o200k tại chỗ. Số thật không do engine tự nhớ: runner gom từ các event `provider.attempted` đã lưu (`observedPromptOf`: lượt `reasoning` thành công, có usage) và truyền vào `prepare` (`observedPrompts`). Worker tiếp quản dựng lại đúng danh sách đó từ event, nên vẫn dựng lại đúng request đã gửi và bước kiểm tra digest khi tiếp quản (`history-hydrator`) vẫn khớp.

Kiểm chứng sau khi làm: chạy lại hai finding nado và so với `run-1794984153674` (35 lượt gọi, khoảng 393k token, invalid/FAIL đúng nhãn): số bước, tổng token, verdict; thêm một run ở cửa sổ 48k để xác nhận b0, b1 thật sự chạy.

---

## 1. Bài toán của TV2, suy luận từ đầu

Mỗi lần gọi model đều phải thoả **input + output ≤ cửa sổ W**. Agent của harness gọi nhiều lượt và lịch sử cứ dài ra, nên sinh ra ba vấn đề:

| | Vấn đề | Hệ quả nếu bỏ qua |
|---|---|---|
| **P1 — Vừa** | Lượt sau lớn hơn lượt trước, sớm muộn sẽ vượt W | Provider từ chối, run lỗi giữa chừng |
| **P2 — Đắt** | Mỗi lượt gửi lại toàn bộ lịch sử, nên tổng token tăng theo bậc hai của số bước | Chi phí mỗi run cao, harness thua nhánh gọi trực tiếp ở chỉ số cost |
| **P3 — Nhiễu** | Context càng nhiều đoạn code không liên quan, model càng dễ suy luận lệch | Có thể làm **giảm precision**, mà precision là trọng tâm của đồ án (giả thuyết cần đo) |

Ví dụ về P2: phần bắt buộc là 6k token và mỗi bước thêm 3k token.

| Số bước | Tổng token logic của run |
|---|---|
| 10 | 6·10 + 3·(10·9/2) = **195k** |
| 20 | 6·20 + 3·(20·19/2) = **690k** |

Bản thân phương pháp nghiên cứu (không phải tài liệu nào) còn đặt thêm bốn ràng buộc:

- **Đo đúng:** số token phải chính xác thì bảng chi phí mới có giá trị.
- **Tắt được:** mỗi cơ chế giảm context phải tắt riêng được để làm ablation.
- **Công bằng:** cùng một chính sách cho mọi provider; nếu không thì RQ3 đang so hai harness khác nhau.
- **Không rò rỉ:** bộ nhớ không được mang thông tin từ tập test hay từ nhãn.

Vì vậy TV2 không chỉ là "nén context". Đó là một **pipeline năm bước: Đo → Quyết định ngân sách → Giảm tải → Ghi nhớ → Ghi vết**.

---

## 2. Các harness mã nguồn mở quản lý token thế nào

Nhóm đã xem cách bốn harness mã nguồn mở xử lý chuyện context đầy: **OpenCode**, **omp (oh-my-pi)**, **pi-mono** (bản gốc mà omp phát triển tiếp) và **Codex CLI** của OpenAI.

### 2.1 Mỗi harness làm gì

**OpenCode**
- Đếm token bằng ước lượng thô: khoảng 4 ký tự là 1 token.
- Không kiểm tra trước. Gọi model xong, xem model báo đã dùng bao nhiêu token; nếu gần đầy thì nén trước lượt sau.
- Kết quả tool quá dài thì chỉ đưa cho model phần đầu, kèm lời nhắc "muốn xem tiếp thì đọc tiếp từ dòng N".
- Có tuỳ chọn (mặc định tắt) xoá nội dung các kết quả tool cũ, chỉ giữ những kết quả gần nhất.
- Khi thật sự đầy thì nhờ model viết bản tóm tắt theo mẫu cố định (mục tiêu, việc đã làm, việc đang làm, bước tiếp theo, file liên quan). Phần hội thoại gần nhất vẫn giữ nguyên văn.

**omp (oh-my-pi)**: làm kỹ nhất trong bốn harness.
- Đếm token chính xác hơn: có bộ đếm riêng cho nhiều họ model. Ngoài ra có chế độ "đếm dư", không bao giờ đếm thiếu.
- Kiểm tra cả giữa chừng, tức là trước mỗi lần gọi model trong lúc agent đang dùng tool, chứ không chỉ sau mỗi lượt.
- Khi đọc lại cùng một file, bản đọc cũ được thay bằng dòng "đã có bản mới hơn". Kết quả tìm kiếm rỗng cũng bị bỏ đi.
- Có nhiều cách nén, thử lần lượt từ rẻ đến đắt; cách đầu thất bại thì chuyển sang cách sau.
- Sau khi nén phải kiểm tra xem context đã thật sự nhỏ đi chưa, để không bị nén mãi trong vòng lặp.
- Có "sổ ghi chú" để agent tự ghi lại trạng thái làm việc.
- Có bộ nhớ dài hạn (mặc định tắt): rút bài học từ các phiên cũ. Bộ nhớ này chỉ được coi là gợi ý tham khảo, không phải chỉ thị.

**pi-mono**: bản đơn giản.
- Ước lượng 4 ký tự = 1 token. Lấy số token model báo ở lượt trước, cộng thêm phần mới phát sinh.
- Gần đầy thì tóm tắt, giữ lại khoảng 20 nghìn token gần nhất.

**Codex CLI**
- Cũng ước lượng thô.
- Chỉ dùng khoảng 90–95% cửa sổ context, chừa phần còn lại cho an toàn.
- Kết quả tool dài thì giữ đoạn đầu và đoạn cuối, cắt bỏ phần giữa.
- Gần đầy thì tóm tắt.

**Điểm chung của cả bốn:**
1. Đếm token gần đúng để quyết định, rồi lấy số thật do model báo để ghi sổ.
2. Giảm context theo thứ tự rẻ trước, đắt sau: cắt bớt kết quả tool → ẩn kết quả cũ → tóm tắt bằng model.
3. Luôn giữ nguyên văn phần hội thoại gần nhất.

### 2.2 Bằng chứng từ nghiên cứu

Bài báo **"The Complexity Trap"** (JetBrains Research và TU Munich, NeurIPS 2025) so sánh hai cách:
- **Ẩn bớt các kết quả tool cũ**: chỉ giữ vài kết quả gần nhất, phần cũ thay bằng một dòng ghi chú.
- **Nhờ model tóm tắt.**

Kết quả: cách ẩn đơn giản **giảm chi phí khoảng một nửa** mà chất lượng **ngang** cách tóm tắt. Kết hợp cả hai thì tiết kiệm thêm được một ít.

### 2.3 Rút ra cho đồ án

**Nên học:**
1. Đếm gần đúng để quyết định, ghi số thật để báo cáo. Ghi cả độ lệch giữa hai số.
2. Làm cách rẻ trước, chỉ nhờ model tóm tắt khi thật cần.
3. Giữ nguyên phần gần nhất. Không tách rời một lần gọi tool với kết quả của nó.
4. Phần bị ẩn phải lấy lại được khi cần.
5. Sau khi nén phải kiểm tra đã giảm thật chưa, tránh vòng lặp.
6. Hạn chế sửa phần đầu của context, để tận dụng cơ chế cache của provider và giảm chi phí.
7. Bộ nhớ chỉ là tham khảo, có giới hạn dung lượng.

**Không nên mang sang:**

| Cách làm | Lý do không dùng |
|---|---|
| Đợi model báo lỗi "quá dài" rồi mới nén | Tốn một lần gọi mất tiền; mỗi hãng báo lỗi một kiểu nên không công bằng |
| Tràn thì chuyển sang model có cửa sổ lớn hơn | Đồ án phải giữ nguyên một model |
| Dùng tính năng nén riêng của từng hãng | Mỗi hãng một kiểu, kết quả không đọc được, khó tái lập |
| Đổi lịch sử thành hình ảnh (omp) | Chỉ dùng được với model đọc được ảnh |
| Lưu kết quả bị cắt ra file | Judge không có quyền ghi file |

**Khác biệt có lợi cho nhóm:** các harness kia làm việc trên thư mục code *thay đổi liên tục*. Harness của nhóm chỉ đọc một **bản chụp mã nguồn không đổi**, nên phần nào bị ẩn thì agent đều đọc lại được y nguyên. Vì vậy ẩn kết quả cũ gần như không làm mất thông tin.

---

## 3. Thiết kế riêng: Context Engine 6 lớp

```
L0 Đo → L1 Ngân sách → L2 Định hình output tool → L3 Giảm tải tất định → L4 Nén LLM → L5 Ghi nhớ
                          (mọi lớp đều ghi vào L6 Telemetry)
```

| Lớp | Làm gì | Quyết định thiết kế (kèm lý do) | Flag |
|---|---|---|---|
| **L0 Đo** | Ước lượng token trước khi gọi; ghi usage thật sau khi gọi | Đếm bằng `o200k_base` (đã chốt, xem 3.2). Ghi cả số o200k lẫn số thật của provider theo từng lượt để hiệu chỉnh biên an toàn. **Token logic** = tổng input + output của mọi lần gọi, kể cả lần gọi để nén | Không tắt (đây là đo lường) |
| **L1 Ngân sách** | Kiểm tra *trước mỗi lần gọi*: `input_est × margin ≤ W_exp − reserve` | **Kiểm tra chủ động, không chờ lỗi**, để không trả tiền cho một lần gọi chắc chắn hỏng. **`W_exp` là một cửa sổ chung cho mọi provider**: nếu model 1M token không bao giờ phải nén còn model 128k thì có, RQ3 thực chất đang so hai harness khác nhau. Vẫn cứu không được thì dừng `context_budget` | Không tắt (an toàn) |
| **L2 Định hình output tool** (cùng TV3) | Kết quả tool có số dòng và vào lịch sử **nguyên văn**. Chỉ một chốt an toàn: một kết quả không vượt 25% `W_exp`; chạm trần thì giữ phần đầu kèm "đọc tiếp từ dòng N" *(cập nhật 30/11, D4)* | Với code cắt **phần đầu và gợi ý `offset`**, vì dòng giữ liên tục, khớp với cách dẫn chứng `file:line`. Cắt giữa như Codex hợp với log hơn. Không cắt theo số dòng: giới hạn dòng làm model phải đọc từng khúc, tốn bước | `tool_output_shaping` |
| **L3 Giảm tải tất định** ⭐ | **Chỉ chạy khi vượt ngưỡng**, dọn theo lô xuống mức mục tiêu *(cập nhật 30/11, D3, D5)*: (a) read cũ bị thay bởi read mới hơn (superseded); (b) kết quả rỗng hoặc lỗi; (c) **ẩn kết quả tool cũ nhất** (phần gần nhất giữ nguyên). Placeholder ghi rõ cách lấy lại, ví dụ `[ẩn: read_file Vault.sol:1–400 sha256:… — đọc lại nếu cần]` | **Cơ chế chính**: rẻ, tất định, tái lập được, có bằng chứng nghiên cứu, và không mất thông tin nhờ snapshot bất biến. Chạy theo lô khi giải phóng ≥ X token, để giữ cache | `obs_masking`, `supersede_reads`, `drop_empty` |
| **L4 Nén LLM** | Chỉ chạy khi L3 không đủ, chủ yếu cho Audit; mặc định **tắt** *(cập nhật 30/11, D6)* | Template riêng cho audit: *Mục tiêu / Đã xét (file:dòng) / Nghi vấn đang mở / Đã loại trừ và lý do / Bằng chứng / Bước tiếp*. **Dùng cùng model của run**, tính vào ngân sách, ghi là một provider attempt. Có kiểm tra tiến triển (≤ 80% ngưỡng) và tối đa N lần | `llm_compaction` |
| **L5 Ghi nhớ** | Session note: sổ có cấu trúc (danh sách nghi vấn, file đã xem), giới hạn 2–4k token, luôn được giữ lại dù có ẩn hay nén. Long-term memory: **phân vùng theo split**. Chỉ run train được ghi; run val/test chỉ đọc một snapshot memory đã khoá (ghi digest vào run). Nội dung là *bài học quy trình*, không phải dữ kiện của contest cụ thể | Session note phục vụ độ phủ khi Audit. Memory học từ *nhãn* train là chuyện lớn: cả nhóm phải quyết trước khi làm | `session_note`, `long_term_memory` |
| **L6 Telemetry** | Mỗi lượt ghi: ước lượng theo bucket, usage thật, sai số, các phép giảm đã áp dụng (loại, số mục, token tiết kiệm), trạng thái ngưỡng, quyết định | Đây là nguyên liệu cho bảng ablation và cho Trace View | — |

### 3.1 Thứ tự sắp xếp trong context

Tối ưu cho prompt cache và hạn chế hiện tượng *lost-in-the-middle*:

1. System prompt, tool definitions, verdict schema (cố định)
2. CandidateFinding
3. Memory snapshot
4. Bản tóm tắt (nếu đã nén)
5. Lịch sử chỉ nối thêm (phần bị ẩn giữ nguyên vị trí)
6. Session note bản mới nhất
7. Kết quả tool mới

### 3.2 Đơn vị đếm token: **chốt dùng o200k**

**Quyết định (TV2, 06/10/2026): mọi quyết định của Context Engine đều đếm token bằng tokenizer `o200k_base`.**

Mỗi tokenizer đếm cùng một đoạn văn bản ra một số khác nhau. Nhóm cần một "thước đo" chung, chạy offline và giống nhau cho mọi model, nên chọn `o200k_base`: tokenizer của OpenAI (dùng cho GPT-4o và các model đời sau), bộ từ vựng khoảng 200 nghìn token.

**Vì sao chọn o200k:**

- **Không cần API key, chạy offline, miễn phí.** Sau này có nhiều model, không thể gọi API riêng của từng hãng mỗi lần đếm.
- **Nhanh:** đếm toàn bộ dữ liệu đo nền (729 file, khoảng 1,2 triệu token) mất chưa tới 2 giây.
- **Chính xác hơn hẳn cách ước lượng thô.** Benchmark trên 601 file Solidity cho thấy "ký tự ÷ 4" khá sát với code bình thường, nhưng **đếm thiếu tới 1,77 lần** với file chứa hex, bytecode. *(Script benchmark `experiments/tv2/token-benchmark/` chưa được đưa vào repo; số liệu ở đây là kết quả đã ghi lại.)*
- **Là đơn vị trung lập:** cùng một thước cho mọi provider, nên harness hành xử giống nhau trên mọi model (công bằng cho RQ3).

**Cách dùng:**

| Việc | Đếm bằng |
|---|---|
| Quyết định khi nào dọn, khi nào dừng | o200k |
| Kiểm tra giới hạn cứng của từng model | o200k cộng biên an toàn riêng cho từng model |
| Báo cáo chi phí | Số token thật do provider trả về sau mỗi lần gọi |
| Theo dõi độ lệch | Mỗi lượt ghi cả số o200k lẫn số thật, để biết o200k lệch bao nhiêu với từng model |

**Giới hạn:** Claude, Gemini… có tokenizer riêng nên số thật sẽ khác o200k. Biên an toàn cho từng model sẽ hiệu chỉnh dần từ độ lệch ghi được trong các run thật. Không cần gọi API đếm token riêng.

### 3.3 Câu hỏi nghiên cứu con của TV2

Chạy năm chiến lược:

| Mã | Chiến lược |
|---|---|
| S0 | Không quản lý (đầy thì dừng) |
| S1 | Chỉ L2 |
| S2 | L2 + L3 |
| S3 | L2 + L4 |
| S4 | L2 + L3 + L4 |

Đo cho từng chiến lược: precision, recall, token, chi phí. Ba giả thuyết:

- **H1:** cách ẩn kết quả cũ cho kết quả ngang tóm tắt LLM với chi phí thấp hơn, tức lặp lại kết quả của *The Complexity Trap* trong miền smart contract.
- **H2:** session note giúp tăng recall khi Audit.
- **H3:** context nhiễu làm giảm precision.

Bảng này đủ làm một chương riêng trong báo cáo và là bằng chứng rõ ràng cho đóng góp của TV2.

*Cập nhật 30/11 (D2):* vì các bước dọn chỉ chạy khi vượt ngưỡng, ở `W_exp` = 200k Judge gần như không dọn. Các chiến lược S0–S4 chạy ở cửa sổ thí nghiệm **48k** để cơ chế dọn thật sự được kích hoạt; thí nghiệm chính RQ1 dùng 200k.

### 3.4 Cửa sổ context: cố định hay theo từng model?

Các model mạnh hiện nay (Claude, Gemini Flash…) đều có cửa sổ context rất lớn, nhưng giới hạn output và giá mỗi hãng khác nhau.

**Quyết định đề xuất: dùng một ngưỡng cố định chung cho thí nghiệm, nhỏ hơn nhiều so với cửa sổ tối đa của model. Giới hạn thật của từng model chỉ dùng để kiểm tra an toàn.**

Lý do không để mỗi model dùng hết cửa sổ của nó:

1. **TV2 không có gì để đo.** Run khó dùng hết một cửa sổ khổng lồ. Context không bao giờ đầy thì cơ chế dọn dẹp không bao giờ chạy, bảng ablation ra ≈ 0.
2. **Rất tốn tiền.** Mỗi lượt gửi lại toàn bộ context, nên để context phình to thì chi phí mỗi run tăng rất nhanh. Cache có thể giảm số tiền thật trả cho provider, nhưng số token logic dùng để so sánh thì không đổi.
3. **Context càng dài, model càng dễ bỏ sót** thông tin nằm giữa. Mức độ tùy model, nên đây là điều cần đo.
4. **Công bằng giữa các provider (RQ3).** Cùng một ngưỡng thì mọi model chơi cùng luật, RQ3 so model chứ không so cách dọn dẹp.

| Thành phần | Cố định hay theo model |
|---|---|
| Cửa sổ thí nghiệm `W_exp` (phải ≤ cửa sổ nhỏ nhất trong các model dùng) | Cố định |
| Phần chừa cho câu trả lời (phải nằm trong giới hạn output của mọi model) | Cố định |
| Ngưỡng bắt đầu dọn | Cố định |
| Đếm token để quyết định (o200k, xem 3.2) | Cố định |
| Kiểm tra giới hạn cứng (giới hạn và cách đếm thật của từng model) | Theo model |
| Báo cáo chi phí (số token thật và giá thật của từng provider) | Theo model |

**Đã chốt (30/11/2026):** `W_exp` = **200k**, dọn khi vượt 80% và dọn xuống 60%, nhánh thí nghiệm TV2 ở 48k. Bảng cửa sổ của từng model và lý do ở mục 0.1, 0.2.

**Thí nghiệm phụ (nếu còn ngân sách):** chạy thêm nhánh dùng cửa sổ đầy đủ của model, so với nhánh dùng ngưỡng chung có dọn dẹp. Kết quả trả lời câu hội đồng có thể hỏi: *"Model đã có cửa sổ rất lớn, quản lý context để làm gì?"*

**Lưu ý:** RQ3 cần ít nhất 3 provider. Ngưỡng chung phải vừa với tất cả các provider được chọn.

### 3.5 Judge và Audit dùng chung một workflow

**Quyết định: một engine, một workflow, một chính sách cho cả hai chế độ.** Không có thiết kế riêng cho Judge hay Audit.

Trước mỗi lần gọi model, engine làm đúng các bước sau, không cần biết đang chạy chế độ nào:

```
1. Đo       → context sắp gửi nặng bao nhiêu token?
2. So       → còn dưới ngưỡng (80%) không?
                 ├─ Còn  → gửi nguyên văn, không đụng gì
                 └─ Vượt → dọn theo lô trên bản gửi đi, cho tới khi xuống 60%:
3. Ẩn trùng → bản đọc đã nằm trọn trong một lần đọc mới hơn, kết quả lỗi, tìm kiếm rỗng
4. Ẩn cũ    → kết quả tool cũ nhất thay bằng một dòng ghi chú (đọc lại được)
5. Tóm tắt  → vẫn vượt thì nhờ model tóm tắt phần cũ (nếu bật)
6. Vẫn vượt → dừng run, không gọi model
7. Ghi lại  → lưu số liệu: bao nhiêu token, đã dọn gì
```

*Cập nhật 30/11 (D4, D5):* bước "cắt kết quả tool quá dài" của bản đầu được bỏ khỏi chuỗi dọn. Cắt chỉ còn là chốt an toàn lúc đưa kết quả vào lịch sử (một kết quả vượt 25% `W_exp`). Khi dọn, kết quả cũ được **ẩn hẳn** chứ không cắt một nửa, vì một hàm bị cắt giữa thân có thể mất đúng dòng guard.

Judge và Audit chỉ khác ở **dữ liệu đưa vào**, không khác ở cách xử lý:

| | Judge | Audit |
|---|---|---|
| Thứ được ghim (không bao giờ ẩn) | Finding cần chấm | Danh sách lỗi đã tìm thấy |
| Độ dài run | Ngắn | Dài |
| Thường đi tới bước | 2 (gửi luôn) | 4–5 (ẩn, tóm tắt) |

Engine chỉ nhận một **danh sách mục được ghim**; mỗi chế độ tự đưa vào thứ mình cần giữ. Sổ lỗi và bản đồ độ phủ là dữ liệu của Audit workflow (lưu trong database), engine chỉ hiển thị chúng như mọi mục được ghim khác.

**Vì sao dùng chung:**

1. **Công bằng khi nghiên cứu:** khác biệt kết quả chỉ đến từ chế độ, không đến từ cách quản lý context.
2. **Ít việc hơn:** một engine, một bộ test, một chỗ sửa lỗi.
3. **Tự thích nghi:** ngưỡng quyết định khi nào dọn. Judge ngắn thì engine gần như đứng yên, Audit dài thì engine tự làm việc.
4. **Dễ đo đóng góp:** một bộ công tắc dùng chung, bảng ablation rõ ràng.
5. **Dễ mở rộng:** chế độ mới chỉ cần đưa dữ liệu vào cùng engine.

**Hệ quả:**

- Phần khó (ẩn, tóm tắt, sổ ghi chú) được thiết kế nhắm vào Audit. Judge vẫn dùng các bước đo, kiểm tra và cắt.
- Thí nghiệm của TV2 đo chủ yếu trên **Audit**. Với Judge chỉ báo cáo engine kích hoạt bao nhiêu lần, tốn bao nhiêu token.
- "Judge không bao giờ tràn" vẫn là giả định. Giai đoạn đo nền sẽ kiểm chứng; nếu đúng thì đó cũng là một kết quả để ghi vào báo cáo.
- Chỉ tách khi có số liệu cho thấy một cách dọn giúp Audit nhưng làm hại Judge. Kể cả khi đó, cách xử lý là đổi một tham số, không viết engine thứ hai, và phải ghi rõ trong báo cáo.

---

## 4. Phân công

Mỗi người tự thiết kế và lên kế hoạch chi tiết cho phần mình phụ trách. Hai người review chéo cho nhau.

| Người | Phụ trách |
|---|---|
| **Người A — Đo & Ngân sách** | L0 Đo token · L1 Ngân sách (kiểm tra trước khi gọi) · L4 Tóm tắt bằng model · L6 Ghi vết |
| **Người B — Dọn dẹp & Ghi nhớ** | L2 Cắt kết quả tool · L3 Ẩn kết quả cũ · L5 Sổ ghi chú và bộ nhớ dài hạn · Script đo lường, thí nghiệm |

**Thứ tự ưu tiên chung:**

1. Đo nền: độ chính xác của cách đếm token trên Solidity, áp lực context trên các repo contest.
2. Lõi: đo, kiểm tra ngân sách, cắt kết quả tool, ghi vết.
3. Ẩn kết quả cũ, chạy ablation đầu tiên.
4. Tóm tắt, sổ ghi chú, bộ nhớ (gắn với Audit).
5. Đa provider, thí nghiệm chính thức, viết báo cáo.

### 4.1 Ranh giới với các track khác

| Track | TV2 cung cấp | TV2 cần nhận |
|---|---|---|
| TV1 | Hàm kiểm tra ngân sách trước mỗi lần gọi model; số token logic | Thời điểm gọi kiểm tra trong agent loop; thứ tự ưu tiên các điều kiện dừng |
| TV3 | Format lời nhắc khi cắt output | Giới hạn cứng của tool; `read_file` hỗ trợ đọc từ dòng N; token của mô tả tool |
| TV4 | Bước cắt chạy sau bước lọc thông tin nhạy cảm | Quy tắc lọc có version |
| TV5 | Cách đếm token có version; công tắc và số liệu; số token tiết kiệm | Danh sách chia tập train/test (cho memory); thống nhất đơn vị ngân sách |
| TV6 | Dữ liệu về context và các lần dọn dẹp | Hiển thị phân bổ context trong Trace View |

### 4.2 Rủi ro lớn nhất

Judge run ngắn, có thể không bao giờ chạm ngưỡng, khi đó ablation trên Judge ra ≈ 0. Vì vậy cần đo áp lực context càng sớm càng tốt, và đặt trọng tâm thí nghiệm của TV2 vào Audit cùng chỉ số *chi phí*.

---

## 5. Câu hỏi cần chốt với nhóm

1. ~~Cửa sổ thí nghiệm chung `W_exp` là bao nhiêu? Áp cho mọi provider kể cả model có cửa sổ lớn hơn?~~ **Đã chốt: 200k, áp cho mọi provider; nhánh thí nghiệm TV2 48k** (mục 0.1, D1–D2).
2. ~~Ngưỡng chính sách tính theo đơn vị trung lập hay theo tokenizer riêng của từng provider?~~ **Đã chốt: đếm bằng o200k** (mục 3.2). Cần báo TV5 để thống nhất cách tính token khi so sánh.
3. ~~Phần dự trữ cho output của verdict là bao nhiêu token?~~ **Đã chốt: 4k cho model thường, 8–16k cho model suy luận** (D7).
4. ~~Khi đã giảm tải hết mà vẫn tràn: dừng `context_budget` (đề xuất) hay cho phép bỏ bớt lịch sử?~~ **Đã chốt: dừng `context_budget`** (D5).
5. ~~Cắt output tool thuộc tool (TV3) hay thuộc Context Engine (TV2)?~~ **Đã chốt: tool giữ giới hạn cứng (2.000 dòng / 100 KB); Context Engine chỉ áp trần an toàn 25% `W_exp`, có cờ** (D4).
6. Long-term memory có được học từ nhãn của tập train không? Nếu có thì cần quyết định riêng về ranh giới với scorer.
7. Session note có nằm trong bản Judge đầu tiên không? Đề xuất để sau, khi đã có số liệu áp lực context ở giai đoạn 0. *(30/11: vẫn để sau; Judge chưa cần.)*

---

## Tài liệu tham khảo

**Mã nguồn**

- [sst/opencode](https://github.com/sst/opencode) — commit `907b3bc`
- [can1357/oh-my-pi](https://github.com/can1357/oh-my-pi) — commit `2c78d7b` ([README](https://cdn.jsdelivr.net/gh/can1357/oh-my-pi@main/README.md), [Better Stack guide](https://betterstack.com/community/guides/ai/oh-my-pi-ai-coding-agent/))
- [badlogic/pi-mono](https://github.com/badlogic/pi-mono) — commit `2003871`
- [openai/codex](https://github.com/openai/codex) — commit `afb436d`

**Nghiên cứu và tài liệu**

- Lindenbauer et al., *The Complexity Trap: Simple Observation Masking Is as Efficient as LLM Summarization for Agent Context Management*, NeurIPS 2025 — [arXiv 2508.21433](https://arxiv.org/abs/2508.21433), [NeurIPS](https://neurips.cc/virtual/2025/131688)
- OpenHands — [Context condenser guide](https://docs.openhands.dev/sdk/guides/context-condenser), [Condenser architecture](https://docs.openhands.dev/sdk/arch/condenser)
