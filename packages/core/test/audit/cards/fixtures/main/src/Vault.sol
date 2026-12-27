// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import {Guarded} from "dep/Dep.sol";
import {IVault} from "./IVault.sol";

/// Chữ có dấu và emoji 🚀 đứng trước mọi vị trí byte.
library Positions {
    struct Position {
        uint128 amount;
        address owner;
    }

    function reset(Position storage self) internal {
        self.amount = 0;
    }

    function weigh(mapping(address => uint256) storage weights, address who) internal view returns (uint256) {
        return weights[who];
    }
}

abstract contract Owned {
    address public owner;

    constructor() {
        owner = msg.sender;
    }

    modifier onlyOwner() virtual {
        require(msg.sender == owner, "}{");
        _;
    }
}

contract Vault is Owned, Guarded {
    using Positions for Positions.Position;

    uint256 public constant FEE = 3;
    mapping(address => Positions.Position) internal positions;
    mapping(address => uint256) internal weights;

    constructor() Owned() {}

    uint256 public total;

    function deposit(uint256 amount) external guarded {
        _deposit(msg.sender, amount);
    }

    function deposit(Positions.Position calldata position, IVault from) external onlyOwner guarded {
        from.deposit(position.amount);
        _deposit(position.owner, position.amount);
    }

    function _deposit(address who, uint256 amount) internal {
        Positions.Position storage position = positions[who];
        position.amount += uint128(amount);
        total += amount;
    }

    function close() external {
        positions[msg.sender].reset();
    }

    function weight(address who) external view returns (uint256) {
        return Positions.weigh(weights, who) + FEE;
    }

    function raw() external view returns (uint256 value) {
        assembly {
            value := sload(total.slot)
        }
    }

    receive() external payable {}
}
