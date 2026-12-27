# Kiến trúc hệ thống

Tổng hợp từ 57 card. Các số trong bảng dẫn tới danh mục nguồn bên dưới.

## SystemArchitecture

Tổng quan các thành phần hợp đồng, trách nhiệm và quan hệ tương tác trong toàn hệ thống

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nAuctionToken["AuctionToken"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIFjordPoints["IFjordPoints"]
  nSablierLockup["SablierLockup"]
  nAuctionFactory -->|"chuyển token đấu giá vào hợp đồng mới"| nAuctionToken
  nAuctionFactory -->|"tạo hợp đồng đấu giá mới"| nFjordAuction
  nAuctionFactory -->|"lưu địa chỉ token FjordPoints"| nFjordPoints
  nFjordAuction -->|"chuyển token đấu giá khi nhận yêu cầu claim"| nAuctionToken
  nFjordAuction -->|"nhận điểm đặt cược và đốt điểm"| nFjordPoints
  nFjordPoints -->|"chỉ chấp nhận lệnh từ địa chỉ staking"| nFjordStaking
  nFjordPoints -->|"triển khai giao diện"| nIFjordPoints
  nFjordStaking -->|"cập nhật điểm khi stake và unstake"| nFjordPoints
  nFjordStaking -->|"chuyển token FJO khi stake và nhận thưởng"| nFjordToken
  nFjordStaking -->|"gọi onStaked và onUnstaked"| nIFjordPoints
  nFjordStaking -->|"nhận và xử lý NFT luồng vesting"| nSablierLockup
  nSablierLockup -->|"gọi hook khi luồng bị hủy"| nFjordStaking
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Tạo hợp đồng đấu giá mới và quản lý quyền chủ sở hữu factory | 7, 8 |
| AuctionToken | Token đấu giá ERC20 được chuyển vào hợp đồng đấu giá và phân phối cho người đặt cược | 5, 11 |
| FjordAuction | Nhận điểm FjordPoints đặt cược, phân bổ token đấu giá và đốt điểm khi kết thúc | 1, 2 |
| FjordPoints | Token điểm có cơ chế phân phối theo kỳ cho người stake, cho phép nhận và đúc điểm | 12, 13 |
| FjordStaking | Quản lý stake token FJO, stake NFT luồng vesting, phần thưởng và cơ chế khóa | 25, 26 |
| FjordToken | Token FJO ERC20 với nguồn cung ban đầu được đúc cho người triển khai | 55, 56 |
| IFjordPoints | Giao diện cho phép staking thông báo việc stake và unstake tới FjordPoints | 57 |
| SablierLockup | Dịch vụ bên ngoài phát hành NFT luồng vesting, gọi hook về FjordStaking | 41, 54 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → AuctionToken | chuyển token đấu giá vào hợp đồng mới | 11 |
| AuctionFactory → FjordAuction | tạo hợp đồng đấu giá mới | 11 |
| AuctionFactory → FjordPoints | lưu địa chỉ token FjordPoints | 7, 8 |
| FjordAuction → AuctionToken | chuyển token đấu giá khi nhận yêu cầu claim | 6 |
| FjordAuction → FjordPoints | nhận điểm đặt cược và đốt điểm | 3, 5 |
| FjordPoints → FjordStaking | chỉ chấp nhận lệnh từ địa chỉ staking | 15, 19 |
| FjordPoints → IFjordPoints | triển khai giao diện | 12, 57 |
| FjordStaking → FjordPoints | cập nhật điểm khi stake và unstake | 21, 40 |
| FjordStaking → FjordToken | chuyển token FJO khi stake và nhận thưởng | 40, 46 |
| FjordStaking → IFjordPoints | gọi onStaked và onUnstaked | 40, 57 |
| FjordStaking → SablierLockup | nhận và xử lý NFT luồng vesting | 41, 54 |
| SablierLockup → FjordStaking | gọi hook khi luồng bị hủy | 31, 54 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## AuctionLifecycle

Vòng đời đấu giá, từ tạo phiên qua nhà máy đến đặt giá, rút giá, kết thúc và nhận token

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nAuctionToken["AuctionToken"]
  nBidder["Bidder"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nAuctionFactory -->|"chuyển token đấu giá vào phiên"| nAuctionToken
  nAuctionFactory -->|"tạo phiên bằng khởi tạo hợp đồng"| nFjordAuction
  nAuctionFactory -->|"truyền địa chỉ token điểm"| nFjordPoints
  nBidder -->|"gọi kết thúc phiên và nhận token"| nFjordAuction
  nBidder -->|"đặt giá và rút giá"| nFjordAuction
  nFjordAuction -->|"chuyển token cho người tham gia"| nAuctionToken
  nFjordAuction -->|"nhận địa chỉ token đấu giá khi khởi tạo"| nAuctionToken
  nFjordAuction -->|"nhận và hoàn trả điểm theo đặt giá"| nFjordPoints
  nFjordAuction -->|"nhận địa chỉ token điểm khi khởi tạo"| nFjordPoints
  nFjordAuction -->|"đốt điểm còn lại khi kết thúc"| nFjordPoints
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Nhà máy tạo phiên đấu giá và chuyển token đấu giá vào phiên | 7, 11 |
| AuctionToken | Token ERC20 được phân phối cho người tham gia đấu giá | 1, 6 |
| Bidder | Người dùng đặt giá, rút giá và nhận token | 3, 6 |
| FjordAuction | Hợp đồng phiên đấu giá quản lý đặt giá, rút giá, kết thúc và nhận token | 1, 3 |
| FjordPoints | Token điểm dùng để đặt giá và bị đốt khi phiên kết thúc | 5, 12 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → AuctionToken | chuyển token đấu giá vào phiên | 11 |
| AuctionFactory → FjordAuction | tạo phiên bằng khởi tạo hợp đồng | 11 |
| AuctionFactory → FjordPoints | truyền địa chỉ token điểm | 8, 11 |
| Bidder → FjordAuction | gọi kết thúc phiên và nhận token | 5, 6 |
| Bidder → FjordAuction | đặt giá và rút giá | 3, 4 |
| FjordAuction → AuctionToken | chuyển token cho người tham gia | 5, 6 |
| FjordAuction → AuctionToken | nhận địa chỉ token đấu giá khi khởi tạo | 2 |
| FjordAuction → FjordPoints | nhận và hoàn trả điểm theo đặt giá | 3, 4 |
| FjordAuction → FjordPoints | nhận địa chỉ token điểm khi khởi tạo | 2 |
| FjordAuction → FjordPoints | đốt điểm còn lại khi kết thúc | 5 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## StakingRewards

Luồng staking và phân phối phần thưởng theo epoch, kèm hook từ luồng Sablier

```mermaid
flowchart TD
  nClaimReceiptFlow["ClaimReceiptFlow"]
  nEpochRewardLedger["EpochRewardLedger"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIFjordPoints["IFjordPoints"]
  nRewardAdmin["RewardAdmin"]
  nSablierLockup["SablierLockup"]
  nUserRewardState["UserRewardState"]
  nClaimReceiptFlow -->|"đọc và trừ số thưởng chưa nhận"| nUserRewardState
  nFjordPoints -->|"chỉ cho địa chỉ staking được cấu hình gọi cập nhật"| nFjordStaking
  nFjordPoints -->|"triển khai giao diện điểm"| nIFjordPoints
  nFjordStaking -->|"tạo và hoàn tất yêu cầu nhận thưởng"| nClaimReceiptFlow
  nFjordStaking -->|"cập nhật rewardPerToken khi chuyển epoch"| nEpochRewardLedger
  nFjordStaking -->|"gọi onStaked và onUnstaked qua giao diện"| nFjordPoints
  nFjordStaking -->|"chuyển và nhận token FJO khi stake và trả thưởng"| nFjordToken
  nFjordStaking -->|"gọi giao diện cập nhật điểm"| nIFjordPoints
  nFjordStaking -->|"kiểm tra stream và nhận NFT vesting"| nSablierLockup
  nFjordStaking -->|"cập nhật dữ liệu stake và thưởng người dùng"| nUserRewardState
  nRewardAdmin -->|"nạp phần thưởng qua addReward"| nFjordStaking
  nSablierLockup -->|"gọi hook onStreamCanceled khi stream bị hủy"| nFjordStaking
```

| Thành phần | Vai trò | Card |
|---|---|---|
| ClaimReceiptFlow | Luồng yêu cầu nhận thưởng có thời gian chờ | 46, 47 |
| EpochRewardLedger | Sổ cái rewardPerToken theo từng epoch | 48 |
| FjordPoints | Token điểm FjordPoints, cập nhật điểm theo số lượng stake | 12, 21 |
| FjordStaking | Hợp đồng staking FJO, quản lý epoch và phân phối phần thưởng | 25, 40, 48 |
| FjordToken | Token FJO được stake và dùng để trả phần thưởng | 56 |
| IFjordPoints | Giao diện nhận sự kiện stake và unstake cho hợp đồng điểm | 57 |
| RewardAdmin | Địa chỉ quản trị nạp phần thưởng vào hợp đồng staking | 50 |
| SablierLockup | Hợp đồng Sablier vesting NFT và gọi hook khi stream thay đổi | 41, 54 |
| UserRewardState | Dữ liệu stake và phần thưởng của từng người dùng | 49 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| ClaimReceiptFlow → UserRewardState | đọc và trừ số thưởng chưa nhận | 47 |
| FjordPoints → FjordStaking | chỉ cho địa chỉ staking được cấu hình gọi cập nhật | 15, 19 |
| FjordPoints → IFjordPoints | triển khai giao diện điểm | 12 |
| FjordStaking → ClaimReceiptFlow | tạo và hoàn tất yêu cầu nhận thưởng | 46, 47 |
| FjordStaking → EpochRewardLedger | cập nhật rewardPerToken khi chuyển epoch | 48 |
| FjordStaking → FjordPoints | gọi onStaked và onUnstaked qua giao diện | 21, 40 |
| FjordStaking → FjordToken | chuyển và nhận token FJO khi stake và trả thưởng | 40, 50 |
| FjordStaking → IFjordPoints | gọi giao diện cập nhật điểm | 25, 57 |
| FjordStaking → SablierLockup | kiểm tra stream và nhận NFT vesting | 41 |
| FjordStaking → UserRewardState | cập nhật dữ liệu stake và thưởng người dùng | 49 |
| RewardAdmin → FjordStaking | nạp phần thưởng qua addReward | 50 |
| SablierLockup → FjordStaking | gọi hook onStreamCanceled khi stream bị hủy | 54 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## PointsDistribution

Điểm thưởng gắn với staking, gồm cập nhật điểm chờ, phân phối và nhận điểm

```mermaid
flowchart TD
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nIFjordPoints["IFjordPoints"]
  nPendingPointsUpdate["PendingPointsUpdate"]
  nPointsClaim["PointsClaim"]
  nPointsDistribution["PointsDistribution"]
  nFjordPoints -->|"lưu địa chỉ hợp đồng staking"| nFjordStaking
  nFjordPoints -->|"hiện thực giao diện"| nIFjordPoints
  nFjordPoints -->|"áp dụng khi thay đổi stake"| nPendingPointsUpdate
  nFjordPoints -->|"kích hoạt phân phối qua modifier"| nPointsDistribution
  nFjordStaking -->|"gọi onStaked và onUnstaked"| nIFjordPoints
  nPointsClaim -->|"mint điểm đã nhận"| nFjordPoints
  nPointsClaim -->|"cập nhật điểm chờ trước khi nhận"| nPendingPointsUpdate
  nPointsClaim -->|"phân phối trước khi nhận điểm"| nPointsDistribution
```

| Thành phần | Vai trò | Card |
|---|---|---|
| FjordPoints | Hợp đồng điểm thưởng, ERC20 có thể đốt, quản lý phân phối theo epoch | 12, 13 |
| FjordStaking | Hợp đồng staking, gọi hook cập nhật điểm khi stake và unstake | 25, 26 |
| IFjordPoints | Giao diện hook onStaked và onUnstaked cho hợp đồng staking | 57 |
| PendingPointsUpdate | Module cập nhật điểm chờ của người dùng trước khi thay đổi stake | 16, 21 |
| PointsClaim | Luồng nhận điểm chờ và mint điểm cho người dùng | 24 |
| PointsDistribution | Module phân phối điểm theo tuần và tính điểm trên mỗi token staked | 17, 23 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| FjordPoints → FjordStaking | lưu địa chỉ hợp đồng staking | 15, 19 |
| FjordPoints → IFjordPoints | hiện thực giao diện | 12, 57 |
| FjordPoints → PendingPointsUpdate | áp dụng khi thay đổi stake | 16, 21 |
| FjordPoints → PointsDistribution | kích hoạt phân phối qua modifier | 17, 23 |
| FjordStaking → IFjordPoints | gọi onStaked và onUnstaked | 40, 42 |
| PointsClaim → FjordPoints | mint điểm đã nhận | 24 |
| PointsClaim → PendingPointsUpdate | cập nhật điểm chờ trước khi nhận | 16, 24 |
| PointsClaim → PointsDistribution | phân phối trước khi nhận điểm | 17, 24 |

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
| 11 | `src/FjordAuctionFactory.sol:AuctionFactory.createAuction(address,uint256,uint256,bytes32)` | 52–66 |
| 12 | `src/FjordPoints.sol:FjordPoints#header` | 14–117 |
| 13 | `src/FjordPoints.sol:FjordPoints.constructor()` | 118–122 |
| 15 | `src/FjordPoints.sol:FjordPoints.onlyStaking` | 135–140 |
| 16 | `src/FjordPoints.sol:FjordPoints.updatePendingPoints` | 146–153 |
| 17 | `src/FjordPoints.sol:FjordPoints.checkDistribution` | 158–161 |
| 19 | `src/FjordPoints.sol:FjordPoints.setStakingContract(address)` | 172–178 |
| 21 | `src/FjordPoints.sol:FjordPoints.onStaked(address,uint256)` | 197–207 |
| 23 | `src/FjordPoints.sol:FjordPoints.distributePoints()` | 232–248 |
| 24 | `src/FjordPoints.sol:FjordPoints.claimPoints()` | 253–261 |
| 25 | `src/FjordStaking.sol:FjordStaking#header` | 35–280 |
| 26 | `src/FjordStaking.sol:FjordStaking.constructor(address,address,address,address,address)` | 281–303 |
| 31 | `src/FjordStaking.sol:FjordStaking.onlySablier` | 325–328 |
| 40 | `src/FjordStaking.sol:FjordStaking.stake(uint256)` | 368–391 |
| 41 | `src/FjordStaking.sol:FjordStaking.stakeVested(uint256)` | 397–439 |
| 42 | `src/FjordStaking.sol:FjordStaking.unstake(uint16,uint256)` | 449–494 |
| 46 | `src/FjordStaking.sol:FjordStaking.claimReward(bool)` | 616–657 |
| 47 | `src/FjordStaking.sol:FjordStaking.completeClaimRequest()` | 662–687 |
| 48 | `src/FjordStaking.sol:FjordStaking._checkEpochRollover()` | 691–724 |
| 49 | `src/FjordStaking.sol:FjordStaking._redeem(address)` | 729–749 |
| 50 | `src/FjordStaking.sol:FjordStaking.addReward(uint256)` | 755–768 |
| 54 | `src/FjordStaking.sol:FjordStaking.onStreamCanceled(uint256,address,uint128,uint128)` | 823–843 |
| 55 | `src/FjordToken.sol:FjordToken#header` | 6–6 |
| 56 | `src/FjordToken.sol:FjordToken.constructor()` | 7–9 |
| 57 | `src/interfaces/IFjordPoints.sol:IFjordPoints#header` | 4–7 |
