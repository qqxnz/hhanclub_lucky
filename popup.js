const DRAW_COST = 2000;
const DEFAULT_STATS = { totalCount: 0, spentBeans: 0, prizes: {}, lastPrize: "", lastBalance: null, updatedAt: 0 };

const $ = (id) => document.getElementById(id);

function renderStats(stats) {
  const source = stats || {};
  const normalized = { ...DEFAULT_STATS, ...source };
  const totalCount = Number(normalized.totalCount) || 0;
  const spentBeans = source.spentBeans == null ? totalCount * DRAW_COST : normalized.spentBeans;
  $("total").textContent = totalCount;
  $("spent").textContent = spentBeans;
  $("lastPrize").textContent = normalized.lastPrize || "--";
  $("balance").textContent = normalized.lastBalance ?? "--";
  $("updatedAt").textContent = normalized.updatedAt ? new Date(normalized.updatedAt).toLocaleTimeString() : "";

  const entries = Object.entries(normalized.prizes || {}).sort((a, b) => b[1] - a[1]);
  $("prizes").innerHTML = entries.length
    ? entries.map(([name, count]) => `<li><span>${escapeHtml(name)}</span><span class="count">${count}</span></li>`).join("")
    : '<li class="empty">暂无统计</li>';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function sendToPage(message) {
  const tab = await getActiveTab();
  if (!tab?.id || !tab.url?.startsWith("https://hhanclub.net/lucky.php")) {
    throw new Error("请先打开 https://hhanclub.net/lucky.php");
  }
  return chrome.tabs.sendMessage(tab.id, message);
}

async function refreshBalance() {
  const button = $("refreshBalance");
  button.disabled = true;
  button.textContent = "刷新中...";
  try {
    const status = await sendToPage({ type: "REFRESH_BALANCE" });
    if (!status) throw new Error("请刷新抽奖页面后再试");
    if (status.balance == null) throw new Error("未读取到页面余额");
    $("balance").textContent = status.balance;
    $("message").textContent = "余额已刷新";
  } catch (error) {
    const message = error.message || "余额刷新失败";
    $("message").textContent = /message port closed|Receiving end does not exist/i.test(message)
      ? "请刷新抽奖页面后再试"
      : message;
  } finally {
    button.disabled = false;
    button.textContent = "刷新余额";
  }
}

async function refresh() {
  const data = await chrome.storage.local.get({ stats: DEFAULT_STATS, running: false });
  renderStats(data.stats);
  $("start").disabled = data.running;
  $("stop").disabled = !data.running;
  try {
    const status = await sendToPage({ type: "GET_STATUS" });
    $("pageStatus").textContent = status.running ? "正在自动抽奖" : "抽奖页面已就绪";
    if (status.balance != null) $("balance").textContent = status.balance;
  } catch (error) {
    $("pageStatus").textContent = error.message;
    $("start").disabled = true;
    $("stop").disabled = true;
  }
}

$("refreshBalance").addEventListener("click", refreshBalance);

$("start").addEventListener("click", async () => {
  const intervalMs = Math.max(7, Number($("interval").value) || 7) * 1000;
  try {
    await sendToPage({ type: "START_DRAWING", intervalMs });
    $("message").textContent = "已开始自动抽奖";
    await refresh();
  } catch (error) { $("message").textContent = error.message; }
});

$("stop").addEventListener("click", async () => {
  try { await sendToPage({ type: "STOP_DRAWING" }); await refresh(); }
  catch (error) { $("message").textContent = error.message; }
});

$("clear").addEventListener("click", async () => {
  await chrome.storage.local.set({ stats: { ...DEFAULT_STATS, prizes: {} } });
  $("message").textContent = "统计已清空";
  await refresh();
});

chrome.runtime.onMessage.addListener((message) => {
  if (["DRAW_PROGRESS", "DRAW_STOPPED", "DRAW_STATUS"].includes(message.type)) {
    renderStats(message.payload.stats);
    $("balance").textContent = message.payload.balance ?? "--";
    $("message").textContent = message.payload.stopReason || (message.type === "DRAW_STOPPED" ? "自动抽奖已停止" : "");
    refresh();
  }
});

refresh();
