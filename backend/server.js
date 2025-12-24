require("dotenv").config();
const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const { body, validationResult } = require("express-validator");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
require("./db");

const User = require("./models/User");
const Blockchain = require("./blockchain");
const Block = require("./models/Block");
const { ethers } = require("ethers");

const app = express();
app.use(cors());
app.use(express.json());
app.use(morgan("dev"));
// Disable ETag/304 and caching for API responses
app.set("etag", false);
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";
// Ethereum provider with robust fallback
const DEFAULT_ETH_RPC_URLS = [
  "https://ethereum.publicnode.com",
  "https://rpc.ankr.com/eth",
  "https://eth.llamarpc.com",
  "https://cloudflare-eth.com"
];
let ethProvider = null;
async function ensureEthProvider() {
  if (ethProvider) return ethProvider;
  const candidates = [process.env.ETH_RPC_URL, ...DEFAULT_ETH_RPC_URLS].filter(Boolean);
  for (const url of candidates) {
    try {
      const p = new ethers.JsonRpcProvider(url);
      await p.getBlockNumber();
      ethProvider = p;
      console.log("ETH RPC connected:", url);
      return ethProvider;
    } catch (e) {
      console.warn("ETH RPC failed:", url, (e && e.message) || e);
    }
  }
  throw new Error("No available ETH RPC endpoint");
}

// Simple in-memory cache with TTL to reduce RPC latency
const ethCache = {
  recent: { data: null, at: 0, ttlMs: 10000 },
  byNumber: new Map(), // number -> { data, at, ttlMs }
};

const loginLimiter = rateLimit({ windowMs: 60 * 1000, max: 10 });
const txLimiter = rateLimit({ windowMs: 60 * 1000, max: 30 });

function auth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token) return res.status(401).json({ message: "Unauthorized" });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch {
    return res.status(401).json({ message: "Invalid token" });
  }
}

const coin = new Blockchain();

async function loadChain() {
  try {
    const docs = await Block.find({}).sort({ timestamp: 1 }).lean();
    if (!docs || docs.length === 0) {
      // Persist current genesis block
      const genesis = coin.createGenesisBlock();
      coin.chain = [genesis];
      await new Block({
        timestamp: genesis.timestamp,
        transactions: genesis.transactions,
        prevHash: genesis.prevHash,
        hash: genesis.hash,
        nonce: genesis.nonce
      }).save();
      console.log("Genesis block persisted");
    } else {
      // Replace in-memory chain with persisted chain
      coin.chain = docs.map(b => ({
        timestamp: b.timestamp,
        transactions: b.transactions,
        prevHash: b.prevHash,
        hash: b.hash,
        nonce: b.nonce
      }));
      console.log(`Loaded ${coin.chain.length} blocks from DB`);
    }
        /* ========================
           Ethereum JSON-RPC routes
           ======================== */

        // Recent Ethereum blocks (headers only)
        app.get("/eth/blocks/recent", async (req, res) => {
          try {
            const provider = await ensureEthProvider();
            const count = Math.min(Number(req.query.count || 10), 50);
            const now = Date.now();
            if (ethCache.recent.data && now - ethCache.recent.at < ethCache.recent.ttlMs) {
              return res.json(ethCache.recent.data);
            }
            const latestNumber = await provider.getBlockNumber();
            const blocks = [];
            for (let i = 0; i < count; i++) {
              const num = latestNumber - i;
              const b = await provider.getBlock(num);
              if (!b) continue;
              blocks.push({
                number: b.number,
                timestamp: b.timestamp,
                hash: b.hash,
                parentHash: b.parentHash,
                txCount: Array.isArray(b.transactions) ? b.transactions.length : 0
              });
            }
            const payload = { latest: latestNumber, blocks };
            ethCache.recent.data = payload; ethCache.recent.at = now;
            res.json(payload);
          } catch (e) {
            console.error("ETH recent blocks error", e);
            res.status(500).json({ message: "Failed to fetch Ethereum blocks" });
          }
        });

        // Single Ethereum block; optional full transactions via ?full=1&limit=25
        app.get("/eth/block/:number", async (req, res) => {
          try {
            const provider = await ensureEthProvider();
            const num = Number(req.params.number);
            const full = String(req.query.full || "0") === "1";
            const limit = Math.min(Number(req.query.limit || 25), 100);
            const now = Date.now();
            const cached = ethCache.byNumber.get(num);
            let block;
            if (cached && now - cached.at < (cached.ttlMs || 15000) && (!full || cached.full)) {
              block = cached.block;
            } else {
                // ethers v6: use getBlock(number, includeTransactions)
                block = await provider.getBlock(num, full);
              ethCache.byNumber.set(num, { block, at: now, ttlMs: 15000, full });
            }
            if (!block) return res.status(404).json({ message: "Block not found" });
            let transactions = [];
            if (full) {
              transactions = (block.transactions || []).slice(0, limit).map(tx => ({
                hash: tx.hash,
                from: tx.from,
                to: tx.to,
                valueWei: tx.value?.toString?.() || String(tx.value || "0"),
                nonce: tx.nonce
              }));
            } else {
              transactions = (block.transactions || []).slice(0, limit);
            }
            res.json({
              number: block.number,
              timestamp: block.timestamp,
              hash: block.hash,
              parentHash: block.parentHash,
              txCount: Array.isArray(block.transactions) ? block.transactions.length : 0,
              transactions
            });
          } catch (e) {
            console.error("ETH block error", e);
            res.status(500).json({ message: "Failed to fetch block" });
          }
        });
  } catch (e) {
    console.error("Failed to load chain from DB", e);
  }
}

function createWallet() {
  return "WALLET_" + Math.random().toString(36).substring(2, 12);
}

/* SIGNUP */
app.post("/signup",
  body("username").isString().isLength({ min: 3 }),
  body("password").isString().isLength({ min: 6 }),
  async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: "Invalid input", errors: errors.array() });
    }
    const wallet = createWallet();
    const hash = await bcrypt.hash(req.body.password, 10);
    const user = new User({ username: req.body.username, password: hash, wallet });
    await user.save();
    res.json({ message: "Signup successful" });
  } catch (err) {
    if (err && (err.code === 11000 || err.name === "MongoServerError")) {
      return res.status(400).json({ message: "User already exists" });
    }
    console.error("Signup error:", err);
    return res.status(500).json({ message: "Signup failed" });
  }
});

/* LOGIN */
app.post("/login", loginLimiter, async (req, res) => {
  const { username, password } = req.body || {};
  const user = await User.findOne({ username });
  if (!user) return res.status(401).json({ message: "Invalid login" });
  let ok = false;
  // Detect hashed vs legacy plaintext password
  if (typeof user.password === "string" && user.password.startsWith("$2")) {
    ok = await bcrypt.compare(password, user.password);
  } else {
    ok = password === user.password;
    if (ok) {
      // Migrate legacy plaintext password to bcrypt
      try {
        const newHash = await bcrypt.hash(password, 10);
        user.password = newHash;
        await user.save();
      } catch (e) {
        console.warn("Password migration failed", e);
      }
    }
  }
  if (!ok) return res.status(401).json({ message: "Invalid login" });
  const token = jwt.sign({ id: user._id, wallet: user.wallet, username: user.username }, JWT_SECRET, { expiresIn: "2h" });
  res.json({ token, user: { username: user.username, wallet: user.wallet } });
});

/* TRANSACTION */
app.post("/transaction", auth, txLimiter,
  body("amount").isNumeric(),
  async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: "Invalid input", errors: errors.array() });
    }
    const { from, to, toUsername, amount } = req.body || {};
    if (!from || !to || typeof amount !== "number") {
      return res.status(400).json({ message: "Invalid transaction payload" });
    }
    if (amount <= 0) {
      return res.status(400).json({ message: "Amount must be greater than 0" });
    }
    if (from === to) {
      return res.status(400).json({ message: "Sender and recipient cannot be the same" });
    }

    const sender = await User.findOne({ wallet: from });
    let recipient = await User.findOne({ wallet: to });
    if (!recipient && toUsername) {
      recipient = await User.findOne({ username: toUsername });
    }
    if (!sender) {
      return res.status(400).json({ message: "Sender wallet not found" });
    }
    if (!recipient) {
      return res.status(400).json({ message: "Recipient wallet not found" });
    }

    const currentBalance = coin.getBalance(from);
    // Optional: include pending outgoing transactions in availability check
    const pendingOutgoing = coin.pendingTransactions
      .filter(t => t.from === from)
      .reduce((sum, t) => sum + t.amount, 0);
    const fee = Number(process.env.TX_FEE || 1);
    const available = currentBalance - pendingOutgoing;

    if (available < amount + fee) {
      return res.status(400).json({ message: "Insufficient balance" });
    }

    coin.createTransaction({ from, to: recipient.wallet, amount, fee });
    sseBroadcast({ type: "transaction", from, to: recipient.wallet, amount, fee });
    return res.json({ message: "Transaction added. Mine to confirm.", fee });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to add transaction" });
  }
});

/* MINE */
app.post("/mine", auth, txLimiter, async (req, res) => {
  try {
    coin.minePendingTransactions(req.body.miner);
    const latest = coin.getLatestBlock();
    await new Block({
      timestamp: latest.timestamp,
      transactions: latest.transactions,
      prevHash: latest.prevHash,
      hash: latest.hash,
      nonce: latest.nonce
    }).save();
    sseBroadcast({ type: "mine", miner: req.body.miner });
    res.json({ message: "Block mined" });
  } catch (e) {
    console.error("Persist mined block failed", e);
    res.status(500).json({ message: "Mining persistence failed" });
  }
});

/* BALANCE */
app.get("/balance/:wallet", auth, (req, res) => {
  res.json({ balance: coin.getBalance(req.params.wallet) });
});

/* HISTORY (public) */
app.get("/history/:wallet", (req, res) => {
  const wallet = req.params.wallet;
  const sent = [];
  const received = [];
  const rewards = [];

  for (const block of coin.chain) {
    for (const tx of block.transactions) {
      const from = tx.from ?? tx.from;
      const to = tx.to;
      const amount = tx.amount;
      const fee = tx.fee || 0;
      const confirmations = coin.chain.length - coin.chain.indexOf(block) - 1;
      const entry = { from, to, amount, fee, timestamp: block.timestamp, confirmations };

      if (from === wallet) sent.push(entry);
      if (to === wallet && from !== null && from !== undefined) received.push(entry);
      if (to === wallet && (from === null || from === undefined)) rewards.push(entry);
    }
  }

  res.json({ sent, received, rewards });
});

/* TRANSACTIONS (public, global) */
app.get("/transactions", (req, res) => {
  const all = [];
  for (let i = 0; i < coin.chain.length; i++) {
    const block = coin.chain[i];
    for (const tx of block.transactions) {
      const from = tx.from ?? tx.from;
      const to = tx.to;
      const amount = tx.amount;
      const fee = tx.fee || 0;
      const isReward = (from === null || from === undefined);
      all.push({
        from: isReward ? null : from,
        to,
        amount,
        fee,
        timestamp: block.timestamp,
        blockIndex: i,
        prevHash: block.prevHash,
        hash: block.hash,
        type: isReward ? "reward" : "transfer"
      });
    }
  }
  res.json({ transactions: all });
});

/* BLOCKCHAIN */
app.get("/chain", (req, res) => {
  res.json(coin.chain);
});

/* HEALTH */
app.get("/health", async (req, res) => {
  const mongoOk = !!require("mongoose").connection.readyState;
  res.json({ mongo: mongoOk ? "ok" : "down", blocks: coin.chain.length });
});

/* SSE */
const clients = new Set();
app.get("/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  res.write(`data: ${JSON.stringify({ type: "hello" })}\n\n`);
  clients.add(res);
  req.on("close", () => clients.delete(res));
});

function sseBroadcast(payload) {
  for (const res of clients) {
    try { res.write(`data: ${JSON.stringify(payload)}\n\n`); } catch {}
  }
}

loadChain().then(() =>
  app.listen(PORT, () =>
    console.log(`Server running at http://localhost:${PORT}`)
  )
);
