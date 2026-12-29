# Đối chiếu nguồn của tài liệu kiến trúc

Có **57/57 card** được dẫn. Còn 0 card chưa được dẫn.

[Mở bản đồ tương tác](graph.html) · [Đọc mô tả](../architecture.md)

Nét liền (EXTRACTED) biểu diễn trường dữ liệu có trên card Slither. Chỉ tính card chứa dữ kiện.
Nét đứt (INFERRED) là quan hệ do model mô tả. Số sau dấu # là số card. Tham chiếu hợp lệ chưa xác nhận nội dung đúng.

| Sơ đồ | Thành phần | Quan hệ | Card riêng biệt |
|---|---:|---:|---:|
| EXTRACTED | 14 | 32 | 56 |
| INFERRED (hợp các góc nhìn) | — | — | 34 |
| SystemArchitecture | 5 | 7 | 30 |
| StakingAndRewards | 6 | 7 | 30 |
| AuctionMechanism | 7 | 13 | 29 |

## Danh mục card

| # | Card | Dòng | Sơ đồ dẫn nguồn |
|---:|---|---|---|
| 1 | `src/FjordAuction.sol:FjordAuction#header` | 13–119 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 2 | `src/FjordAuction.sol:FjordAuction.constructor(address,address,uint256,uint256)` | 120–137 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 3 | `src/FjordAuction.sol:FjordAuction.bid(uint256)` | 143–153 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 4 | `src/FjordAuction.sol:FjordAuction.unbid(uint256)` | 159–176 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 5 | `src/FjordAuction.sol:FjordAuction.auctionEnd()` | 181–202 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 6 | `src/FjordAuction.sol:FjordAuction.claimTokens()` | 207–222 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 7 | `src/FjordAuctionFactory.sol:AuctionFactory#header` | 11–23 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 8 | `src/FjordAuctionFactory.sol:AuctionFactory.constructor(address)` | 24–29 | EXTRACTED, StakingAndRewards |
| 9 | `src/FjordAuctionFactory.sol:AuctionFactory.onlyOwner` | 34–39 | EXTRACTED, SystemArchitecture |
| 10 | `src/FjordAuctionFactory.sol:AuctionFactory.setOwner(address)` | 41–44 | EXTRACTED |
| 11 | `src/FjordAuctionFactory.sol:AuctionFactory.createAuction(address,uint256,uint256,bytes32)` | 52–66 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 12 | `src/FjordPoints.sol:FjordPoints#header` | 14–117 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 13 | `src/FjordPoints.sol:FjordPoints.constructor()` | 118–122 | EXTRACTED, StakingAndRewards, AuctionMechanism |
| 14 | `src/FjordPoints.sol:FjordPoints.onlyOwner` | 127–130 | EXTRACTED |
| 15 | `src/FjordPoints.sol:FjordPoints.onlyStaking` | 135–140 | EXTRACTED |
| 16 | `src/FjordPoints.sol:FjordPoints.updatePendingPoints` | 146–153 | EXTRACTED, SystemArchitecture |
| 17 | `src/FjordPoints.sol:FjordPoints.checkDistribution` | 158–161 | EXTRACTED |
| 18 | `src/FjordPoints.sol:FjordPoints.setOwner(address)` | 163–166 | EXTRACTED |
| 19 | `src/FjordPoints.sol:FjordPoints.setStakingContract(address)` | 172–178 | EXTRACTED |
| 20 | `src/FjordPoints.sol:FjordPoints.setPointsPerEpoch(uint256)` | 184–190 | EXTRACTED, StakingAndRewards |
| 21 | `src/FjordPoints.sol:FjordPoints.onStaked(address,uint256)` | 197–207 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 22 | `src/FjordPoints.sol:FjordPoints.onUnstaked(address,uint256)` | 214–227 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 23 | `src/FjordPoints.sol:FjordPoints.distributePoints()` | 232–248 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 24 | `src/FjordPoints.sol:FjordPoints.claimPoints()` | 253–261 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 25 | `src/FjordStaking.sol:FjordStaking#header` | 35–280 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 26 | `src/FjordStaking.sol:FjordStaking.constructor(address,address,address,address,address)` | 281–303 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 27 | `src/FjordStaking.sol:FjordStaking.onlyOwner` | 305–308 | EXTRACTED |
| 28 | `src/FjordStaking.sol:FjordStaking.onlyRewardAdmin` | 310–313 | EXTRACTED, SystemArchitecture |
| 29 | `src/FjordStaking.sol:FjordStaking.checkEpochRollover` | 315–318 | EXTRACTED |
| 30 | `src/FjordStaking.sol:FjordStaking.redeemPendingRewards` | 320–323 | EXTRACTED |
| 31 | `src/FjordStaking.sol:FjordStaking.onlySablier` | 325–328 | EXTRACTED |
| 32 | `src/FjordStaking.sol:FjordStaking.getEpoch(uint256)` | 330–333 | EXTRACTED |
| 33 | `src/FjordStaking.sol:FjordStaking.getActiveDeposits(address)` | 335–337 | EXTRACTED |
| 34 | `src/FjordStaking.sol:FjordStaking.getStreamData(address,uint256)` | 339–341 | EXTRACTED |
| 35 | `src/FjordStaking.sol:FjordStaking.getStreamOwner(uint256)` | 343–345 | EXTRACTED |
| 36 | `src/FjordStaking.sol:FjordStaking.setOwner(address)` | 347–350 | EXTRACTED |
| 37 | `src/FjordStaking.sol:FjordStaking.setRewardAdmin(address)` | 352–355 | EXTRACTED |
| 38 | `src/FjordStaking.sol:FjordStaking.addAuthorizedSablierSender(address)` | 357–359 | EXTRACTED |
| 39 | `src/FjordStaking.sol:FjordStaking.removeAuthorizedSablierSender(address)` | 361–363 | EXTRACTED |
| 40 | `src/FjordStaking.sol:FjordStaking.stake(uint256)` | 368–391 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 41 | `src/FjordStaking.sol:FjordStaking.stakeVested(uint256)` | 397–439 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 42 | `src/FjordStaking.sol:FjordStaking.unstake(uint16,uint256)` | 449–494 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 43 | `src/FjordStaking.sol:FjordStaking.unstakeVested(uint256)` | 502–518 | EXTRACTED |
| 44 | `src/FjordStaking.sol:FjordStaking._unstakeVested(address,uint256,uint256)` | 521–564 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 45 | `src/FjordStaking.sol:FjordStaking.unstakeAll()` | 570–607 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 46 | `src/FjordStaking.sol:FjordStaking.claimReward(bool)` | 616–657 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 47 | `src/FjordStaking.sol:FjordStaking.completeClaimRequest()` | 662–687 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 48 | `src/FjordStaking.sol:FjordStaking._checkEpochRollover()` | 691–724 | EXTRACTED, StakingAndRewards, AuctionMechanism |
| 49 | `src/FjordStaking.sol:FjordStaking._redeem(address)` | 729–749 | EXTRACTED, SystemArchitecture, AuctionMechanism |
| 50 | `src/FjordStaking.sol:FjordStaking.addReward(uint256)` | 755–768 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 51 | `src/FjordStaking.sol:FjordStaking.calculateReward(uint256,uint16,uint16)` | 775–782 | EXTRACTED |
| 52 | `src/FjordStaking.sol:FjordStaking.onStreamWithdrawn(uint256,address,address,uint128)` | 792–799 | EXTRACTED |
| 53 | `src/FjordStaking.sol:FjordStaking.onStreamRenounced(uint256)` | 809–811 | EXTRACTED |
| 54 | `src/FjordStaking.sol:FjordStaking.onStreamCanceled(uint256,address,uint128,uint128)` | 823–843 | EXTRACTED |
| 55 | `src/FjordToken.sol:FjordToken#header` | 6–6 | SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 56 | `src/FjordToken.sol:FjordToken.constructor()` | 7–9 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
| 57 | `src/interfaces/IFjordPoints.sol:IFjordPoints#header` | 4–7 | EXTRACTED, SystemArchitecture, StakingAndRewards, AuctionMechanism |
