const mongoose = require("mongoose");

const TransactionSchema = new mongoose.Schema({
  from: { type: String, default: null },
  to: { type: String, required: true },
  amount: { type: Number, required: true },
  fee: { type: Number, default: 0 }
}, { _id: false });

const BlockSchema = new mongoose.Schema({
  timestamp: { type: Number, required: true },
  transactions: { type: [TransactionSchema], default: [] },
  prevHash: { type: String, required: true },
  hash: { type: String, required: true },
  nonce: { type: Number, required: true }
});

module.exports = mongoose.model("Block", BlockSchema);