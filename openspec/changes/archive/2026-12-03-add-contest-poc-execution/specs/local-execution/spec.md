# Local Execution Delta

## MODIFIED Requirements

### Requirement: Portable host execution
The runtime SHALL use a local driver without Docker, infrastructure VMs or OS sandbox backend prerequisites. Admission SHALL depend on available runtime capabilities and verified native toolchain artifacts, without an OS-name allowlist. The runtime SHALL describe the driver as host execution under the host account's permissions. Toolchain artifacts SHALL be pinned per OS and architecture (at least linux-x64, linux-arm64, darwin-arm64, darwin-x64) and selected from the running host, not from a fixed platform.

#### Scenario: Host has no OS sandbox tooling
- **GIVEN** a host has compatible runtime APIs and a verified toolchain but lacks OS sandbox tooling
- **WHEN** an approved fixture is requested by the enabled internal verifier
- **THEN** the local driver can run the fixture directly on the host

#### Scenario: Toolchain is unavailable
- **GIVEN** the host has no verified toolchain for its architecture
- **WHEN** execution is requested
- **THEN** verification returns unavailable without starting a workload or downloading dependencies

#### Scenario: Linux x86_64 host
- **GIVEN** a linux x86_64 host with the pinned linux-x64 forge and solc
- **WHEN** the reviewed fixture runs
- **THEN** the linux-x64 entry is selected and its digest is recorded in the execution profile

### Requirement: Trusted fixture admission and research isolation
Native host execution SHALL be available only to explicitly enabled internal composition and SHALL require maintainer-reviewed manifests binding all fixture inputs and toolchain by digest. The native fixture runner SHALL have no scorer-store binding and SHALL be used only in an environment without accessible scorer data or credentials. Agent and user submissions SHALL NOT invoke native host verification. A report PoC MAY be executed on the host only after anti-cheat admission, with a matching reviewed contest harness, the Forge override and the staging checks defined by `contest-poc-harness`. Judge production and `cli:judge` SHALL remain read-only and return unavailable if verification is reached; `run --finding` without `--poc` SHALL behave the same. Application permission SHALL NOT be described as confinement of a running program.

#### Scenario: Unreviewed PoC reaches enabled internal verification
- **GIVEN** an internal verifier is enabled and a PoC has passed the sanitizer but lacks a matching reviewed manifest or contest harness
- **WHEN** verification is requested
- **THEN** it denies the request before spawning

#### Scenario: Production verification is reached
- **GIVEN** ordinary Judge, `cli:judge`, or `run --finding` without `--poc`
- **WHEN** the verification operation is reached
- **THEN** it returns unavailable without toolchain discovery, process launch or fabricated success
