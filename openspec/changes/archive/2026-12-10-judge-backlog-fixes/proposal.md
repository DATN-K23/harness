# Proposal: sửa các lỗi tồn đọng sau đợt kiểm lại 10/12

> Trạng thái: ngày 09/12/2026 (UTC) Pon bảo "ok á viết plan trong openspec rồi apply luôn". Đã apply và kiểm offline; chưa chạy live. Số liệu gốc ở `docs/judge-reports/read-file-no-progress-check.md`, mục "Kiểm lại sau khi gộp PR #16".

## Why

Đợt kiểm lại 10 ca trên nhánh đã gộp PR #16 còn ba lỗi:

1. **Hướng xác minh trả cả verdict.** 11 lần trong 8/10 run, và hầu hết lỗi `SCHEMA_VIOLATION` ở gốc từ 08/12 có cùng nguyên nhân: ở bước forward/backward, glm trả nguyên một verdict JSON (`validity`, `verificationStatus` …) thay cho kết quả hướng (`reachability`/`reconstruction`). Thông báo sửa hiện tại ("Return only JSON with the required reachability and explanation fields …") không nói reply sai ở đâu, nên basin-44 lặp lại 3 lần và hết lượt sửa, không có verdict.
2. **Đọc nhầm docs thành "đúng thiết kế".** sukukfi-M02 có cả hai hướng ghi `intendedBehavior: yes`, đều trích `KNOWN_ISSUES.md:569-574`. Đoạn đó chỉ là nguyên tắc chung, không nhắc `ERC7575VaultUpgradeable` hay `fulfillRedeem`. Pha verdict vì vậy ra invalid, nên run kết thúc unverified (nhãn là valid).
3. **titles-M02 bị từ chối "unsafe or malformed metadata".** Regex chặn khoá metadata trong văn xuôi khớp `` `TitlesCore::createEdition` ``: "Ti**tlesCore**" chứa "score" và sau đó là dấu `:`. Đây là bug: `::` là toán tử phạm vi của Solidity, không phải khoá. Cùng lỗi này chặn 7/9962 report trong contest-dataset.

Ngoài ra, cờ `readEndLineWindow` (change `judge-read-window-and-no-progress`) đã thừa sau PR #16.

## What Changes

1. **`directionRepairHint`** (`off`|`on`). Khi reply của một hướng không parse được, thông báo sửa nói rõ "Your reply was a verdict" (nếu reply có `validity`, `verificationStatus` hoặc `reasonCode`), nhắc không đưa các trường của verdict, và đưa đúng dạng JSON của hướng đó. Lượt sửa giữ nguyên.
2. **`intentSourceNamesTarget`** (`off`|`on`). Khi một hướng trả `intendedBehavior: yes`, harness đọc các dòng nó trích. Nếu không dòng nào nhắc tên contract hoặc hàm đích của claim (so khớp nguyên từ), câu trả lời được ghi thành `unclear` trước khi lưu kết quả hướng. Vì vậy luật intent không kích hoạt, và pha verdict thấy `unclear`.
3. **Bug fix kiểm metadata.** Khoá metadata trong văn xuôi không được theo sau bởi `:` thứ hai. Không đổi kết quả của report vốn đã được nhận: chỉ report đang bị từ chối nhầm mới được nhận.
4. **Bỏ cờ `readEndLineWindow`** khỏi code, schema, CLI và test.
5. Schema và `JudgeRunner` để tắt mặc định (R1). Từ 10/12, CLI bật cả hai mặc định; tắt bằng `--no-direction-repair-hint` và `--no-intent-source-names-target`.

## Không làm

- Không đổi số lượt sửa schema hay parser JSON.
- Không xử lý trường hợp docs có nhắc đúng tên đích nhưng bị model đọc ngược nghĩa (titles-M04: README nói admin *được* cấp quyền). So khớp tên không bắt được loại này; ghi lại là giới hạn.
- Không sửa các khớp khác của bộ kiểm metadata (`Score:`, `labels:` …), vì chưa xác định chúng là chặn nhầm.
- Không sửa contest-dataset, không chạy live.

## Capabilities

### Modified

- `judge-run-lifecycle`: hai cờ mới, và bug fix kiểm metadata.
- `cli-run-entrypoint`: hai cờ CLI.

## Ảnh hưởng

- `packages/core/src/runner/judge-step.ts` (`directionRepairHint`, áp `intentSourceNamesTarget` trước khi lưu kết quả hướng).
- `packages/core/src/judge/evidence-references.ts` (`spansNameTarget`), `judge/bidirectional-verifier.ts` (`VerificationChecks`).
- `packages/core/src/ingestion/judge-report.ts` (regex).
- `packages/protocol/src/run-config.ts`, `packages/core/src/runner/{run-config,judge-runner,run-stages}.ts`, `packages/cli/src/index.ts`.
- Xoá `packages/core/src/tool/end-line-window.ts` và test của nó.
