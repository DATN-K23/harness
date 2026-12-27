# Kiến trúc hệ thống

Tổng hợp từ 57 card. Các số trong bảng dẫn tới danh mục nguồn bên dưới.

## EXTRACTED · Dữ liệu từ card Slither

Số card có dữ kiện trực tiếp là 56, số card được model dẫn là 30. Hợp hai lớp có 57 card.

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

Overall structure of auction, points, staking and token contracts and their external dependencies.

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nERC20Burnable["ERC20Burnable"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIERC20["IERC20"]
  nIFjordPoints["IFjordPoints"]
  nISablierV2Lockup["ISablierV2Lockup"]
  nISablierV2LockupRecipient["ISablierV2LockupRecipient"]
  nAuctionFactory -->|"tao instance moi bang deploy"| nFjordAuction
  nAuctionFactory -->|"truyen dia chi FjordPoints cho dau gia"| nFjordPoints
  nAuctionFactory -->|"goi transferFrom token dau gia"| nIERC20
  nFjordAuction -->|"goi balanceOf va burn diem dau gia"| nERC20Burnable
  nFjordAuction -->|"nhan bid va dot diem khi ket thuc"| nFjordPoints
  nFjordAuction -->|"goi transfer token dau gia cho chu so huu"| nIERC20
  nFjordPoints -->|"ke thua mo rong burnable"| nERC20Burnable
  nFjordPoints -->|"chi staking duoc goi callback diem"| nFjordStaking
  nFjordPoints -->|"trien khai giao dien"| nIFjordPoints
  nFjordStaking -->|"chuyen nhan token FJO"| nFjordToken
  nFjordStaking -->|"goi callback onStaked va onUnstaked"| nIFjordPoints
  nFjordStaking -->|"doc va chuyen NFT stream vesting"| nISablierV2Lockup
  nFjordStaking -->|"thuc thi callback nhan su kien stream"| nISablierV2LockupRecipient
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Hop dong tao va cap von cho cac hop dong dau gia, chi chu so huu | 7, 11 |
| ERC20Burnable | Mo rong ERC20 co ham burn dung cho FjordPoints va dau gia | 5, 12 |
| FjordAuction | Hop dong dau gia nhan FjordPoints va phan phoi token dau gia | 1, 3, 5 |
| FjordPoints | Token diem thuong, tich luy diem theo staking va cho phep claim | 12, 21, 24 |
| FjordStaking | Hop dong staking FJORD va stream Sablier, quan ly phan thuong theo epoch | 25, 40, 50 |
| FjordToken | Token FJO ERC20 duoc mint khi khoi tao | 56 |
| IERC20 | Giao dien ERC20 cho token dau gia va chuyen token | 5, 11 |
| IFjordPoints | Giao dien callback diem khi stake va unstake | 57 |
| ISablierV2Lockup | Giao dien hop dong vesting Sablier duoc staking su dung | 41 |
| ISablierV2LockupRecipient | Giao dien callback nhan su kien stream Sablier cho staking | 25, 52 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | tao instance moi bang deploy | 11 |
| AuctionFactory → FjordPoints | truyen dia chi FjordPoints cho dau gia | 8, 11 |
| AuctionFactory → IERC20 | goi transferFrom token dau gia | 11 |
| FjordAuction → ERC20Burnable | goi balanceOf va burn diem dau gia | 5 |
| FjordAuction → FjordPoints | nhan bid va dot diem khi ket thuc | 3, 5 |
| FjordAuction → IERC20 | goi transfer token dau gia cho chu so huu | 5, 6 |
| FjordPoints → ERC20Burnable | ke thua mo rong burnable | 12 |
| FjordPoints → FjordStaking | chi staking duoc goi callback diem | 15, 21 |
| FjordPoints → IFjordPoints | trien khai giao dien | 12, 57 |
| FjordStaking → FjordToken | chuyen nhan token FJO | 26, 40 |
| FjordStaking → IFjordPoints | goi callback onStaked va onUnstaked | 40, 42 |
| FjordStaking → ISablierV2Lockup | doc va chuyen NFT stream vesting | 41, 44 |
| FjordStaking → ISablierV2LockupRecipient | thuc thi callback nhan su kien stream | 25, 54 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## AuctionFlow

Auction creation through AuctionFactory and bidding, ending and claiming in FjordAuction.

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nAuctionToken["AuctionToken"]
  nFjordAuction["FjordAuction"]
  nFjordPointsToken["FjordPointsToken"]
  nAuctionFactory -->|"transfers auction tokens to new auction"| nAuctionToken
  nAuctionFactory -->|"deploys with salt and constructor arguments"| nFjordAuction
  nAuctionFactory -->|"stores points token address for deployment"| nFjordPointsToken
  nFjordAuction -->|"transfers claimable tokens to bidders"| nAuctionToken
  nFjordAuction -->|"transfers bids and burns contract balance"| nFjordPointsToken
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Owner-restricted factory that deploys auction contracts and funds them | 7, 11 |
| AuctionToken | External ERC20 token transferred to auctions and claimed by bidders | 6, 11 |
| FjordAuction | Bidding contract that accepts points, ends the auction and distributes tokens | 1, 2 |
| FjordPointsToken | External ERC20Burnable token used for bids, withdrawals and burning | 1, 5 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → AuctionToken | transfers auction tokens to new auction | 11 |
| AuctionFactory → FjordAuction | deploys with salt and constructor arguments | 11 |
| AuctionFactory → FjordPointsToken | stores points token address for deployment | 7, 8 |
| FjordAuction → AuctionToken | transfers claimable tokens to bidders | 5, 6 |
| FjordAuction → FjordPointsToken | transfers bids and burns contract balance | 3, 5 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## StakingPointsFlow

Staking and points interaction between FjordStaking, FjordPoints and the IFjordPoints interface.

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nIFjordPoints["IFjordPoints"]
  nAuctionFactory -->|"tao FjordAuction bang new"| nFjordAuction
  nFjordAuction -->|"chuyen, burn va kiem tra so du FjordPoints"| nFjordPoints
  nFjordPoints -->|"gioi han ham onStaked theo dia chi staking"| nFjordStaking
  nFjordStaking -->|"goi onStaked va onUnstaked"| nIFjordPoints
  nIFjordPoints -->|"duoc FjordPoints ke thua"| nFjordPoints
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Hop dong tao FjordAuction moi va chuyen token dau gia vao do | 7, 11 |
| FjordAuction | Hop dong dau gia nhan FjordPoints va phan phoi token dau gia | 1, 3 |
| FjordPoints | Token diem thuong ERC20 phan phoi diem theo ty le stake | 12, 13 |
| FjordStaking | Hop dong quan ly stake FJO, phan thuong va NFT stream vesting | 25, 26 |
| IFjordPoints | Giao dien cho FjordStaking goi cap nhat stake cua nguoi dung | 57 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | tao FjordAuction bang new | 11 |
| FjordAuction → FjordPoints | chuyen, burn va kiem tra so du FjordPoints | 3, 5 |
| FjordPoints → FjordStaking | gioi han ham onStaked theo dia chi staking | 15, 19 |
| FjordStaking → IFjordPoints | goi onStaked va onUnstaked | 40, 41, 42 |
| IFjordPoints → FjordPoints | duoc FjordPoints ke thua | 12, 57 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## TokenDependencies

FjordToken and external ERC20, SafeMath and Sablier components used across contracts.

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nERC20Lib["ERC20Lib"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIFjordPoints["IFjordPoints"]
  nRewardAdmin["RewardAdmin"]
  nSablierLockup["SablierLockup"]
  nSablierRecipientHooks["SablierRecipientHooks"]
  nSafeMathLib["SafeMathLib"]
  nAuctionFactory -->|"chuyển token đấu giá vào hợp đồng mới"| nERC20Lib
  nAuctionFactory -->|"khởi tạo hợp đồng đấu giá mới"| nFjordAuction
  nAuctionFactory -->|"truyền địa chỉ token điểm"| nFjordPoints
  nFjordAuction -->|"chuyển token đấu giá qua giao diện ERC20"| nERC20Lib
  nFjordAuction -->|"nhận và đốt FjordPoints trong đấu giá"| nFjordPoints
  nFjordAuction -->|"dùng phép tính an toàn"| nSafeMathLib
  nFjordPoints -->|"kế thừa mint và burn ERC20"| nERC20Lib
  nFjordStaking -->|"chuyển FJO khi stake và nhận thưởng"| nERC20Lib
  nFjordStaking -->|"sử dụng FJO làm tài sản stake"| nFjordToken
  nFjordStaking -->|"gọi callback khi stake và rút"| nIFjordPoints
  nFjordStaking -->|"kiểm tra và nhận stream NFT"| nSablierLockup
  nFjordStaking -->|"triển khai callback Sablier"| nSablierRecipientHooks
  nFjordToken -->|"kế thừa chuẩn ERC20"| nERC20Lib
  nIFjordPoints -->|"được hiện thực bởi"| nFjordPoints
  nRewardAdmin -->|"thêm phần thưởng vào staking"| nFjordStaking
  nSablierLockup -->|"gọi hook khi stream thay đổi"| nSablierRecipientHooks
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Tạo hợp đồng đấu giá mới và chuyển token đấu giá vào đó | 7, 11 |
| ERC20Lib | Chuẩn ERC20 và các giao diện chuyển token bên ngoài | 12, 56 |
| FjordAuction | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | 1, 3, 5 |
| FjordPoints | Token điểm thưởng, theo dõi stake và phân bổ điểm theo epoch | 12, 23 |
| FjordStaking | Quản lý stake FJO, stake NFT stream và phần thưởng | 25, 40 |
| FjordToken | Token FJO kiểu ERC20 được mint khi khởi tạo | 55, 56 |
| IFjordPoints | Giao diện callback stake cho hợp đồng FjordPoints | 57 |
| RewardAdmin | Địa chỉ quản trị được phép thêm phần thưởng vào staking | 28, 50 |
| SablierLockup | Hợp đồng Sablier lockup cung cấp stream NFT | 41 |
| SablierRecipientHooks | Nhóm hàm callback nhận sự kiện stream từ Sablier | 31, 52, 54 |
| SafeMathLib | Thư viện phép toán số học có kiểm tra tràn | 2 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → ERC20Lib | chuyển token đấu giá vào hợp đồng mới | 11 |
| AuctionFactory → FjordAuction | khởi tạo hợp đồng đấu giá mới | 11 |
| AuctionFactory → FjordPoints | truyền địa chỉ token điểm | 7, 8 |
| FjordAuction → ERC20Lib | chuyển token đấu giá qua giao diện ERC20 | 3, 5 |
| FjordAuction → FjordPoints | nhận và đốt FjordPoints trong đấu giá | 3, 5 |
| FjordAuction → SafeMathLib | dùng phép tính an toàn | 1, 2 |
| FjordPoints → ERC20Lib | kế thừa mint và burn ERC20 | 12, 24 |
| FjordStaking → ERC20Lib | chuyển FJO khi stake và nhận thưởng | 40, 46 |
| FjordStaking → FjordToken | sử dụng FJO làm tài sản stake | 26, 40 |
| FjordStaking → IFjordPoints | gọi callback khi stake và rút | 40, 42 |
| FjordStaking → SablierLockup | kiểm tra và nhận stream NFT | 41 |
| FjordStaking → SablierRecipientHooks | triển khai callback Sablier | 25, 52 |
| FjordToken → ERC20Lib | kế thừa chuẩn ERC20 | 55 |
| IFjordPoints → FjordPoints | được hiện thực bởi | 57 |
| RewardAdmin → FjordStaking | thêm phần thưởng vào staking | 28, 50 |
| SablierLockup → SablierRecipientHooks | gọi hook khi stream thay đổi | 31, 54 |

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
