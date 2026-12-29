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
  nAuctionFactory -->|"Factory truyền địa chỉ FjordPoints đã lưu cùng auctionToken biddingTime và totalTokens vào constructor FjordAuction"| nFjordAuction
  nAuctionFactory -->|"Factory tạo FjordAuction bằng lệnh new với salt"| nFjordAuction
  nAuctionFactory -->|"AuctionFactory gọi transferFrom trên token đấu giá để chuyển totalTokens từ msg.sender sang FjordAuction mới ngay sau khi triển khai."| nIERC20
  nFjordAuction -->|"FjordAuction nhận FjordPoints khi bid qua transferFrom và đốt số dư FjordPoints khi auctionEnd nếu totalBids khác 0."| nFjordPoints
  nFjordAuction -->|"FjordAuction gọi auctionToken.transfer trong auctionEnd để chuyển token cho owner khi không có bid và trong claimTokens để chuyển claimable cho người gọi có bid."| nIERC20
  nFjordPoints -->|"onlyStaking chỉ cho địa chỉ staking được owner đặt qua setStakingContract gọi onStaked và onUnstaked"| nFjordStaking
  nFjordPoints -->|"FjordPoints kế thừa IFjordPoints cùng ERC20 và ERC20Burnable, đồng thời định nghĩa onStaked và onUnstaked. IFjordPoints chỉ khai báo chữ ký các hàm này"| nIFjordPoints
  nFjordStaking -->|"FjordStaking nhận địa chỉ token FJO trong constructor và lưu làm fjordToken. Hàm stake dùng token này để nhận FJO qua safeTransferFrom"| nFjordToken
  nFjordStaking -->|"FjordStaking gọi onStaked khi stake và gọi onUnstaked khi rút."| nIFjordPoints
  nFjordStaking -->|"FjordStaking gọi isStream getAsset và transferFrom trên ISablierV2Lockup trong stakeVested và _unstakeVested khi rút toàn bộ stream"| nISablierV2Lockup
  nFjordStaking -->|"FjordStaking khai báo và triển khai onStreamCanceled với onlySablier và checkEpochRollover tìm chủ stream redeem phần thưởng rồi gọi _unstakeVested với số nhỏ hơn giữa senderAmount và số stake của stream Việc Sablier gọi hook không quan sát được trong mã này"| nISablierV2LockupRecipient
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Hàm createAuction tạo hợp đồng đấu giá mới và chỉ owner của AuctionFactory được gọi | 9, 11 |
| FjordAuction | FjordAuction nhận FjordPoints qua bid và trả lại qua unbid, đốt số dư FjordPoints trong auctionEnd, và chuyển token đấu giá cho owner khi không có bid hoặc cho bidder qua claimTokens. | 3, 4, 5, 6 |
| FjordPoints | FjordPoints là token ERC20 có tên BJB. Hợp đồng phân phối điểm theo các khoảng một tuần, cập nhật điểm chờ của người stake và mint điểm khi người dùng claim. | 12, 13, 16, 23, 24 |
| FjordStaking | FjordStaking quản lý stake FJO, phần thưởng và stake hoặc unstake stream Sablier vesting qua stakeVested và unstakeVested | 25, 26, 40, 41, 43, 46, 47, 50, 56 |
| FjordToken | FjordToken là token FJO được mint 100000000 ether cho msg.sender khi triển khai | 55, 56 |
| IERC20 | FjordAuction gọi auctionToken.transfer trong auctionEnd khi totalBids bằng 0 và trong claimTokens để chuyển token cho người gọi. AuctionFactory gọi transferFrom trong createAuction. | 5, 6, 11 |
| IFjordPoints | IFjordPoints khai báo onStaked và onUnstaked. FjordPoints triển khai hai hàm với onlyStaking. FjordStaking gọi chúng trong các luồng stake và unstake tương ứng. | 15, 21, 22, 40, 42, 43, 44, 45, 57 |
| ISablierV2Lockup | FjordStaking lưu tham chiếu ISablierV2Lockup và gọi tham chiếu này để kiểm tra trạng thái stream và chuyển NFT vesting. | 25, 26, 41, 44 |
| ISablierV2LockupRecipient | FjordStaking khai báo kế thừa ISablierV2LockupRecipient và triển khai các hook onStreamCanceled onStreamWithdrawn và onStreamRenounced. Các hook yêu cầu msg.sender là địa chỉ sablier qua onlySablier. Mã không cho biết Sablier có thực sự gọi các hook hay không. | 25, 31, 52, 53, 54 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | Factory truyền địa chỉ FjordPoints đã lưu cùng auctionToken biddingTime và totalTokens vào constructor FjordAuction | 2, 11 |
| AuctionFactory → FjordAuction | Factory tạo FjordAuction bằng lệnh new với salt | 11 |
| AuctionFactory → IERC20 | AuctionFactory gọi transferFrom trên token đấu giá để chuyển totalTokens từ msg.sender sang FjordAuction mới ngay sau khi triển khai. | 11 |
| FjordAuction → FjordPoints | FjordAuction nhận FjordPoints khi bid qua transferFrom và đốt số dư FjordPoints khi auctionEnd nếu totalBids khác 0. | 3, 5 |
| FjordAuction → IERC20 | FjordAuction gọi auctionToken.transfer trong auctionEnd để chuyển token cho owner khi không có bid và trong claimTokens để chuyển claimable cho người gọi có bid. | 5, 6 |
| FjordPoints → FjordStaking | onlyStaking chỉ cho địa chỉ staking được owner đặt qua setStakingContract gọi onStaked và onUnstaked | 15, 19, 21, 22 |
| FjordPoints → IFjordPoints | FjordPoints kế thừa IFjordPoints cùng ERC20 và ERC20Burnable, đồng thời định nghĩa onStaked và onUnstaked. IFjordPoints chỉ khai báo chữ ký các hàm này | 12, 21, 22, 57 |
| FjordStaking → FjordToken | FjordStaking nhận địa chỉ token FJO trong constructor và lưu làm fjordToken. Hàm stake dùng token này để nhận FJO qua safeTransferFrom | 26, 40, 56 |
| FjordStaking → IFjordPoints | FjordStaking gọi onStaked khi stake và gọi onUnstaked khi rút. | 21, 22, 40, 42 |
| FjordStaking → ISablierV2Lockup | FjordStaking gọi isStream getAsset và transferFrom trên ISablierV2Lockup trong stakeVested và _unstakeVested khi rút toàn bộ stream | 41, 44 |
| FjordStaking → ISablierV2LockupRecipient | FjordStaking khai báo và triển khai onStreamCanceled với onlySablier và checkEpochRollover tìm chủ stream redeem phần thưởng rồi gọi _unstakeVested với số nhỏ hơn giữa senderAmount và số stake của stream Việc Sablier gọi hook không quan sát được trong mã này | 25, 29, 31, 44, 54 |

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
  nAuctionFactory -->|"Factory tạo FjordAuction mới với biddingTime và totalTokens từ đầu vào createAuction"| nFjordAuction
  nAuctionFactory -->|"AuctionFactory truyền địa chỉ FjordPoints đã lưu vào constructor của FjordAuction khi khởi tạo hợp đồng đấu giá."| nFjordPoints
  nAuctionFactory -->|"AuctionFactory gọi IERC20 transferFrom để chuyển token đấu giá với số lượng totalTokens từ người gọi createAuction sang hợp đồng FjordAuction mới."| nIERC20
  nFjordAuction -->|"FjordAuction đốt toàn bộ số dư FjordPoints của hợp đồng khi auctionEnd, chỉ khi totalBids khác 0."| nFjordPoints
  nFjordAuction -->|"FjordAuction nhận FjordPoints từ người gọi qua transferFrom trong bid khi block.timestamp không vượt auctionEndTime."| nFjordPoints
  nFjordAuction -->|"FjordAuction trả FjordPoints cho người gọi khi unbid sau các kiểm tra điều kiện tương ứng."| nFjordPoints
  nFjordAuction -->|"Khi auctionEnd được gọi từ thời điểm auctionEndTime trở đi và totalBids bằng không, FjordAuction chuyển totalTokens cho owner qua auctionToken.transfer rồi thoát hàm. Nhánh này không tính multiplier và không đốt điểm."| nIERC20
  nFjordAuction -->|"claimTokens yêu cầu ended là true và bids của người gọi khác không. Hàm tính claimable bằng bids nhân multiplier chia PRECISION_18, đặt bids về không rồi gọi auctionToken.transfer cho msg.sender."| nIERC20
  nFjordPoints -->|"onlyStaking giới hạn onStaked và onUnstaked của FjordPoints, nếu msg.sender không phải staking thì revert NotAuthorized"| nFjordStaking
  nFjordStaking -->|"FjordStaking gọi onStaked trong stake và stakeVested. FjordStaking gọi onUnstaked trong unstake, unstakeVested và unstakeAll. FjordPoints chỉ xử lý các lời gọi này khi onlyStaking cho phép"| nFjordPoints
  nFjordStaking -->|"FjordStaking chuyển FJO về người dùng khi unstake, unstakeAll, claimReward ở chế độ rút sớm và completeClaimRequest. unstakeVested chuyển NFT stream qua sablier thay vì chuyển FJO"| nFjordToken
  nFjordStaking -->|"FjordStaking nhận FJO từ người gọi qua safeTransferFrom trong stake. stakeVested không nhận FJO trực tiếp mà chuyển NFT stream qua sablier transferFrom"| nFjordToken
  nFjordStaking -->|"FjordStaking nhận FJO thưởng qua addReward, chỉ rewardAdmin gọi được, hàm dùng safeTransferFrom từ msg.sender vào hợp đồng rồi gọi _checkEpochRollover."| nFjordToken
  nFjordStaking -->|"FjordStaking khai báo points kiểu IFjordPoints và gán địa chỉ từ tham số _fjordPoints trong constructor. IFjordPoints khai báo onStaked và onUnstaked."| nIFjordPoints
  nFjordStaking -->|"FjordStaking đọc trạng thái stream qua isStream isCold getSender getAsset getDepositedAmount getWithdrawnAmount và getRefundedAmount rồi chuyển NFT vesting qua transferFrom"| nISablierV2Lockup
  nIFjordPoints -->|"FjordPoints kế thừa giao diện IFjordPoints và hiện thực hai hàm onStaked và onUnstaked. Khai báo kế thừa không chứng minh các hàm đã được gọi."| nFjordPoints
  nISablierV2Lockup -->|"onStreamCanceled chỉ chấp nhận lời gọi từ địa chỉ sablier. Hook kiểm tra streamOwner khác zero gọi _redeem rồi gọi _unstakeVested với giá trị nhỏ hơn giữa senderAmount và số lượng NFT."| nFjordStaking
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Factory tạo hợp đồng đấu giá mới và giới hạn lời gọi bằng onlyOwner | 9, 11 |
| FjordAuction | FjordAuction nhận bid khi block.timestamp không lớn hơn auctionEndTime, cho phép unbid trong cùng điều kiện thời gian, auctionEnd chỉ chạy khi block.timestamp không nhỏ hơn auctionEndTime và đánh dấu ended, còn claimTokens chỉ cho bidder sau khi ended. | 3, 4, 5, 6 |
| FjordPoints | FjordAuction nhận FjordPoints qua transferFrom trong bid và gọi burn trên số dư FjordPoints của chính nó trong auctionEnd khi totalBids khác không. | 3, 5 |
| FjordStaking | Hợp đồng FjordStaking quản lý deposit theo epoch. Hợp đồng nhận FJO khi stake qua safeTransferFrom. Hợp đồng nhận stream vesting Sablier qua stakeVested. Hợp đồng tính phần thưởng và nhận thưởng qua addReward | 25, 40, 41, 49, 50, 56 |
| FjordToken | FjordToken kế thừa ERC20 có tên Fjord Foundry ký hiệu FJO và 18 chữ số thập phân Constructor mint nguồn cung ban đầu cho msg.sender | 55, 56 |
| IERC20 | AuctionFactory dùng transferFrom để chuyển token đấu giá từ msg.sender sang FjordAuction mới. FjordAuction dùng transfer để chuyển token cho owner khi totalBids bằng 0 hoặc cho người gọi claimTokens theo số lượng claimable. | 5, 6, 11 |
| IFjordPoints | IFjordPoints khai báo onStaked và onUnstaked với user và amount. FjordStaking gọi các hàm này trên biến points. FjordPoints giới hạn lời gọi bằng onlyStaking. | 15, 21, 22, 40, 42, 57 |
| ISablierV2Lockup | FjordStaking dùng ISablierV2Lockup để đọc trạng thái stream trong stakeVested và gọi transferFrom trong stakeVested và _unstakeVested khi rút toàn bộ stream. | 41, 44 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | Factory tạo FjordAuction mới với biddingTime và totalTokens từ đầu vào createAuction | 11 |
| AuctionFactory → FjordPoints | AuctionFactory truyền địa chỉ FjordPoints đã lưu vào constructor của FjordAuction khi khởi tạo hợp đồng đấu giá. | 8, 11 |
| AuctionFactory → IERC20 | AuctionFactory gọi IERC20 transferFrom để chuyển token đấu giá với số lượng totalTokens từ người gọi createAuction sang hợp đồng FjordAuction mới. | 11 |
| FjordAuction → FjordPoints | FjordAuction đốt toàn bộ số dư FjordPoints của hợp đồng khi auctionEnd, chỉ khi totalBids khác 0. | 5 |
| FjordAuction → FjordPoints | FjordAuction nhận FjordPoints từ người gọi qua transferFrom trong bid khi block.timestamp không vượt auctionEndTime. | 3 |
| FjordAuction → FjordPoints | FjordAuction trả FjordPoints cho người gọi khi unbid sau các kiểm tra điều kiện tương ứng. | 4 |
| FjordAuction → IERC20 | Khi auctionEnd được gọi từ thời điểm auctionEndTime trở đi và totalBids bằng không, FjordAuction chuyển totalTokens cho owner qua auctionToken.transfer rồi thoát hàm. Nhánh này không tính multiplier và không đốt điểm. | 5 |
| FjordAuction → IERC20 | claimTokens yêu cầu ended là true và bids của người gọi khác không. Hàm tính claimable bằng bids nhân multiplier chia PRECISION_18, đặt bids về không rồi gọi auctionToken.transfer cho msg.sender. | 6 |
| FjordPoints → FjordStaking | onlyStaking giới hạn onStaked và onUnstaked của FjordPoints, nếu msg.sender không phải staking thì revert NotAuthorized | 15, 21, 22 |
| FjordStaking → FjordPoints | FjordStaking gọi onStaked trong stake và stakeVested. FjordStaking gọi onUnstaked trong unstake, unstakeVested và unstakeAll. FjordPoints chỉ xử lý các lời gọi này khi onlyStaking cho phép | 15, 21, 22, 40, 41, 42, 43, 44, 45 |
| FjordStaking → FjordToken | FjordStaking chuyển FJO về người dùng khi unstake, unstakeAll, claimReward ở chế độ rút sớm và completeClaimRequest. unstakeVested chuyển NFT stream qua sablier thay vì chuyển FJO | 42, 43, 44, 45, 46, 47, 56 |
| FjordStaking → FjordToken | FjordStaking nhận FJO từ người gọi qua safeTransferFrom trong stake. stakeVested không nhận FJO trực tiếp mà chuyển NFT stream qua sablier transferFrom | 40, 41, 56 |
| FjordStaking → FjordToken | FjordStaking nhận FJO thưởng qua addReward, chỉ rewardAdmin gọi được, hàm dùng safeTransferFrom từ msg.sender vào hợp đồng rồi gọi _checkEpochRollover. | 28, 48, 50, 56 |
| FjordStaking → IFjordPoints | FjordStaking khai báo points kiểu IFjordPoints và gán địa chỉ từ tham số _fjordPoints trong constructor. IFjordPoints khai báo onStaked và onUnstaked. | 21, 22, 25, 26, 57 |
| FjordStaking → ISablierV2Lockup | FjordStaking đọc trạng thái stream qua isStream isCold getSender getAsset getDepositedAmount getWithdrawnAmount và getRefundedAmount rồi chuyển NFT vesting qua transferFrom | 41, 44 |
| IFjordPoints → FjordPoints | FjordPoints kế thừa giao diện IFjordPoints và hiện thực hai hàm onStaked và onUnstaked. Khai báo kế thừa không chứng minh các hàm đã được gọi. | 12, 21, 22, 57 |
| ISablierV2Lockup → FjordStaking | onStreamCanceled chỉ chấp nhận lời gọi từ địa chỉ sablier. Hook kiểm tra streamOwner khác zero gọi _redeem rồi gọi _unstakeVested với giá trị nhỏ hơn giữa senderAmount và số lượng NFT. | 31, 44, 49, 54 |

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
  nAuctionFactory -->|"Lệnh new được thực hiện trong factory và constructor FjordAuction đặt owner bằng msg.sender, vì vậy trong lời gọi này msg.sender của constructor là factory"| nFjordAuction
  nAuctionFactory -->|"AuctionFactory truyền địa chỉ FjordPoints đã lưu vào tham số khởi tạo của FjordAuction trong createAuction khi tạo đấu giá mới."| nFjordPoints
  nFjordAuction -->|"FjordAuction nhận FjordPoints khi bid qua transferFrom và đốt số dư còn lại khi auctionEnd nếu totalBids khác 0."| nFjordPoints
  nFjordPoints -->|"onStaked chỉ cho địa chỉ staking gọi, sau đó checkDistribution và updatePendingPoints chạy trước thân hàm"| nFjordStaking
  nFjordPoints -->|"FjordPoints hiện thực onStaked và onUnstaked theo các chữ ký được khai báo trong IFjordPoints"| nIFjordPoints
  nFjordStaking -->|"FjordStaking lưu địa chỉ token FJO truyền vào constructor làm fjordToken bất biến và dùng địa chỉ này để chuyển FJO khi stake và unstake."| nFjordToken
  nFjordStaking -->|"FjordStaking gọi onStaked khi stake và stakeVested, và gọi onUnstaked khi unstake, unstakeVested và unstakeAll."| nIFjordPoints
  nFjordStaking -->|"FjordStaking khai báo kế thừa ISablierV2LockupRecipient và định nghĩa các hook onStreamWithdrawn, onStreamRenounced và onStreamCanceled. Các hook dùng onlySablier khi có thân hàm tương ứng. Mã không chứng minh Sablier thực sự gọi các hook."| nISablierRecipient
  nFjordStaking -->|"FjordStaking gọi isStream getAsset và transferFrom trên địa chỉ sablier được lưu với kiểu ISablierV2Lockup Mã được cung cấp không chứa contract SablierLockup riêng"| nSablierLockup
  nOwnerAccount -->|"Owner của AuctionFactory có thể gọi setOwner để đổi owner và createAuction để tạo đấu giá. setOwner từ chối địa chỉ zero. Hai hàm dùng onlyOwner nên caller khác owner bị revert NotOwner."| nAuctionFactory
  nOwnerAccount -->|"Owner của FjordPoints có thể gọi setStakingContract để đặt staking khác zero. Owner có thể gọi setPointsPerEpoch, hàm này chạy checkDistribution trước khi cập nhật và hoàn nguyên khi số điểm bằng zero."| nFjordPoints
  nOwnerAccount -->|"Owner của FjordStaking có thể gọi setRewardAdmin để đổi rewardAdmin và hàm từ chối địa chỉ zero. Owner cũng có thể gọi addAuthorizedSablierSender và removeAuthorizedSablierSender để thêm hoặc xóa địa chỉ gửi Sablier được ủy quyền."| nFjordStaking
  nRewardAdmin -->|"RewardAdmin có thể gọi addReward với số lượng khác zero. Hàm dùng onlyRewardAdmin, chuyển token từ msg.sender vào FjordStaking bằng safeTransferFrom, gọi _checkEpochRollover và phát RewardAdded."| nFjordStaking
  nRewardAdmin -->|"Địa chỉ được phép gọi addReward qua onlyRewardAdmin chuyển FJO từ msg.sender vào FjordStaking bằng safeTransferFrom sau khi _amount khác zero"| nFjordToken
  nSablierLockup -->|"onStreamCanceled chỉ tiếp nhận lời gọi có msg.sender bằng địa chỉ sablier qua onlySablier sau đó gọi _redeem và _unstakeVested. Mã không chứng minh Sablier thực sự gọi hook"| nFjordStaking
  nSablierLockup -->|"FjordStaking khai báo kế thừa ISablierV2LockupRecipient và triển khai onStreamWithdrawn onStreamRenounced và onStreamCanceled. Các hook này chỉ chấp nhận msg.sender là sablier qua onlySablier. onStreamWithdrawn và onStreamRenounced không có xử lý thân hàm. Mã không chứng minh Sablier thực sự gọi các hook"| nISablierRecipient
  nUser -->|"Người dùng gọi bid khi block.timestamp không lớn hơn auctionEndTime để chuyển FjordPoints qua transferFrom. Người dùng gọi unbid trong cùng điều kiện thời gian khi userBids khác zero và amount không vượt userBids để nhận FjordPoints qua transfer"| nFjordAuction
  nUser -->|"Người dùng gọi claimPoints. Hàm chạy checkDistribution và updatePendingPoints rồi mint pendingPoints cho msg.sender khi pendingPoints lớn hơn zero"| nFjordPoints
  nUser -->|"Người dùng gọi stake unstake và claimReward trên FjordStaking"| nFjordStaking
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | AuctionFactory tạo đấu giá mới và chỉ owner được gọi, owner của factory được đặt khi triển khai | 8, 9, 11 |
| FjordAuction | Hợp đồng FjordAuction nhận FjordPoints từ người gọi bid, đốt số dư FjordPoints khi auctionEnd có bid, phân phối token đấu giá qua claimTokens và chuyển token cho owner khi không có bid. | 3, 5, 6 |
| FjordPoints | FjordPoints cộng dồn điểm theo các khoảng một tuần cho người stake. onStaked và onUnstaked chỉ cho địa chỉ staking gọi, cập nhật điểm chờ trước khi thay đổi số stake, còn distributePoints cập nhật pointsPerToken theo số tuần đã qua. | 15, 21, 22, 23 |
| FjordStaking | Hợp đồng FjordStaking nhận FJO để stake. Hợp đồng tính phần thưởng theo epoch khi chuyển epoch. Hợp đồng nhận stream Sablier qua stakeVested | 40, 41, 48, 51, 56 |
| FjordToken | FjordToken kế thừa ERC20 và constructor gọi _mint cho msg.sender với 100_000_000 ether, tương ứng 100000000 token theo đơn vị 18 chữ số thập phân. | 55, 56 |
| IFjordPoints | IFjordPoints khai báo onStaked và onUnstaked với tham số user và amount. FjordPoints kế thừa giao diện này và định nghĩa hai hàm tương ứng. | 12, 21, 22, 57 |
| ISablierRecipient | FjordStaking kế thừa ISablierV2LockupRecipient và hiện thực các hook onStreamWithdrawn onStreamRenounced và onStreamCanceled. Mã được cung cấp chỉ chứng minh phần khai báo và hiện thực, chưa chứng minh Sablier gọi các hook. | 25, 52, 53, 54 |
| OwnerAccount | FjordPoints và FjordStaking gán owner bằng msg.sender trong constructor và cho phép đổi owner bằng setOwner với địa chỉ khác zero. Các hàm cấu hình tương ứng dùng onlyOwner. Danh tính thực tế của owner không quan sát được từ mã. | 13, 14, 18, 26, 27, 36 |
| RewardAdmin | FjordStaking gán rewardAdmin trong constructor và owner có thể đổi bằng setRewardAdmin. Chỉ msg.sender bằng rewardAdmin mới gọi được addReward qua onlyRewardAdmin. Danh tính thực tế của rewardAdmin không quan sát được từ mã. | 26, 28, 37, 50 |
| SablierLockup | FjordStaking lưu địa chỉ Sablier dưới kiểu ISablierV2Lockup và dùng giao diện này để đọc trạng thái stream và chuyển stream NFT trong xử lý stakeVested và unstakeVested | 26, 41, 43, 44 |
| User | Người dùng gọi stake unstake unstakeVested unstakeAll claimReward và completeClaimRequest trên FjordStaking, bid và unbid trên FjordAuction, và claimPoints trên FjordPoints | 3, 4, 6, 24, 40, 42, 43, 45, 46, 47 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | Lệnh new được thực hiện trong factory và constructor FjordAuction đặt owner bằng msg.sender, vì vậy trong lời gọi này msg.sender của constructor là factory | 2, 11 |
| AuctionFactory → FjordPoints | AuctionFactory truyền địa chỉ FjordPoints đã lưu vào tham số khởi tạo của FjordAuction trong createAuction khi tạo đấu giá mới. | 11 |
| FjordAuction → FjordPoints | FjordAuction nhận FjordPoints khi bid qua transferFrom và đốt số dư còn lại khi auctionEnd nếu totalBids khác 0. | 3, 5 |
| FjordPoints → FjordStaking | onStaked chỉ cho địa chỉ staking gọi, sau đó checkDistribution và updatePendingPoints chạy trước thân hàm | 16, 17, 21 |
| FjordPoints → IFjordPoints | FjordPoints hiện thực onStaked và onUnstaked theo các chữ ký được khai báo trong IFjordPoints | 21, 22, 57 |
| FjordStaking → FjordToken | FjordStaking lưu địa chỉ token FJO truyền vào constructor làm fjordToken bất biến và dùng địa chỉ này để chuyển FJO khi stake và unstake. | 25, 26, 40, 42, 56 |
| FjordStaking → IFjordPoints | FjordStaking gọi onStaked khi stake và stakeVested, và gọi onUnstaked khi unstake, unstakeVested và unstakeAll. | 21, 22, 40, 41, 42, 43, 44, 45 |
| FjordStaking → ISablierRecipient | FjordStaking khai báo kế thừa ISablierV2LockupRecipient và định nghĩa các hook onStreamWithdrawn, onStreamRenounced và onStreamCanceled. Các hook dùng onlySablier khi có thân hàm tương ứng. Mã không chứng minh Sablier thực sự gọi các hook. | 25, 31, 52, 53, 54 |
| FjordStaking → SablierLockup | FjordStaking gọi isStream getAsset và transferFrom trên địa chỉ sablier được lưu với kiểu ISablierV2Lockup Mã được cung cấp không chứa contract SablierLockup riêng | 26, 41, 44 |
| OwnerAccount → AuctionFactory | Owner của AuctionFactory có thể gọi setOwner để đổi owner và createAuction để tạo đấu giá. setOwner từ chối địa chỉ zero. Hai hàm dùng onlyOwner nên caller khác owner bị revert NotOwner. | 8, 9, 10, 11 |
| OwnerAccount → FjordPoints | Owner của FjordPoints có thể gọi setStakingContract để đặt staking khác zero. Owner có thể gọi setPointsPerEpoch, hàm này chạy checkDistribution trước khi cập nhật và hoàn nguyên khi số điểm bằng zero. | 17, 19, 20 |
| OwnerAccount → FjordStaking | Owner của FjordStaking có thể gọi setRewardAdmin để đổi rewardAdmin và hàm từ chối địa chỉ zero. Owner cũng có thể gọi addAuthorizedSablierSender và removeAuthorizedSablierSender để thêm hoặc xóa địa chỉ gửi Sablier được ủy quyền. | 37, 38, 39 |
| RewardAdmin → FjordStaking | RewardAdmin có thể gọi addReward với số lượng khác zero. Hàm dùng onlyRewardAdmin, chuyển token từ msg.sender vào FjordStaking bằng safeTransferFrom, gọi _checkEpochRollover và phát RewardAdded. | 28, 48, 50 |
| RewardAdmin → FjordToken | Địa chỉ được phép gọi addReward qua onlyRewardAdmin chuyển FJO từ msg.sender vào FjordStaking bằng safeTransferFrom sau khi _amount khác zero | 28, 50, 56 |
| SablierLockup → FjordStaking | onStreamCanceled chỉ tiếp nhận lời gọi có msg.sender bằng địa chỉ sablier qua onlySablier sau đó gọi _redeem và _unstakeVested. Mã không chứng minh Sablier thực sự gọi hook | 31, 44, 49, 54 |
| SablierLockup → ISablierRecipient | FjordStaking khai báo kế thừa ISablierV2LockupRecipient và triển khai onStreamWithdrawn onStreamRenounced và onStreamCanceled. Các hook này chỉ chấp nhận msg.sender là sablier qua onlySablier. onStreamWithdrawn và onStreamRenounced không có xử lý thân hàm. Mã không chứng minh Sablier thực sự gọi các hook | 25, 31, 52, 53, 54 |
| User → FjordAuction | Người dùng gọi bid khi block.timestamp không lớn hơn auctionEndTime để chuyển FjordPoints qua transferFrom. Người dùng gọi unbid trong cùng điều kiện thời gian khi userBids khác zero và amount không vượt userBids để nhận FjordPoints qua transfer | 3, 4 |
| User → FjordPoints | Người dùng gọi claimPoints. Hàm chạy checkDistribution và updatePendingPoints rồi mint pendingPoints cho msg.sender khi pendingPoints lớn hơn zero | 16, 17, 24 |
| User → FjordStaking | Người dùng gọi stake unstake và claimReward trên FjordStaking | 40, 42, 46 |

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
  nAuctionFactory -->|"AuctionFactory tạo hợp đồng FjordAuction mới bằng lệnh new có salt trong createAuction."| nFjordAuction
  nAuctionFactory -->|"AuctionFactory truyền địa chỉ FjordPoints sang FjordAuction khi tạo đấu giá. Biến fjordPoints của factory được gán trong constructor."| nFjordPoints
  nFjordAuction -->|"FjordAuction đốt toàn bộ FjordPoints còn lại của hợp đồng khi auctionEnd, chỉ khi totalBids khác 0."| nFjordPoints
  nFjordAuction -->|"Hàm bid nhận điểm từ người gọi qua fjordPoints.transferFrom khi block.timestamp không quá auctionEndTime. Nếu quá thời hạn hàm revert AuctionAlreadyEnded trước khi cập nhật bids và totalBids."| nFjordPoints
  nFjordAuction -->|"Hàm unbid trả điểm cho người gọi qua fjordPoints.transfer khi chưa quá thời hạn, khi người gọi có bid và amount không vượt số bid. Các điều kiện không hợp lệ đều revert."| nFjordPoints
  nFjordPoints -->|"onlyStaking yêu cầu msg.sender bằng địa chỉ staking và revert NotAuthorized khi không khớp, mã FjordPoints không chứng minh FjordStaking thực tế gọi các hàm này"| nFjordStaking
  nFjordStaking -->|"FjordStaking kiểm tra địa chỉ _fjordPoints khác zero và lưu địa chỉ đó qua tham chiếu kiểu IFjordPoints trong constructor"| nFjordPoints
  nFjordStaking -->|"FjordStaking chuyển FJO khi stake, unstake và nhận thưởng qua claimReward hoặc completeClaimRequest."| nFjordToken
  nFjordStaking -->|"FjordStaking gọi onStaked và onUnstaked trên points kiểu IFjordPoints tại các nhánh stake và unstake. IFjordPoints khai báo hai hàm này."| nIFjordPoints
  nFjordStaking -->|"FjordStaking kiểm tra stream và tài sản trong stakeVested bằng isStream isCold getSender và getAsset rồi chuyển NFT bằng transferFrom trong stakeVested và _unstakeVested khi rút toàn bộ"| nISablierV2Lockup
  nFjordStaking -->|"FjordStaking triển khai onStreamCanceled và onStreamWithdrawn từ ISablierV2LockupRecipient onStreamWithdrawn chỉ kiểm tra onlySablier và không đổi trạng thái Việc Sablier gọi các hook không được chứng minh trong mã này"| nISablierV2LockupRecipient
  nIFjordPoints -->|"FjordPoints kế thừa giao diện IFjordPoints và hiện thực hai hàm onStaked và onUnstaked. Các hàm này chỉ chấp nhận lời gọi khi msg.sender là địa chỉ staking."| nFjordPoints
  nISablierV2Lockup -->|"Các hook onStreamWithdrawn onStreamRenounced và onStreamCanceled chỉ chấp nhận lời gọi khi msg.sender là địa chỉ sablier qua onlySablier. Mã được cung cấp không chứng minh Sablier thực sự gọi các hook."| nISablierV2LockupRecipient
```

| Thành phần | Vai trò | Card |
|---|---|---|
| AuctionFactory | Owner gọi factory để tạo đấu giá mới, sau đó factory chuyển token đấu giá từ người gọi sang hợp đồng mới | 9, 11 |
| FjordAuction | Đấu giá dùng FjordPoints để đặt giá và đốt điểm khi kết thúc, chỉ đốt khi totalBids khác 0. | 3, 5 |
| FjordPoints | FjordPoints là token ERC20 nhận cập nhật stake qua onStaked và onUnstaked, các hàm này chạy checkDistribution để phân phối điểm theo các kỳ một tuần | 12, 17, 21, 22, 23 |
| FjordStaking | Hợp đồng FjordStaking gọi points onStaked khi stake và stakeVested. Hợp đồng gọi points onUnstaked khi unstake, unstakeVested và unstakeAll | 21, 22, 40, 41, 42, 43, 44, 45 |
| FjordToken | Khi triển khai, constructor FjordToken gọi _mint cho msg.sender với 100_000_000 ether, tương ứng 100000000 token theo đơn vị 18 chữ số thập phân. | 56 |
| IFjordPoints | IFjordPoints cung cấp giao diện để FjordStaking cập nhật điểm qua onStaked và onUnstaked. FjordStaking gọi onStaked khi stake và gọi onUnstaked trong các luồng unstake tương ứng. FjordPoints chỉ chấp nhận lời gọi khi msg.sender là staking. | 15, 21, 22, 40, 42, 43, 44, 45, 57 |
| ISablierV2Lockup | FjordStaking gọi tham chiếu sablier kiểu ISablierV2Lockup để đọc trạng thái stream và chuyển NFT. Địa chỉ sablier được lưu từ tham số constructor và được onlySablier dùng để kiểm tra các hook. | 26, 31, 41, 44 |
| ISablierV2LockupRecipient | Mã được cung cấp không chứa định nghĩa ISablierV2LockupRecipient. FjordStaking triển khai các hook onStreamWithdrawn onStreamRenounced và onStreamCanceled. Việc Sablier thực sự gọi các hook không quan sát được từ mã. | 25, 52, 53, 54 |

| Quan hệ | Mô tả | Card |
|---|---|---|
| AuctionFactory → FjordAuction | AuctionFactory tạo hợp đồng FjordAuction mới bằng lệnh new có salt trong createAuction. | 9, 11 |
| AuctionFactory → FjordPoints | AuctionFactory truyền địa chỉ FjordPoints sang FjordAuction khi tạo đấu giá. Biến fjordPoints của factory được gán trong constructor. | 8, 11 |
| FjordAuction → FjordPoints | FjordAuction đốt toàn bộ FjordPoints còn lại của hợp đồng khi auctionEnd, chỉ khi totalBids khác 0. | 5 |
| FjordAuction → FjordPoints | Hàm bid nhận điểm từ người gọi qua fjordPoints.transferFrom khi block.timestamp không quá auctionEndTime. Nếu quá thời hạn hàm revert AuctionAlreadyEnded trước khi cập nhật bids và totalBids. | 3 |
| FjordAuction → FjordPoints | Hàm unbid trả điểm cho người gọi qua fjordPoints.transfer khi chưa quá thời hạn, khi người gọi có bid và amount không vượt số bid. Các điều kiện không hợp lệ đều revert. | 4 |
| FjordPoints → FjordStaking | onlyStaking yêu cầu msg.sender bằng địa chỉ staking và revert NotAuthorized khi không khớp, mã FjordPoints không chứng minh FjordStaking thực tế gọi các hàm này | 15, 21, 22 |
| FjordStaking → FjordPoints | FjordStaking kiểm tra địa chỉ _fjordPoints khác zero và lưu địa chỉ đó qua tham chiếu kiểu IFjordPoints trong constructor | 26 |
| FjordStaking → FjordToken | FjordStaking chuyển FJO khi stake, unstake và nhận thưởng qua claimReward hoặc completeClaimRequest. | 40, 42, 46, 47, 56 |
| FjordStaking → IFjordPoints | FjordStaking gọi onStaked và onUnstaked trên points kiểu IFjordPoints tại các nhánh stake và unstake. IFjordPoints khai báo hai hàm này. | 21, 22, 25, 40, 41, 42, 44, 45, 57 |
| FjordStaking → ISablierV2Lockup | FjordStaking kiểm tra stream và tài sản trong stakeVested bằng isStream isCold getSender và getAsset rồi chuyển NFT bằng transferFrom trong stakeVested và _unstakeVested khi rút toàn bộ | 41, 44 |
| FjordStaking → ISablierV2LockupRecipient | FjordStaking triển khai onStreamCanceled và onStreamWithdrawn từ ISablierV2LockupRecipient onStreamWithdrawn chỉ kiểm tra onlySablier và không đổi trạng thái Việc Sablier gọi các hook không được chứng minh trong mã này | 25, 31, 52, 54 |
| IFjordPoints → FjordPoints | FjordPoints kế thừa giao diện IFjordPoints và hiện thực hai hàm onStaked và onUnstaked. Các hàm này chỉ chấp nhận lời gọi khi msg.sender là địa chỉ staking. | 12, 15, 21, 22, 57 |
| ISablierV2Lockup → ISablierV2LockupRecipient | Các hook onStreamWithdrawn onStreamRenounced và onStreamCanceled chỉ chấp nhận lời gọi khi msg.sender là địa chỉ sablier qua onlySablier. Mã được cung cấp không chứng minh Sablier thực sự gọi các hook. | 31, 52, 53, 54 |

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
