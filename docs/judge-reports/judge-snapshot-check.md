# Kiểm tra snapshot của Judge (2026-12-23)

Chạy lại phần snapshot của Judge sau khi stage Card tìm ra lỗi R2 và toàn vẹn. Không gọi model, nên báo cáo này không đo lại độ chính xác của Judge.

## Lỗi tái hiện được

| Lỗi | Trước | Sau |
|---|---|---|
| `repo add` thư mục có `finding/`, `cases.json`, `report/`, `meta.json` | `grep`, `read_file` trả nội dung đáp án | Không copy, ghi `answer_left_out` trong `manifest.warnings`, `repo add` in thông báo |
| Snapshot cũ đã chứa đáp án | Đọc bình thường | Từ chối, chỉ nêu thư mục, không nêu tên finding |
| Sửa cả code lẫn digest trong manifest | Đọc code đã sửa | Từ chối, vì không khớp digest tổng |
| `manifest.json` hoặc thư mục snapshot là symlink | Chấp nhận | Từ chối |
| `corpus:verify` tìm lỗi hợp lệ ở `valid/*.md` | 22/23 contest không có tiêu đề hợp lệ nào được so, vẫn báo `leaks=0` | Đọc cả `valid/report/`, in số tiêu đề đã so, trả lỗi nếu bằng 0 |

Tên chung chung như `report.md`, `Score.sol` vẫn được Judge giữ, vì có thể là code thật. Card thì từ chối.

Snapshot của repo có đáp án bị bỏ ra mang mã `snapr_…`, tính cả danh sách bị bỏ, nên không dùng lẫn với snapshot của cùng code khi repo sạch. Repo sạch giữ mã `snap_…` như cũ. Mã có dạng hệ thống sinh phải khớp nội dung, nên sửa cả code, digest lẫn digest tổng cũng bị phát hiện.

## Ảnh hưởng

- Nạp cả `src/` của 23 contest: 16 giữ nguyên mã snapshot. 7 đổi mã vì bỏ `bot-report.*` (ondo-finance, decent, pooltogether, renzo, spectra, revert-lend) hoặc `test/findings/` (union). Không file nào khác bị bỏ.
- Snapshot cũ có các file trên sẽ bị từ chối. Cần xoá và `repo add` lại.
- `bot-report.*` bị bỏ vì ở revert-lend nó chứa 2 tiêu đề lỗi hợp lệ. Vì vậy ý tưởng đưa bot report vào snapshot dưới dạng docs (`judge-val-check.md`) cần nhóm bàn lại.
- 90 PoC (`poc:survey`) cho kết quả giống hệt trước và sau.

## Mã ghim trong `config/corpus`

Cả 3 mã cũ không khớp dataset hiện tại. Đã ghim lại theo commit `e642f7c`; `corpus:verify` khớp 3/3, `leaks=0`, với 11, 4 và 2 tiêu đề hợp lệ được so.

- megapot: ở commit `154a79e`, `src/` có `test/H01Test.t.sol`, tên giống PoC cho một finding. File đã bị xoá khỏi dataset ngày 2026-11-04. Kết quả đo megapot dùng dataset trước ngày đó nên xem lại.
- intuition: dataset đã thêm thư viện vào `src/`.
- chainlink: `src/` không đổi từ `154a79e` nhưng mã vẫn lệch, kể cả khi chạy code của ngày ghim. Chưa rõ nguyên nhân.

## Chưa kết luận được

Các lần đo Judge cũ có đọc trúng đáp án hay không: `judge-val-check.md` không ghi snapshot được nạp thế nào và snapshot cũ không còn. Nên ghi mã snapshot và lệnh `repo add` trong các báo cáo sau.
