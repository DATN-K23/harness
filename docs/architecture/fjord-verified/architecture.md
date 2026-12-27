# Kiến trúc hệ thống

Tổng hợp từ 57 card. Các số trong bảng dẫn tới danh mục nguồn bên dưới.

## EXTRACTED · Dữ liệu từ card Slither

Số card có dữ kiện trực tiếp là 56, số card được model dẫn là 45. Hợp hai lớp có 57 card.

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

Tong quan cac hop dong thong minh, vai tro va quan he cau truc giua chung

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIERC20["IERC20"]
  nIFjordPoints["IFjordPoints"]
  nISablierV2Lockup["ISablierV2Lockup"]
  nISablierV2LockupRecipient["ISablierV2LockupRecipient"]
  nAuctionFactory -->|"truyền địa chỉ FjordPoints và thông số đấu giá"| nFjordAuction
  nAuctionFactory -->|"tạo hợp đồng đấu giá bằng new có salt"| nFjordAuction
  nAuctionFactory -->|"transferFrom token đấu giá sang hợp đồng mới"| nIERC20
  nFjordAuction -->|"nhận FjordPoints khi đặt giá, đốt khi kết thúc"| nFjordPoints
  nFjordAuction -->|"transfer token đấu giá khi kết thúc và claim"| nIERC20
  nFjordPoints -->|"onlyStaking cho phép địa chỉ staking gọi"| nFjordStaking
  nFjordPoints -->|"triển khai giao diện IFjordPoints"| nIFjordPoints
  nFjordStaking -->|"nhận địa chỉ token FJO làm tài sản stake"| nFjordToken
  nFjordStaking -->|"gọi onStaked khi stake và onUnstaked khi rút"| nIFjordPoints
  nFjordStaking -->|"gọi isStream, getAsset và transferFrom stream"| nISablierV2Lockup
  nFjordStaking -->|"triển khai hook onStreamCanceled"| nISablierV2LockupRecipient
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Tạo hợp đồng đấu giá mới, chỉ chủ sở hữu được gọi | 9, 11 |
| FjordAuction | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | 1, 3, 5, 6 |
| FjordPoints | Token điểm thưởng, phân phối theo epoch cho người stake | 12, 16, 23, 24 |
| FjordStaking | Quản lý stake FJO, phần thưởng và stream Sablier | 40, 41, 46, 54 |
| FjordToken | Token FJO, mint 100 triệu khi triển khai | 56 |
| IERC20 | Giao diện token ERC20 được gọi để chuyển token đấu giá | 5, 6, 11 |
| IFjordPoints | Giao diện cập nhật điểm khi stake và unstake | 57 |
| ISablierV2Lockup | Giao diện Sablier mà FjordStaking gọi để kiểm tra và chuyển stream | 41, 44 |
| ISablierV2LockupRecipient | Giao diện hook Sablier mà FjordStaking triển khai | 25, 54 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | truyền địa chỉ FjordPoints và thông số đấu giá | 2, 11 |
| AuctionFactory → FjordAuction | tạo hợp đồng đấu giá bằng new có salt | 11 |
| AuctionFactory → IERC20 | transferFrom token đấu giá sang hợp đồng mới | 11 |
| FjordAuction → FjordPoints | nhận FjordPoints khi đặt giá, đốt khi kết thúc | 3, 5 |
| FjordAuction → IERC20 | transfer token đấu giá khi kết thúc và claim | 5, 6 |
| FjordPoints → FjordStaking | onlyStaking cho phép địa chỉ staking gọi | 15, 19, 21, 22 |
| FjordPoints → IFjordPoints | triển khai giao diện IFjordPoints | 12, 57 |
| FjordStaking → FjordToken | nhận địa chỉ token FJO làm tài sản stake | 26, 40 |
| FjordStaking → IFjordPoints | gọi onStaked khi stake và onUnstaked khi rút | 40, 42 |
| FjordStaking → ISablierV2Lockup | gọi isStream, getAsset và transferFrom stream | 41, 44 |
| FjordStaking → ISablierV2LockupRecipient | triển khai hook onStreamCanceled | 25, 54 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## AuctionSubsystem

Thanh phan dau gia va nha may tao dau gia, quyen so huu va luong goi token

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIERC20["IERC20"]
  nIFjordPoints["IFjordPoints"]
  nISablierV2Lockup["ISablierV2Lockup"]
  nAuctionFactory -->|"tạo hợp đồng đấu giá mới với tham số"| nFjordAuction
  nAuctionFactory -->|"truyền địa chỉ FjordPoints khi khởi tạo"| nFjordPoints
  nAuctionFactory -->|"AuctionFactory gọi transferFrom để chuyển token đấu giá từ người gọi sang hợp đồng đấu giá mới"| nIERC20
  nFjordAuction -->|"burn số dư FjordPoints khi kết thúc đấu giá"| nFjordPoints
  nFjordAuction -->|"nhận FjordPoints từ người bid qua transferFrom"| nFjordPoints
  nFjordAuction -->|"trả FjordPoints cho người bid khi unbid"| nFjordPoints
  nFjordAuction -->|"chuyển token cho owner khi không có bid"| nIERC20
  nFjordAuction -->|"chuyển token theo claimable cho bidder"| nIERC20
  nFjordPoints -->|"onlyStaking giới hạn onStaked và onUnstaked"| nFjordStaking
  nFjordStaking -->|"gọi onStaked và onUnstaked khi stake và unstake"| nFjordPoints
  nFjordStaking -->|"chuyển FJO trả về khi unstake và claim"| nFjordToken
  nFjordStaking -->|"nhận FJO qua safeTransferFrom khi stake"| nFjordToken
  nFjordStaking -->|"nhận FJO thưởng qua addReward"| nFjordToken
  nFjordStaking -->|"khai báo points theo giao diện IFjordPoints"| nIFjordPoints
  nFjordStaking -->|"đọc trạng thái stream và chuyển NFT vesting"| nISablierV2Lockup
  nIFjordPoints -->|"FjordPoints kế thừa giao diện IFjordPoints"| nFjordPoints
  nISablierV2Lockup -->|"Hook onStreamCanceled của FjordStaking giới hạn gọi bởi onlySablier, chỉ cho phép msg.sender là địa chỉ sablier"| nFjordStaking
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Factory tạo hợp đồng đấu giá mới, giới hạn bởi onlyOwner | 9, 11 |
| FjordAuction | Hợp đồng đấu giá nhận bid, kết thúc và phân phối token | 1, 3, 5, 6 |
| FjordPoints | Token FjordPoints được đấu giá nhận qua transferFrom và burn | 3, 5, 12 |
| FjordStaking | Hợp đồng staking FJO, quản lý deposit, phần thưởng và stream vesting | 25, 40, 41, 50 |
| FjordToken | Token FJO ERC20 với nguồn cung ban đầu gán cho người triển khai | 55, 56 |
| IERC20 | Token đấu giá được factory và hợp đồng đấu giá gọi chuyển | 5, 6, 11 |
| IFjordPoints | Giao diện callback onStaked và onUnstaked cho điểm thưởng | 57 |
| ISablierV2Lockup | Giao diện ISablierV2Lockup được FjordStaking dùng để đọc trạng thái stream và chuyển NFT vesting | 41, 44 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | tạo hợp đồng đấu giá mới với tham số | 11 |
| AuctionFactory → FjordPoints | truyền địa chỉ FjordPoints khi khởi tạo | 8, 11 |
| AuctionFactory → IERC20 | AuctionFactory gọi transferFrom để chuyển token đấu giá từ người gọi sang hợp đồng đấu giá mới | 11 |
| FjordAuction → FjordPoints | burn số dư FjordPoints khi kết thúc đấu giá | 5 |
| FjordAuction → FjordPoints | nhận FjordPoints từ người bid qua transferFrom | 3 |
| FjordAuction → FjordPoints | trả FjordPoints cho người bid khi unbid | 4 |
| FjordAuction → IERC20 | chuyển token cho owner khi không có bid | 5 |
| FjordAuction → IERC20 | chuyển token theo claimable cho bidder | 6 |
| FjordPoints → FjordStaking | onlyStaking giới hạn onStaked và onUnstaked | 15, 21, 22 |
| FjordStaking → FjordPoints | gọi onStaked và onUnstaked khi stake và unstake | 40, 42 |
| FjordStaking → FjordToken | chuyển FJO trả về khi unstake và claim | 42, 46, 47 |
| FjordStaking → FjordToken | nhận FJO qua safeTransferFrom khi stake | 40 |
| FjordStaking → FjordToken | nhận FJO thưởng qua addReward | 50 |
| FjordStaking → IFjordPoints | khai báo points theo giao diện IFjordPoints | 25, 26, 57 |
| FjordStaking → ISablierV2Lockup | đọc trạng thái stream và chuyển NFT vesting | 41, 44 |
| IFjordPoints → FjordPoints | FjordPoints kế thừa giao diện IFjordPoints | 12, 57 |
| ISablierV2Lockup → FjordStaking | Hook onStreamCanceled của FjordStaking giới hạn gọi bởi onlySablier, chỉ cho phép msg.sender là địa chỉ sablier | 31, 54 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## StakingSubsystem

Thanh phan staking, phan thuong, giao dien Sablier va cac tuong tac ben ngoai

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIFjordPoints["IFjordPoints"]
  nISablierRecipient["ISablierRecipient"]
  nOwnerAccount["OwnerAccount"]
  nRewardAdmin["RewardAdmin"]
  nSablierLockup["SablierLockup"]
  nUser["User"]
  nAuctionFactory -->|"tạo mới bằng lệnh new với salt"| nFjordAuction
  nAuctionFactory -->|"truyền địa chỉ FjordPoints khi tạo đấu giá"| nFjordPoints
  nFjordAuction -->|"nhận và đốt FjordPoints khi đặt giá và kết thúc"| nFjordPoints
  nFjordPoints -->|"chỉ địa chỉ staking được gọi onStaked"| nFjordStaking
  nFjordPoints -->|"hiện thực giao diện IFjordPoints"| nIFjordPoints
  nFjordStaking -->|"dùng địa chỉ token FJO được truyền vào"| nFjordToken
  nFjordStaking -->|"FjordStaking gọi onStaked khi stake và onUnstaked khi unstake, unstakeVested, unstakeAll"| nIFjordPoints
  nFjordStaking -->|"hiện thực hook ISablierV2LockupRecipient"| nISablierRecipient
  nFjordStaking -->|"gọi isStream, getAsset và transferFrom"| nSablierLockup
  nOwnerAccount -->|"đổi owner và gọi createAuction"| nAuctionFactory
  nOwnerAccount -->|"đặt staking và setPointsPerEpoch"| nFjordPoints
  nOwnerAccount -->|"đặt rewardAdmin và thêm hoặc xóa người gửi Sablier được ủy quyền"| nFjordStaking
  nRewardAdmin -->|"gọi addReward với quyền rewardAdmin"| nFjordStaking
  nRewardAdmin -->|"chuyển FJO qua transferFrom khi nạp thưởng"| nFjordToken
  nSablierLockup -->|"gọi hook onStreamCanceled của FjordStaking"| nFjordStaking
  nSablierLockup -->|"gọi các hook onStream của FjordStaking"| nISablierRecipient
  nUser -->|"gọi bid và unbid trên đấu giá"| nFjordAuction
  nUser -->|"gọi claimPoints để nhận điểm"| nFjordPoints
  nUser -->|"gọi stake, unstake và claimReward"| nFjordStaking
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Hợp đồng tạo đấu giá mới, chỉ chủ sở hữu được gọi | 7, 8, 9, 11 |
| FjordAuction | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | 2, 3, 6 |
| FjordPoints | Token điểm thưởng, cộng dồn điểm theo tuần cho người stake | 12, 16, 21, 23 |
| FjordStaking | Hợp đồng stake FJO, phân thưởng và nhận stream Sablier | 25, 40, 41, 48 |
| FjordToken | Token FJO, mint 100000000 token cho người triển khai trong constructor | 55, 56 |
| IFjordPoints | Giao diện cập nhật stake và unstake cho FjordPoints | 57 |
| ISablierRecipient | Giao diện ISablierV2LockupRecipient mà FjordStaking hiện thực | 25, 52, 54 |
| OwnerAccount | Owner của FjordPoints và FjordStaking, gọi các hàm cấu hình | 18, 19, 36, 37 |
| RewardAdmin | Địa chỉ quản trị phần thưởng, được phép gọi addReward | 28, 50 |
| SablierLockup | Dịch vụ Sablier mà FjordStaking dùng để đọc và chuyển stream | 41, 44 |
| User | Người dùng stake, unstake, nhận thưởng và đặt giá | 3, 40, 42, 46 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | tạo mới bằng lệnh new với salt | 11 |
| AuctionFactory → FjordPoints | truyền địa chỉ FjordPoints khi tạo đấu giá | 8, 11 |
| FjordAuction → FjordPoints | nhận và đốt FjordPoints khi đặt giá và kết thúc | 3, 5 |
| FjordPoints → FjordStaking | chỉ địa chỉ staking được gọi onStaked | 15, 19, 21 |
| FjordPoints → IFjordPoints | hiện thực giao diện IFjordPoints | 12, 57 |
| FjordStaking → FjordToken | dùng địa chỉ token FJO được truyền vào | 26, 40 |
| FjordStaking → IFjordPoints | FjordStaking gọi onStaked khi stake và onUnstaked khi unstake, unstakeVested, unstakeAll | 40, 42, 44, 45 |
| FjordStaking → ISablierRecipient | hiện thực hook ISablierV2LockupRecipient | 25 |
| FjordStaking → SablierLockup | gọi isStream, getAsset và transferFrom | 41, 44 |
| OwnerAccount → AuctionFactory | đổi owner và gọi createAuction | 10, 11 |
| OwnerAccount → FjordPoints | đặt staking và setPointsPerEpoch | 19, 20 |
| OwnerAccount → FjordStaking | đặt rewardAdmin và thêm hoặc xóa người gửi Sablier được ủy quyền | 27, 37, 38, 39 |
| RewardAdmin → FjordStaking | gọi addReward với quyền rewardAdmin | 28, 50 |
| RewardAdmin → FjordToken | chuyển FJO qua transferFrom khi nạp thưởng | 50 |
| SablierLockup → FjordStaking | gọi hook onStreamCanceled của FjordStaking | 31, 54 |
| SablierLockup → ISablierRecipient | gọi các hook onStream của FjordStaking | 31, 52, 53, 54 |
| User → FjordAuction | gọi bid và unbid trên đấu giá | 3, 4 |
| User → FjordPoints | gọi claimPoints để nhận điểm | 24 |
| User → FjordStaking | gọi stake, unstake và claimReward | 40, 42, 46 |

Số thành phần chưa có liên kết trong sơ đồ này là 0.

## PointsSubsystem

Thanh phan diem thuong, cap nhat theo ky va lien ket voi staking qua giao dien

```mermaid
flowchart TD
  nAuctionFactory["AuctionFactory"]
  nFjordAuction["FjordAuction"]
  nFjordPoints["FjordPoints"]
  nFjordStaking["FjordStaking"]
  nFjordToken["FjordToken"]
  nIFjordPoints["IFjordPoints"]
  nISablierV2Lockup["ISablierV2Lockup"]
  nISablierV2LockupRecipient["ISablierV2LockupRecipient"]
  nAuctionFactory -->|"tạo hợp đồng đấu giá mới bằng new với salt"| nFjordAuction
  nAuctionFactory -->|"truyền địa chỉ FjordPoints khi tạo đấu giá"| nFjordPoints
  nFjordAuction -->|"dot diem con lai khi ket thuc dau gia"| nFjordPoints
  nFjordAuction -->|"nhan diem dat gia qua transferFrom"| nFjordPoints
  nFjordAuction -->|"tra lai diem khi unbid"| nFjordPoints
  nFjordPoints -->|"chi cho phep staking goi qua onlyStaking"| nFjordStaking
  nFjordStaking -->|"luu tham chieu diem qua constructor"| nFjordPoints
  nFjordStaking -->|"chuyển FJO khi stake, unstake và nhận thưởng qua claim"| nFjordToken
  nFjordStaking -->|"goi onStaked va onUnstaked"| nIFjordPoints
  nFjordStaking -->|"kiểm tra stream lấy tài sản và chuyển NFT"| nISablierV2Lockup
  nFjordStaking -->|"triển khai hook onStreamCanceled và onStreamWithdrawn"| nISablierV2LockupRecipient
  nIFjordPoints -->|"FjordPoints ke thua giao dien"| nFjordPoints
  nISablierV2Lockup -->|"hook của FjordStaking chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier qua onlySablier"| nISablierV2LockupRecipient
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Factory chỉ owner gọi để tạo hợp đồng đấu giá mới và chuyển token đấu giá | 8, 9, 11 |
| FjordAuction | Dau gia dung diem thuong de dat gia va dot diem khi ket thuc | 2, 3, 5 |
| FjordPoints | Token diem thuong cap nhat theo ky va nhan goi tu staking | 12, 15, 21, 23 |
| FjordStaking | Hop dong staking goi diem thuong khi stake va unstake | 25, 40, 42 |
| FjordToken | Token FJO được mint 100 triệu cho người triển khai khi khởi tạo | 56 |
| IFjordPoints | Giao dien cho staking cap nhat diem cua nguoi dung | 57 |
| ISablierV2Lockup | Hợp đồng Sablier được FjordStaking gọi để đọc stream và chuyển NFT | 41, 44 |
| ISablierV2LockupRecipient | Giao diện hook nhận thông báo stream từ Sablier | 25, 52, 54 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | tạo hợp đồng đấu giá mới bằng new với salt | 11 |
| AuctionFactory → FjordPoints | truyền địa chỉ FjordPoints khi tạo đấu giá | 8, 11 |
| FjordAuction → FjordPoints | dot diem con lai khi ket thuc dau gia | 5 |
| FjordAuction → FjordPoints | nhan diem dat gia qua transferFrom | 1, 3 |
| FjordAuction → FjordPoints | tra lai diem khi unbid | 4 |
| FjordPoints → FjordStaking | chi cho phep staking goi qua onlyStaking | 15, 19, 21, 22 |
| FjordStaking → FjordPoints | luu tham chieu diem qua constructor | 25, 26 |
| FjordStaking → FjordToken | chuyển FJO khi stake, unstake và nhận thưởng qua claim | 40, 42, 46, 47 |
| FjordStaking → IFjordPoints | goi onStaked va onUnstaked | 40, 42, 57 |
| FjordStaking → ISablierV2Lockup | kiểm tra stream lấy tài sản và chuyển NFT | 41, 44 |
| FjordStaking → ISablierV2LockupRecipient | triển khai hook onStreamCanceled và onStreamWithdrawn | 25, 52, 54 |
| IFjordPoints → FjordPoints | FjordPoints ke thua giao dien | 12, 57 |
| ISablierV2Lockup → ISablierV2LockupRecipient | hook của FjordStaking chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier qua onlySablier | 31, 52, 54 |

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
