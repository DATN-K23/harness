# judge-run-lifecycle Specification

## Purpose

Defines the JudgeRunner execution lifecycle, stage pipeline, compare-and-set run state machine, compaction handling, crash recovery via hydration, and cooperative cancellation.

## Requirements

### Requirement: Run state machine with compare-and-set
`JudgeRunner` SHALL transition a run only through legal edges of `accepted → queued → running → completed | failed | cancelled | budget_exhausted`. Every transition SHALL be a compare-and-set on expected state, state version and active claim token. Terminal states SHALL be immutable. A stale or rejected compare-and-set SHALL cause the runner to stop writing without raising an unhandled error.

#### Scenario: Stale worker cannot write
- **GIVEN** worker A claimed a run, its lease expired, and worker B claimed it
- **WHEN** worker A attempts to append an event or transition the run
- **THEN** the store rejects the write, the run state is unchanged, and worker A's runner returns without throwing

#### Scenario: Terminal state is immutable
- **GIVEN** a run in `completed`
- **WHEN** any transition is requested
- **THEN** the store rejects it and the run remains `completed`

### Requirement: Event ordering and append-before-act
The runner SHALL append events with a unique contiguous `(runId, sequence)` starting at 1. It SHALL persist `tool.requested` before executing the corresponding tool and `provider.attempted` after each provider attempt. The terminal state, final verdict (when present) and terminal event SHALL be committed together.

#### Scenario: Sequence has no gaps
- **GIVEN** any completed run
- **WHEN** its events are loaded in sequence order
- **THEN** sequences are exactly 1 through N with no duplicates

#### Scenario: Tool intent survives a crash
- **GIVEN** a worker that is stopped immediately after `tool.requested` is persisted and before the tool result
- **WHEN** a new worker hydrates the run
- **THEN** the pending call is visible in the history and is reported as interrupted rather than silently re-executed

### Requirement: Zero-token fast-reject stages
The runner SHALL preserve zero-token rejection for missing PoC and non-faithful overrides when those checks do not require a provider call. These rejections SHALL complete with the corresponding schema-valid invalid verdict and no further provider or verification call. The runner SHALL NOT repair or modify a submitter PoC. Disabled verification SHALL be skipped in read-only Judge. In an enabled internal composition, denial or failure to obtain validated execution evidence SHALL produce an unverified outcome, without treating unavailable execution as an invalid finding, unless `continueAfterPocFailure` is enabled and the PoC actually ran: then the runner SHALL continue to the reasoning loop with an `execution_trace` that states the outcome, the Forge reason and that a PoC which does not pass does not show the claim false.

#### Scenario: Missing PoC
- **GIVEN** a candidate finding for which the ingestion port reports `missing_poc`
- **WHEN** the run executes
- **THEN** the run completes with reason `MISSING_POC`, the model gateway call count is 0, total tokens are 0, and the sanitizer and verification ports are not called

#### Scenario: Anti-cheat violation
- **GIVEN** a PoC for which the sanitizer reports `cheat_detected`
- **WHEN** the run executes
- **THEN** the run completes with reason `NON_FAITHFUL_OVERRIDE` and the verification port is not called

#### Scenario: Sandbox failure
- **GIVEN** an enabled internal composition with `continueAfterPocFailure` disabled and a verification outcome without valid evidence
- **WHEN** the runner receives the outcome
- **THEN** it completes with an unverified verdict and does not enter execution-trace reasoning

#### Scenario: PoC fails and judging continues
- **GIVEN** `continueAfterPocFailure` is enabled and Forge reports `assertion_failed` for the submitted PoC
- **WHEN** the runner receives the outcome
- **THEN** it adds an `execution_trace` item with the outcome and Forge reason, calls the model, and commits the model's verdict instead of `EXECUTION_FAILED`

#### Scenario: Old snapshots keep the stopping behavior
- **GIVEN** a stored run config without `continueAfterPocFailure`
- **WHEN** it is decoded
- **THEN** the flag reads as `false`

### Requirement: Reasoning loop dispatch
After preflight allows the run to continue, the runner SHALL shape the available evidence through the context engine, record the transformation, build the initial pinned context, and loop on `JudgeStep` outcomes: `completed` commits the verdict and `completed` state; `budget_exhausted` commits `budget_exhausted` with the stop reason; `failed` commits `failed`; `needs_compaction` runs compaction; `continue_turn` appends tool results to the context and increments the step. The runner SHALL record all exhausted limits it observed in telemetry and exactly one terminal reason.

#### Scenario: Multi-step run completes
- **GIVEN** a scripted model that requests two tool calls and then returns a valid verdict
- **WHEN** the run executes
- **THEN** the run is `completed`, three provider attempts are recorded, and the final verdict passes schema validation

### Requirement: Compaction handling
When the context engine returns `needs_compaction` and compaction is enabled and `compactionsCount < maxCompactions`, the runner SHALL send the summary prompt as an ordinary provider attempt with full accounting, call `record` with its usage, replace the summarized items with one `compaction_summary` item, append `context.compacted`, increment the count, and call `prepare` again. When compaction is disabled or exhausted and the context still does not fit, the runner SHALL commit `budget_exhausted` with reason `context_budget`.

#### Scenario: Compaction succeeds
- **GIVEN** an engine that requests compaction once and then reports `ready`
- **WHEN** the run reaches that step
- **THEN** a `context.compacted` event is persisted, the compaction attempt's tokens and cost are included in the run totals, and the run continues

#### Scenario: Compaction disabled
- **GIVEN** `enableLlmCompaction = false` and an engine that requests compaction
- **WHEN** the context cannot otherwise fit
- **THEN** the run ends `budget_exhausted` with reason `context_budget` and no summary attempt is made

### Requirement: Recovery by state hydration
When the runner starts on a run already in `running`, it SHALL rebuild the context item list from persisted events (`context.item_added`, `context.compacted`, `context.transformed`), restore token and cost totals, step index and compaction count, and continue from the next step. After hydration it SHALL verify that the digest of the next prepared context equals the digest recorded in the last `context.allocated` event and SHALL fail the run with a `persistence_failure` event if it does not.

#### Scenario: Worker killed at step 2
- **GIVEN** a run in which worker A completed steps 1 and 2 and was then stopped
- **WHEN** worker B claims the run and executes it
- **THEN** worker B starts at step 3 with the same context items worker A had, the final event sequence is contiguous, and no completed step is repeated

#### Scenario: Hydration mismatch
- **GIVEN** a persisted history whose recomputed context digest differs from the recorded digest
- **WHEN** the runner hydrates
- **THEN** the run is committed `failed` with a `persistence_failure` event and no model call is made

### Requirement: Cooperative cancellation
The runner SHALL poll the cancellation port before ingestion and any enabled verification stage, before each context preparation and provider call, and before each tool dispatch. On observing a request it SHALL stop new provider and tool work, commit `cancelled` by compare-and-set, and preserve all prior events. If the run is already terminal it SHALL change nothing.

#### Scenario: Cancel before provider call
- **GIVEN** a cancellation requested while step 2 is preparing context
- **WHEN** the runner reaches the next boundary
- **THEN** no provider attempt is made for step 2, the run is `cancelled`, and earlier events remain

### Requirement: Runner never crashes the worker
`JudgeRunner.run` SHALL return a result for every input and SHALL NOT reject. An unexpected exception SHALL be converted to a terminal `failed` state with an event whose reason is `persistence_failure` or `worker_interrupted`; if even that write is rejected as stale, the runner SHALL return a result describing the stale outcome.

#### Scenario: Port throws unexpectedly
- **GIVEN** a tool registry fake whose `execute` throws a non-Error value
- **WHEN** the model requests that tool
- **THEN** the throw becomes a tool error result visible to the model and the run continues without the runner rejecting

#### Scenario: Store failure during commit
- **GIVEN** a run store that throws on the terminal write
- **WHEN** the verdict is ready
- **THEN** the runner resolves with a failure result instead of rejecting

### Requirement: Agent-visible inputs exclude ground truth
The runner SHALL accept only a candidate finding, a snapshot identifier and run configuration. Context items, events, tool results and verdicts SHALL NOT contain ground-truth labels, adjudication reports or scoring metadata, and the runner SHALL NOT read any path outside the snapshot port.

#### Scenario: Ground-truth field is not representable
- **GIVEN** the run input and context item types
- **WHEN** their fields are enumerated by a type-level test
- **THEN** no field named for a label, adjudication or score exists

### Requirement: PoC báo cáo được đi qua chống gian lận khi có khung test
Khi `enablePocExecution` bật và snapshot có khung test `ready` khớp digest, PoC lấy từ báo cáo SHALL được coi là đủ điều kiện chạy và đi qua sanitizer rồi verification. Khi không có khung, PoC SHALL vẫn chỉ là bằng chứng văn bản như hiện nay. Kết quả PoC SHALL chỉ là bằng chứng cho Judge. `passed` SHALL NOT tự tạo verdict valid, và lỗi chạy hay `unavailable` SHALL NOT tạo verdict invalid.

#### Scenario: PoC chạy pass
- **GIVEN** `--poc` bật, khung wenwin `ready`, PoC M03 qua chống gian lận
- **WHEN** Forge báo test của PoC `passed`
- **THEN** trajectory ghi `runtimeEvidence` gắn digest, và verdict vẫn do bước Judge quyết định

#### Scenario: Không có khung test
- **GIVEN** `--poc` bật nhưng không có khung khớp snapshot
- **WHEN** run chạy
- **THEN** sanitizer và verifier không được gọi và run ghi lý do `no_harness`

### Requirement: Tách claim ổn định
Ingestion SHALL lấy root cause của báo cáo Code4rena từ đoạn văn đầu tiên dưới tiêu đề khi báo cáo không có heading hay dòng `Key:` cho root cause, giữ nguyên văn và bỏ qua dòng "Submitted by" cùng các dòng chỉ chứa link. Khi vẫn phải nhờ model, bước tách claim SHALL dùng giới hạn output của run (tối đa 8.192 token), SHALL thử lại tới `claimExtractionAttempts` lượt khi câu trả lời không phải JSON, bị cắt, hoặc không có trường nào qua kiểm tra nguyên văn, và SHALL ghi câu trả lời đã lọc secret vào `stage.finished`. Kiểm tra nguyên văn SHALL bỏ qua escape và định dạng markdown, nhưng đoạn trích vẫn SHALL có thật trong báo cáo. `claimExtractionAttempts` SHALL được ghi vào config của run; snapshot cũ đọc ra 1.

#### Scenario: Báo cáo Code4rena không có heading root cause
- **GIVEN** báo cáo wenwin M03, có tiêu đề, dòng "Submitted by", rồi đến một đoạn mô tả nguyên nhân
- **WHEN** ingestion dựng claim
- **THEN** root cause là đúng đoạn văn đó, và không có lượt gọi model nào để tách claim

#### Scenario: Câu trả lời đầu bị cắt
- **GIVEN** `claimExtractionAttempts` là 2 và lượt tách đầu tiên trả về `finish_reason: length`
- **WHEN** bước tách claim chạy
- **THEN** có đúng một lượt thử lại, cả hai câu trả lời được ghi vào event, và run tiếp tục nếu lượt hai dùng được

#### Scenario: Đoạn trích có escape markdown
- **GIVEN** báo cáo chứa `sashik\_eth` và model chép lại thành `sashik_eth`
- **WHEN** kiểm tra nguyên văn
- **THEN** đoạn trích được chấp nhận; một đoạn không có trong báo cáo vẫn bị loại

### Requirement: Target từ tên hàm trần
Khi luật hiện tại không tìm được target và cờ `bareNameTargets` cho phép, ingestion SHALL thử các tên hàm mà báo cáo nhắc ngoài khối code, theo thứ tự tiêu đề rồi đến thân. Tên đầu tiên mà mã của repo (không tính `lib/`, `node_modules/`, test, mock, script và interface) khai báo ở đúng một contract hoặc library, dưới dạng hàm external/public không phải view/pure, SHALL thành target. Tên trùng ở nhiều contract hoặc không có trong mã SHALL NOT thành target. Luật SHALL chỉ dựa vào báo cáo và snapshot mã, không bao giờ dựa vào nhãn. `bareNameTargets` SHALL là `off`, `fallback` hoặc `first`, được ghi vào config của run (snapshot cũ đọc ra `off`), và nguồn của target SHALL được ghi vào event.

#### Scenario: Tên hàm chỉ có ở một contract
- **GIVEN** báo cáo chỉ nhắc `` `claimWinningTickets()` ``, và mã của repo chỉ có `Lottery.claimWinningTickets` là hàm external có tên đó
- **WHEN** ingestion chạy với `bareNameTargets: first`
- **THEN** target là `Lottery.claimWinningTickets`, nguồn là `bare_name`, và không có lượt gọi model nào để tách claim

#### Scenario: Tên hàm trùng ở hai contract
- **GIVEN** báo cáo chỉ nhắc `` `withdraw()` `` và có hai contract đều khai báo `withdraw` external
- **WHEN** ingestion chạy
- **THEN** luật không chọn target, và run đi tiếp theo cờ (gọi model, hoặc dừng unresolved nếu model bị tắt)

#### Scenario: Cờ tắt giữ hành vi cũ
- **GIVEN** `bareNameTargets: off`
- **WHEN** báo cáo chỉ nhắc tên hàm trần
- **THEN** ingestion cho kết quả giống hệt trước change
