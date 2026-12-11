# Proposal: Judge kiểm "hành vi có chủ đích", trust `unclear`, đọc docs và nhận claim về hàm thiếu

> Trạng thái: Pon duyệt ngày 08/12/2026 ("Ngoại trừ cái này thử làm những đề xuất còn lại, tạo change để bắt đầu lên plan và apply luôn đi"). Chỉ kiểm offline. Chạy live cần duyệt riêng.
> Nguồn: mục "Phân tích ca sai" trong `docs/judge-reports/judge-trust-impact-check.md` (7 bài sai sau đợt live 08/12).

## Why

Sau change `judge-trust-and-impact-checks`, đợt live 08/12 vẫn còn 7 bài sai. Phân loại:

| Bài | Nguyên nhân | Change này xử lý? |
|---|---|---|
| sukukfi-535 | trust trả `unclear` nên luật trust không chạy | Có: `trustUnclearBlocksValid` |
| sukukfi-M02, titles-391, pooltogether-64 | model coi là hành vi thiết kế nhưng TV4 đòi guard trong mã | Có: `intentCheck` + `--include-docs` |
| titles-M04 | claim về hàm không có trong contract (FeeManager kế thừa `grantRoles` từ solady), ingestion báo `target_not_found` | Có: `missingFunctionClaims` |
| basin-123 | model không đọc hết LUT | Không: chọn model mạnh hơn lúc chạy (ghi trong design) |
| titles-373 | lỗi nhãn (Excluded, cùng gốc với H-01) | Không: đã loại khỏi phạm vi |

Không làm hai đề xuất Pon đã loại: chạy 3 lần bỏ phiếu, và tách "đúng kỹ thuật" với "nhãn nền tảng".

## Phục vụ câu hỏi nghiên cứu nào

RQ1 (precision và recall của Judge). Judge cũng là bước kiểm chứng của Audit Mode.

## What Changes

1. **Prompt hướng v4** (`forward-verification.v4`, `backward-verification.v4`), sửa từ v3:
   - `trustedMisuse: yes` bao cả contract/tham số do vai trò tin cậy đăng ký hoặc cấu hình sai. Admin nhầm cũng tính, không cần ác ý.
   - "reachable" nghĩa là đạt được thay đổi trạng thái report mô tả. Chỉ gọi được hàm (ví dụ hàm view) thì chưa đủ.
   - Thêm `intendedBehavior` (`yes`|`no`|`unclear`) và `intendedBehaviorSource` (`file:start-end`). `yes` chỉ khi có tài liệu trong snapshot nói rõ hành vi là có chủ đích.
2. **Luật mới**, mỗi luật một cờ riêng (R1), mặc định `off`:
   - `trustUnclearBlocksValid=on`: khi `trustCheck=on` và một trong hai hướng trả trust `unclear`, kết quả agreed-valid thành `disputed`. Verdict khi đó không bao giờ là valid.
   - `intentCheck=on`: hai hướng cùng `intendedBehavior: yes` và harness đọc được dòng trích dẫn của mỗi hướng trong snapshot → verdict `invalid / INTENDED_BEHAVIOR`. Bằng chứng là chính các dòng harness đọc. Trích dẫn không resolve được thì bỏ qua luật.
   - `missingFunctionClaims=on`: ingestion nhận claim `Contract.function` khi contract có trong mã của dự án nhưng không khai báo hàm đó (kế thừa hoặc thiếu hẳn). `targetSource` ghi là `missing_function`.
3. **`repo add --include-docs`**: snapshot giữ thêm `README*.md`, `KNOWN_ISSUES*.md` ở gốc và `docs/**/*.md`, cạnh các include root. Không bao giờ nhận đường dẫn có `finding`, `report`, `judg`, `adjudic`, `ground`, `label`, `score` hay tệp `cases.json` (R2). Danh sách tài liệu đã nhận được ghi vào `manifest.docs`.
4. Reason code mới chỉ harness đặt: `INTENDED_BEHAVIOR`. Model không được dùng (không có trong schema submission).

## Không làm

- Không chạy 3 lần bỏ phiếu. Không tách nhãn kỹ thuật/nền tảng.
- Không sửa nhánh PoC, `judge-system.v2`, dataset hay nhãn.
- Lúc đầu không đổi mặc định CLI. Sau đợt live 52 run, ngày 09/12 Pon chọn bật mặc định `trustUnclearBlocksValid`, `missingFunctionClaims` và nạp docs. `intentCheck` vẫn tắt, và luật intent được sửa (design §8).
- Không chạy model thật.

## Capabilities

### Modified

- `judge-run-lifecycle`: prompt v4, luật `trustUnclearBlocksValid` và `intentCheck`, reason code `INTENDED_BEHAVIOR`, ingestion `missing_function`.
- `cli-run-entrypoint`: `--trust-unclear-blocks-valid`, `--intent-check`, `--missing-function-claims`, `repo add --include-docs`.
- `secure-source-tools`: chính sách nhận tài liệu công khai khi có `includeDocs`, `manifest.docs`.

## Ảnh hưởng

- `packages/protocol`: 3 cờ config, reason code, `TargetSource` thêm `missing_function`.
- `packages/core`:
  - prompt v4;
  - `judge/bidirectional-verifier.ts`, `structured-output.ts`, `evidence-references.ts` (`readCitedSpans`), `verdict-policy.ts` (`composeIntentVerdict`);
  - `runner/judge-step.ts`, `judge-runner.ts`, `run-config.ts`, `run-stages.ts`;
  - `ingestion/target-resolver.ts`, `snapshot-ingestion.ts`;
  - `source/snapshot-manager.ts`, `manifest.ts`.
- `packages/cli`: các cờ mới.
- Khi các cờ tắt, prompt, digest prompt, tool schema và verdict không đổi. Config digest của run mới có thêm 3 trường `off` (R1).
