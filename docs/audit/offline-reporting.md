# Hậu kiểm kết quả Audit đã lưu

Dùng công cụ này khi đã có một thư mục kết quả và muốn biết hồ sơ có đầy đủ hay không, phần nào có số đo và hai bản bàn giao có cùng nội dung hay không. CLI chạy ngoại tuyến, không tạo thêm kết quả Audit hay Judge.

Để thống kê riêng từng goal, xem [hậu kiểm chi phí B3](b3-accounting.md). Lệnh riêng này cần quyền đọc trace nội bộ.

## Cách sử dụng

Từ gốc `harness`, chạy trên thư mục dữ liệu tĩnh. Không cần model, API key hoặc cơ sở dữ liệu.

```sh
bun run audit:report --dir runs/sample-fjord
bun run audit:report --history
bun run audit:report --history --run-id sample-fjord
```

Lệnh xuất trả về `reportId`, `artifactsDigest`, trạng thái và tên hai file. Mở `.local/audit-reports/<reportId>/report.md` để đọc, hoặc `report.json` để tổng hợp bằng phần mềm. Có thể dùng `--out <thư-mục>` cho cả lệnh xuất và xem lịch sử. Đích phải nằm ngoài thư mục đầu vào. Mốc `savedAt` trong lịch sử là thời điểm lưu thư mục báo cáo trên máy.

Mã thoát 0 nghĩa là thao tác báo cáo thành công. Xem trường `status` để biết tình trạng hồ sơ. Mã 1 báo lỗi tham số, đọc, kiểm tra hoặc ghi. Khi lỗi, kiểm tra dữ liệu gốc. Công cụ không tự sửa file.

## Cách đọc kết quả

| Giá trị | Ý nghĩa |
|---|---|
| `complete` | Hồ sơ có đủ các tệp và không có trạng thái dở dang được ghi nhận. |
| `partial` | Thiếu file, thiếu số mục, có mục chưa trả lời, bị cắt ngắn, còn thiếu nhãn hoặc chưa rõ trạng thái. |
| `failed` | Có phần báo lỗi toàn bộ, ví dụ mọi goal đều chưa trả lời. |

Mỗi phần có một dòng riêng. Số mục ở Judge là số bản ghi có nhãn. Nhãn `unverified` được đếm riêng với bản ghi chưa có nhãn. Khi danh sách kết quả rỗng, Judge hiển thị `not_applicable`. Nếu đồng thời có goal chưa trả lời, báo cáo vẫn ghi nhận mức chưa hoàn tất. Chỉ riêng danh sách rỗng không chứng minh Judge đã chạy, cũng không cho biết độ chính xác của hệ thống.

Tổng số đo đi kèm số phần có dữ liệu trên sáu phần. `null` hoặc dấu — nghĩa là chưa biết. Tổng giây là phép cộng thời lượng từng phần, có thể bao gồm khoảng chạy chồng nhau. Trạng thái đầy đủ của hồ sơ được tính độc lập với độ phủ của số đo.

## Đầu vào và đối chiếu phiên bản

- `cards.json` bắt buộc. `graphs.json`, `goals.json`, `bundles.json` và `findings.json` có thể thiếu. File nào hiện diện phải qua schema v1, khớp repo, runId, snapshotId và các liên kết kiểm tra được bằng protocol. Không chấp nhận hai bundle cho cùng một goal.
- Mỗi file là JSON UTF-8 thông thường, tối đa 32 MiB. Không dùng symlink cho thư mục được chỉ định hoặc file đầu vào. Tên định danh được hiển thị nguyên văn nên chỉ dùng chữ và số ASCII, dấu chấm, gạch dưới, gạch nối, bắt đầu bằng chữ hoặc số, tối đa 160 ký tự. Không dùng tên bí mật.
- `artifactsDigest` dựa trên SHA-256 của từng file theo thứ tự cố định và ghi nhận cả file vắng mặt. Đổi nội dung, kể cả khoảng trắng, sẽ đổi digest. Hai bản trùng runId vẫn phân biệt được. Không thể suy ra hai lượt thực thi độc lập khi mọi byte đều trùng.
- Mã báo cáo bao gồm phiên bản định dạng và số đo. Xuất lại cùng đầu vào chỉ xác nhận bản đã có. Bản thiếu file hoặc đã bị sửa sẽ bị từ chối. Lưu trữ nội bộ không phải chữ ký xác minh người tạo dữ liệu.
- CLI không đọc nhật ký, file nguồn dự án, nhãn đáp án hay dữ liệu scorer. Báo cáo chỉ lưu định danh công khai, digest, trạng thái, mốc thời gian và số liệu. Không xuất văn bản tự do của finding hoặc nội dung Card.

## Khi có thông tin phiên chạy

Công cụ tự đọc `run.json` nếu có (tối đa 128 KiB). Hồ sơ cũ không cần thêm tệp này. CLI chỉ lấy thông tin của phiên hiện tại, bỏ qua các bản lưu `run-<sessionId>.json`, cấu hình, đường dẫn và nội dung lỗi.

- `runId` định danh bộ dữ liệu. `session.sessionId` phân biệt các lần chạy trên bộ đó. `artifactsDigest` chỉ bao gồm năm tệp bàn giao. Hai phiên có thể có cùng digest nhưng khác `reportId`.
- `session.status` giữ trạng thái phiên gốc. `status` mô tả mức đầy đủ của hồ sơ. Ví dụ, phiên `cancelled` có thể để lại hồ sơ `partial`. `session.wallSeconds` là thời gian từ khi bắt đầu đến khi kết thúc phiên.
- Khi có phiên, số token lấy từ từng bước của phiên đó. Bước dùng lại dữ liệu (`reused`) tính 0 token mới. Thiếu số đo thì giữ `null` nếu không có số đo bổ sung. Không cộng token ghi trên artifact cũ.
- Nếu bổ sung `report-metrics.json` cho một phiên, thêm trường `sessionId` ở cấp ngoài cùng trùng với `run.json`. Bỏ trường này nếu không có `run.json`. CLI từ chối định danh, số đếm hoặc số đo mâu thuẫn khi đối chiếu được.

### Đọc báo cáo khi Graph dừng

Mục **Graph dừng giữa chừng** và `session.graphFailure` trong JSON hiển thị số liệu được phép công bố từ `steps.graph.failure`. Bảng chỉ ghi loại công đoạn và chỉ số bước, không xuất nội dung yêu cầu, phản hồi hoặc thông báo lỗi thô. [Ý nghĩa các trường](audit-run.md#khi-graph-dừng).

Nếu Graph thiếu số liệu của một số lượt và chưa có tổng bổ sung cho Graph, báo cáo ghi `totals.totalTokens.value` bằng `null`. Trường `minimumTokens` và dấu ≥ trong Markdown thể hiện số token tối thiểu đã ghi nhận trên toàn phiên. Tổng bổ sung có xác nhận cho Graph phải ít nhất bằng phần đã ghi nhận và được tính đúng một lần.

## Bổ sung thống kê

Lần đầu xuất báo cáo, lấy `artifactsDigest` trong kết quả. Khi đã đối chiếu nguồn thống kê, có thể đặt `report-metrics.json` trong một thư mục riêng và thêm `--metrics-dir` như sau.

```sh
bun run audit:report --dir runs/sample-fjord --metrics-dir .local/reviews/audit-offline-reporting
```

Cũng có thể đặt tệp này cạnh các artifact. CLI từ chối nếu đồng thời có cả hai nguồn. Thư mục thống kê ngoài chỉ cần một file `report-metrics.json` tối đa 128 KiB. Ví dụ dưới đây dùng dữ liệu giả, cần thay ba định danh và digest bằng giá trị thực của hồ sơ tương ứng.

```json
{
  "schemaVersion": 1,
  "repo": "demo",
  "runId": "demo-01",
  "snapshotId": "snaps_01",
  "artifactsDigest": "0000000000000000000000000000000000000000000000000000000000000000",
  "stages": {
    "bundles": { "wallSeconds": 2.5 },
    "findings": {
      "totalTokens": 100,
      "wallSeconds": 8,
      "costUsd": 0,
      "priced": false,
      "progress": { "completed": 1, "failed": 1, "skipped": 0 }
    }
  }
}
```

Khóa hợp lệ trong `stages` gồm `cards`, `graphs`, `goals`, `bundles`, `findings`, `judge`. Mỗi phần có thể ghi số đo không âm, `progress` gồm đủ ba bộ đếm nguyên, hoặc `outcome` với giá trị `failed`, `skipped`, `partial`. Với B3 và Judge, thống kê tiến độ phải khớp số mục có thể đối chiếu trong hồ sơ. Chỉ dùng `priced: true` khi chi phí đã xác định. Khi không có thông tin phiên, nếu artifact đã ghi `producer.flags.totalTokens`, giá trị bổ sung phải trùng và chỉ tính một lần.

## Kiểm thử độc lập

```sh
bun test packages/cli/test/offline-report-*.test.ts
bun turbo typecheck --force --output-logs=errors-only
openspec validate audit-offline-reporting --strict
```

[Đặc tả](../../openspec/changes/audit-offline-reporting/specs/audit-offline-reporting/spec.md) · [Quyết định thiết kế](../../openspec/changes/audit-offline-reporting/design.md)
