import type { Card, CardsFile, GraphsFile } from "@harness/protocol"

/** Fixture tự viết cho test đơn vị B1: không phụ thuộc dataset. `code` của card cắt đúng từ nguồn bên dưới. */
export const VaultSource = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.19;

contract Vault {
    IERC20 public asset;
    uint256 public totalShares;
    mapping(address => uint256) public shares;
    uint256 public feeBps;
    address public owner;

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    constructor(IERC20 _asset) {
        asset = _asset;
        owner = msg.sender;
    }

    function deposit(uint256 amount) external returns (uint256 minted) {
        minted = _convertToShares(amount);
        _mintShares(msg.sender, minted);
        asset.transferFrom(msg.sender, address(this), amount);
    }

    function withdraw(uint256 shareAmount) external {
        uint256 amount = shareAmount * asset.balanceOf(address(this)) / totalShares;
        shares[msg.sender] -= shareAmount;
        totalShares -= shareAmount;
        asset.transfer(msg.sender, amount);
    }

    function setFee(uint256 newFee) external onlyOwner {
        feeBps = newFee;
    }

    function totalAssets() public view returns (uint256) {
        return asset.balanceOf(address(this));
    }

    function _convertToShares(uint256 amount) internal view returns (uint256) {
        if (totalShares == 0) return amount;
        return amount * totalShares / totalAssets();
    }

    function _mintShares(address to, uint256 amount) internal {
        shares[to] += amount;
        totalShares += amount;
    }
}
`

export const RewardsSource = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.19;

contract Rewards {
    uint256 public pending;

    function notify(uint256 amount) external {
        pending += amount;
    }
}
`

const VaultFile = "src/Vault.sol"
const RewardsFile = "src/Rewards.sol"

/** Dòng bắt đầu (1-based) của dòng đầu tiên mà trim() bắt đầu bằng `start`, và dòng `}` đóng khối của nó. */
export const spanOf = (source: string, start: string): { startLine: number; endLine: number; code: string } => {
  const lines = source.split("\n")
  const i = lines.findIndex((l) => l.trim().startsWith(start))
  if (i === -1) throw new Error(`không thấy ${start}`)
  let depth = 0
  let opened = false
  for (let j = i; j < lines.length; j++) {
    for (const ch of lines[j]!) {
      if (ch === "{") {
        depth++
        opened = true
      } else if (ch === "}") depth--
    }
    if (opened && depth === 0) return { startLine: i + 1, endLine: j + 1, code: lines.slice(i, j + 1).join("\n") }
  }
  throw new Error(`khối ${start} không đóng`)
}

const base = { modifiers: [], modifierNames: [], readsState: [], writesState: [], declaresState: [], calls: [], externalCalls: [], inheritedBy: [] }

const fn = (source: string, file: string, contract: string, member: string, start: string, extra: Partial<Card> = {}): Card => {
  const span = spanOf(source, start)
  return {
    ...base,
    id: `${file}:${contract}.${member}`,
    kind: "function",
    symbol: `${contract}.${member.replace(/\(.*$/, "")}`,
    contract,
    file,
    ...span,
    tokenEstimate: Math.ceil(span.code.length / 4),
    ...extra,
  }
}

export const VaultIds = {
  header: `${VaultFile}:Vault#header`,
  onlyOwner: `${VaultFile}:Vault.onlyOwner`,
  constructor: `${VaultFile}:Vault.constructor(address)`,
  deposit: `${VaultFile}:Vault.deposit(uint256)`,
  withdraw: `${VaultFile}:Vault.withdraw(uint256)`,
  setFee: `${VaultFile}:Vault.setFee(uint256)`,
  totalAssets: `${VaultFile}:Vault.totalAssets()`,
  convert: `${VaultFile}:Vault._convertToShares(uint256)`,
  mint: `${VaultFile}:Vault._mintShares(address,uint256)`,
  notify: `${RewardsFile}:Rewards.notify(uint256)`,
  rewardsHeader: `${RewardsFile}:Rewards#header`,
} as const

const V = (n: string) => `Vault.${n}`

export const vaultCards = (): Card[] => {
  const lines = VaultSource.split("\n")
  const header: Card = {
    ...base,
    id: VaultIds.header,
    kind: "header",
    contract: "Vault",
    file: VaultFile,
    startLine: 4,
    endLine: 10,
    code: lines.slice(3, 10).join("\n"),
    declaresState: [V("asset"), V("totalShares"), V("shares"), V("feeBps"), V("owner")],
    tokenEstimate: 40,
  }
  const modSpan = spanOf(VaultSource, "modifier onlyOwner")
  const onlyOwner: Card = { ...base, id: VaultIds.onlyOwner, kind: "modifier", symbol: V("onlyOwner"), contract: "Vault", file: VaultFile, ...modSpan, readsState: [V("owner")], tokenEstimate: 20 }
  const rLines = RewardsSource.split("\n")
  const rewardsHeader: Card = { ...base, id: VaultIds.rewardsHeader, kind: "header", contract: "Rewards", file: RewardsFile, startLine: 4, endLine: 5, code: rLines.slice(3, 5).join("\n"), declaresState: ["Rewards.pending"], tokenEstimate: 10 }
  return [
    header,
    onlyOwner,
    fn(VaultSource, VaultFile, "Vault", "constructor(address)", "constructor(", { visibility: "public", mutability: "nonpayable", writesState: [V("asset"), V("owner")] }),
    fn(VaultSource, VaultFile, "Vault", "deposit(uint256)", "function deposit", {
      visibility: "external", mutability: "nonpayable", calls: [VaultIds.convert, VaultIds.mint], externalCalls: ["IERC20.transferFrom"], readsState: [V("asset")],
    }),
    fn(VaultSource, VaultFile, "Vault", "withdraw(uint256)", "function withdraw", {
      visibility: "external", mutability: "nonpayable", readsState: [V("asset"), V("totalShares"), V("shares")], writesState: [V("shares"), V("totalShares")],
      externalCalls: ["IERC20.balanceOf", "IERC20.transfer"],
    }),
    fn(VaultSource, VaultFile, "Vault", "setFee(uint256)", "function setFee", {
      visibility: "external", mutability: "nonpayable", modifiers: [VaultIds.onlyOwner], modifierNames: ["onlyOwner"], writesState: [V("feeBps")],
    }),
    fn(VaultSource, VaultFile, "Vault", "totalAssets()", "function totalAssets", { visibility: "public", mutability: "view", readsState: [V("asset")], externalCalls: ["IERC20.balanceOf"] }),
    fn(VaultSource, VaultFile, "Vault", "_convertToShares(uint256)", "function _convertToShares", { visibility: "internal", mutability: "view", readsState: [V("totalShares")], calls: [VaultIds.totalAssets] }),
    fn(VaultSource, VaultFile, "Vault", "_mintShares(address,uint256)", "function _mintShares", {
      visibility: "internal", mutability: "nonpayable", readsState: [V("shares"), V("totalShares")], writesState: [V("shares"), V("totalShares")],
    }),
    rewardsHeader,
    fn(RewardsSource, RewardsFile, "Rewards", "notify(uint256)", "function notify", { visibility: "external", mutability: "nonpayable", readsState: ["Rewards.pending"], writesState: ["Rewards.pending"] }),
  ]
}

export const vaultCardsFile = (cards: Card[] = vaultCards()): CardsFile => ({
  schemaVersion: 1,
  runId: "run-vault",
  snapshotId: "snap-vault",
  repo: "vault-fixture",
  producer: { stage: "card", flags: {} },
  method: "slither",
  warnings: [],
  cards,
})

export const vaultGraphsFile = (): GraphsFile => ({
  schemaVersion: 1,
  runId: "run-vault",
  snapshotId: "snap-vault",
  repo: "vault-fixture",
  producer: { stage: "graph", flags: {} },
  graphs: [
    { name: "SystemArchitecture", focus: "Contracts and calls", nodes: [{ id: "v", type: "contract", title: "Vault", cardIds: [VaultIds.header] }], edges: [] },
    { name: "AssetFlow", focus: "Token movement", nodes: [{ id: "d", type: "function", title: "Deposit", cardIds: [VaultIds.deposit] }], edges: [] },
  ],
})
