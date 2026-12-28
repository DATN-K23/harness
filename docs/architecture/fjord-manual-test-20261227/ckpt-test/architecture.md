# Kiến trúc hệ thống

Tổng hợp từ 57 card. Các số trong bảng dẫn tới danh mục nguồn bên dưới.

## EXTRACTED · Dữ liệu từ card Slither

Số card có dữ kiện trực tiếp là 56, số card được model dẫn là 21. Hợp hai lớp có 57 card.

Mỗi dòng gom các card cùng contract, trường dữ liệu và tên đích. Cột đích của externalCalls là tên giao diện hoặc thư viện ghi trên card. Hai đầu trùng tên biểu thị quan hệ nội bộ.

| Contract | Trường | Đích | Card nguồn |
|---|---|---|---|
| FjordAuction | declaresState | FjordAuction | 1 |
| FjordAuction | externalCalls | SafeMath | 2, 3, 4, 5, 6 |
| FjordAuction | writesState | FjordAuction | 2, 3, 4, 5, 6 |
| FjordAuction | externalCalls | ERC20 | 3, 4, 5 |
| FjordAuction | readsState | FjordAuction | 3, 4, 5, 6 |
| FjordAuction | externalCalls | ERC20Burnable | 5 |
| FjordAuction | externalCalls | IERC20 | 5, 6 |
| AuctionFactory | declaresState | AuctionFactory | 7 |
| AuctionFactory | writesState | AuctionFactory | 8, 10 |
| AuctionFactory | readsState | AuctionFactory | 9, 11 |
| AuctionFactory | modifiers | AuctionFactory | 10, 11 |
| AuctionFactory | externalCalls | IERC20 | 11 |
| FjordPoints | declaresState | FjordPoints | 12 |
| FjordPoints | externalCalls | ERC20 | 13, 24 |
| FjordPoints | writesState | FjordPoints | 13, 16, 18, 19, 20, 21, 22, 23, 24 |
| FjordPoints | readsState | FjordPoints | 14, 15, 16, 21, 22, 23, 24 |
| FjordPoints | externalCalls | SafeMath | 16, 21, 22, 23 |
| FjordPoints | calls | FjordPoints | 17 |
| FjordPoints | modifiers | FjordPoints | 18, 19, 20, 21, 22, 24 |
| FjordStaking | declaresState | FjordStaking | 25 |
| FjordStaking | writesState | FjordStaking | 26, 36, 37, 38, 39, 40, 41, 42, 44, 45, 46, 47, 48, 49 |
| FjordStaking | readsState | FjordStaking | 27, 28, 31, 32, 33, 34, 35, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 54 |
| FjordStaking | calls | FjordStaking | 29, 30, 43, 45, 48, 49, 50, 54 |
| FjordStaking | externalCalls | EnumerableSet | 33, 40, 41, 42, 44, 45 |
| FjordStaking | modifiers | FjordStaking | 36, 37, 38, 39, 40, 41, 42, 43, 45, 46, 47, 50, 52, 53, 54 |
| FjordStaking | externalCalls | IFjordPoints | 40, 41, 42, 44, 45 |
| FjordStaking | externalCalls | SafeTransferLib | 40, 42, 46, 47, 50 |
| FjordStaking | externalCalls | IERC721 | 41, 44 |
| FjordStaking | externalCalls | ISablierV2Lockup | 41 |
| FjordStaking | externalCalls | ERC20 | 45, 48 |
| FjordToken | externalCalls | ERC20 | 56 |
| IFjordPoints | inheritedBy | FjordPoints | 57 |

## INFERRED · Góc nhìn do model mô tả

## SystemArchitecture

Tổng quan kiến trúc các thành phần cốt lõi và liên kết cấu trúc trong toàn bộ hệ thống.

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIFjordPoints["IFjordPoints"]
  nAuctionFactory -->|"Khoi tao hop dong dau gia moi"| nFjordAuction
  nAuctionFactory -->|"Luu tru dia chi FjordPoints"| nFjordPoints
  nFjordAuction -->|"Chuyen va dot token diem thuong"| nFjordPoints
  nFjordPoints -->|"Xac thuc dia chi hop dong staking"| nFjordStaking
  nFjordPoints -->|"Trien khai giao dien diem thuong"| nIFjordPoints
  nFjordStaking -->|"Giu va chuyen token staking"| nFjordToken
  nFjordStaking -->|"Goi thong bao thay doi staking"| nIFjordPoints
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Khoi tao cac hop dong dau gia FjordAuction | 7, 11 |
| FjordAuction | Quan ly dau gia va phan phoi token | 1, 2 |
| FjordPoints | Quan ly va tinh toan diem thuong ERC20 | 12, 13 |
| FjordStaking | Quan ly staking va phan phoi phan thuong | 25, 26 |
| FjordToken | Token tieu chuan ERC20 cua he thong | 55, 56 |
| IFjordPoints | Giao dien cap nhat trang thai diem thuong | 57 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | Khoi tao hop dong dau gia moi | 11 |
| AuctionFactory → FjordPoints | Luu tru dia chi FjordPoints | 7, 8 |
| FjordAuction → FjordPoints | Chuyen va dot token diem thuong | 2, 3, 5 |
| FjordPoints → FjordStaking | Xac thuc dia chi hop dong staking | 12, 15, 19 |
| FjordPoints → IFjordPoints | Trien khai giao dien diem thuong | 12, 57 |
| FjordStaking → FjordToken | Giu va chuyen token staking | 25, 26, 40 |
| FjordStaking → IFjordPoints | Goi thong bao thay doi staking | 26, 40, 42 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## RewardAndPointsFlow

Cấu trúc tương tác phân phối phần thưởng và điểm số giữa FjordStaking và FjordPoints.

```mermaid
flowchart TD
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIFjordPoints["IFjordPoints"]
  nFjordPoints -->|"giới hạn quyền gọi chỉ dành cho staking"| nFjordStaking
  nFjordPoints -->|"triển khai giao diện"| nIFjordPoints
  nFjordStaking -->|"chuyển token khi thực hiện cược và thưởng"| nFjordToken
  nFjordStaking -->|"gọi thông báo khi đặt cược hoặc rút cược"| nIFjordPoints
```

| Thành phần | Vai trò | Card |
|---|---|---|
| FjordPoints | Ghi nhận và phân phối điểm thưởng theo chu kỳ | 12, 23 |
| FjordStaking | Quản lý đặt cược và tính toán phân phối phần thưởng | 25, 26 |
| FjordToken | Hợp đồng token ERC20 dùng để đặt cược và nhận thưởng | 55, 56 |
| IFjordPoints | Giao diện tiếp nhận sự kiện đặt cược và hủy cược | 57 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| FjordPoints → FjordStaking | giới hạn quyền gọi chỉ dành cho staking | 15, 19, 21 |
| FjordPoints → IFjordPoints | triển khai giao diện | 12, 57 |
| FjordStaking → FjordToken | chuyển token khi thực hiện cược và thưởng | 26, 40, 46 |
| FjordStaking → IFjordPoints | gọi thông báo khi đặt cược hoặc rút cược | 26, 40, 42 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## Danh mục nguồn

| Card | Mã | Dòng |
|---|---|---|
| 1 | `src/FjordAuction.sol:FjordAuction#header` | 13–119 |
| 2 | `src/FjordAuction.sol:FjordAuction.constructor(address,address,uint256,uint256)` | 120–137 |
| 3 | `src/FjordAuction.sol:FjordAuction.bid(uint256)` | 143–153 |
| 4 | `src/FjordAuction.sol:FjordAuction.unbid(uint256)` | 159–176 |
| 5 | `src/FjordAuction.sol:FjordAuction.auctionEnd()` | 181–202 |
| 6 | `src/FjordAuction.sol:FjordAuction.claimTokens()` | 207–222 |
| 7 | `src/FjordAuctionFactory.sol:AuctionFactory#header` | 11–23 |
| 8 | `src/FjordAuctionFactory.sol:AuctionFactory.constructor(address)` | 24–29 |
| 9 | `src/FjordAuctionFactory.sol:AuctionFactory.onlyOwner` | 34–39 |
| 10 | `src/FjordAuctionFactory.sol:AuctionFactory.setOwner(address)` | 41–44 |
| 11 | `src/FjordAuctionFactory.sol:AuctionFactory.createAuction(address,uint256,uint256,bytes32)` | 52–66 |
| 12 | `src/FjordPoints.sol:FjordPoints#header` | 14–117 |
| 13 | `src/FjordPoints.sol:FjordPoints.constructor()` | 118–122 |
| 14 | `src/FjordPoints.sol:FjordPoints.onlyOwner` | 127–130 |
| 15 | `src/FjordPoints.sol:FjordPoints.onlyStaking` | 135–140 |
| 16 | `src/FjordPoints.sol:FjordPoints.updatePendingPoints` | 146–153 |
| 17 | `src/FjordPoints.sol:FjordPoints.checkDistribution` | 158–161 |
| 18 | `src/FjordPoints.sol:FjordPoints.setOwner(address)` | 163–166 |
| 19 | `src/FjordPoints.sol:FjordPoints.setStakingContract(address)` | 172–178 |
| 20 | `src/FjordPoints.sol:FjordPoints.setPointsPerEpoch(uint256)` | 184–190 |
| 21 | `src/FjordPoints.sol:FjordPoints.onStaked(address,uint256)` | 197–207 |
| 22 | `src/FjordPoints.sol:FjordPoints.onUnstaked(address,uint256)` | 214–227 |
| 23 | `src/FjordPoints.sol:FjordPoints.distributePoints()` | 232–248 |
| 24 | `src/FjordPoints.sol:FjordPoints.claimPoints()` | 253–261 |
| 25 | `src/FjordStaking.sol:FjordStaking#header` | 35–280 |
| 26 | `src/FjordStaking.sol:FjordStaking.constructor(address,address,address,address,address)` | 281–303 |
| 27 | `src/FjordStaking.sol:FjordStaking.onlyOwner` | 305–308 |
| 28 | `src/FjordStaking.sol:FjordStaking.onlyRewardAdmin` | 310–313 |
| 29 | `src/FjordStaking.sol:FjordStaking.checkEpochRollover` | 315–318 |
| 30 | `src/FjordStaking.sol:FjordStaking.redeemPendingRewards` | 320–323 |
| 31 | `src/FjordStaking.sol:FjordStaking.onlySablier` | 325–328 |
| 32 | `src/FjordStaking.sol:FjordStaking.getEpoch(uint256)` | 330–333 |
| 33 | `src/FjordStaking.sol:FjordStaking.getActiveDeposits(address)` | 335–337 |
| 34 | `src/FjordStaking.sol:FjordStaking.getStreamData(address,uint256)` | 339–341 |
| 35 | `src/FjordStaking.sol:FjordStaking.getStreamOwner(uint256)` | 343–345 |
| 36 | `src/FjordStaking.sol:FjordStaking.setOwner(address)` | 347–350 |
| 37 | `src/FjordStaking.sol:FjordStaking.setRewardAdmin(address)` | 352–355 |
| 38 | `src/FjordStaking.sol:FjordStaking.addAuthorizedSablierSender(address)` | 357–359 |
| 39 | `src/FjordStaking.sol:FjordStaking.removeAuthorizedSablierSender(address)` | 361–363 |
| 40 | `src/FjordStaking.sol:FjordStaking.stake(uint256)` | 368–391 |
| 41 | `src/FjordStaking.sol:FjordStaking.stakeVested(uint256)` | 397–439 |
| 42 | `src/FjordStaking.sol:FjordStaking.unstake(uint16,uint256)` | 449–494 |
| 43 | `src/FjordStaking.sol:FjordStaking.unstakeVested(uint256)` | 502–518 |
| 44 | `src/FjordStaking.sol:FjordStaking._unstakeVested(address,uint256,uint256)` | 521–564 |
| 45 | `src/FjordStaking.sol:FjordStaking.unstakeAll()` | 570–607 |
| 46 | `src/FjordStaking.sol:FjordStaking.claimReward(bool)` | 616–657 |
| 47 | `src/FjordStaking.sol:FjordStaking.completeClaimRequest()` | 662–687 |
| 48 | `src/FjordStaking.sol:FjordStaking._checkEpochRollover()` | 691–724 |
| 49 | `src/FjordStaking.sol:FjordStaking._redeem(address)` | 729–749 |
| 50 | `src/FjordStaking.sol:FjordStaking.addReward(uint256)` | 755–768 |
| 51 | `src/FjordStaking.sol:FjordStaking.calculateReward(uint256,uint16,uint16)` | 775–782 |
| 52 | `src/FjordStaking.sol:FjordStaking.onStreamWithdrawn(uint256,address,address,uint128)` | 792–799 |
| 53 | `src/FjordStaking.sol:FjordStaking.onStreamRenounced(uint256)` | 809–811 |
| 54 | `src/FjordStaking.sol:FjordStaking.onStreamCanceled(uint256,address,uint128,uint128)` | 823–843 |
| 55 | `src/FjordToken.sol:FjordToken#header` | 6–6 |
| 56 | `src/FjordToken.sol:FjordToken.constructor()` | 7–9 |
| 57 | `src/interfaces/IFjordPoints.sol:IFjordPoints#header` | 4–7 |
