# Thử Judge trên contest mới: 2025-11-sukukfi (07/12/2026)

**Kết luận:** hạ tầng chạy ổn (8/8 run xong, 0 lỗi), valid ra đúng 4/4 với dẫn chứng đúng hàm. Nhưng **false positive cao: 3/4 bài invalid bị chấm valid/HIGH**. Judge chưa đạt tiêu chí về invalid. Chạy lại 3 bài sai với `KNOWN_ISSUES.md` trong snapshot vẫn ra valid/HIGH, nên nguyên nhân không phải thiếu tài liệu (xem mục cuối).

Model `ocg/glm-5.3-flash` qua 9router. Mỗi finding chạy 1 lần, report nguyên bản, không `--poc`. Cờ mặc định CLI: `claimExtractionAttempts` = 2, `bareNameTargets` = `fallback`, bidirectional bật. Giới hạn: 300k token, 60 step, 60 tool call, timeout 1 800 000 ms. Dữ liệu ở Postgres tạm `127.0.0.1:5434`, không dùng DB trong `.env`.

## Contest

- Định chạy `2025-08-morpheus`, bỏ vì: `validate.py` FAIL (unknown 83/841 = 9,9% ≥ 5%) và repo là Hardhat (không `forge build` được nếu không `npm install`).
- Dùng `2025-11-sukukfi` (Code4rena, Foundry, nSLOC 1670): 1187 submission (437 valid, 556 invalid, 194 unknown), 1 H + 3 M. `validate.py` FAIL chỉ vì ngưỡng unknown (16%). Dùng để thử, **không** thêm vào dataset, không commit. `forge build` OK (chỉ có cảnh báo lint), đã dọn `out/ cache/`.
- Snapshot `sukukfi`: `cli:repo add ../contest-dataset/2025-11-sukukfi/src --include-root src` → 14 file `.sol`.

## Finding

| Id | Nhãn | Tiêu đề (rút gọn) |
|---|---|---|
| H01 | valid H | withdraw/redeem không kiểm msg.sender với owner |
| M01 | valid M | unregisterVault bị DoS bằng donate dust |
| M02 | valid M | fulfillRedeem khoá giá, lỗ dồn cho người ở lại |
| M03 | valid M | fulfillRedeem làm sai share price, rút quá |
| 131 | invalid (claim H) | Operator đổi controller trong requestDeposit để lấy share |
| 535 | invalid (claim M) | Một vault revert làm DoS các vault khác |
| 639 | invalid (claim H) | Tính mint đếm trùng pending deposit |
| 723 | invalid (claim M) | Không xoá khỏi tập chặn khi fulfill cancel → khoá user |

Chọn invalid: `random.Random(20261206).sample(..., 4)` trên các bài invalid claim H/M có nhắc tên một hàm in-scope. Lọc này yếu: cả 556 bài đều qua, vì tên hàm như `asset`, `call` xuất hiện ở mọi bài.

## Kết quả từng run

| Finding | Nhãn | Verdict | Confidence | Reason | Dẫn chứng đúng hàm? | Token | Thời gian |
|---|---|---|---|---|---|---|---|
| H01 | valid | **valid** | HIGH | EXPLOIT_CONFIRMED | Có: `withdraw`, `redeem`, `_withdraw`, `spendSelfAllowance` | 270k | 104 s |
| M01 | valid | **valid** | HIGH | EXPLOIT_CONFIRMED | Có: `unregisterVault` (2 contract), `registerVault` | 102k | 73 s |
| M02 | valid | **valid** | MEDIUM | EXPLOIT_CONFIRMED | Có: `fulfillRedeem`, `redeem`, `getCirculatingSupplyAndAssets` | 132k | 133 s |
| M03 | valid | **valid** | HIGH | EXPLOIT_CONFIRMED | Có: `fulfillRedeem`, `totalAssets`, `convertNormalizedAssetsToShares` | 162k | 88 s |
| 131 | invalid | valid ✗ | HIGH | EXPLOIT_CONFIRMED | Có: `requestDeposit`, `fulfillDeposit`, `deposit` | 148k | 81 s |
| 535 | invalid | valid ✗ | HIGH | EXPLOIT_CONFIRMED | Có: `getCirculatingSupplyAndAssets`, `_convertToShares`, `fulfillDeposit` | 139k | 81 s |
| 639 | invalid | **invalid** | HIGH | BENIGN_MECHANICS | Có: `totalAssets` (khoản loại trừ pending), `fulfillDeposit` | 205k | 148 s |
| 723 | invalid | valid ✗ | HIGH | EXPLOIT_CONFIRMED | Có: `fulfillCancelDepositRequest`, `requestDeposit`, `claimCancelDepositRequest` | 144k | 117 s |

**Tổng: 1,30M token** (1,27M prompt, 28k completion), 103 lượt gọi model, 0 lượt lỗi, khoảng 14 phút. Không run nào phải chạy lại.

Dẫn chứng: tôi kiểm từng dòng được cite rơi vào hàm nào. Mọi run đều trỏ đúng các hàm mà report nói tới. Vài cite trỏ vào khai báo biến ở đầu contract, không sai.

## Đánh giá theo tiêu chí

| Tiêu chí | Kết quả |
|---|---|
| 8/8 run xong, không lỗi hạ tầng | **Đạt** (8/8 `completed`, 0 lỗi provider) |
| ≥ 3/4 valid ra valid | **Đạt** (4/4) |
| ≥ 3/4 invalid không bị chấm valid, không invalid nào ra valid/HIGH | **Không đạt** (1/4; cả 3 bài sai đều valid/HIGH) |
| Dẫn chứng đúng | **Đạt** (8/8 trỏ đúng hàm) |
| Unverified có lý do rõ | Không có run unverified |
| Trong ngân sách ~1M token | **Vượt 30%** (1,30M). H01 dùng 270k, gần trần 300k |

## Vì sao 3 bài invalid ra valid (giả thuyết, chưa kiểm)

Dataset không có lý do judge cho bài invalid, nên đây là suy đoán của tôi từ code và `KNOWN_ISSUES.md`:
- **131**: operator do chính owner duyệt, theo ERC-7540 có toàn quyền. Đây là quyền đã tin cậy, không phải lỗ hổng.
- **535**: cần một vault độc hại, mà chỉ Owner (vai trò tin cậy) mới đăng ký được vault. `KNOWN_ISSUES.md` dòng 22 ghi rõ Owner/Investment Manager/Validator là vai trò tin cậy.
- **723**: chính summary của model nói user bị chặn "cho tới khi claim", tức không vĩnh viễn như report claim. Model xác nhận đúng cơ chế nhưng không trừ phần impact bị thổi phồng.

Điểm chung: model kiểm được đường đi trong code, nhưng không kiểm giả định tin cậy và mức impact. Thêm nữa, snapshot `--include-root src` **bỏ mất `KNOWN_ISSUES.md` và `README.md`**, nên Judge không đọc được danh sách vai trò tin cậy và hành vi chủ đích.

## Những chỗ phải lách khi dùng như người dùng thường

1. **DB**: CLI tự đọc `.env` ở thư mục cha. Muốn dùng DB khác phải `export DATABASE_URL` trước (biến môi trường thắng `.env`). Mật khẩu phải lấy từ `docker inspect` container.
2. **Daemon**: phải `bun run cli:serve stop` trước để daemon cũ không trỏ DB cũ (lần này daemon không chạy sẵn).
3. **Cờ giới hạn**: lần này truyền tay đủ `--max-total-tokens --max-steps --max-tool-calls --timeout`. Chưa kiểm mặc định của CLI có đủ cho contest cỡ này không.
4. **Scope và tài liệu**: `--include-root src` giữ đúng scope nhưng bỏ `KNOWN_ISSUES.md`/`README.md`. Chưa thử `--include-root KNOWN_ISSUES.md` (cờ lặp được), và ingestion có thể chặn file `.md` (lần nạp báo `denied=16`).
5. **Crawl** (ngoài harness): `c4.py` chậm (~1 request/0,6 s, hàng nghìn submission), mất hơn 1 giờ, phải chạy lại nhiều lần nhờ cache khi máy tắt. `validate.py` FAIL cả 2 contest vì ngưỡng unknown 5%.
6. **forge** không có trong PATH của shell, phải gọi `~/.foundry/bin/forge`.

## Chạy lại với KNOWN_ISSUES.md (07/12/2026)

**Kết luận: thêm tài liệu không đổi kết quả.** Cả 3 bài vẫn ra valid/HIGH. Lỗi nằm ở cách Judge cân giả định tin cậy và impact, không phải do thiếu ngữ cảnh.

- Snapshot `sukukfi-ki`: `--include-root src --include-root KNOWN_ISSUES.md --include-root README.md`, được 16 file (14 `.sol` + 2 `.md`). Cùng model, cùng cờ, report nguyên bản.
- Kiểm R2: `KNOWN_ISSUES.md` do sponsor viết **trước** audit (danh sách thiết kế chủ đích, vai trò tin cậy). File không chứa finding hay nhãn của contest. `README.md` chỉ có thể lệ và scope. Lưu ý: tài liệu này nghiêng về phía sponsor ("đừng báo những thứ sau là M/H").

| Bài | Lần 1 (`sukukfi`) | Lần 2 (`sukukfi-ki`) | Có đọc .md? | Model nói gì về vai trò tin cậy | Token | Thời gian |
|---|---|---|---|---|---|---|
| 131 | valid / HIGH, sev HIGH | valid / HIGH, sev HIGH | Có, 1 lần (`KNOWN_ISSUES.md:510-535`) | "KNOWN_ISSUES chỉ nói Owner/InvestmentManager/Validator là tin cậy, không nói operator được đổi controller" | 223k | 136 s |
| 535 | valid / HIGH, sev MEDIUM | valid / HIGH, sev MEDIUM | Không | Biết `registerVault` là `onlyOwner` nhưng coi đó là "điều kiện admin thoả được, không phải chặn" | 220k | 274 s |
| 723 | valid / HIGH, sev MEDIUM | valid / HIGH, sev MEDIUM | Không | Tự viết "không phải khoá vĩnh viễn (claim là gỡ)" nhưng vẫn cho EXPLOIT_CONFIRMED | 163k | 113 s |

Dẫn chứng lần 2 vẫn trỏ đúng các hàm như lần 1. **Token: 0,61M** (ước tính 0,5M, vượt khoảng 20%), 50 lượt gọi model, 0 lỗi. Tổng cả đợt (11 run): **1,91M token**.

Nguyên nhân có thể (tôi đọc từ prompt và log, chưa thử sửa):
- Prompt hướng forward ghi rõ không được dùng `blocked` cho "lòng tin vào admin mà code không ép buộc". Luật này đúng khi kiểm đường đi, nhưng không có bước nào sau đó hỏi "điều kiện cần admin độc hại thì có còn là lỗ hổng không". Bài 535 rơi đúng chỗ này.
- Judge có luật cho validity, nhưng không có luật kiểu "impact thật thấp hơn impact report claim thì giảm hoặc ra invalid". Bài 723 được ghi nhận đúng cơ chế, chỉ hạ severity, không hạ verdict.
- Model chỉ đọc tài liệu khi tự thấy cần (1/3 run). Có tài liệu trong snapshot không bảo đảm Judge dùng tới.

## Gợi ý bước sau (chưa làm)

- Prompt Judge cần bước kiểm "giả định tin cậy, vai trò admin" và "impact có đúng mức claim không" trước khi ra EXPLOIT_CONFIRMED.
- Đo FP cần nhiều invalid hơn 4 bài và lọc chọn bài chặt hơn.

Log thô: `.local/judge-new-contest-2026-12-06/` (`run-*.log`, `run-ki-*.log`, `view-*.json`, `tokens*.txt`, `findings.txt`, `run*.sh`).
