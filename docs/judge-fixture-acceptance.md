# Nghiệm thu Judge verification trên fixture tổng hợp

Fixture `reviewed-value` dùng snapshot `benign-reviewed-fixture` và claim `target-returns-expected-value`. Profile `reviewed-fixture` chạy offline. State probe `recorded-value` đo giá trị `uint256` mà fixture lưu trước và sau khi đọc `Target.value`.

## Kết quả ba lượt chạy

| Lượt chạy | Kết quả | Lượt gọi provider | Token | Chi phí | Tổng thời gian |
| --- | --- | ---: | ---: | ---: | ---: |
| Tắt thực thi | Backend `disabled`, ngân sách probe bằng 0 | 0 | 0 | 0 USD | 0,75 ms |
| Judge tĩnh với provider kịch bản | Đọc `src/Target.sol` qua `read_file`, verdict `unverified` có basis `static` | 2 | 41 giả lập | 0 USD | 10,91 ms |
| Probe Foundry native | `passed`, giá trị đo `0 → 7` | 0 | 0 | 0 USD | 74,85 ms |

Lượt native dành 56,49 ms để chuẩn bị, 17,01 ms để chạy tiến trình và 0,08 ms để dọn workspace. Worker cô lập chạy Linux ARM64 với Bun 1.3.14, Forge 1.5.1 và solc 0.8.31. [Trajectories, digest và thông số từng lượt](judge-fixture-acceptance.json)

## Phạm vi kiểm thử

| Suite | Pass | Fail | Skip |
| --- | ---: | ---: | ---: |
| Monorepo, chạy tuần tự với timeout 60 giây | 1.417 | 0 | 22 |
| Worker cô lập và CLI native | 45 | 0 | 2 |
| Tích hợp PostgreSQL 16 trên database thử nghiệm riêng | 67 | 0 | 0 |

`bun turbo typecheck --force` pass cả sáu package. Hai mục skip trong worker cô lập là benchmark và test backend unavailable dành cho môi trường bên ngoài worker.

| Gap trong kế hoạch | Bằng chứng nghiệm thu |
| --- | --- |
| 1 | Ingestion ghi vị trí và digest của khối test duy nhất, phân loại riêng trường hợp mơ hồ. |
| 2 | Fixture tổng hợp chạy native với setup và dependency ghim theo snapshot. |
| 3–5 | Policy từ chối import và assertion sai. Trường hợp thiếu toolchain đi về `unverified`. Test admission, provider, takeover và PostgreSQL kiểm tra lọc dữ liệu và tính toàn vẹn digest. |
| 6–7 | Manifest ràng buộc claim, snapshot, input và toolchain. Test sửa digest hoặc sai nền tảng xác nhận không spawn. |
| 8–9 | CLI nội bộ ghi profile bật/tắt trước thực thi. Hai lượt fixture có cùng input digest và khác run-config digest. |
| 10 | Preflight của worker kiểm tra network, filesystem, quyền tiến trình và giới hạn tài nguyên. Suite kiểm tra timeout và cancellation. |
| 11 | Trajectory ghi riêng bằng chứng runtime có nguồn gốc và verdict dựa trên source. |
| 12 | Probe đã duyệt đo `0 → 7`. Các ca sai ID, sai dữ liệu, backend unavailable, hết ngân sách và takeover được kiểm tra. |

Số token và thời gian ở đây mô tả nghiệm thu chức năng với fixture tổng hợp. Phép so sánh thực nghiệm RQ1 qua provider thực và fixture Fjord là các mốc sau. Fjord cần snapshot, dependencies và fixture được duyệt.

Chạy lại bằng [launcher nghiệm thu fixture cô lập](../packages/core/README.md#isolated-acceptance-for-the-synthetic-value-fixture).
