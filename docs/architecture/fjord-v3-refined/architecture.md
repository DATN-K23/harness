# Kiến trúc hệ thống

Tổng hợp từ 57 card. Các số trong bảng dẫn tới danh mục nguồn bên dưới.

## EXTRACTED · Dữ liệu từ card Slither

Số card có dữ kiện trực tiếp là 56, số card được model dẫn là 50. Hợp hai lớp có 57 card.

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
  nAuctionFactory -->|"AuctionFactory gọi transferFrom trên IERC20 để chuyển token đấu giá từ người gọi createAuction sang hợp đồng đấu giá mới"| nIERC20
  nFjordAuction -->|"FjordAuction nhận FjordPoints qua transferFrom khi bid trong thời gian đấu giá và đốt toàn bộ số dư FjordPoints khi auctionEnd nếu totalBids lớn hơn 0"| nFjordPoints
  nFjordAuction -->|"FjordAuction gọi transfer trên IERC20 để chuyển token đấu giá cho owner khi auctionEnd không có bid và chuyển số claimable cho người bid khi claimTokens sau khi auctionEnd đã đặt ended"| nIERC20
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
| FjordStaking | Quản lý stake FJO, phần thưởng và stream Sablier | 25, 40, 41, 44, 46, 54 |
| FjordToken | Token FJO, mint 100 triệu khi triển khai | 55, 56 |
| IERC20 | Giao diện IERC20 được FjordAuction và AuctionFactory dùng để gọi chuyển token đấu giá. | 1, 2, 5, 6, 11 |
| IFjordPoints | Giao diện IFjordPoints khai báo onStaked và onUnstaked, FjordPoints hiện thực và FjordStaking gọi để cập nhật điểm khi stake và unstake. | 1, 12, 21, 22, 40, 41, 42, 44, 45, 57 |
| ISablierV2Lockup | Giao diện Sablier mà FjordStaking gọi để kiểm tra và chuyển stream | 25, 26, 41, 44 |
| ISablierV2LockupRecipient | Giao diện hook Sablier mà FjordStaking triển khai | 25, 52, 53, 54 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | truyền địa chỉ FjordPoints và thông số đấu giá | 2, 8, 11 |
| AuctionFactory → FjordAuction | tạo hợp đồng đấu giá bằng new có salt | 11 |
| AuctionFactory → IERC20 | AuctionFactory gọi transferFrom trên IERC20 để chuyển token đấu giá từ người gọi createAuction sang hợp đồng đấu giá mới | 11 |
| FjordAuction → FjordPoints | FjordAuction nhận FjordPoints qua transferFrom khi bid trong thời gian đấu giá và đốt toàn bộ số dư FjordPoints khi auctionEnd nếu totalBids lớn hơn 0 | 3, 5 |
| FjordAuction → IERC20 | FjordAuction gọi transfer trên IERC20 để chuyển token đấu giá cho owner khi auctionEnd không có bid và chuyển số claimable cho người bid khi claimTokens sau khi auctionEnd đã đặt ended | 5, 6 |
| FjordPoints → FjordStaking | onlyStaking cho phép địa chỉ staking gọi | 15, 19, 21, 22 |
| FjordPoints → IFjordPoints | triển khai giao diện IFjordPoints | 12, 21, 22, 57 |
| FjordStaking → FjordToken | nhận địa chỉ token FJO làm tài sản stake | 25, 26, 40 |
| FjordStaking → IFjordPoints | gọi onStaked khi stake và onUnstaked khi rút | 25, 26, 40, 42, 43, 44, 45, 57 |
| FjordStaking → ISablierV2Lockup | gọi isStream, getAsset và transferFrom stream | 25, 41, 44 |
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
  nAuctionFactory -->|"AuctionFactory truyền địa chỉ FjordPoints đang lưu làm tham số cho constructor của FjordAuction khi tạo hợp đồng đấu giá, factory không gọi trực tiếp FjordPoints."| nFjordPoints
  nAuctionFactory -->|"AuctionFactory gọi transferFrom để chuyển token đấu giá từ người gọi sang hợp đồng đấu giá mới"| nIERC20
  nFjordAuction -->|"FjordAuction gọi burn để đốt toàn bộ số dư FjordPoints của chính hợp đồng khi auctionEnd kết thúc đấu giá và totalBids khác 0."| nFjordPoints
  nFjordAuction -->|"nhận FjordPoints từ người bid qua transferFrom"| nFjordPoints
  nFjordAuction -->|"trả FjordPoints cho người bid khi unbid"| nFjordPoints
  nFjordAuction -->|"chuyển token cho owner khi auctionEnd được gọi sau thời điểm kết thúc và totalBids bằng không."| nIERC20
  nFjordAuction -->|"chuyển token theo claimable cho bidder khi đấu giá đã ended và bidder có bid khác không."| nIERC20
  nFjordPoints -->|"onlyStaking giới hạn onStaked và onUnstaked"| nFjordStaking
  nFjordStaking -->|"FjordStaking gọi points.onStaked sau khi stake hợp lệ và trong stakeVested hợp lệ, đồng thời gọi points.onUnstaked trong các nhánh rút hợp lệ của unstake, unstakeVested và unstakeAll."| nFjordPoints
  nFjordStaking -->|"chuyển FJO trả về khi unstake và claim"| nFjordToken
  nFjordStaking -->|"FjordStaking nhận FJO từ người gọi qua safeTransferFrom sau khi stake hợp lệ và trước khi gọi points.onStaked."| nFjordToken
  nFjordStaking -->|"FjordStaking nhận FJO thưởng do rewardAdmin nạp qua addReward, trong đó FjordStaking gọi safeTransferFrom trên FjordToken với người gửi là msg.sender"| nFjordToken
  nFjordStaking -->|"khai báo points theo giao diện IFjordPoints"| nIFjordPoints
  nFjordStaking -->|"đọc trạng thái stream và chuyển NFT vesting"| nISablierV2Lockup
  nIFjordPoints -->|"FjordPoints hiện thực giao diện IFjordPoints qua khai báo tại L108, với onStaked tại L166 và onUnstaked tại L175"| nFjordPoints
  nISablierV2Lockup -->|"Hook onStreamCanceled của FjordStaking giới hạn gọi bởi onlySablier, chỉ cho phép msg.sender là địa chỉ sablier"| nFjordStaking
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Factory tạo hợp đồng đấu giá mới, giới hạn bởi onlyOwner | 7, 9, 11 |
| FjordAuction | Hợp đồng đấu giá nhận bid, kết thúc và phân phối token | 1, 3, 5, 6 |
| FjordPoints | Token FjordPoints được đấu giá nhận qua transferFrom và burn | 1, 3, 5, 12 |
| FjordStaking | Hợp đồng staking FJO, quản lý deposit, phần thưởng và stream vesting | 25, 40, 41, 44, 50 |
| FjordToken | Token FJO ERC20 với nguồn cung ban đầu gán cho người triển khai | 55, 56 |
| IERC20 | Token đấu giá được factory và hợp đồng đấu giá gọi chuyển | 1, 2, 5, 6, 11 |
| IFjordPoints | Giao diện IFjordPoints khai báo hàm onStaked và onUnstaked, FjordStaking gọi các hàm này để cập nhật điểm thưởng và FjordPoints hiện thực chúng. Chỉ quan sát được các khai báo và các lệnh gọi và hiện thực, không xác định được bên thứ ba nào khác gọi callback. | 12, 21, 22, 40, 42, 57 |
| ISablierV2Lockup | Giao diện ISablierV2Lockup được FjordStaking dùng để đọc trạng thái stream và chuyển NFT vesting | 25, 41, 44 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | tạo hợp đồng đấu giá mới với tham số | 11 |
| AuctionFactory → FjordPoints | AuctionFactory truyền địa chỉ FjordPoints đang lưu làm tham số cho constructor của FjordAuction khi tạo hợp đồng đấu giá, factory không gọi trực tiếp FjordPoints. | 2, 7, 8, 11 |
| AuctionFactory → IERC20 | AuctionFactory gọi transferFrom để chuyển token đấu giá từ người gọi sang hợp đồng đấu giá mới | 11 |
| FjordAuction → FjordPoints | FjordAuction gọi burn để đốt toàn bộ số dư FjordPoints của chính hợp đồng khi auctionEnd kết thúc đấu giá và totalBids khác 0. | 1, 5 |
| FjordAuction → FjordPoints | nhận FjordPoints từ người bid qua transferFrom | 3 |
| FjordAuction → FjordPoints | trả FjordPoints cho người bid khi unbid | 4 |
| FjordAuction → IERC20 | chuyển token cho owner khi auctionEnd được gọi sau thời điểm kết thúc và totalBids bằng không. | 5 |
| FjordAuction → IERC20 | chuyển token theo claimable cho bidder khi đấu giá đã ended và bidder có bid khác không. | 6 |
| FjordPoints → FjordStaking | onlyStaking giới hạn onStaked và onUnstaked | 15, 21, 22 |
| FjordStaking → FjordPoints | FjordStaking gọi points.onStaked sau khi stake hợp lệ và trong stakeVested hợp lệ, đồng thời gọi points.onUnstaked trong các nhánh rút hợp lệ của unstake, unstakeVested và unstakeAll. | 40, 41, 42, 43, 44, 45 |
| FjordStaking → FjordToken | chuyển FJO trả về khi unstake và claim | 42, 45, 46, 47 |
| FjordStaking → FjordToken | FjordStaking nhận FJO từ người gọi qua safeTransferFrom sau khi stake hợp lệ và trước khi gọi points.onStaked. | 40 |
| FjordStaking → FjordToken | FjordStaking nhận FJO thưởng do rewardAdmin nạp qua addReward, trong đó FjordStaking gọi safeTransferFrom trên FjordToken với người gửi là msg.sender | 50 |
| FjordStaking → IFjordPoints | khai báo points theo giao diện IFjordPoints | 25, 26, 57 |
| FjordStaking → ISablierV2Lockup | đọc trạng thái stream và chuyển NFT vesting | 25, 41, 44 |
| IFjordPoints → FjordPoints | FjordPoints hiện thực giao diện IFjordPoints qua khai báo tại L108, với onStaked tại L166 và onUnstaked tại L175 | 12, 21, 22, 57 |
| ISablierV2Lockup → FjordStaking | Hook onStreamCanceled của FjordStaking giới hạn gọi bởi onlySablier, chỉ cho phép msg.sender là địa chỉ sablier | 25, 31, 54 |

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
  nFjordAuction -->|"FjordAuction nhận FjordPoints khi đặt giá qua transferFrom và đốt số dư FjordPoints khi kết thúc đấu giá, chỉ khi totalBids khác 0."| nFjordPoints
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
  nRewardAdmin -->|"Khi addReward được gọi với số lượng khác 0, FjordStaking gọi safeTransferFrom trên FjordToken để chuyển FJO từ rewardAdmin sang FjordStaking."| nFjordToken
  nSablierLockup -->|"FjordStaking triển khai hook onStreamCanceled, hook này chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier theo modifier onlySablier. Mã nguồn chỉ thể hiện phía nhận, không thể hiện việc SablierLockup thực sự gọi hook."| nFjordStaking
  nSablierLockup -->|"FjordStaking triển khai các hook onStreamWithdrawn, onStreamRenounced và onStreamCanceled của ISablierV2LockupRecipient, các hook này chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier. Mã nguồn chỉ thể hiện phía nhận, không thể hiện việc SablierLockup thực sự gọi các hook."| nISablierRecipient
  nUser -->|"gọi bid và unbid trên đấu giá"| nFjordAuction
  nUser -->|"gọi claimPoints để nhận điểm"| nFjordPoints
  nUser -->|"gọi stake, unstake và claimReward"| nFjordStaking
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Hợp đồng tạo đấu giá mới, chỉ chủ sở hữu được gọi | 7, 8, 9, 11 |
| FjordAuction | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | 2, 3, 5, 6 |
| FjordPoints | Token điểm thưởng, tích lũy điểm đang chờ theo tuần cho người stake và mint điểm khi claimPoints | 12, 16, 21, 23, 24 |
| FjordStaking | Hợp đồng quản lý stake FJO, phân phối phần thưởng và stake stream Sablier bằng cách tiếp nhận NFT stream | 25, 40, 41, 48, 50 |
| FjordToken | Token FJO, mint 100000000 token cho người triển khai trong constructor | 55, 56 |
| IFjordPoints | Giao diện khai báo hàm onStaked và onUnstaked, FjordPoints hiện thực giao diện này còn FjordStaking gọi để cập nhật stake và unstake | 12, 21, 22, 40, 42, 57 |
| ISablierRecipient | Giao diện ISablierV2LockupRecipient mà FjordStaking hiện thực | 25, 52, 53, 54 |
| OwnerAccount | Owner của FjordPoints và FjordStaking, gọi các hàm cấu hình | 12, 13, 18, 19, 20, 25, 26, 36, 37, 38 |
| RewardAdmin | Địa chỉ quản trị phần thưởng, được phép gọi addReward | 25, 26, 28, 37, 50 |
| SablierLockup | Dịch vụ Sablier mà FjordStaking dùng để đọc và chuyển stream | 25, 26, 41, 44 |
| User | Người dùng stake, unstake, nhận thưởng và đặt giá | 3, 24, 40, 42, 46 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | tạo mới bằng lệnh new với salt | 11 |
| AuctionFactory → FjordPoints | truyền địa chỉ FjordPoints khi tạo đấu giá | 8, 11 |
| FjordAuction → FjordPoints | FjordAuction nhận FjordPoints khi đặt giá qua transferFrom và đốt số dư FjordPoints khi kết thúc đấu giá, chỉ khi totalBids khác 0. | 3, 5 |
| FjordPoints → FjordStaking | chỉ địa chỉ staking được gọi onStaked | 15, 19, 21 |
| FjordPoints → IFjordPoints | hiện thực giao diện IFjordPoints | 12, 21, 22, 57 |
| FjordStaking → FjordToken | dùng địa chỉ token FJO được truyền vào | 25, 26, 40 |
| FjordStaking → IFjordPoints | FjordStaking gọi onStaked khi stake và onUnstaked khi unstake, unstakeVested, unstakeAll | 40, 41, 42, 43, 44, 45 |
| FjordStaking → ISablierRecipient | hiện thực hook ISablierV2LockupRecipient | 25, 52, 53, 54 |
| FjordStaking → SablierLockup | gọi isStream, getAsset và transferFrom | 41, 44 |
| OwnerAccount → AuctionFactory | đổi owner và gọi createAuction | 10, 11 |
| OwnerAccount → FjordPoints | đặt staking và setPointsPerEpoch | 19, 20 |
| OwnerAccount → FjordStaking | đặt rewardAdmin và thêm hoặc xóa người gửi Sablier được ủy quyền | 27, 37, 38, 39 |
| RewardAdmin → FjordStaking | gọi addReward với quyền rewardAdmin | 28, 50 |
| RewardAdmin → FjordToken | Khi addReward được gọi với số lượng khác 0, FjordStaking gọi safeTransferFrom trên FjordToken để chuyển FJO từ rewardAdmin sang FjordStaking. | 2, 4, 25, 26, 27, 28, 50 |
| SablierLockup → FjordStaking | FjordStaking triển khai hook onStreamCanceled, hook này chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier theo modifier onlySablier. Mã nguồn chỉ thể hiện phía nhận, không thể hiện việc SablierLockup thực sự gọi hook. | 2, 4, 25, 26, 30, 31, 53, 54 |
| SablierLockup → ISablierRecipient | FjordStaking triển khai các hook onStreamWithdrawn, onStreamRenounced và onStreamCanceled của ISablierV2LockupRecipient, các hook này chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier. Mã nguồn chỉ thể hiện phía nhận, không thể hiện việc SablierLockup thực sự gọi các hook. | 2, 4, 25, 26, 30, 31, 52, 53, 54 |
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
  nFjordAuction -->|"Hợp đồng đấu giá đốt toàn bộ số dư FjordPoints của chính nó khi auctionEnd được gọi sau thời điểm kết thúc, lần đầu tiên và totalBids khác 0."| nFjordPoints
  nFjordAuction -->|"FjordAuction gọi FjordPoints transferFrom để chuyển điểm đặt giá từ người bid vào chính hợp đồng đấu giá."| nFjordPoints
  nFjordAuction -->|"tra lai diem khi unbid"| nFjordPoints
  nFjordPoints -->|"chi cho phep staking goi qua onlyStaking"| nFjordStaking
  nFjordStaking -->|"luu tham chieu diem qua constructor"| nFjordPoints
  nFjordStaking -->|"chuyển FJO khi stake, unstake và nhận thưởng qua claim"| nFjordToken
  nFjordStaking -->|"FjordStaking gọi onStaked khi stake và stakeVested, gọi onUnstaked khi unstake, unstakeVested và unstakeAll."| nIFjordPoints
  nFjordStaking -->|"kiểm tra stream lấy tài sản và chuyển NFT"| nISablierV2Lockup
  nFjordStaking -->|"FjordStaking triển khai các hook onStreamWithdrawn, onStreamRenounced và onStreamCanceled của ISablierV2LockupRecipient, nhưng mã chỉ cho thấy khai báo triển khai ở phía nhận và không cho thấy việc bên thứ ba thực sự gọi các hook này."| nISablierV2LockupRecipient
  nIFjordPoints -->|"FjordPoints ke thua giao dien"| nFjordPoints
  nISablierV2Lockup -->|"hook của FjordStaking chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier qua onlySablier"| nISablierV2LockupRecipient
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Factory chỉ owner gọi để tạo hợp đồng đấu giá mới và gọi transferFrom để chuyển token đấu giá từ owner sang hợp đồng đấu giá mới | 8, 9, 11 |
| FjordAuction | Dau gia dung diem thuong de dat gia va dot diem khi ket thuc | 2, 3, 5 |
| FjordPoints | Token điểm thưởng cập nhật điểm theo kỳ khi hàm distributePoints được thực thi qua modifier checkDistribution trong onStaked, onUnstaked, claimPoints và setPointsPerEpoch, không phân phối khi chưa đủ một kỳ hoặc chưa có số lượng stake, và chỉ nhận lệnh gọi onStaked và onUnstaked từ địa chỉ staking | 12, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24 |
| FjordStaking | Hợp đồng staking gọi onStaked và onUnstaked của FjordPoints trong stake, stakeVested, unstake, unstakeVested và unstakeAll, và chỉ khi đi qua các nhánh điều kiện tương ứng | 25, 40, 41, 42, 43, 44, 45 |
| FjordToken | Token FJO được mint 100 triệu cho người triển khai khi khởi tạo | 56 |
| IFjordPoints | Giao dien cho staking cap nhat diem cua nguoi dung | 21, 22, 40, 42, 57 |
| ISablierV2Lockup | Hợp đồng Sablier được FjordStaking gọi để đọc stream và chuyển NFT | 25, 41, 44 |
| ISablierV2LockupRecipient | FjordStaking triển khai các hook nhận thông báo stream từ Sablier, nhưng mã nguồn chỉ cho thấy khai báo và kiểm tra người gọi là sablier, chưa cho thấy Sablier thực tế gọi các hook. | 2, 25, 30, 31, 52, 54 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | tạo hợp đồng đấu giá mới bằng new với salt | 11 |
| AuctionFactory → FjordPoints | truyền địa chỉ FjordPoints khi tạo đấu giá | 7, 8, 11 |
| FjordAuction → FjordPoints | Hợp đồng đấu giá đốt toàn bộ số dư FjordPoints của chính nó khi auctionEnd được gọi sau thời điểm kết thúc, lần đầu tiên và totalBids khác 0. | 5 |
| FjordAuction → FjordPoints | FjordAuction gọi FjordPoints transferFrom để chuyển điểm đặt giá từ người bid vào chính hợp đồng đấu giá. | 1, 3 |
| FjordAuction → FjordPoints | tra lai diem khi unbid | 4 |
| FjordPoints → FjordStaking | chi cho phep staking goi qua onlyStaking | 15, 19, 21, 22 |
| FjordStaking → FjordPoints | luu tham chieu diem qua constructor | 25, 26 |
| FjordStaking → FjordToken | chuyển FJO khi stake, unstake và nhận thưởng qua claim | 26, 40, 42, 45, 46, 47 |
| FjordStaking → IFjordPoints | FjordStaking gọi onStaked khi stake và stakeVested, gọi onUnstaked khi unstake, unstakeVested và unstakeAll. | 40, 41, 42, 43, 44, 45, 57 |
| FjordStaking → ISablierV2Lockup | kiểm tra stream lấy tài sản và chuyển NFT | 25, 26, 41, 44 |
| FjordStaking → ISablierV2LockupRecipient | FjordStaking triển khai các hook onStreamWithdrawn, onStreamRenounced và onStreamCanceled của ISablierV2LockupRecipient, nhưng mã chỉ cho thấy khai báo triển khai ở phía nhận và không cho thấy việc bên thứ ba thực sự gọi các hook này. | 25, 52, 54 |
| IFjordPoints → FjordPoints | FjordPoints ke thua giao dien | 12, 57 |
| ISablierV2Lockup → ISablierV2LockupRecipient | hook của FjordStaking chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier qua onlySablier | 25, 26, 31, 52, 53, 54 |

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
| 1N1 | AuctionFactory | Tạo hợp đồng đấu giá mới, chỉ chủ sở hữu được gọi | original | 9, 11 | 9@34, 9@35, 9@36, 9@38, 11@57, 11@58, 11@59 | 7 | none |
| 1N2 | FjordAuction | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | original | 1, 3, 5, 6 | 3@151, 5@193, 6@220 |  | none |
| 1N3 | FjordPoints | Token điểm thưởng, phân phối theo epoch cho người stake | original | 12, 16, 23, 24 | 12@14, 23@232, 23@233, 23@234, 23@241, 23@243, 24@253, 24@258 | 17 | none |
| 1N4 | FjordStaking | Quản lý stake FJO, phần thưởng và stream Sablier | original | 25, 40, 41, 44, 46, 54 | 25@194, 40@368, 40@387, 41@397, 41@435, 44@558 | 29, 30, 31, 56 | none |
| 1N5 | FjordToken | Token FJO, mint 100 triệu khi triển khai | original | 55, 56 | 55@6, 56@7, 56@8 |  | none |
| 1N6 | IERC20 | Giao diện IERC20 được FjordAuction và AuctionFactory dùng để gọi chuyển token đấu giá. | edit | 1, 2, 5, 6, 11 | 1@60, 2@133, 5@193, 6@220, 11@63 | 9 | other |
| 1N7 | IFjordPoints | Giao diện IFjordPoints khai báo onStaked và onUnstaked, FjordPoints hiện thực và FjordStaking gọi để cập nhật điểm khi stake và unstake. | edit | 1, 12, 21, 22, 40, 41, 42, 44, 45, 57 | 1@91, 1@98, 12@14, 40@388, 41@436, 42@491, 44@561, 45@601, 57@4, 57@5, 57@6, 21@197, 22@218, 40@368 | 25, 15, 16, 17, 29, 30 | other |
| 1N8 | ISablierV2Lockup | Giao diện Sablier mà FjordStaking gọi để kiểm tra và chuyển stream | original | 25, 26, 41, 44 | 25@194, 26@298, 41@399, 41@400, 41@403, 41@406, 41@435, 44@558 | 29, 30 | none |
| 1N9 | ISablierV2LockupRecipient | Giao diện hook Sablier mà FjordStaking triển khai | original | 25, 52, 53, 54 | 25@35, 52@792, 53@809, 54@828 | 29, 31 | none |
| 1E1 | AuctionFactory → FjordAuction | truyền địa chỉ FjordPoints và thông số đấu giá | original | 2, 8, 11 | 2@120, 2@121, 8@27, 11@52, 11@58, 11@59 | 7, 9 | none |
| 1E2 | AuctionFactory → FjordAuction | tạo hợp đồng đấu giá bằng new có salt | original | 11 | 11@58, 11@59 | 7, 9 | none |
| 1E3 | AuctionFactory → IERC20 | AuctionFactory gọi transferFrom trên IERC20 để chuyển token đấu giá từ người gọi createAuction sang hợp đồng đấu giá mới | edit | 11 | 11@52, 11@57, 11@63, 11@58 | 9 | other |
| 1E4 | FjordAuction → FjordPoints | FjordAuction nhận FjordPoints qua transferFrom khi bid trong thời gian đấu giá và đốt toàn bộ số dư FjordPoints khi auctionEnd nếu totalBids lớn hơn 0 | edit | 3, 5 | 3@143, 3@144, 3@148, 3@151, 5@181, 5@182, 5@189, 5@192, 5@197, 5@200, 5@201 | 1 | condition |
| 1E5 | FjordAuction → IERC20 | FjordAuction gọi transfer trên IERC20 để chuyển token đấu giá cho owner khi auctionEnd không có bid và chuyển số claimable cho người bid khi claimTokens sau khi auctionEnd đã đặt ended | edit | 5, 6 | 5@181, 5@189, 5@192, 5@193, 5@194, 6@207, 6@208, 6@212, 6@217, 6@220 | 1 | condition |
| 1E6 | FjordPoints → FjordStaking | onlyStaking cho phép địa chỉ staking gọi | original | 15, 19, 21, 22 | 15@135, 15@136, 15@137, 15@139, 19@172, 19@177 | 12, 14, 16, 17 | none |
| 1E7 | FjordPoints → IFjordPoints | triển khai giao diện IFjordPoints | original | 12, 21, 22, 57 | 12@14, 21@197, 22@214, 57@5, 57@6 | 15, 16, 17 | none |
| 1E8 | FjordStaking → FjordToken | nhận địa chỉ token FJO làm tài sản stake | original | 25, 26, 40 | 25@35, 25@262, 26@295, 40@387 | 29, 30, 56 | none |
| 1E9 | FjordStaking → IFjordPoints | gọi onStaked khi stake và onUnstaked khi rút | original | 25, 26, 40, 42, 43, 44, 45, 57 | 25@197, 26@299, 40@388, 42@491, 44@561, 45@601, 57@5, 57@6, 40@368, 42@449, 43@502, 45@570 | 29, 30, 21, 22 | none |
| 1E10 | FjordStaking → ISablierV2Lockup | gọi isStream, getAsset và transferFrom stream | original | 25, 41, 44 | 25@194, 41@399, 41@406, 41@435, 44@558 | 29, 30 | none |
| 1E11 | FjordStaking → ISablierV2LockupRecipient | triển khai hook onStreamCanceled | original | 25, 54 | 25@35, 54@828, 54@829, 54@840, 54@842 | 29, 31 | none |
| 2N1 | AuctionFactory | Factory tạo hợp đồng đấu giá mới, giới hạn bởi onlyOwner | original | 7, 9, 11 | 7@11, 9@34, 9@36, 11@57, 11@58, 11@59 |  | none |
| 2N2 | FjordAuction | Hợp đồng đấu giá nhận bid, kết thúc và phân phối token | original | 1, 3, 5, 6 | 3@143, 5@181, 5@192, 5@193, 5@194, 6@207, 6@217, 6@220 |  | none |
| 2N3 | FjordPoints | Token FjordPoints được đấu giá nhận qua transferFrom và burn | original | 1, 3, 5, 12 | 1@57, 3@151, 5@200, 5@201 |  | none |
| 2N4 | FjordStaking | Hợp đồng staking FJO, quản lý deposit, phần thưởng và stream vesting | original | 25, 40, 41, 44, 50 | 25@35, 25@200, 25@262, 41@429, 44@558, 50@755, 50@763 | 28, 29, 30, 56 | none |
| 2N5 | FjordToken | Token FJO ERC20 với nguồn cung ban đầu gán cho người triển khai | original | 55, 56 | 55@6, 56@7, 56@8 |  | none |
| 2N6 | IERC20 | Token đấu giá được factory và hợp đồng đấu giá gọi chuyển | original | 1, 2, 5, 6, 11 | 1@60, 2@133, 5@193, 6@220, 11@63 | 9 | none |
| 2N7 | IFjordPoints | Giao diện IFjordPoints khai báo hàm onStaked và onUnstaked, FjordStaking gọi các hàm này để cập nhật điểm thưởng và FjordPoints hiện thực chúng. Chỉ quan sát được các khai báo và các lệnh gọi và hiện thực, không xác định được bên thứ ba nào khác gọi callback. | edit | 12, 21, 22, 40, 42, 57 | 12@14, 21@197, 22@214, 57@5, 57@6, 22@218, 40@368, 40@388, 42@491, 57@4 | 25, 15, 16, 17, 29, 30 | other |
| 2N8 | ISablierV2Lockup | Giao diện ISablierV2Lockup được FjordStaking dùng để đọc trạng thái stream và chuyển NFT vesting | original | 25, 41, 44 | 25@194, 41@399, 41@400, 41@403, 41@406, 41@408, 41@435, 44@558 | 29, 30 | none |
| 2E1 | AuctionFactory → FjordAuction | tạo hợp đồng đấu giá mới với tham số | original | 11 | 11@58, 11@59 | 7, 9 | none |
| 2E2 | AuctionFactory → FjordPoints | AuctionFactory truyền địa chỉ FjordPoints đang lưu làm tham số cho constructor của FjordAuction khi tạo hợp đồng đấu giá, factory không gọi trực tiếp FjordPoints. | edit | 2, 7, 8, 11 | 7@12, 8@27, 11@52, 11@53, 11@54, 11@55, 11@56, 11@57, 11@58, 11@59, 2@120, 2@121, 2@122, 2@123, 2@124, 2@132, 2@133, 8@24, 11@63 | 1, 9 | direction |
| 2E3 | AuctionFactory → IERC20 | AuctionFactory gọi transferFrom để chuyển token đấu giá từ người gọi sang hợp đồng đấu giá mới | original | 11 | 11@57, 11@63 | 9 | none |
| 2E4 | FjordAuction → FjordPoints | FjordAuction gọi burn để đốt toàn bộ số dư FjordPoints của chính hợp đồng khi auctionEnd kết thúc đấu giá và totalBids khác 0. | edit | 1, 5 | 5@181, 5@189, 5@192, 5@197, 5@200, 5@201, 1@57, 5@182, 5@185, 5@194 |  | condition |
| 2E5 | FjordAuction → FjordPoints | nhận FjordPoints từ người bid qua transferFrom | original | 3 | 3@143, 3@151 | 1 | none |
| 2E6 | FjordAuction → FjordPoints | trả FjordPoints cho người bid khi unbid | original | 4 | 4@159, 4@174 | 1 | none |
| 2E7 | FjordAuction → IERC20 | chuyển token cho owner khi auctionEnd được gọi sau thời điểm kết thúc và totalBids bằng không. | edit | 5 | 5@181, 5@192, 5@193, 5@182, 5@189 | 1 | other |
| 2E8 | FjordAuction → IERC20 | chuyển token theo claimable cho bidder khi đấu giá đã ended và bidder có bid khác không. | edit | 6 | 6@207, 6@217, 6@220, 6@208, 6@212 | 1 | other |
| 2E9 | FjordPoints → FjordStaking | onlyStaking giới hạn onStaked và onUnstaked | original | 15, 21, 22 | 15@135, 15@137, 21@197, 21@199, 22@214, 22@216 | 16, 17 | none |
| 2E10 | FjordStaking → FjordPoints | FjordStaking gọi points.onStaked sau khi stake hợp lệ và trong stakeVested hợp lệ, đồng thời gọi points.onUnstaked trong các nhánh rút hợp lệ của unstake, unstakeVested và unstakeAll. | edit | 40, 41, 42, 43, 44, 45 | 40@368, 40@388, 42@449, 42@491, 41@397, 41@436, 43@502, 43@517, 44@561, 45@570, 45@601 | 25, 29, 30, 21, 22 | other |
| 2E11 | FjordStaking → FjordToken | chuyển FJO trả về khi unstake và claim | original | 42, 45, 46, 47 | 42@449, 42@490, 46@616, 46@654, 47@662, 47@684, 45@600 | 25, 29, 30, 56 | none |
| 2E12 | FjordStaking → FjordToken | FjordStaking nhận FJO từ người gọi qua safeTransferFrom sau khi stake hợp lệ và trước khi gọi points.onStaked. | edit | 40 | 40@368, 40@387, 40@388 | 25, 29, 30, 21, 56 | other |
| 2E13 | FjordStaking → FjordToken | FjordStaking nhận FJO thưởng do rewardAdmin nạp qua addReward, trong đó FjordStaking gọi safeTransferFrom trên FjordToken với người gửi là msg.sender | edit | 50 | 50@755, 50@763, 50@765 | 25, 28, 56 | other |
| 2E14 | FjordStaking → IFjordPoints | khai báo points theo giao diện IFjordPoints | original | 25, 26, 57 | 25@197, 26@299 |  | none |
| 2E15 | FjordStaking → ISablierV2Lockup | đọc trạng thái stream và chuyển NFT vesting | original | 25, 41, 44 | 25@194, 41@399, 41@400, 41@408, 41@435, 44@558 | 29, 30 | none |
| 2E16 | IFjordPoints → FjordPoints | FjordPoints hiện thực giao diện IFjordPoints qua khai báo tại L108, với onStaked tại L166 và onUnstaked tại L175 | edit | 12, 21, 22, 57 | 12@14, 57@4, 57@5, 57@6, 21@197, 22@214 | 15, 16, 17 | other |
| 2E17 | ISablierV2Lockup → FjordStaking | Hook onStreamCanceled của FjordStaking giới hạn gọi bởi onlySablier, chỉ cho phép msg.sender là địa chỉ sablier | original | 25, 31, 54 | 25@194, 31@325, 31@326, 31@327, 54@828 | 29 | none |
| 3N1 | AuctionFactory | Hợp đồng tạo đấu giá mới, chỉ chủ sở hữu được gọi | original | 7, 8, 9, 11 | 9@34, 9@35, 9@36, 9@38, 11@52, 11@57, 11@59 |  | none |
| 3N2 | FjordAuction | Hợp đồng đấu giá nhận FjordPoints và phân phối token đấu giá | original | 2, 3, 5, 6 | 3@151, 5@193, 5@200, 5@201, 6@220 | 1 | none |
| 3N3 | FjordPoints | Token điểm thưởng, tích lũy điểm đang chờ theo tuần cho người stake và mint điểm khi claimPoints | edit | 12, 16, 21, 23, 24 | 12@54, 23@232, 23@233, 23@241, 23@242, 23@243, 23@244, 23@245, 23@247, 24@253, 24@255, 24@258, 16@146, 16@151 | 15, 17 | other |
| 3N4 | FjordStaking | Hợp đồng quản lý stake FJO, phân phối phần thưởng và stake stream Sablier bằng cách tiếp nhận NFT stream | edit | 25, 40, 41, 48, 50 | 25@35, 25@219, 25@262, 40@368, 41@397, 41@435, 50@755 | 28, 29, 30, 56 | other |
| 3N5 | FjordToken | Token FJO, mint 100000000 token cho người triển khai trong constructor | original | 55, 56 | 55@6, 56@7, 56@8 |  | none |
| 3N6 | IFjordPoints | Giao diện khai báo hàm onStaked và onUnstaked, FjordPoints hiện thực giao diện này còn FjordStaking gọi để cập nhật stake và unstake | edit | 12, 21, 22, 40, 42, 57 | 12@14, 21@197, 22@214, 57@4, 57@5, 57@6, 40@368, 40@388, 42@491 | 25, 15, 16, 17, 29, 30 | other |
| 3N7 | ISablierRecipient | Giao diện ISablierV2LockupRecipient mà FjordStaking hiện thực | original | 25, 52, 53, 54 | 25@35, 52@792, 53@809, 54@823 | 29, 31 | none |
| 3N8 | OwnerAccount | Owner của FjordPoints và FjordStaking, gọi các hàm cấu hình | original | 12, 13, 18, 19, 20, 25, 26, 36, 37, 38 | 12@48, 13@118, 13@119, 13@121, 18@163, 19@172, 20@184, 25@191, 26@294, 36@347, 37@352, 38@357 | 14, 17, 27 | none |
| 3N9 | RewardAdmin | Địa chỉ quản trị phần thưởng, được phép gọi addReward | original | 25, 26, 28, 37, 50 | 25@268, 26@297, 28@310, 28@311, 37@352, 50@755 | 27 | none |
| 3N10 | SablierLockup | Dịch vụ Sablier mà FjordStaking dùng để đọc và chuyển stream | original | 25, 26, 41, 44 | 25@194, 26@298, 41@399, 41@400, 41@403, 41@406, 41@408, 41@409, 41@410, 41@435, 44@558 | 29, 30 | none |
| 3N11 | User | Người dùng stake, unstake, nhận thưởng và đặt giá | original | 3, 24, 40, 42, 46 | 3@143, 24@253, 40@368, 42@449, 46@616 | 16, 17, 29, 30 | none |
| 3E1 | AuctionFactory → FjordAuction | tạo mới bằng lệnh new với salt | original | 11 | 11@58, 11@59 | 7, 9 | none |
| 3E2 | AuctionFactory → FjordPoints | truyền địa chỉ FjordPoints khi tạo đấu giá | original | 8, 11 | 8@27, 11@59 | 7, 9 | none |
| 3E3 | FjordAuction → FjordPoints | FjordAuction nhận FjordPoints khi đặt giá qua transferFrom và đốt số dư FjordPoints khi kết thúc đấu giá, chỉ khi totalBids khác 0. | edit | 3, 5 | 3@143, 3@151, 5@181, 5@192, 5@193, 5@197, 5@200, 5@201, 5@194 | 1 | condition |
| 3E4 | FjordPoints → FjordStaking | chỉ địa chỉ staking được gọi onStaked | original | 15, 19, 21 | 15@135, 15@136, 15@137, 21@197, 21@199 | 12, 14, 16, 17 | none |
| 3E5 | FjordPoints → IFjordPoints | hiện thực giao diện IFjordPoints | original | 12, 21, 22, 57 | 12@14, 21@197, 22@214, 57@4, 57@5, 57@6 | 15, 16, 17 | none |
| 3E6 | FjordStaking → FjordToken | dùng địa chỉ token FJO được truyền vào | original | 25, 26, 40 | 25@262, 26@282, 26@295 | 29, 30, 56 | none |
| 3E7 | FjordStaking → IFjordPoints | FjordStaking gọi onStaked khi stake và onUnstaked khi unstake, unstakeVested, unstakeAll | original | 40, 41, 42, 43, 44, 45 | 40@388, 42@491, 43@517, 44@561, 45@601, 41@436 | 25, 29, 30, 21, 22 | none |
| 3E8 | FjordStaking → ISablierRecipient | hiện thực hook ISablierV2LockupRecipient | original | 25, 52, 53, 54 | 25@35, 52@792, 53@809, 54@823 | 29, 31 | none |
| 3E9 | FjordStaking → SablierLockup | gọi isStream, getAsset và transferFrom | original | 41, 44 | 41@399, 41@400, 41@406, 41@408, 41@409, 41@410, 41@412, 41@435, 44@558 | 25, 29, 30 | none |
| 3E10 | OwnerAccount → AuctionFactory | đổi owner và gọi createAuction | original | 10, 11 | 10@41, 10@42, 10@43, 11@57, 11@58, 11@59 | 7, 9 | none |
| 3E11 | OwnerAccount → FjordPoints | đặt staking và setPointsPerEpoch | original | 19, 20 | 19@172, 19@173, 19@177, 20@184, 20@189 | 12, 14, 17 | none |
| 3E12 | OwnerAccount → FjordStaking | đặt rewardAdmin và thêm hoặc xóa người gửi Sablier được ủy quyền | original | 27, 37, 38, 39 | 37@352, 37@353, 37@354, 38@357, 38@358, 39@361, 39@362 | 25 | none |
| 3E13 | RewardAdmin → FjordStaking | gọi addReward với quyền rewardAdmin | original | 28, 50 | 28@310, 28@311, 50@755, 50@757, 50@765, 50@767 | 25 | none |
| 3E14 | RewardAdmin → FjordToken | Khi addReward được gọi với số lượng khác 0, FjordStaking gọi safeTransferFrom trên FjordToken để chuyển FJO từ rewardAdmin sang FjordStaking. | edit | 2, 4, 25, 26, 27, 28, 50 | 26@295, 50@755, 50@757, 50@763, 50@765, 25@262, 27@307, 28@310, 28@311, 2@123, 4@165 | 56 | actor |
| 3E15 | SablierLockup → FjordStaking | FjordStaking triển khai hook onStreamCanceled, hook này chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier theo modifier onlySablier. Mã nguồn chỉ thể hiện phía nhận, không thể hiện việc SablierLockup thực sự gọi hook. | edit | 2, 4, 25, 26, 30, 31, 53, 54 | 26@298, 30@322, 31@326, 54@823, 54@828, 54@829, 54@831, 54@833, 54@835, 54@840, 31@325, 25@35, 31@327, 53@809, 54@837, 54@838, 2@127, 4@172 | 1, 29 | external |
| 3E16 | SablierLockup → ISablierRecipient | FjordStaking triển khai các hook onStreamWithdrawn, onStreamRenounced và onStreamCanceled của ISablierV2LockupRecipient, các hook này chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier. Mã nguồn chỉ thể hiện phía nhận, không thể hiện việc SablierLockup thực sự gọi các hook. | edit | 2, 4, 25, 26, 30, 31, 52, 53, 54 | 25@35, 26@298, 30@322, 31@326, 52@792, 52@797, 54@823, 54@828, 31@325, 53@809, 31@327, 54@829, 54@831, 54@833, 54@835, 54@837, 54@838, 54@840, 2@120, 2@127, 4@168, 4@169, 4@172 | 1, 29 | external |
| 3E17 | User → FjordAuction | gọi bid và unbid trên đấu giá | original | 3, 4 | 3@143, 4@159 |  | none |
| 3E18 | User → FjordPoints | gọi claimPoints để nhận điểm | original | 24 | 24@253, 24@258 | 16, 17 | none |
| 3E19 | User → FjordStaking | gọi stake, unstake và claimReward | original | 40, 42, 46 | 40@368, 42@449, 46@616 | 29, 30 | none |
| 4N1 | AuctionFactory | Factory chỉ owner gọi để tạo hợp đồng đấu giá mới và gọi transferFrom để chuyển token đấu giá từ owner sang hợp đồng đấu giá mới | edit | 8, 9, 11 | 9@34, 9@35, 9@36, 11@57, 11@58, 11@59, 11@63, 11@52 | 7 | other |
| 4N2 | FjordAuction | Dau gia dung diem thuong de dat gia va dot diem khi ket thuc | original | 2, 3, 5 | 3@151, 5@181, 5@186, 5@189, 5@192, 5@200, 5@201, 3@143, 3@144, 3@148, 5@182, 5@197 | 1 | none |
| 4N3 | FjordPoints | Token điểm thưởng cập nhật điểm theo kỳ khi hàm distributePoints được thực thi qua modifier checkDistribution trong onStaked, onUnstaked, claimPoints và setPointsPerEpoch, không phân phối khi chưa đủ một kỳ hoặc chưa có số lượng stake, và chỉ nhận lệnh gọi onStaked và onUnstaked từ địa chỉ staking | edit | 12, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24 | 15@135, 15@136, 15@137, 21@197, 22@214, 23@232, 23@233, 23@234, 23@237, 23@238, 23@241, 23@243, 23@245, 14@127, 14@128, 14@129, 16@146, 16@152, 17@158, 17@159, 18@163, 20@184, 21@199, 21@200, 22@216, 22@217, 22@218, 24@253 |  | other |
| 4N4 | FjordStaking | Hợp đồng staking gọi onStaked và onUnstaked của FjordPoints trong stake, stakeVested, unstake, unstakeVested và unstakeAll, và chỉ khi đi qua các nhánh điều kiện tương ứng | edit | 25, 40, 41, 42, 43, 44, 45 | 40@388, 42@491, 40@368, 40@387, 41@397, 41@435, 41@436, 42@449, 43@502, 43@517, 44@561, 45@570, 45@600, 45@601 | 29, 30, 21, 22 | other |
| 4N5 | FjordToken | Token FJO được mint 100 triệu cho người triển khai khi khởi tạo | original | 56 | 56@7, 56@8 |  | none |
| 4N6 | IFjordPoints | Giao dien cho staking cap nhat diem cua nguoi dung | original | 21, 22, 40, 42, 57 | 57@5, 57@6, 21@197, 22@214, 40@388, 42@491 | 25, 15, 16, 17, 29, 30 | none |
| 4N7 | ISablierV2Lockup | Hợp đồng Sablier được FjordStaking gọi để đọc stream và chuyển NFT | original | 25, 41, 44 | 25@194, 41@399, 41@400, 41@403, 41@406, 41@408, 41@435, 44@558 | 29, 30 | none |
| 4N8 | ISablierV2LockupRecipient | FjordStaking triển khai các hook nhận thông báo stream từ Sablier, nhưng mã nguồn chỉ cho thấy khai báo và kiểm tra người gọi là sablier, chưa cho thấy Sablier thực tế gọi các hook. | edit | 2, 25, 30, 31, 52, 54 | 25@35, 30@322, 31@325, 31@326, 31@327, 52@792, 52@797, 54@823, 54@828, 2@120 | 29 | external |
| 4E1 | AuctionFactory → FjordAuction | tạo hợp đồng đấu giá mới bằng new với salt | original | 11 | 11@52, 11@56, 11@58, 11@59 | 7, 9 | none |
| 4E2 | AuctionFactory → FjordPoints | truyền địa chỉ FjordPoints khi tạo đấu giá | original | 7, 8, 11 | 7@12, 11@59 | 9 | none |
| 4E3 | FjordAuction → FjordPoints | Hợp đồng đấu giá đốt toàn bộ số dư FjordPoints của chính nó khi auctionEnd được gọi sau thời điểm kết thúc, lần đầu tiên và totalBids khác 0. | edit | 5 | 5@181, 5@182, 5@183, 5@185, 5@186, 5@189, 5@192, 5@193, 5@194, 5@197, 5@200, 5@201 | 1 | condition |
| 4E4 | FjordAuction → FjordPoints | FjordAuction gọi FjordPoints transferFrom để chuyển điểm đặt giá từ người bid vào chính hợp đồng đấu giá. | edit | 1, 3 | 3@143, 3@151, 3@144, 3@148 |  | other |
| 4E5 | FjordAuction → FjordPoints | tra lai diem khi unbid | original | 4 | 4@159, 4@174 | 1 | none |
| 4E6 | FjordPoints → FjordStaking | chi cho phep staking goi qua onlyStaking | original | 15, 19, 21, 22 | 15@135, 15@136, 15@137, 15@139, 19@172, 19@177, 21@197, 21@199, 22@214, 22@216 | 12, 14, 16, 17 | none |
| 4E7 | FjordStaking → FjordPoints | luu tham chieu diem qua constructor | original | 25, 26 | 26@281, 26@286, 26@299 |  | none |
| 4E8 | FjordStaking → FjordToken | chuyển FJO khi stake, unstake và nhận thưởng qua claim | original | 26, 40, 42, 45, 46, 47 | 26@295, 40@387, 42@490, 45@600, 46@654, 47@684 | 25, 29, 30, 56 | none |
| 4E9 | FjordStaking → IFjordPoints | FjordStaking gọi onStaked khi stake và stakeVested, gọi onUnstaked khi unstake, unstakeVested và unstakeAll. | edit | 40, 41, 42, 43, 44, 45, 57 | 40@388, 41@436, 42@491, 44@561, 45@601, 57@5, 57@6, 40@368, 41@397, 43@502, 43@517, 45@570 | 25, 29, 30, 21, 22 | other |
| 4E10 | FjordStaking → ISablierV2Lockup | kiểm tra stream lấy tài sản và chuyển NFT | original | 25, 26, 41, 44 | 25@194, 26@298, 41@399, 41@400, 41@403, 41@406, 41@408, 41@409, 41@410, 41@435, 44@558 | 29, 30 | none |
| 4E11 | FjordStaking → ISablierV2LockupRecipient | FjordStaking triển khai các hook onStreamWithdrawn, onStreamRenounced và onStreamCanceled của ISablierV2LockupRecipient, nhưng mã chỉ cho thấy khai báo triển khai ở phía nhận và không cho thấy việc bên thứ ba thực sự gọi các hook này. | edit | 25, 52, 54 | 25@35, 52@792, 52@797, 54@823, 54@828, 54@842 | 29, 31, 53 | other |
| 4E12 | IFjordPoints → FjordPoints | FjordPoints ke thua giao dien | original | 12, 57 | 12@14, 57@5, 57@6 |  | none |
| 4E13 | ISablierV2Lockup → ISablierV2LockupRecipient | hook của FjordStaking chỉ chấp nhận gọi khi msg.sender là địa chỉ sablier qua onlySablier | original | 25, 26, 31, 52, 53, 54 | 25@35, 25@194, 26@298, 31@325, 31@326, 31@327, 52@792, 52@793, 52@797, 53@809, 54@823, 54@828 | 29 | none |
