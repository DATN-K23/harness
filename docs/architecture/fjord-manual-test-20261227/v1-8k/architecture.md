# Kiến trúc hệ thống

Tổng hợp từ 57 card. Các số trong bảng dẫn tới danh mục nguồn bên dưới.

## EXTRACTED · Dữ liệu từ card Slither

Số card có dữ kiện trực tiếp là 56, số card được model dẫn là 28. Hợp hai lớp có 57 card.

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

Tong quan kien truc he thong Fjord va quan he tuong tac giua cac hop dong.

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nAuctionFactory -->|"Tao moi hop dong dau gia va chuyen token"| nFjordAuction
  nFjordAuction -->|"Nhan hoac hoan tra diem va thuc hien dot"| nFjordPoints
  nFjordStaking -->|"Goi onUnstaked khi rut tat ca tien cuoc"| nFjordPoints
  nFjordStaking -->|"Thong bao su kien dat cuoc va rut cuoc"| nFjordPoints
  nFjordStaking -->|"Chuyen token FJO khi rut toan bo cuoc"| nFjordToken
  nFjordStaking -->|"Nhan token dat cuoc va tra thuong hoac von"| nFjordToken
  nFjordStaking -->|"Nhan token phan thuong tu quan tri vien"| nFjordToken
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Hop dong nha may khoi tao va cap von cho FjordAuction | 7, 11 |
| FjordAuction | Hop dong dau gia phan phoi token bang diem FjordPoints | 1, 2, 5, 6 |
| FjordPoints | Token diem thuong tich luy tu staking va ho tro dot | 12, 21, 22, 24 |
| FjordStaking | Quan ly dat cuoc token FJO nhan thuong va tich luy diem | 25, 40, 42, 46 |
| FjordToken | Token FJO tieu chuan ERC20 cua he sinh thai | 55, 56 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | Tao moi hop dong dau gia va chuyen token | 11 |
| FjordAuction → FjordPoints | Nhan hoac hoan tra diem va thuc hien dot | 3, 4, 5 |
| FjordStaking → FjordPoints | Goi onUnstaked khi rut tat ca tien cuoc | 45 |
| FjordStaking → FjordPoints | Thong bao su kien dat cuoc va rut cuoc | 40, 41, 42, 44 |
| FjordStaking → FjordToken | Chuyen token FJO khi rut toan bo cuoc | 45 |
| FjordStaking → FjordToken | Nhan token dat cuoc va tra thuong hoac von | 40, 42, 46, 50 |
| FjordStaking → FjordToken | Nhan token phan thuong tu quan tri vien | 50 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## StakingAndRewards

Co che staking phan phoi diem thuong va quan ly phan thuong theo epoch.

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIFjordPoints["IFjordPoints"]
  nAuctionFactory -->|"khoi tao hop dong dau gia moi"| nFjordAuction
  nFjordAuction -->|"chuyen va dot FjordPoints khi dau gia"| nFjordPoints
  nFjordPoints -->|"trien khai giao dien"| nIFjordPoints
  nFjordStaking -->|"chuyen FJO khi stake va unstake"| nFjordToken
  nFjordStaking -->|"chuyen phan thuong FJO cho nguoi dung"| nFjordToken
  nFjordStaking -->|"goi cap nhat stake qua onStaked"| nIFjordPoints
  nFjordStaking -->|"goi cap nhat unstake qua onUnstaked"| nIFjordPoints
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Nha may tao va khoi tao hop dong FjordAuction | 7, 8 |
| FjordAuction | Quan ly dau gia va phan phoi token bang FjordPoints | 1, 2 |
| FjordPoints | Quan ly diem thuong BjordBoint va phan phoi theo epoch | 12, 13 |
| FjordStaking | Quan ly staking token FJO va luong Sablier phan phoi phan thuong | 25, 26 |
| FjordToken | Token ERC20 Fjord Foundry dung trong staking va tra thuong | 55, 56 |
| IFjordPoints | Giao dien thong bao thay doi stake cho he thong tinh diem | 57 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | khoi tao hop dong dau gia moi | 11 |
| FjordAuction → FjordPoints | chuyen va dot FjordPoints khi dau gia | 1, 3, 4, 5 |
| FjordPoints → IFjordPoints | trien khai giao dien | 12, 57 |
| FjordStaking → FjordToken | chuyen FJO khi stake va unstake | 26, 40, 42, 45 |
| FjordStaking → FjordToken | chuyen phan thuong FJO cho nguoi dung | 26, 46, 47 |
| FjordStaking → IFjordPoints | goi cap nhat stake qua onStaked | 26, 40, 41 |
| FjordStaking → IFjordPoints | goi cap nhat unstake qua onUnstaked | 26, 42, 44, 45 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## AuctionMechanism

Quan ly phat hanh va van hanh dau gia qua factory va hop dong dau gia.

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIERC20AuctionToken["IERC20AuctionToken"]
  nISablierV2Lockup["ISablierV2Lockup"]
  nAuctionFactory -->|"Tao instance FjordAuction moi voi salt"| nFjordAuction
  nAuctionFactory -->|"Chuyen auctionToken vao hop dong dau gia"| nIERC20AuctionToken
  nFjordAuction -->|"Goi burn toan bo diem khi ket thuc"| nFjordPoints
  nFjordAuction -->|"Hoan tra diem cuoc khi unbid"| nFjordPoints
  nFjordAuction -->|"Nhan diem cuoc tu nguoi dung"| nFjordPoints
  nFjordAuction -->|"Chuyen token dau gia cho nguoi claim"| nIERC20AuctionToken
  nFjordAuction -->|"Chuyen token tra lai chu neu khong co bid"| nIERC20AuctionToken
  nFjordStaking -->|"Thong bao stake de tinh diem tich luy"| nFjordPoints
  nFjordStaking -->|"Thong bao unstake de giam diem tich luy"| nFjordPoints
  nFjordStaking -->|"Chuyen tra token FJO khi unstake va claim"| nFjordToken
  nFjordStaking -->|"Nhan token FJO khi stake hoac them reward"| nFjordToken
  nFjordStaking -->|"Hoan tra NFT stream khi hoan tat unstake"| nISablierV2Lockup
  nFjordStaking -->|"Khoa va nhan NFT stream khi stakeVested"| nISablierV2Lockup
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Khoi tao hop dong dau gia va chuyen token phan phoi | 7, 11 |
| FjordAuction | Quan ly dat cuoc, rut diem va phan phoi token dau gia | 3, 4, 5, 6 |
| FjordPoints | Token ERC20 tich luy diem va dot khi ket thuc dau gia | 5, 12 |
| FjordStaking | Quan ly staking token FJO va luong Sablier de phan phoi phan thuong | 25, 40, 41, 48 |
| FjordToken | Token ERC20 Fjord Foundry dung trong staking va phan thuong | 55, 56 |
| IERC20AuctionToken | Token duoc ban va phan phoi qua phien dau gia | 2, 11 |
| ISablierV2Lockup | Giao dien hop dong khoa stream vesting Sablier V2 | 25, 26 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | Tao instance FjordAuction moi voi salt | 11 |
| AuctionFactory → IERC20AuctionToken | Chuyen auctionToken vao hop dong dau gia | 11 |
| FjordAuction → FjordPoints | Goi burn toan bo diem khi ket thuc | 5 |
| FjordAuction → FjordPoints | Hoan tra diem cuoc khi unbid | 4 |
| FjordAuction → FjordPoints | Nhan diem cuoc tu nguoi dung | 3 |
| FjordAuction → IERC20AuctionToken | Chuyen token dau gia cho nguoi claim | 6 |
| FjordAuction → IERC20AuctionToken | Chuyen token tra lai chu neu khong co bid | 5 |
| FjordStaking → FjordPoints | Thong bao stake de tinh diem tich luy | 40, 41, 57 |
| FjordStaking → FjordPoints | Thong bao unstake de giam diem tich luy | 42, 44, 45, 57 |
| FjordStaking → FjordToken | Chuyen tra token FJO khi unstake va claim | 42, 45, 46, 47 |
| FjordStaking → FjordToken | Nhan token FJO khi stake hoac them reward | 40, 50 |
| FjordStaking → ISablierV2Lockup | Hoan tra NFT stream khi hoan tat unstake | 44 |
| FjordStaking → ISablierV2Lockup | Khoa va nhan NFT stream khi stakeVested | 41 |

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
