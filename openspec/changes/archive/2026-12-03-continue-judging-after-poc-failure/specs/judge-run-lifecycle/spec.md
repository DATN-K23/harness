# Judge Run Lifecycle Delta

## MODIFIED Requirements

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
