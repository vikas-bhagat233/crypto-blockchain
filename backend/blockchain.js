const SHA256 = require("crypto-js/sha256");

class Transaction {
  constructor(from, to, amount) {
    this.from = from;
    this.to = to;
    this.amount = amount;
  }
}

class Block {
  constructor(timestamp, transactions, prevHash = "") {
    this.timestamp = timestamp;
    this.transactions = transactions;
    this.prevHash = prevHash;
    this.hash = this.calculateHash();
    this.nonce = 0;
  }

  calculateHash() {
    return SHA256(
      this.prevHash +
      this.timestamp +
      JSON.stringify(this.transactions) +
      this.nonce
    ).toString();
  }

  mineBlock(difficulty) {
    while (this.hash.substring(0, difficulty) !== "0".repeat(difficulty)) {
      this.nonce++;
      this.hash = this.calculateHash();
    }
  }
}

class Blockchain {
  constructor() {
    this.chain = [this.createGenesisBlock()];
    this.pendingTransactions = [];
    this.difficulty = Number(process.env.DIFFICULTY || 2);
    this.reward = Number(process.env.REWARD || 50);
  }

  createGenesisBlock() {
    return new Block(Date.now(), [], "0");
  }

  getLatestBlock() {
    return this.chain[this.chain.length - 1];
  }

  createTransaction(tx) {
    this.pendingTransactions.push(tx);
  }

  minePendingTransactions(minerWallet) {
    // collect fees from pending transactions
    const totalFees = this.pendingTransactions.reduce((sum, t) => sum + (t.fee || 0), 0);
    this.pendingTransactions.push(
      new Transaction(null, minerWallet, this.reward + totalFees)
    );

    const block = new Block(
      Date.now(),
      this.pendingTransactions,
      this.getLatestBlock().hash
    );

    block.mineBlock(this.difficulty);
    this.chain.push(block);
    this.pendingTransactions = [];
  }

  getBalance(wallet) {
    let balance = 0;
    for (const block of this.chain) {
      for (const tx of block.transactions) {
        if (tx.from === wallet) balance -= tx.amount;
        if (tx.to === wallet) balance += tx.amount;
      }
    }
    return balance;
  }
}

module.exports = Blockchain;
