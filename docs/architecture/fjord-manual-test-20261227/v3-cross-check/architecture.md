# Kiến trúc hệ thống

Tổng hợp từ 57 card. Các số trong bảng dẫn tới danh mục nguồn bên dưới.

## EXTRACTED · Dữ liệu từ card Slither

Số card có dữ kiện trực tiếp là 56, số card được model dẫn là 34. Hợp hai lớp có 57 card.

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
| AuctionFactory | Hop dong nha may khoi tao va cap von cho FjordAuction | 7, 9, 11 |
| FjordAuction | Hop dong dau gia phan phoi token bang diem FjordPoints | 1, 2, 3, 5, 6 |
| FjordPoints | Token diem thuong tich luy tu staking va ho tro dot | 12, 16, 21, 22, 23, 24 |
| FjordStaking | Quan ly dat cuoc token FJO nhan thuong va tich luy diem | 25, 26, 40, 42, 46, 47, 49 |
| FjordToken | Token FJO tieu chuan ERC20 cua he sinh thai | 55, 56 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | Tao moi hop dong dau gia va chuyen token | 2, 11 |
| FjordAuction → FjordPoints | Nhan hoac hoan tra diem va thuc hien dot | 1, 3, 4, 5 |
| FjordStaking → FjordPoints | Goi onUnstaked khi rut tat ca tien cuoc | 12, 22, 25, 45, 57 |
| FjordStaking → FjordPoints | Thong bao su kien dat cuoc va rut cuoc | 21, 22, 25, 26, 40, 41, 42, 44, 45, 57 |
| FjordStaking → FjordToken | Chuyen token FJO khi rut toan bo cuoc | 25, 26, 45, 56 |
| FjordStaking → FjordToken | Nhan token dat cuoc va tra thuong hoac von | 25, 26, 40, 42, 45, 46, 47, 50 |
| FjordStaking → FjordToken | Nhan token phan thuong tu quan tri vien | 25, 26, 28, 50 |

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
| AuctionFactory | Nha may tao va khoi tao hop dong FjordAuction | 7, 8, 11 |
| FjordAuction | Quan ly dau gia va phan phoi token bang FjordPoints | 1, 2, 3, 4, 5, 6 |
| FjordPoints | Quan ly diem thuong BjordBoint va phan phoi theo epoch | 12, 13, 20, 23, 24 |
| FjordStaking | Quan ly staking token FJO va luong Sablier phan phoi phan thuong | 25, 26, 40, 41, 46, 47, 48, 50 |
| FjordToken | Token ERC20 Fjord Foundry dung trong staking va tra thuong | 25, 26, 40, 42, 45, 46, 47, 50, 55, 56 |
| IFjordPoints | Giao dien thong bao thay doi stake cho he thong tinh diem | 57 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | khoi tao hop dong dau gia moi | 11 |
| FjordAuction → FjordPoints | chuyen va dot FjordPoints khi dau gia | 1, 3, 4, 5 |
| FjordPoints → IFjordPoints | trien khai giao dien | 12, 21, 22, 57 |
| FjordStaking → FjordToken | chuyen FJO khi stake va unstake | 25, 26, 40, 42, 45 |
| FjordStaking → FjordToken | chuyen phan thuong FJO cho nguoi dung | 25, 26, 46, 47 |
| FjordStaking → IFjordPoints | goi cap nhat stake qua onStaked | 25, 26, 40, 41, 57 |
| FjordStaking → IFjordPoints | goi cap nhat unstake qua onUnstaked | 25, 26, 42, 44, 45, 57 |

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
  nFjordAuction -->|"Goi burn toan bo diem cua hop dong khi ket thuc neu totalBids khac 0"| nFjordPoints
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
| FjordAuction | Quan ly dat cuoc, rut diem va phan phoi token dau gia | 1, 3, 4, 5, 6 |
| FjordPoints | Token ERC20 tich luy diem va dot khi ket thuc dau gia | 5, 12, 13, 21, 22, 23, 24 |
| FjordStaking | Quan ly staking token FJO va luong Sablier de phan phoi phan thuong | 25, 40, 41, 46, 47, 48, 49 |
| FjordToken | Token ERC20 Fjord Foundry dung trong staking va phan thuong | 25, 26, 40, 41, 42, 45, 46, 47, 50, 55, 56 |
| IERC20AuctionToken | Token duoc ban va phan phoi qua phien dau gia | 1, 2, 5, 6, 11 |
| ISablierV2Lockup | Giao dien hop dong khoa stream vesting Sablier V2 | 25, 26 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | Tao instance FjordAuction moi voi salt | 11 |
| AuctionFactory → IERC20AuctionToken | Chuyen auctionToken vao hop dong dau gia | 11 |
| FjordAuction → FjordPoints | Goi burn toan bo diem cua hop dong khi ket thuc neu totalBids khac 0 | 5 |
| FjordAuction → FjordPoints | Hoan tra diem cuoc khi unbid | 1, 4 |
| FjordAuction → FjordPoints | Nhan diem cuoc tu nguoi dung | 1, 3 |
| FjordAuction → IERC20AuctionToken | Chuyen token dau gia cho nguoi claim | 1, 6 |
| FjordAuction → IERC20AuctionToken | Chuyen token tra lai chu neu khong co bid | 1, 5 |
| FjordStaking → FjordPoints | Thong bao stake de tinh diem tich luy | 21, 25, 40, 41, 57 |
| FjordStaking → FjordPoints | Thong bao unstake de giam diem tich luy | 22, 25, 42, 44, 45, 57 |
| FjordStaking → FjordToken | Chuyen tra token FJO khi unstake va claim | 25, 26, 42, 45, 46, 47, 55 |
| FjordStaking → FjordToken | Nhan token FJO khi stake hoac them reward | 25, 26, 40, 50, 55 |
| FjordStaking → ISablierV2Lockup | Hoan tra NFT stream khi hoan tat unstake | 25, 26, 44 |
| FjordStaking → ISablierV2Lockup | Khoa va nhan NFT stream khi stakeVested | 25, 26, 41 |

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

# Verification V3 · Tài liệu kiến trúc

Số nguồn là thứ tự card. Cột dòng ghi số card và dòng mã gốc. Cột khai báo bổ sung tra theo tên biến trên các dòng này trong cùng hợp đồng, modifier và tên duy nhất được nêu trong câu. Mục pending giữ câu gốc để đối chiếu, chưa được duyệt.

| Mã | Chủ thể | Mô tả | Quyết định | Nguồn | Dòng đối chiếu | Khai báo bổ sung | Đánh giá câu gốc |
|---|---|---|---|---|---|---|---|
| 1N1 | AuctionFactory | Hop dong nha may khoi tao va cap von cho FjordAuction | original | 7, 9, 11 | 7@11, 11@52, 11@57, 11@58, 11@59, 11@63, 7@13, 9@34, 9@35, 9@36, 9@38, 11@53, 11@54, 11@55, 11@56, 11@65 |  | none |
| 1N2 | FjordAuction | Hop dong dau gia phan phoi token bang diem FjordPoints | original | 1, 2, 3, 5, 6 | 1@13, 1@57, 1@60, 3@143, 3@151, 6@207, 6@217, 6@220, 2@120, 2@121, 2@122, 2@123, 2@124, 5@181, 5@197, 5@200, 5@201, 2@132, 2@133 |  | none |
| 1N3 | FjordPoints | Token diem thuong tich luy tu staking va ho tro dot | original | 12, 16, 21, 22, 23, 24 | 12@14, 12@51, 21@197, 21@204, 22@214, 22@224, 23@232, 24@253, 24@258, 23@242, 12@72, 12@82, 16@146, 16@147, 16@148, 16@149, 16@150, 16@151, 21@201, 22@218 | 15, 17 | none |
| 1N4 | FjordStaking | Quan ly dat cuoc token FJO nhan thuong va tich luy diem | original | 25, 26, 40, 42, 46, 47, 49 | 25@35, 25@197, 25@262, 40@368, 40@387, 40@388, 46@616, 46@654, 47@662, 47@684, 26@295, 42@449, 42@490, 42@491, 49@734, 49@743, 26@299 | 29, 30, 56 | none |
| 1N5 | FjordToken | Token FJO tieu chuan ERC20 cua he sinh thai | original | 55, 56 | 55@6, 56@7, 56@8 |  | none |
| 1E1 | AuctionFactory → FjordAuction | Tao moi hop dong dau gia va chuyen token | original | 2, 11 | 11@52, 11@57, 11@58, 11@59, 11@63, 2@120, 2@121, 2@122, 2@123, 2@124 | 7, 9 | none |
| 1E2 | FjordAuction → FjordPoints | Nhan hoac hoan tra diem va thuc hien dot | original | 1, 3, 4, 5 | 1@57, 3@143, 3@151, 4@159, 4@174, 5@181, 5@200, 5@201 |  | none |
| 1E3 | FjordStaking → FjordPoints | Goi onUnstaked khi rut tat ca tien cuoc | original | 12, 22, 25, 45, 57 | 25@197, 45@570, 45@601, 57@4, 57@6, 12@14, 22@214 | 15, 16, 17, 29, 30 | none |
| 1E4 | FjordStaking → FjordPoints | Thong bao su kien dat cuoc va rut cuoc | original | 21, 22, 25, 26, 40, 41, 42, 44, 45, 57 | 25@197, 26@299, 40@388, 41@436, 42@491, 44@561, 45@601, 57@5, 57@6, 57@4, 21@197, 21@206, 22@214, 22@226 | 15, 16, 17, 29, 30 | none |
| 1E5 | FjordStaking → FjordToken | Chuyen token FJO khi rut toan bo cuoc | original | 25, 26, 45, 56 | 25@262, 26@295, 45@600, 45@574, 45@570, 56@7 | 29, 30 | none |
| 1E6 | FjordStaking → FjordToken | Nhan token dat cuoc va tra thuong hoac von | original | 25, 26, 40, 42, 45, 46, 47, 50 | 25@262, 26@295, 40@387, 42@490, 45@600, 46@654, 47@684, 40@368, 42@453, 46@616, 50@755, 50@763, 25@41, 42@449 | 28, 29, 30 | none |
| 1E7 | FjordStaking → FjordToken | Nhan token phan thuong tu quan tri vien | original | 25, 26, 28, 50 | 25@262, 26@295, 28@310, 28@311, 50@755, 50@763, 26@297, 25@41 |  | none |
| 2N1 | AuctionFactory | Nha may tao va khoi tao hop dong FjordAuction | original | 7, 8, 11 | 7@11, 11@58, 11@59, 7@12, 7@13, 8@24, 8@25, 8@27, 8@28, 11@52, 11@57, 11@63, 11@65 | 9 | none |
| 2N2 | FjordAuction | Quan ly dau gia va phan phoi token bang FjordPoints | original | 1, 2, 3, 4, 5, 6 | 1@13, 1@57, 1@60, 3@143, 4@159, 5@181, 6@207, 2@120, 2@121, 2@122, 2@123, 2@124, 2@132, 2@133, 2@135, 2@136, 3@151, 5@197, 5@201, 6@220, 4@174 |  | none |
| 2N3 | FjordPoints | Quan ly diem thuong BjordBoint va phan phoi theo epoch | original | 12, 13, 20, 23, 24 | 12@14, 12@54, 13@118, 23@232, 24@253, 12@69, 13@120, 13@121, 23@241, 23@242, 23@243, 23@244, 23@245, 20@184, 24@258 | 14, 16, 17 | none |
| 2N4 | FjordStaking | Quan ly staking token FJO va luong Sablier phan phoi phan thuong | original | 25, 26, 40, 41, 46, 47, 48, 50 | 25@35, 25@194, 25@262, 40@368, 41@397, 46@616, 47@662, 48@691, 50@755, 26@281, 26@282, 26@283, 26@284, 26@285, 26@286, 26@295, 26@298, 48@704, 48@707, 40@387, 41@435, 46@654, 47@684, 50@763 | 28, 29, 30, 56 | none |
| 2N5 | FjordToken | Token ERC20 Fjord Foundry dung trong staking va tra thuong | original | 25, 26, 40, 42, 45, 46, 47, 50, 55, 56 | 55@6, 56@7, 56@8, 25@262, 26@295, 40@387, 42@490, 45@600, 46@654, 47@684, 50@763 | 28, 29, 30 | none |
| 2N6 | IFjordPoints | Giao dien thong bao thay doi stake cho he thong tinh diem | original | 57 | 57@4, 57@5, 57@6 |  | none |
| 2E1 | AuctionFactory → FjordAuction | khoi tao hop dong dau gia moi | original | 11 | 11@58, 11@59, 11@52, 11@57 | 7, 9 | none |
| 2E2 | FjordAuction → FjordPoints | chuyen va dot FjordPoints khi dau gia | original | 1, 3, 4, 5 | 3@151, 4@174, 5@200, 5@201, 1@57, 3@143, 4@159, 5@181 |  | none |
| 2E3 | FjordPoints → IFjordPoints | trien khai giao dien | original | 12, 21, 22, 57 | 12@14, 21@197, 21@206, 22@214, 22@226, 57@4, 57@5, 57@6 | 15, 16, 17 | none |
| 2E4 | FjordStaking → FjordToken | chuyen FJO khi stake va unstake | original | 25, 26, 40, 42, 45 | 40@387, 42@490, 45@600, 25@262, 26@295, 40@368, 42@449, 45@570, 26@282 | 29, 30, 56 | none |
| 2E5 | FjordStaking → FjordToken | chuyen phan thuong FJO cho nguoi dung | original | 25, 26, 46, 47 | 46@654, 47@684, 25@262, 26@295, 46@616, 47@662, 26@282 | 29, 30, 56 | none |
| 2E6 | FjordStaking → IFjordPoints | goi cap nhat stake qua onStaked | original | 25, 26, 40, 41, 57 | 25@197, 26@299, 40@388, 41@436, 57@4, 57@5, 40@368, 41@397, 26@286 | 29, 30, 21 | none |
| 2E7 | FjordStaking → IFjordPoints | goi cap nhat unstake qua onUnstaked | original | 25, 26, 42, 44, 45, 57 | 25@197, 42@491, 44@561, 45@601, 57@6, 26@299 | 29, 30, 22 | none |
| 3N1 | AuctionFactory | Khoi tao hop dong dau gia va chuyen token phan phoi | original | 7, 11 | 7@11, 11@58, 11@59, 11@63, 11@57, 11@52, 11@53, 11@54, 11@55, 11@56, 11@65 | 9 | none |
| 3N2 | FjordAuction | Quan ly dat cuoc, rut diem va phan phoi token dau gia | original | 1, 3, 4, 5, 6 | 1@13, 3@143, 3@151, 4@159, 4@174, 6@207, 6@220, 5@181, 5@193 |  | none |
| 3N3 | FjordPoints | Token ERC20 tich luy diem va dot khi ket thuc dau gia | original | 5, 12, 13, 21, 22, 23, 24 | 12@14, 13@118, 23@232, 24@253, 24@258, 5@201, 12@63, 12@66, 12@69, 21@197, 22@214 | 1, 15, 16, 17 | none |
| 3N4 | FjordStaking | Quan ly staking token FJO va luong Sablier de phan phoi phan thuong | original | 25, 40, 41, 46, 47, 48, 49 | 25@35, 40@368, 41@397, 46@616, 47@662, 25@194, 25@262, 48@691, 49@729, 40@387, 41@435 | 29, 30, 56 | none |
| 3N5 | FjordToken | Token ERC20 Fjord Foundry dung trong staking va phan thuong | original | 25, 26, 40, 41, 42, 45, 46, 47, 50, 55, 56 | 55@6, 56@7, 56@8, 25@262, 26@295, 40@387, 41@406, 42@490, 45@600, 46@654, 47@684, 50@763 | 28, 29, 30 | none |
| 3N6 | IERC20AuctionToken | Token duoc ban va phan phoi qua phien dau gia | original | 1, 2, 5, 6, 11 | 1@60, 2@122, 2@133, 11@63, 5@193, 6@220, 11@53, 11@59 | 7, 9 | none |
| 3N7 | ISablierV2Lockup | Giao dien hop dong khoa stream vesting Sablier V2 | original | 25, 26 | 25@194, 25@35, 26@284, 26@298 |  | none |
| 3E1 | AuctionFactory → FjordAuction | Tao instance FjordAuction moi voi salt | original | 11 | 11@58, 11@59, 11@57 | 7, 9 | none |
| 3E2 | AuctionFactory → IERC20AuctionToken | Chuyen auctionToken vao hop dong dau gia | original | 11 | 11@63, 11@52, 11@57 | 9 | none |
| 3E3 | FjordAuction → FjordPoints | Goi burn toan bo diem cua hop dong khi ket thuc neu totalBids khac 0 | edit | 5 | 5@181, 5@192, 5@193, 5@194, 5@200, 5@201, 5@197 | 1 | condition |
| 3E4 | FjordAuction → FjordPoints | Hoan tra diem cuoc khi unbid | original | 1, 4 | 4@159, 4@174, 1@57, 4@160, 4@161, 4@164, 4@165, 4@166, 4@168, 4@169, 4@172, 4@173, 4@175 |  | none |
| 3E5 | FjordAuction → FjordPoints | Nhan diem cuoc tu nguoi dung | original | 1, 3 | 3@143, 3@151, 1@57, 3@144, 3@145, 3@148, 3@149, 3@152 |  | none |
| 3E6 | FjordAuction → IERC20AuctionToken | Chuyen token dau gia cho nguoi claim | original | 1, 6 | 6@207, 6@220, 1@60, 6@208, 6@217, 6@209, 6@212, 6@213, 6@214, 6@218, 6@221 |  | none |
| 3E7 | FjordAuction → IERC20AuctionToken | Chuyen token tra lai chu neu khong co bid | original | 1, 5 | 5@181, 5@192, 5@193, 5@194, 1@60, 1@63, 1@72, 5@185, 5@189, 5@182, 5@183, 5@186 |  | none |
| 3E8 | FjordStaking → FjordPoints | Thong bao stake de tinh diem tich luy | original | 21, 25, 40, 41, 57 | 25@197, 40@368, 40@388, 41@397, 41@436, 57@4, 57@5, 21@197, 21@198, 21@199, 21@200, 21@201, 21@203, 21@204, 21@205, 21@206 | 12, 15, 16, 17, 29, 30 | none |
| 3E9 | FjordStaking → FjordPoints | Thong bao unstake de giam diem tich luy | original | 22, 25, 42, 44, 45, 57 | 22@214, 22@215, 22@216, 22@217, 22@218, 22@220, 22@221, 22@222, 22@224, 22@225, 22@226, 25@197, 42@491, 44@561, 45@601, 57@6 | 12, 15, 16, 17, 29, 30 | none |
| 3E10 | FjordStaking → FjordToken | Chuyen tra token FJO khi unstake va claim | original | 25, 26, 42, 45, 46, 47, 55 | 25@41, 25@262, 26@295, 42@490, 45@600, 46@654, 47@684, 55@6 | 29, 30, 56 | none |
| 3E11 | FjordStaking → FjordToken | Nhan token FJO khi stake hoac them reward | original | 25, 26, 40, 50, 55 | 25@41, 25@262, 26@295, 40@387, 50@763, 55@6 | 28, 29, 30, 56 | none |
| 3E12 | FjordStaking → ISablierV2Lockup | Hoan tra NFT stream khi hoan tat unstake | original | 25, 26, 44 | 25@194, 26@298, 44@526, 44@557, 44@558 |  | none |
| 3E13 | FjordStaking → ISablierV2Lockup | Khoa va nhan NFT stream khi stakeVested | original | 25, 26, 41 | 25@194, 26@298, 41@435 | 29, 30 | none |
