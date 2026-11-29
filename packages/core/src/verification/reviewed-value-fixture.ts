/** Synthetic fixture based on the repository's reviewed value test. */
export const snapshotId = "benign-reviewed-fixture"
export const files = {
  "src/Target.sol": "pragma solidity ^0.8.30; contract Target { function value() external pure returns (uint) { return 7; } }",
  "lib/ValueSetup.sol": `pragma solidity ^0.8.30;
import "../src/Target.sol";
library ValueSetup {
  function readValue() internal returns (uint) { return new Target().value(); }
}`,
}
export const assertion = (expected = 7) => `require(ValueSetup.readValue() == ${expected}, "fixture value mismatch");`
export const testFile = (expected = 7) => `pragma solidity ^0.8.30;
import "../lib/ValueSetup.sol";
contract ReviewedTest {
  function testValue() public {
    ${assertion(expected)}
  }
}`

// These pins are review inputs. The runner does not recompute approval from the fixture bytes.
export const reviewedFiles = {
  "src/Target.sol": "sha256:77065c8bc4cb53572a75d841323b291601227e8b9b3d6c9119372b640acf28f2",
  "lib/ValueSetup.sol": "sha256:b2821a5d5c5f1053c5b7597780f01b755be896d0d342e3518dd0ea77331d1cfb",
}
export const reviewedCases = [
  { id: "reviewed-value", expected: 7, code: "// vm and assembly in comments are ignored\n" + testFile(),
    digest: "sha256:b5a4a927012cf06d0b9003608308271c1765f6d9b9ad5d4b136c16681a442006" },
  { id: "reviewed-value-mismatch", expected: 9, code: testFile(9),
    digest: "sha256:e1c8a2aa1b859d2a4b661df683213aa527ee4487ff7c1438994c304f4e67fcfc" },
] as const
