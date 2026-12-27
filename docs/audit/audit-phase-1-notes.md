# Audit giai đoạn 1: những điểm phải làm đúng của từng phần

Đi kèm [audit-phase-1-plan.md](audit-phase-1-plan.md). Mỗi điểm có lý do, phần lớn lấy từ số liệu của proposal (`audit-pipeline-proposal-vi.md`) và mã Hound gốc (`harness/.hound_reference`).

## 0. Đầu vào chung: snapshot chỉ code (R2)

- Chỉ tạo snapshot từ code và file cấu hình build cần để compile. Không lấy `finding/`, `cases.json`, `report/`, `CASES_LOG.md`, `meta.json`, `.git`.
- Hàm tạo snapshot phải chặn các đường dẫn này (báo lỗi và dừng), kể cả khi `--include-root` trỏ quá rộng; sau đó kiểm lại manifest.
- Mọi file JSON ghi `snapshotId`; B3 và Judge dùng đúng snapshot đó. Lệch `snapshotId` giữa các file là lỗi link.

## 1. Card: Quang Vinh

**Phải làm đúng**

| Điểm | Vì sao |
|---|---|
| Mỗi card là **nguyên 1 hàm**, từ chữ ký tới dấu `}` cuối. Không cắt theo số dòng hay số token. | Trên repo Nado, cắt kiểu "đủ dùng" làm đứt 17,6% hàm, mất dòng ghi state ở giữa. Slither: 0%. |
| **Modifier phải gắn vào card của hàm**: `modifiers` là mã card của modifier trong phạm vi; `modifierNames` luôn ghi đủ **tên** modifier, kể cả `onlyOwner`, `nonReentrant` của OpenZeppelin ngoài phạm vi. Modifier trong phạm vi cũng có card riêng. B3 đọc `modifierNames`, không suy từ `calls`. | Khi thiếu modifier, 27% giả thuyết là báo sai kiểu "hàm này không kiểm quyền" trong khi có `onlyOwner`. |
| Biến state đọc/ghi **lấy từ Slither, không đoán bằng tìm chữ**. Cần cả biến đọc (proposal chỉ ghi biến ghi), vì B2 cần cả 2. | B2 kéo code theo biến state. Sai ở đây thì B2 gom sai. |
| **Vị trí**: Slither trả vị trí theo byte. File có chữ có dấu, emoji hay xuống dòng kiểu Windows (`\r\n`) sẽ lệch nếu cắt nhầm theo ký tự. | Tự kiểm: `code` của card phải trùng y đoạn từ `startLine` tới `endLine` trong file. |
| Card phần đầu contract chứa dòng kế thừa, struct, enum và **khai báo biến state**. | B3 cần biết biến khai báo kiểu gì, giá trị ban đầu là gì. |
| Hàm được kế thừa: card thuộc contract **viết ra** hàm đó, không nhân bản cho từng contract con. | Tránh trùng card, tránh 1 hàm có nhiều mã. |
| **Chỉ cắt file trong phạm vi contest**. Thư viện ngoài (OpenZeppelin…), test, mock thì không làm card; ghi tên hàm ngoài phạm vi vào `externalCalls`, không nhét vào `calls`. | Trên Nado, bỏ phần ngoài phạm vi giảm 81% chữ thừa. `calls` chỉ chứa mã card có thật nên không thể chứa hàm ngoài phạm vi. |
| **Slither chạy trên snapshot** (snapshot có sẵn `lib/`, `foundry.toml`… để compile) nhưng **chỉ làm card cho file trong phạm vi**, giữ nguyên đường dẫn tương đối từ gốc snapshot. | B3 và Judge đọc code qua cùng snapshot. Đường dẫn hay số dòng trong card lệch snapshot thì dẫn chứng của finding trỏ sai chỗ. |
| **Không compile được**: chuyển sang cắt theo chữ, ghi `method: "text"`, bắt buộc `warnings` không rỗng và `producer.flags.textFallback: true`. B3 hạ `confidence` xuống LOW cho finding dựa vào modifier hoặc state. Không được im lặng. | Phải biết kết quả nào chạy trên dữ liệu kém; text mode không có dữ liệu modifier/state đáng tin. |

**Lưu ý thêm**
- Slither là Python nên có 1 script Python nhỏ (`slither_facts.py`) chỉ để lấy biến đọc/ghi và lời gọi. Chọn phạm vi, biên dịch, cắt card, tự kiểm và ghi `cards.json` đều là TypeScript. Công cụ và thư viện cài bằng `cards:prepare` (Bun + lockfile trong repo). Chi tiết: [card-phase-1.md](card-phase-1.md).
- **Đã xong:** chạy Slither trên 23 contest có trong dataset, cả 23 đều compile được.

**Tự kiểm:** 0 card lệch ngoặc; mọi hàm trong phạm vi đều có card (kể cả internal/private, vì `calls` và state-pivot cần; riêng hàm khai báo trong interface không có card riêng, cả interface nằm trong 1 card `#header` và được đếm bằng chỉ số riêng); mọi mã trong `calls`, `modifiers` đều có thật trong file; mọi modifier của hàm đều có tên trong `modifierNames`.

## 2. Graph: Bảo An

**Phải làm đúng**

| Điểm | Vì sao |
|---|---|
| **Mỗi nút phải trỏ về ít nhất 1 mã card có thật.** Code tự kiểm: mã card không có trong `cards.json` thì sửa hoặc bỏ nút. | Hound gốc có 59% nút không trỏ về code nào, nên phần sau phải đoán và bịa. Với card Slither: 100% nút có căn cứ. |
| Đưa **card** cho model (kèm mã card), không đưa file thô. | Có vậy model mới trả đúng mã card để nối. |
| Bản đồ **chỉ mô tả hệ thống, không ghi nhận xét lỗi**. Hound cũng để trống phần "nhận xét/giả định" khi dựng. | Tìm lỗi là việc của B3. Nếu bản đồ đã có ý kiến lỗi thì B2, B3 bị dắt theo. |
| Mỗi bản đồ **phủ toàn hệ thống theo góc nhìn của nó**, không chia theo file hay theo contract. | Lỗi nặng thường nằm ở chỗ 2 contract gặp nhau. Chia theo contract sẽ mù đúng chỗ đó. |
| Dựng **1 lần mỗi contest** rồi lưu lại dùng lại. Ghi model và số vòng vào `producer.model` / `producer.flags` của `graphs.json`. | Đây là phần chuẩn bị tốn token nhất. |

**Tự kiểm:** tỉ lệ nút có mã card (mục tiêu 100%); số nút lẻ loi; mỗi bản đồ có focus khác nhau.

## 3. B1 Goal: Thế Vinh (chưa làm RAG)

**Phải làm đúng**

| Điểm | Vì sao |
|---|---|
| **Chọn hàm nào để sinh goal:** hàm public/external có ghi state hoặc chuyển tiền. Bỏ hàm chỉ đọc, getter. | Chi phí tăng theo số goal (có thể gấp ~10 lần), nên phải chọn. |
| **Có trần số goal** cho cả repo (đề xuất 10 ở giai đoạn 1) và trần mỗi hàm. Ghi vào `producer.flags` của `goals.json`. | Như trên. |
| Khi tách bước, **chỉ mô tả code làm gì, không đoán bước nào có lỗi**. Mỗi bước giữ số dòng. | Phần "đoán lỗi" để cho bước sinh goal (và RAG sau này). Bước tách mà đoán lỗi thì RAG sau này không dùng được. |
| Tách riêng thành 1 bước mỗi khi có: **gọi ra contract khác, đọc giá, phép tính tỉ lệ/chia, kiểm quyền, ghi state**. Gộp các dòng vụn vặt. | Đây là chỗ lỗi hay nằm. Gộp chung thì lỗi bị chìm. |
| **Mỗi goal là 1 nghi vấn**, kiểm được, nói rõ bước nào (`targetSteps`) và cần xem hàm/biến nào (`focusCardIds`). | B2 dùng `focusCardIds` làm điểm xuất phát. Thiếu thì B2 không biết gom từ đâu. |
| Goal **không đưa ra bằng chứng khai thác**. Chỉ nêu điều cần kiểm. | Chứng minh là việc của B3. |
| Bỏ goal trùng nhau (cùng hàm, cùng nghi vấn). | Mỗi goal tốn 1 lượt B2 + B3. |

**Lưu ý về chấm điểm (việc của scorer):** goal trong dataset viết trung lập, chỉ nói vùng code (vì không được lộ đáp án). Goal của B1 theo proposal thì nêu nghi vấn cụ thể. Không mâu thuẫn: scorer chấm B1 bằng **trùng vùng code** (`symbol` của các card trong `focusCardIds` có trùng `target_entrypoint` hoặc `required_functions` của case không), không so câu chữ. B1 không đọc dataset.

## 4. B2 Gom code: Đức Toàn

**Phải làm đúng**

| Điểm | Vì sao |
|---|---|
| Hỏi model **thứ hạng**, không hỏi điểm số 0–1. | Model cho điểm không ổn định (hay dồn về 0,8–0,95). Thứ hạng thì so được giữa các model. |
| `focusCardIds` của goal luôn được tính như 1 phiếu hạng nhất. | Giữ việc gom quanh đúng chỗ B1 chỉ ra. |
| **Kéo theo biến state, không chỉ theo "hàm gọi hàm".** | Nhiều lỗi xảy ra giữa 2 hàm không gọi nhau nhưng dùng chung biến (reentrancy, lệch sổ sách). |
| Kéo theo biến state **có trần** (đề xuất tối đa 5 hàm mỗi biến, ưu tiên hàm ghi). Bỏ qua biến dùng ở khắp nơi như cờ khoá. | Nếu không, bundle phình ra cả repo. |
| **Luôn kèm card của modifier trong phạm vi (`modifiers`) và card phần đầu contract** (khai báo biến). Modifier thư viện không có card: B3 đọc tên qua `modifierNames`. | Thiếu modifier thì B3 báo sai "không kiểm quyền". Thiếu khai báo biến thì B3 đoán kiểu dữ liệu. |
| **Mọi card chọn phải là mã có thật trong `cards.json`.** Không có vòng model "đủ chưa, thiếu hàm gì". | Proposal chỉ ra vòng hỏi này làm model bịa tên hàm không tồn tại và lặp vô tận. |
| Ghi `why` cho từng card (từ focus / bản đồ nào / kéo theo biến nào). | Giai đoạn 2 cần biết nguồn nào giúp ích, nguồn nào chỉ thêm rác. |
| Cờ `tokenBudget` của B2 **mặc định 4.096 token mỗi bundle**. Ngân sách này phải nhỏ hơn cửa sổ model B3 trừ phần prompt. B3 có trần token riêng. | Ngân sách cố định sẽ vỡ khi đổi model; tách trần B2 và B3 để không cắt cụt prompt phản biện. |
| Kèm **bảng biến state** (`stateTable`): biến nào, ai ghi, ai đọc, ai bảo vệ. | Proposal gọi là "ma trận State-Pivot", giúp B3 thấy ngay điểm chạm giữa các hàm. |

**Việc của scorer, không phải B2:** so `symbol` của các card trong bundle với `required_functions` của dataset (cùng dạng `Contract.hàm`, không cần đổi tên) để chấm `required_recall` (bao nhiêu hàm cần thiết lọt vào bundle) và `noise` (bao nhiêu hàm thừa). B2 và mọi artifact không được đọc dataset hay `required_functions` (R2); nếu hàm trong dataset nằm ngoài phạm vi thì scorer loại khỏi mẫu số và báo riêng.

## 5. B3 Tìm lỗi: Nhật Đạt

**Phải làm đúng** (các luật chống báo sai, lấy từ prompt Hound)

| Điểm | Vì sao |
|---|---|
| **Chỉ nêu lỗi khi nguyên nhân gốc thấy rõ trong code được đưa.** Bằng chứng yếu thì hạ độ tin hoặc bỏ. Ít mà chắc. | Báo sai nhiều thì precision tụt và tốn token Judge. |
| Mỗi finding **phải trích file và dòng có thật**. Code kiểm: file tồn tại, dòng nằm trong card. | Judge từ chối finding nhắm vào hàm không tồn tại. Đề tài yêu cầu "dẫn chứng dòng mã". |
| **Không tính là lỗi khi chỉ xảy ra nếu admin/role tin cậy làm bậy.** Ghi rõ trong prompt. | Đây là điểm yếu Judge đã gặp (sukukfi): báo lỗi kiểu "admin có thể rút hết tiền". |
| Chỉ giữ **High/Medium** trong đầu ra chính. Low ghi riêng. | Audit đo trên High/Medium. |
| Bỏ trùng giữa các goal: cùng nguyên nhân gốc + cùng đoạn code thì gộp (Hound có sẵn cách làm này). | Nhiều goal có thể ra cùng 1 lỗi. |
| **Viết `reportMarkdown` đúng mẫu `Target: Contract.hàm`, `Root cause: ...`, `Attack scenario: ...` hoặc `Impact: ...`.** Dòng `Target:` phải khớp `targetSymbols`; report ≤64.000 byte UTF-8. Không dùng heading `## Target`. | Judge chỉ tách target từ dòng key `Target:`; heading làm target rỗng và Judge trả "không chấm được". Giới hạn 64k byte khớp `SnapshotIngestion.MaxReportBytes`. |
| Trước khi gửi Judge, chạy report qua `draftClaim` + `missingFields` của `@harness/core`; thêm test bằng report tiếng Việt. | Test schema không chứng minh Judge đọc được; phải kiểm bằng đúng bộ đọc của Judge. |
| Nếu `cards.method: "text"`, hạ `confidence` xuống LOW cho finding dựa vào modifier hoặc state; không kết luận "thiếu guard" khi `modifierNames` rỗng vì text mode. | Text mode không có dữ liệu modifier/state đáng tin; giữ nguyên confidence sẽ tái tạo false positive 27%. |
| **Judge chỉ gắn nhãn, không xoá finding** ở giai đoạn 1. | Judge còn yếu ở ca sai: bản val chỉ bắt được 2/10 ca invalid. Dùng làm bộ lọc lúc này sẽ cho kết quả không đáng tin. |
| Chỉ gửi Judge các finding High/Medium, có trần số lượng. | Mỗi lần Judge tốn khoảng 90,6k token (val 20 case × 3 run). B3 có trần token riêng cho vòng sinh + phản biện. |
