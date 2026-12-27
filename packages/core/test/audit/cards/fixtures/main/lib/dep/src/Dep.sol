// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

abstract contract Guarded {
    uint256 internal entered;

    modifier guarded() {
        require(entered == 0);
        entered = 1;
        _;
        entered = 0;
    }
}
