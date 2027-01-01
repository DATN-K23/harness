## 1. Phân loại và đối chiếu báo cáo B3

- [x] 1.1 Thống nhất bộ mã lý do trong `packages/cli/src/b3-report/accounting.ts` và dùng chung cho Markdown/CSV/JSON; kiểm tra phản hồi JSON hợp lệ trước khi ghi `answered`. Bằng chứng: `b3-report.test.ts` (nhãn, `invalid_reply`, `incomplete`, `answered` khớp `run.json`).
- [x] 1.2 Kiểm chứng nhiều giới hạn chạm đồng thời trả `budget_unknown` và không suy đoán; kiểm tra goal chưa gọi model. Bằng chứng: test `reports simultaneous limits and incomplete replies without calling them answered`, `stage budget...`.

## 2. Token chi tiết và chi phí USD

- [x] 2.1 Thêm `reasoningTokens`/`cachedTokens` tùy chọn vào `TokenUsage`, map từ provider, cộng dồn trong runner và thống kê trong báo cáo B3. Bằng chứng: `packages/llm/test/response-mapping.test.ts`, `multi-turn-runner.test.ts`, `b3-report.test.ts`.
- [x] 2.2 Nhận `MODEL_INPUT_COST_PER_MTOK`/`MODEL_OUTPUT_COST_PER_MTOK` (đủ cặp, hợp lệ), lưu vào cấu hình, chỉ công bố USD khi mọi lượt có đơn giá; tính cả lượt hủy/lỗi; usage 0 hợp lệ không phải thiếu số liệu. Bằng chứng: `audit-findings.test.ts`, `b3-report.test.ts`.

## 3. Cải thiện B3 và kiểm thử biên

- [x] 3.1 Thêm lượt sửa JSON có giới hạn (`maxSearchRepairs`, mặc định 1), cờ `searchRepairAttempts`, ghi `retries`; thêm `--max-run-tokens`, `--max-steps`, `--max-tool-calls`, `--repair-attempts`; lời nhắc sửa cấm fence/DSML/comment; timeout toàn lượt nâng lên 30 phút. Bằng chứng: `finding-builder.test.ts` (sửa JSON và cộng token 2 lượt), `audit-findings.test.ts`.
- [x] 3.2 Đếm token khi retry, ghi chi phí khi hủy/thất bại, không ghi task chưa trả lời là hoàn thành. Bằng chứng: `b3-report.test.ts` (retry, cancelled, provider_error) và `b3-benchmark.test.ts` (`sim-unreliable`, ngân sách thiếu).
- [x] 3.3 Benchmark giả lập 10 tác vụ đọc hiểu code cố định, đầu vào ngắn/vừa/dài, trả lời dài bất thường, ngân sách thiếu. Bằng chứng: `packages/cli/src/b3-benchmark/`, `b3-benchmark.test.ts`.

## 4. Chuẩn hóa thực nghiệm và bàn giao

- [x] 4.1 Benchmark dùng cùng đầu vào cho các model, lưu cấu hình + Git commit, nhiều lần đo, thống kê trung bình/trung vị/độ lệch chuẩn, tách chất lượng câu trả lời khỏi tỷ lệ hoàn thành. Bằng chứng: `b3-benchmark.test.ts`, lệnh `bun run audit:benchmark:b3`.
- [x] 4.2 Cập nhật tài liệu `docs/audit/b3-accounting.md` và chạy kiểm thử/typecheck/OpenSpec. Bằng chứng: kết quả lệnh test và `openspec validate b3-accounting-benchmark --strict` ngày 30/12/2026.

## Bằng chứng ngày 30/12/2026

- `bun turbo typecheck --force --output-logs=errors-only`: 6/6 package đạt sau khi bổ sung trường token tùy chọn và benchmark.
- `bun turbo test --force --output-logs=errors-only`: 6/6 package đạt; bộ kiểm thử liên quan B3/audit/runner/LLM chạy lại đạt 813/813 test.
- `bun test packages/core/test/util/json-object.test.ts packages/core/test/audit/finding-builder.test.ts packages/core/test/audit/finding-search.test.ts packages/cli/test/b3-report.test.ts packages/cli/test/b3-benchmark.test.ts packages/cli/test/audit-findings.test.ts packages/llm/test/response-mapping.test.ts packages/core/test/runner/multi-turn-runner.test.ts`: 104/104 test đạt.
- `openspec validate b3-accounting-benchmark --strict`: hợp lệ.
- `bun run audit:benchmark:b3 --runs 3`: báo cáo mẫu đã lưu `.local/b3-benchmarks/b3-benchmark-2026-12-30.json`, có `git.commit`, cấu hình, 4 model giả lập, thống kê đủ `mean`/`median`/`stddev`.
- `bun run audit:report:b3` trên 3 phiên Fjord cũ vẫn xuất được báo cáo (8/10, 5/10, 2/10 goal) nhờ đối chiếu `counts.ok` khi đọc trace theo bộ đọc cũ.
- Báo cáo GLM đã lưu ghi nhận 10/10 goal hoàn thành, 473.768 token, 2 finding và 1 lượt sửa JSON.

## Bằng chứng DeepSeek ngày 31/12/2026

| Phiên chạy lại | Goal đã trả lời | Token B3 | Lượt gọi | Finding | Nhãn Judge | Trạng thái phiên |
|---|---:|---:|---:|---:|---|---|
| Low | 10/10 | 2.160.717 | 90 | 2 | 2 unverified | completed |
| High | 10/10 | 6.370.635 | 218 | 2 | 2 unverified | partial |

Hai phiên đều dùng lại Card, Graph, B1 và B2. High kế thừa một lỗi xếp hạng của B2 dù đủ 10 bundle. B3 ghi nhận 4 lượt sửa JSON ở High. Số token trong bảng chỉ bao gồm B3. Bộ goal và cấu hình khác nhau giữa các phiên, nên chưa thể kết luận ngưỡng ngân sách tối thiểu hay tác động riêng của mức reasoning.
