// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

contract Windows {
    uint256 public x;

    function set(uint256 y) external {
        x = y;
    }
}
