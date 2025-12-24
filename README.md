# Crypto Blockchain (Backend + Frontend)

A simple blockchain demo with user accounts, sending transactions, mining blocks, a dashboard, a public history page, and a block explorer. The explorer can also show recent blocks from Ethereum mainnet via a JSON-RPC provider.

## Features
- Lightweight blockchain with mining rewards and transaction fees
- User signup/login with JWT auth and bcrypt passwords
- Dashboard: balance, history, send, mine, and realtime updates (SSE)
- Public History: view any wallet’s sent/received/reward entries
- Block Explorer: view local chain or Ethereum mainnet recent blocks
- Modern glassmorphism UI for all pages

## Tech Stack
- Backend: Node.js, Express, MongoDB (Mongoose), JWT, bcrypt
- Frontend: Plain HTML + JS + CSS (no framework)
- Optional: `ethers` for Ethereum RPC

## Repository Structure
```
backend/
  blockchain.js     # blockchain logic
  db.js             # Mongo connection
  server.js         # REST API + SSE + ETH routes
  models/           # Mongoose schemas
    Block.js
    User.js
  package.json
frontend/
  dashboard.html    # logged-in dashboard
  history.html      # public wallet history
  block-explorer.html
  login.html
  signup.html
  script.js         # frontend behaviors
  style.css         # glassmorphism theme
```

## Quick Start (Windows)
1) Install backend dependencies and run the server:
```powershell
cd D:\crypto-blockchain\backend
npm install
node server.js
```
The server starts at http://localhost:3000 and connects to MongoDB.

2) Open the frontend pages directly in your browser:
- `frontend/login.html` (start here)
- `frontend/signup.html`
- `frontend/dashboard.html`
- `frontend/history.html`
- `frontend/block-explorer.html`

Tip: You can also serve the `frontend/` folder with a simple static server if you prefer.

## Environment Configuration
Create `backend/.env` (copy from `backend/.env.example`) and adjust values:
- `JWT_SECRET`: set a strong secret (required for auth)
- `MONGO_URI`: change if not using local MongoDB
- `TX_FEE`: optional transaction fee (default 1)
- `ETH_RPC_URL`: optional Ethereum RPC (Infura/Alchemy recommended)

Example `.env`:
```
PORT=3000
JWT_SECRET=change-me
MONGO_URI=mongodb://127.0.0.1:27017/cryptoDB
TX_FEE=1
ETH_RPC_URL=https://mainnet.infura.io/v3/YOUR_KEY
```

## Using the App
- Signup → Login → Dashboard
- Dashboard shows your `Wallet` and `Balance`.
- Send:
  - To wallet: fill `Send to wallet` and leave `Or send to username` blank
  - To username: fill `Or send to username` and leave `Send to wallet` blank
  - Use `Amount > 0` and ensure recipient exists
- Mine Block: awards a mining reward and confirms pending transactions
- Transaction History (dashboard): filter by address in the input
- Public History (history.html): enter any wallet to see sent/received/rewards + a filtered recent list
- Recent (dashboard): shows only your own transactions (sent/received/rewards)

## Block Explorer
Open `frontend/block-explorer.html`:
- Buttons: `Local Chain` or `Ethereum Mainnet`
- Local: shows recent local blocks and their transactions
- Ethereum: shows recent ETH blocks via `/eth/blocks/recent`
  - Click a block to load top transactions via `/eth/block/:number?full=1&limit=25`
  - If the RPC is unavailable, you’ll see a friendly message

### Ethereum RPC Notes
- Public RPCs may rate-limit or be unstable; for best reliability use Infura/Alchemy
- Set `ETH_RPC_URL` in `backend/.env` to your provider endpoint
- The server will try a few public endpoints if `ETH_RPC_URL` is not set and cache the first that works

## API Overview (selected)
- `POST /signup` → { username, password }
- `POST /login` → returns `{ token, user }`
- `POST /transaction` (auth) → { from, to, toUsername?, amount }
- `POST /mine` (auth) → { miner }
- `GET /balance/:wallet` (auth)
- `GET /history/:wallet` (public)
- `GET /transactions` (public aggregate)
- `GET /chain` (public local chain)
- `GET /events` (SSE realtime: transactions/mining)
- `GET /eth/blocks/recent?count=10` (public)
- `GET /eth/block/:number?full=1&limit=25` (public)

## Troubleshooting
- 400 on `/transaction`:
  - Check recipient exists (wallet or username)
  - Ensure `amount > 0` and not sending to yourself
  - Balance must cover `amount + fee`
- ETH RPC errors:
  - Configure `ETH_RPC_URL` with a provider key (Infura/Alchemy)
  - Public endpoints can be slow or rate-limited; retry
- If frontend doesn’t reflect changes, hard-refresh the browser
- If backend logs an old error after edits, restart `node server.js`

## Security Notes
- Change `JWT_SECRET` in production
- Do not expose your RPC keys in the frontend; keep them server-side in `.env`
- This demo is not a production-grade wallet or node

## License
No specific license provided. Use at your own discretion for learning and demos.
