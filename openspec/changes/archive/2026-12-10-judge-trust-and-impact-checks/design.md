# Design: kiểm vai trò tin cậy và impact trong Judge

## Quyết định

1. **Prompt chọn theo cờ.** Bật bất kỳ cờ nào → v3 cho cả hai hướng; tắt cả hai → v2 như cũ. `verificationPromptDigest` tính theo bản được dùng, nên run cờ on có digest khác (R1). Hằng `DirectionPromptVersion` bị bỏ.
2. **Trường mới là trường riêng, không đổi nghĩa `blocked`.** `blocked` vẫn chỉ cho check đọc được trong mã. Lòng tin vào vai trò đi qua `trustedMisuse`.
3. **Parse mềm.** Với v3, trường mới thiếu hoặc sai giá trị → `unclear`, không bao giờ làm reply bị từ chối. Với v2, trường mới bị bỏ qua, nên note kết quả và context y như cũ. Note kết quả v3 được đọc lại kèm trường mới (khi takeover).
4. **Tool `submit_verification`** chỉ thêm trường mới khi dùng v3 (không bắt buộc). Hướng forward chỉ có `trustedMisuse`; backward có thêm `actualImpact`, `actualSeverity`. Cùng điều kiện với prompt (bất kỳ cờ nào bật), để tool và prompt luôn khớp.
5. **Luật áp ở harness, không để model tự đặt.** `checkedVerdictDecision` nhận verdict valid và consensus `agreed-valid`, rồi xét theo thứ tự:

   | Điều kiện | Kết quả | Cờ |
   |---|---|---|
   | cả 2 hướng `trustedMisuse=yes` | `invalid / TRUSTED_ROLE_REQUIRED`; nhận nếu `citesGuard`, không thì unverified | trustCheck |
   | đúng 1 hướng `yes` (khi reachable + reconstructed) | consensus `disputed` → không ra valid | trustCheck |
   | `actualSeverity` LOW/NONE hoặc `actualImpact=none` | `invalid / IMPACT_OVERSTATED`; nhận nếu có dẫn chứng | impactCheck |
   | `actualImpact=lower`, `actualSeverity` HIGH/MEDIUM | valid, `severity = actualSeverity` | impactCheck |
   | còn lại, hoặc cờ off | `staticVerdictDecision` như cũ | |

   Áp cho cả verdict của model và verdict harness tự dựng từ consensus. Model ghi sẵn `TRUSTED_ROLE_REQUIRED` vẫn đi luật invalid cũ (cần `agreed-invalid` + guard), nên không giả được.
6. **Reason code mới không vào schema của model.** `VerdictSubmissionSchema` loại hai code này, nên tool `submit_verdict` y như cũ khi cờ off.
7. **Cờ ghi vào config run** theo mẫu `bareNameTargets`: `trustCheck`, `impactCheck` luôn được ghi (`off` mặc định); snapshot cũ đọc ra `off`. `JudgeRunner` không đặt cờ thì là `off`; CLI cũng mặc định `off` cho tới khi kiểm live đạt (plan §3.3).
8. **Mặc định CLI (Pon chọn 08/12/2026, sau đợt live 48 run):** `trustCheck` bật mặc định trong CLI, tắt bằng `--no-trust-check` (`--trust-check` vẫn được nhận nhưng không đổi gì). `impactCheck` vẫn tắt, bật bằng `--impact-check`. Lý do: trust check sửa đúng 2 bài (wenwin-171, sukukfi-131) mà không làm rơi bài valid nào. Impact check làm rơi sukukfi-M02 (valid) nên chờ thêm số liệu. Default của schema protocol giữ `off` (snapshot cũ đọc ra `off`), và `JudgeRunner` gọi thẳng không đặt cờ thì vẫn là `off`.

## Thang mức độ (prompt backward v3)

| Mức | Khi nào |
|---|---|
| HIGH | mất tài sản, hoặc tiền bị kẹt vĩnh viễn |
| MEDIUM | mất có điều kiện, hoặc hỏng chức năng có giá trị |
| LOW | chặn tạm thời người dùng tự gỡ được, phải làm thêm giao dịch, lệch đặc tả không gây mất mát |
| NONE | không có impact |

Thang chung, không viết riêng cho contest nào. Prompt v3 giữ quy ước v2 là không dùng từ "attack/exploit" (tránh bộ lọc của provider).

## Kiểm

- Offline (0 token): unit test tổ hợp `trustedMisuse` × `actualImpact` × cờ off/on; hồi quy cờ off (prompt, digest, tool, verdict); parse thiếu trường → `unclear`; schema config; test runner đầu-cuối với `ScriptedModelGateway`; demo, stress; một run `--mock` qua CLI.
- Live: bản gọn 48 run (08/12), kết quả ở `docs/judge-reports/judge-trust-impact-check.md`.
