# Tasks

Pon duyệt ngày 03/12/2026. Không chạy live, không commit khi Pon chưa bảo.

## 1. Cờ (R1)

- [x] 1.1 Thêm `continueAfterPocFailure` vào `RunConfigSnapshotSchema` (mặc định `false` cho snapshot cũ) và vào `JudgeRunConfig`. CLI đặt `true` khi có `--poc`, `--poc-stop-on-failure` đặt `false`. Bằng chứng: test schema cho snapshot cũ, test CLI parse, hai run khác cờ có config digest khác nhau.

## 2. Hành vi

- [x] 2.1 `run-stages.ts`: PoC chạy xong mà không pass và cờ bật thì đi tiếp vào bước chấm, với trace thất bại. Các ca `undefined`, `denied`, `unsupported`, `cheat_detected` và huỷ run vẫn như cũ. Bằng chứng: test cờ tắt ra `EXECUTION_FAILED`; test cờ bật thì có `execution_trace`, model kịch bản được gọi và verdict lấy từ model.
- [x] 2.2 `contest-poc.ts`: trace thất bại có lý do Forge (reason của test hoặc tối đa 6 dòng lỗi build), câu nhắc, và đường dẫn tạm đã thay bằng `<workspace>`. Bằng chứng: test với PoC fail thật (Forge) không chứa đường dẫn `/tmp/harness-poc-`.

## 3. Kiểm

- [x] 3.1 `bun turbo typecheck`, `bun turbo test`, demo offline và stress 100 run.
- [x] 3.2 Chạy offline `--mock --poc` với M04 của wenwin (0 token): run không dừng sau PoC fail. Ghi kết quả vào `docs/`.

Bằng chứng (03/12/2026):
- typecheck 6/6. Test: core 1.090 pass (1 fail `disk-snapshot-e2e` có sẵn từ trước), cli 83, protocol 170, server 73, llm 50, schema 2.
- Demo 6 kịch bản và stress 100 run: 0 lỗi.
- Chạy offline M04: `docs/judge-reports/contest-poc-trial.md`, mục "PoC fail vẫn chấm tiếp".

Kết quả được coi là "PoC đã chạy" gồm `assertion_failed`, `setup_failed`, `timed_out` và `output_limit`, và trace phải khác rỗng. Các kết quả `unavailable`, `denied`, `cancelled`, `infrastructure_failed` vẫn dừng run như cũ.
