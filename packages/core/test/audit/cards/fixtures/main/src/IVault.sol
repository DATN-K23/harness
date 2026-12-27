// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

interface IVault {
    /// Bỏ tiền vào — "}" trong chú thích không phải dấu đóng 🚀
    function deposit(uint256 amount) external;

    function owner() external view returns (address);
}
