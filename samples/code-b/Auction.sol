// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title An auction where nobody can block anybody else
contract Auction {
    address payable public immutable seller;
    uint256 public immutable endsAt;

    address public highestBidder;
    uint256 public highestBid;
    mapping(address => uint256) public refunds;
    bool private ended;

    event BidPlaced(address indexed bidder, uint256 amount);
    error BidTooLow(uint256 highest);
    error NotNow();

    constructor(uint256 duration) {
        seller = payable(msg.sender);
        endsAt = block.timestamp + duration;
    }

    function bid() external payable {
        if (block.timestamp >= endsAt) revert NotNow();
        if (msg.value <= highestBid) revert BidTooLow(highestBid);
        if (highestBidder != address(0)) refunds[highestBidder] += highestBid;
        (highestBidder, highestBid) = (msg.sender, msg.value);
        emit BidPlaced(msg.sender, msg.value);
    }

    function withdraw() external {
        uint256 amount = refunds[msg.sender];
        refunds[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "refund failed");
    }

    function end() external {
        if (block.timestamp < endsAt || ended) revert NotNow();
        ended = true;
        seller.transfer(highestBid);
    }
}
