const auth = JSON.parse(localStorage.getItem("auth"));
const authToken = auth?.token || null;
const currentUser = auth?.user || null;

function renderList(id, items) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = "";
  if (!items || items.length === 0) {
    const li = document.createElement("li");
    li.textContent = "No entries";
    el.appendChild(li);
    return;
  }
  for (const tx of items) {
    const li = document.createElement("li");
    const ts = new Date(tx.timestamp).toLocaleString();
    const prefix = tx.from ? `${tx.from} → ${tx.to}` : `Reward → ${tx.to}`;
    const conf = typeof tx.confirmations === "number" ? ` | conf: ${tx.confirmations}` : "";
    const fee = tx.fee ? ` | fee: ${tx.fee}` : "";
    li.textContent = `${ts} | ${prefix} | ${tx.amount}${fee}${conf}`;
    el.appendChild(li);
  }
}

async function loadRecentGlobal() {
  const el = document.getElementById("recentDashboard");
  if (!el) return;
  try {
    const res = await fetch('http://localhost:3000/transactions', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    el.innerHTML = '';
    const wallet = currentUser?.wallet;
    // Filter to only the current user's related transactions
    const items = (data.transactions || []).filter(tx => {
      if (!wallet) return false;
      const isRewardToUser = tx.type === 'reward' && tx.to === wallet;
      const involvesUser = tx.from === wallet || tx.to === wallet;
      return isRewardToUser || involvesUser;
    });
    if (items.length === 0) {
      const li = document.createElement('li');
      li.textContent = 'No entries';
      el.appendChild(li);
      return;
    }
    for (const tx of items) {
      const li = document.createElement('li');
      const ts = new Date(tx.timestamp).toLocaleString();
      const kind = tx.type === 'reward' ? 'Reward' : 'Transfer';
      const fee = tx.fee ? ` | fee: ${tx.fee}` : '';
      li.textContent = `${ts} | [${kind}] ${(tx.from || 'Reward')} → ${tx.to} | ${tx.amount}${fee} | block #${tx.blockIndex}`;
      el.appendChild(li);
    }
  } catch {}
}

async function loadHistory() {
  if (!currentUser) return;
  const sentEl = document.getElementById("sent");
  const receivedEl = document.getElementById("received");
  const rewardsEl = document.getElementById("rewards");
  if (!sentEl || !receivedEl || !rewardsEl) return;
  const res = await fetch(`http://localhost:3000/history/${currentUser.wallet}`, { headers: { "Authorization": `Bearer ${authToken}` } });
  const data = await res.json().catch(() => ({}));
  const filter = (document.getElementById("historyFilter")?.value || "").trim();
  const applyFilter = arr => (!filter ? arr : arr.filter(tx => (tx.from || "").includes(filter) || (tx.to || "").includes(filter)));
  renderList("sent", applyFilter(data.sent || []));
  renderList("received", applyFilter(data.received || []));
  renderList("rewards", applyFilter(data.rewards || []));
}

function logout() {
  localStorage.removeItem("auth");
  window.location = "login.html";
}
function setMessage(text, type = "info") {
  const msgEl = document.getElementById("msg");
  if (!msgEl) return;
  msgEl.textContent = text;
  msgEl.className = `message ${type}`;
}

async function signup() {
  const usernameInput = document.getElementById("user");
  const passwordInput = document.getElementById("pass");
  const res = await fetch("http://localhost:3000/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: usernameInput.value, password: passwordInput.value })
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    alert(data.message || "Signup successful");
    window.location = "login.html";
  } else {
    alert(data.message || "Signup failed");
  }
}

async function login() {
  const usernameInput = document.getElementById("user");
  const passwordInput = document.getElementById("pass");
  const res = await fetch("http://localhost:3000/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: usernameInput.value, password: passwordInput.value })
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    localStorage.setItem("auth", JSON.stringify(data));
    window.location = "dashboard.html";
  } else {
    setMessage(data.message || "Incorrect username or password", "error");
  }
}

if (currentUser) {
  const walletEl = document.getElementById("wallet");
  if (walletEl) {
    walletEl.innerText = "Wallet: " + currentUser.wallet;
    loadBalance();
    loadHistory();
    loadRecentGlobal();
  }
}

async function send() {
  const toEl = document.getElementById("to");
  const toUsernameEl = document.getElementById("toUsername");
  const amountEl = document.getElementById("amount");
  const res = await fetch("http://localhost:3000/transaction", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${authToken}` },
    body: JSON.stringify({
      from: currentUser.wallet,
      to: toEl.value,
      toUsername: toUsernameEl?.value || undefined,
      amount: Number(amountEl.value)
    })
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    setMessage(data.message || "Transaction added", "success");
    // Auto-mine to confirm and update balances
    const mineRes = await fetch("http://localhost:3000/mine", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${authToken}` },
      body: JSON.stringify({ miner: currentUser.wallet })
    });
    const mineData = await mineRes.json().catch(() => ({}));
    if (mineRes.ok) {
      setMessage(mineData.message || "Block mined", "success");
      loadBalance();
      loadHistory();
    } else {
      setMessage(mineData.message || "Mining failed", "error");
    }
  } else {
    setMessage(data.message || "Transaction failed", "error");
  }
}

// Real-time updates via SSE
try {
  const es = new EventSource("http://localhost:3000/events");
  es.onmessage = () => { loadBalance(); loadHistory(); loadRecentGlobal(); };
} catch {}

// Copy wallet to clipboard
document.addEventListener("DOMContentLoaded", () => {
  const walletEl = document.getElementById("wallet");
  if (walletEl) {
    const btn = document.createElement("button");
    btn.textContent = "Copy Wallet";
    btn.onclick = async () => {
      try { await navigator.clipboard.writeText(currentUser.wallet); setMessage("Wallet copied", "success"); }
      catch { setMessage("Copy failed", "error"); }
    };
    walletEl.after(btn);
  }
  const filterEl = document.getElementById("historyFilter");
  if (filterEl) filterEl.addEventListener("input", () => loadHistory());
});

async function mine() {
  const res = await fetch("http://localhost:3000/mine", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${authToken}` },
    body: JSON.stringify({ miner: currentUser.wallet })
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    setMessage(data.message || "Block mined", "success");
  } else {
    setMessage(data.message || "Mining failed", "error");
  }
  loadBalance();
  loadHistory();
}

async function loadBalance() {
  const res = await fetch(
    `http://localhost:3000/balance/${currentUser.wallet}`,
    { headers: { "Authorization": `Bearer ${authToken}` } }
  );
  const data = await res.json();
  const balanceEl = document.getElementById("balance");
  if (balanceEl) balanceEl.innerText = "Balance: " + data.balance;
}
