// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import {Missing} from "not-shipped/Missing.sol";

function freeHelper(uint256 x) pure returns (uint256) {
    return x;
}

abstract contract Broken is Missing {
    enum Kind { A, B }
    struct Order { Kind kind; uint amount; }

    function(uint256) internal callback;

    constructor(address admin) Missing(admin) {}

    modifier only(uint256 id) {
        // function fake() external {}
        _;
    }

    function fill(Order calldata order, Missing other, uint[2] memory pair) external payable only(order.amount) outer returns (uint) {
        string memory text = "function fake2() {";
        return order.amount + bytes(text).length + pair[0];
    }

    function hook() internal virtual;

    fallback() external {}
}
