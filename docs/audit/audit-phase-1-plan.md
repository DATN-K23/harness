# Kế hoạch Audit Mode, giai đoạn 1

## Chốt mốc tích hợp ngày 01/01/2027

**Đạt mục tiêu bàn giao qua file trên Fjord.** Phiên DeepSeek Low ngày 31/12/2026 hoàn thành với 57 card, 4 graph, 10 goal và 10 bundle. B3 xử lý 10/10 goal, Judge gắn nhãn cho 2/2 finding và [báo cáo ngoại tuyến](offline-reporting.md) ghi nhận hồ sơ đầy đủ.

Low và High đều dùng lại đầu ra từ Card đến B2 của phiên gốc tương ứng. High giữ trạng thái `partial` do một lượt xếp hạng lỗi ở B2. [Số liệu B3](../../openspec/changes/archive/2027-01-01-b3-accounting-benchmark/tasks.md) chỉ phản ánh phần đã đo. Cả 4 finding đều có nhãn `unverified`.

Giai đoạn 2 cần đánh giá riêng chất lượng Judge, chi phí và khả năng tái lập. Chưa có bằng chứng cả sáu bước đều chạy mới và thành công trong cùng một phiên. Kế hoạch gốc được giữ bên dưới để đối chiếu phạm vi nghiệm thu.

## Kết luận nhanh

- Giai đoạn 1 chỉ cần **chạy được từ đầu đến cuối** trên 1 contest nhỏ. Mỗi phần làm **bản đơn giản nhưng đúng hướng proposal**, để giai đoạn 2 chỉ phải làm tốt hơn chứ không phải làm lại.
- Mỗi phần là **một hộp: nhận file JSON, ghi file JSON**. Không ai gọi thẳng code của người khác, nên 5 người làm song song được.
- Chỉ có **1 quy ước bắt buộc với cả nhóm: mã card** (tên duy nhất của mỗi hàm, mục 3.1). Phần Card đặt mã này, mọi phần khác chỉ dùng lại.
- **Card là gốc của mọi phần.** Quang Vinh nộp `cards.json` mẫu sớm nhất, và việc đầu tiên là thử Slither trên cả 23 contest (không tốn tiền model).
- Các điểm **"phải làm đúng"** của từng phần nằm ở file riêng `audit-phase-1-notes.md`. Đây là các điểm proposal đã chứng minh: làm sai thì phần sau hỏng theo.

## 1. Luồng chạy

```
Snapshot contest (chỉ code + file cấu hình build)
  │
  ├─► [Card]  Quang Vinh ─► cards.json ───────────────────────────┐
  │                            │                                   │
  │                            ▼                                   │
  └────────────────► [Graph] Bảo An ─► graphs.json                 │
                                         │                         │
            [B1 Goal] Thế Vinh ◄─────────┴──(tuỳ chọn)── cards.json
                    │
                    ▼  goals.json
            [B2 Gom code] Đức Toàn ◄── cards.json + graphs.json
                    │
                    ▼  bundles.json
            [B3 Tìm lỗi] Nhật Đạt ──► findings.json ──► Judge có sẵn gắn nhãn ──► report
```

Mọi file của một lần chạy nằm chung thư mục `runs/<mã-lần-chạy>/`. Cờ và model của từng phần ghi trong `producer.flags` / `producer.model` ở phần đầu file mà phần đó tạo ra (R1).

### 1.1. Đầu vào: snapshot chỉ code (R2)

Tạo snapshot từ thư mục contest nhưng **chỉ lấy code và file cấu hình build cần để compile** (`src/`, `lib/`, `foundry.toml`, `remappings.txt`, `package.json`…). Tuyệt đối không lấy `finding/`, `cases.json`, `report/`, `CASES_LOG.md`, `meta.json`, `.git`.

Bộ tạo snapshot phải có hàm chặn: gặp các đường dẫn trên thì **báo lỗi và dừng**, kể cả khi `--include-root` trỏ quá rộng. Sau khi tạo, kiểm lại danh sách file trong manifest.

Mọi file JSON của pipeline ghi `snapshotId` ở phần đầu (cùng `runId`). B3 và Judge dùng đúng `snapshotId` đó; `checkAuditArtifactLinks` báo lỗi nếu các file lệch `snapshotId`.

## 2. Bảng tóm tắt

| Phần | Người | Nhận | Ghi ra | Gọi model? | Để giai đoạn 2 |
|---|---|---|---|---|---|
| Card | Quang Vinh | Snapshot (mục 1.1) | `cards.json` | Không | Tối ưu cách cắt khi không compile được |
| Graph | Bảo An | `cards.json` | `graphs.json` | Có | Chọn số graph, số vòng dựng tốt nhất |
| B1 Goal | Thế Vinh | `cards.json` (+ graph) | `goals.json` | Có | Cắm RAG bug cũ vào |
| B2 Gom code | Đức Toàn | 1 goal + `cards.json` + `graphs.json` | `bundles.json` | Có, nhẹ | Giảm điểm phần đã xem nhiều, chỉnh các hệ số |
| B3 Tìm lỗi | Nhật Đạt | 1 goal + 1 bundle + `cards.json` (lấy code) | `findings.json` | Có | Dùng Judge để lọc bỏ finding sai |

---

## 3. Định dạng file chung

Đã viết thành file contract: **`packages/protocol/src/audit-artifacts.ts`** (kèm test `packages/protocol/test/audit-artifacts.test.ts`). File đó là nguồn đúng duy nhất; ghi chú trong file giải thích từng trường và lưu ý. Ai đổi một trường phải báo cả nhóm và tăng `schemaVersion`.

### 3.1 Mã card (quy ước bắt buộc)

`<đường dẫn file>:<Tên contract>.<tên hàm>(<kiểu tham số>)`

- Hàm: `src/Vault.sol:Vault.withdraw(uint256,address)`. Phần `tên(kiểu)` lấy đúng `solidity_signature` của Slither.
- Modifier: `src/Vault.sol:Vault.onlyOwner`. Phần đầu contract: `src/Vault.sol:Vault#header`.
- Mỗi card hàm còn có `symbol` dạng `Contract.hàm` (vd `Vault.withdraw`), đúng dạng `required_functions` của dataset, để chấm điểm.

Schema card khác `Card` của proposal (Hound + các trường bổ sung cho harness): harness viết bằng TypeScript nên không cần giữ tương thích Hound (Python); mã card đọc được và có `symbol` để khớp thẳng dataset; dùng số dòng thay offset ký tự vì Judge và dataset đều trích theo dòng.

### 3.2 Các file và trường chính

| File | Ai ghi | Trường chính |
|---|---|---|
| `cards.json` | Card | `method` (slither/text), `warnings`, `cards[]`: `id`, `kind`, `symbol`, `file`, `startLine`/`endLine`, `code`, `modifiers`, `modifierNames`, `readsState`, `writesState`, `declaresState`, `calls`, `externalCalls`, `tokenEstimate` |
| `graphs.json` | Graph | `graphs[]`: `name`, `focus`, `nodes[]` (`id`, `type`, `title`, `cardIds` ≥1), `edges[]` (`from`, `to`, `type`, `cardIds`). Bản đồ đầu là `SystemArchitecture` |
| `goals.json` | B1 | `goals[]`: `id` (G-01), `entryCardId`, `steps[]` (`n`, dòng, `action`, `kind`), `question`, `targetSteps`, `focusCardIds`, `graphNames`, `priors` (rỗng ở giai đoạn 1) |
| `bundles.json` | B2 | `bundles[]`: `goalId`, `cards[]` (`id`, `why[]`: focus/graph+rank/state/modifier/header), `stateTable`, `tokenEstimate` ≤ `tokenBudget` (cờ cấu hình, mặc định 4.096 token mỗi bundle) |
| `findings.json` | B3 | `findings[]`: `findingId` (F-01), `goalIds`, `title`, `severity` (HIGH/MEDIUM), `confidence`, `targetSymbols`, `rootCause`, `attack`/`impact`, `citesEvidence`, `extraCardIds`, `reportMarkdown`, `judge` |

Mọi file có chung phần đầu: `schemaVersion`, `runId`, `snapshotId`, `repo`, `producer` (phần nào, model nào, cờ nào, cho R1).

## 4. Từng phần làm gì

Các điểm "phải làm đúng" của từng phần nằm ở file riêng: [audit-phase-1-notes.md](audit-phase-1-notes.md).

### 4.1 Card: Quang Vinh

**Làm gì:** dùng Slither đọc code đã compile, cắt mỗi hàm, mỗi modifier và phần đầu mỗi contract thành 1 card, kèm thông tin: modifier nào bọc hàm (cả tên modifier ngoài phạm vi như `onlyOwner`, `nonReentrant`), biến state nào được đọc/ghi, hàm nào được gọi.

Điểm phải làm đúng: xem file lưu ý, mục cùng tên.

### 4.2 Graph: Bảo An

**Làm gì:** cho model xem các card rồi dựng vài "bản đồ" của hệ thống, mỗi bản đồ nhìn từ 1 góc (kiến trúc chung, dòng tiền, phân quyền, thay đổi state…). Đây là phần "Modelling" trong sơ đồ.

**Cách làm theo Hound (2 bước)**
1. **Chọn bản đồ:** model đề xuất cần dựng những bản đồ nào, mỗi cái có `name` và `focus`. Bản đồ đầu **luôn là `SystemArchitecture`**. Các bản đồ còn lại phải là các góc nhìn khác nhau, không trùng (không dựng 2 bản đồ "ai gọi ai"). Có trần số bản đồ (đề xuất 4).
2. **Dựng từng bản đồ qua vài vòng:** vòng đầu thêm nút và cạnh, các vòng sau nối các nút còn lẻ loi và thêm cạnh còn thiếu. Cạnh có loại rõ ràng (`guarded_by`, `mints`, `transfers`, `writes`…).

Điểm phải làm đúng: xem file lưu ý, mục cùng tên.

### 4.3 B1 Goal: Thế Vinh (chưa làm RAG)

**Làm gì:** với mỗi hàm quan trọng, tách hàm thành các bước rồi cho model nêu ra các "câu hỏi điều tra" (goal) để B2, B3 đi kiểm.

**Proposal B1 có 4 bước, giai đoạn 1 làm 2:**

| Bước trong proposal | Giai đoạn 1 |
|---|---|
| 1. Tách hàm thành 3–10 bước | **Làm** |
| 2. Tra bug cũ cho từng bước (RAG) | Bỏ. Để `priors: []` |
| 3. Lọc, gộp bug cũ | Bỏ |
| 4. Sinh goal từ code + các bước (+ bug cũ) | **Làm**, chưa có bug cũ |

Proposal có sẵn đường "không tìm được bug cũ thì sinh goal như Hound gốc". Giai đoạn 1 chính là đường đó, nên sau này cắm RAG vào chỉ thêm, không phải sửa.

Điểm phải làm đúng: xem file lưu ý, mục cùng tên.

### 4.4 B2 Gom code: Đức Toàn

**Làm gì:** với mỗi goal, chọn ra đúng các card mà B3 cần đọc, vừa đủ, không thừa, nằm trong giới hạn token.

**Proposal B2 có 5 bước, giai đoạn 1 làm 4:**

| Bước | Ý nghĩa dễ hiểu | Giai đoạn 1 |
|---|---|---|
| 1. Hỏi từng bản đồ (Graph Specialist) | Mỗi bản đồ 1 lượt model nhẹ: "với goal này, nút nào của bản đồ tôi quan trọng nhất?", trả **danh sách xếp hạng** | Làm |
| 2. Gộp các danh sách (VN-RRF + IVF) | Cộng điểm theo thứ hạng; nút có ở mọi bản đồ (nút "trung tâm") bị giảm điểm để không lấn át nút nhỏ quan trọng | Làm (chỉ là 1 công thức) |
| 3. Giảm điểm phần đã xem nhiều lần (decay) | Chỉ có ý nghĩa khi chạy nhiều vòng | Để giai đoạn 2 |
| 4. Kéo theo biến state (State-Pivot) | Hàm được chọn đọc/ghi biến nào, thì lấy thêm các hàm khác ghi biến đó, modifier bảo vệ, hàm đọc nó | Làm |
| 5. Xếp vào ngân sách token | Xếp card còn lại theo score giảm dần, lấy lần lượt tới khi đầy; card vượt ngân sách thì bỏ qua | Làm |

Điểm phải làm đúng: xem file lưu ý, mục cùng tên.

### 4.5 B3 Tìm lỗi: Nhật Đạt

**Làm gì:** cho model "suy nghĩ sâu" trên goal + code trong bundle, đưa ra lỗ hổng High/Medium kèm dòng mã, rồi tự phản biện để loại cái sai. Cuối cùng đưa từng finding qua Judge có sẵn để gắn nhãn.

**Cách làm theo Hound (phần "deep think")**
1. Đưa model: goal, các bước của hàm, code các card trong bundle, bảng biến state.
2. Model trả danh sách giả thuyết: tiêu đề, nguyên nhân gốc, cách tấn công, hậu quả, code bị ảnh hưởng, mức độ, độ tin.
3. **Tự phản biện:** với mỗi giả thuyết, tìm lý do nó sai (có `require`, modifier, khoá reentrancy nào chặn không? ai được gọi hàm này?). Được dùng các tool đọc file có sẵn của harness để kiểm thêm, nhưng ghi lại đã đọc thêm card nào.

Điểm phải làm đúng: xem file lưu ý, mục cùng tên.
