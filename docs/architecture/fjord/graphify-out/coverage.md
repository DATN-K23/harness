# Đối chiếu nguồn của tài liệu kiến trúc

Có **33/57 card** được dẫn. Còn 24 card chưa được dẫn.

[Mở bản đồ tương tác](graph.html) · [Đọc mô tả](../architecture.md)

Mỗi màu ứng với một góc nhìn. Nét liền (EXTRACTED) cho biết thành phần thuộc sơ đồ nào trong tài liệu.
Nét đứt (INFERRED) là quan hệ do model mô tả. Số sau dấu # là số card. Tham chiếu hợp lệ chưa xác nhận nội dung đúng.

| Sơ đồ | Thành phần | Quan hệ | Card riêng biệt |
|---|---:|---:|---:|
| SystemArchitecture | 8 | 12 | 23 |
| AuctionLifecycle | 5 | 10 | 10 |
| StakingRewards | 9 | 12 | 15 |
| PointsDistribution | 6 | 8 | 14 |

## Danh mục card

| # | Card | Dòng | Sơ đồ dẫn nguồn |
|---:|---|---|---|
| 1 | `src/FjordAuction.sol:FjordAuction#header` | 13–119 | SystemArchitecture, AuctionLifecycle |
| 2 | `src/FjordAuction.sol:FjordAuction.constructor(address,address,uint256,uint256)` | 120–137 | SystemArchitecture, AuctionLifecycle |
| 3 | `src/FjordAuction.sol:FjordAuction.bid(uint256)` | 143–153 | SystemArchitecture, AuctionLifecycle |
| 4 | `src/FjordAuction.sol:FjordAuction.unbid(uint256)` | 159–176 | AuctionLifecycle |
| 5 | `src/FjordAuction.sol:FjordAuction.auctionEnd()` | 181–202 | SystemArchitecture, AuctionLifecycle |
| 6 | `src/FjordAuction.sol:FjordAuction.claimTokens()` | 207–222 | SystemArchitecture, AuctionLifecycle |
| 7 | `src/FjordAuctionFactory.sol:AuctionFactory#header` | 11–23 | SystemArchitecture, AuctionLifecycle |
| 8 | `src/FjordAuctionFactory.sol:AuctionFactory.constructor(address)` | 24–29 | SystemArchitecture, AuctionLifecycle |
| 9 | `src/FjordAuctionFactory.sol:AuctionFactory.onlyOwner` | 34–39 | Chưa dẫn |
| 10 | `src/FjordAuctionFactory.sol:AuctionFactory.setOwner(address)` | 41–44 | Chưa dẫn |
| 11 | `src/FjordAuctionFactory.sol:AuctionFactory.createAuction(address,uint256,uint256,bytes32)` | 52–66 | SystemArchitecture, AuctionLifecycle |
| 12 | `src/FjordPoints.sol:FjordPoints#header` | 14–117 | SystemArchitecture, AuctionLifecycle, StakingRewards, PointsDistribution |
| 13 | `src/FjordPoints.sol:FjordPoints.constructor()` | 118–122 | SystemArchitecture, PointsDistribution |
| 14 | `src/FjordPoints.sol:FjordPoints.onlyOwner` | 127–130 | Chưa dẫn |
| 15 | `src/FjordPoints.sol:FjordPoints.onlyStaking` | 135–140 | SystemArchitecture, StakingRewards, PointsDistribution |
| 16 | `src/FjordPoints.sol:FjordPoints.updatePendingPoints` | 146–153 | PointsDistribution |
| 17 | `src/FjordPoints.sol:FjordPoints.checkDistribution` | 158–161 | PointsDistribution |
| 18 | `src/FjordPoints.sol:FjordPoints.setOwner(address)` | 163–166 | Chưa dẫn |
| 19 | `src/FjordPoints.sol:FjordPoints.setStakingContract(address)` | 172–178 | SystemArchitecture, StakingRewards, PointsDistribution |
| 20 | `src/FjordPoints.sol:FjordPoints.setPointsPerEpoch(uint256)` | 184–190 | Chưa dẫn |
| 21 | `src/FjordPoints.sol:FjordPoints.onStaked(address,uint256)` | 197–207 | SystemArchitecture, StakingRewards, PointsDistribution |
| 22 | `src/FjordPoints.sol:FjordPoints.onUnstaked(address,uint256)` | 214–227 | Chưa dẫn |
| 23 | `src/FjordPoints.sol:FjordPoints.distributePoints()` | 232–248 | PointsDistribution |
| 24 | `src/FjordPoints.sol:FjordPoints.claimPoints()` | 253–261 | PointsDistribution |
| 25 | `src/FjordStaking.sol:FjordStaking#header` | 35–280 | SystemArchitecture, StakingRewards, PointsDistribution |
| 26 | `src/FjordStaking.sol:FjordStaking.constructor(address,address,address,address,address)` | 281–303 | SystemArchitecture, PointsDistribution |
| 27 | `src/FjordStaking.sol:FjordStaking.onlyOwner` | 305–308 | Chưa dẫn |
| 28 | `src/FjordStaking.sol:FjordStaking.onlyRewardAdmin` | 310–313 | Chưa dẫn |
| 29 | `src/FjordStaking.sol:FjordStaking.checkEpochRollover` | 315–318 | Chưa dẫn |
| 30 | `src/FjordStaking.sol:FjordStaking.redeemPendingRewards` | 320–323 | Chưa dẫn |
| 31 | `src/FjordStaking.sol:FjordStaking.onlySablier` | 325–328 | SystemArchitecture |
| 32 | `src/FjordStaking.sol:FjordStaking.getEpoch(uint256)` | 330–333 | Chưa dẫn |
| 33 | `src/FjordStaking.sol:FjordStaking.getActiveDeposits(address)` | 335–337 | Chưa dẫn |
| 34 | `src/FjordStaking.sol:FjordStaking.getStreamData(address,uint256)` | 339–341 | Chưa dẫn |
| 35 | `src/FjordStaking.sol:FjordStaking.getStreamOwner(uint256)` | 343–345 | Chưa dẫn |
| 36 | `src/FjordStaking.sol:FjordStaking.setOwner(address)` | 347–350 | Chưa dẫn |
| 37 | `src/FjordStaking.sol:FjordStaking.setRewardAdmin(address)` | 352–355 | Chưa dẫn |
| 38 | `src/FjordStaking.sol:FjordStaking.addAuthorizedSablierSender(address)` | 357–359 | Chưa dẫn |
| 39 | `src/FjordStaking.sol:FjordStaking.removeAuthorizedSablierSender(address)` | 361–363 | Chưa dẫn |
| 40 | `src/FjordStaking.sol:FjordStaking.stake(uint256)` | 368–391 | SystemArchitecture, StakingRewards, PointsDistribution |
| 41 | `src/FjordStaking.sol:FjordStaking.stakeVested(uint256)` | 397–439 | SystemArchitecture, StakingRewards |
| 42 | `src/FjordStaking.sol:FjordStaking.unstake(uint16,uint256)` | 449–494 | PointsDistribution |
| 43 | `src/FjordStaking.sol:FjordStaking.unstakeVested(uint256)` | 502–518 | Chưa dẫn |
| 44 | `src/FjordStaking.sol:FjordStaking._unstakeVested(address,uint256,uint256)` | 521–564 | Chưa dẫn |
| 45 | `src/FjordStaking.sol:FjordStaking.unstakeAll()` | 570–607 | Chưa dẫn |
| 46 | `src/FjordStaking.sol:FjordStaking.claimReward(bool)` | 616–657 | SystemArchitecture, StakingRewards |
| 47 | `src/FjordStaking.sol:FjordStaking.completeClaimRequest()` | 662–687 | StakingRewards |
| 48 | `src/FjordStaking.sol:FjordStaking._checkEpochRollover()` | 691–724 | StakingRewards |
| 49 | `src/FjordStaking.sol:FjordStaking._redeem(address)` | 729–749 | StakingRewards |
| 50 | `src/FjordStaking.sol:FjordStaking.addReward(uint256)` | 755–768 | StakingRewards |
| 51 | `src/FjordStaking.sol:FjordStaking.calculateReward(uint256,uint16,uint16)` | 775–782 | Chưa dẫn |
| 52 | `src/FjordStaking.sol:FjordStaking.onStreamWithdrawn(uint256,address,address,uint128)` | 792–799 | Chưa dẫn |
| 53 | `src/FjordStaking.sol:FjordStaking.onStreamRenounced(uint256)` | 809–811 | Chưa dẫn |
| 54 | `src/FjordStaking.sol:FjordStaking.onStreamCanceled(uint256,address,uint128,uint128)` | 823–843 | SystemArchitecture, StakingRewards |
| 55 | `src/FjordToken.sol:FjordToken#header` | 6–6 | SystemArchitecture |
| 56 | `src/FjordToken.sol:FjordToken.constructor()` | 7–9 | SystemArchitecture, StakingRewards |
| 57 | `src/interfaces/IFjordPoints.sol:IFjordPoints#header` | 4–7 | SystemArchitecture, StakingRewards, PointsDistribution |
