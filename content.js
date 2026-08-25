const state = { running: false, intervalMs: 7000, timer: null, balance: null, stopReason: null };
const DEFAULT_STATS = { totalCount: 0, prizes: {}, lastPrize: "", lastBalance: null, updatedAt: 0 };

function cleanText(value) { return String(value || "").replace(/\s+/g, " ").trim(); }

function visibleText(element) {
  if (!element || element.offsetParent === null) return "";
  return cleanText(element.textContent);
}

function readBalance() {
  const candidates = [...document.querySelectorAll("body *")]
    .filter((element) => visibleText(element).includes("憨豆") && element.children.length <= 2)
    .map(visibleText);
  const text = candidates.sort((a, b) => a.length - b.length)[0] || "";
  const match = text.match(/憨豆[^\d]*([\d,]+)/);
  return match ? match[1].replace(/,/g, "") : null;
}

function findDrawButton() {
  return document.querySelector("#lotteryButton, [id*=lotteryButton], button[name*=lottery], button");
}

function findResultText() {
  const selectors = [".layui-layer-content", ".modal-body", ".modal-content", ".swal2-html-container", "[role=dialog]"];
  for (const selector of selectors) {
    const text = [...document.querySelectorAll(selector)].map(visibleText).find((value) => value && !/不要重复点击/.test(value));
    if (text) return text;
  }
  return "";
}

async function waitForResult(previousText) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const text = findResultText();
    if (text && text !== previousText) return text;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return "";
}

function prizeFromText(text) {
  const cleaned = cleanText(text);
  if (!cleaned) return null;
  if (/不能|不足|失败|重复点击|登录|错误/.test(cleaned)) return null;
  const match = cleaned.match(/(?:恭喜|获得|奖品)[：: ]*(.+)/);
  return cleanText(match ? match[1] : cleaned).slice(0, 100) || null;
}

async function updateStats(prize, balance) {
  const { stats = DEFAULT_STATS } = await chrome.storage.local.get("stats");
  const next = { ...DEFAULT_STATS, ...stats, prizes: { ...(stats.prizes || {}) } };
  next.totalCount += 1;
  next.prizes[prize] = (next.prizes[prize] || 0) + 1;
  next.lastPrize = prize;
  next.lastBalance = balance;
  next.updatedAt = Date.now();
  await chrome.storage.local.set({ stats: next, running: true });
  return next;
}

async function notify(type, stats, stopReason = null) {
  const payload = { stats, balance: state.balance, stopReason };
  chrome.runtime.sendMessage({ type, payload }).catch(() => {});
}

async function stop(reason) {
  state.running = false;
  state.stopReason = reason || null;
  clearTimeout(state.timer);
  await chrome.storage.local.set({ running: false });
  const { stats = DEFAULT_STATS } = await chrome.storage.local.get("stats");
  await notify("DRAW_STOPPED", stats, state.stopReason);
}

async function drawOnce() {
  const button = findDrawButton();
  if (!button || button.disabled || button.getAttribute("aria-disabled") === "true") {
    await stop("抽奖按钮不可用，可能已经不能继续抽奖");
    return;
  }
  const previousText = findResultText();
  button.click();
  const resultText = await waitForResult(previousText);
  const balance = readBalance();
  if (/不要重复点击|不能|不足|登录|失败/.test(resultText)) {
    await stop(resultText.slice(0, 120));
    return;
  }
  const prize = prizeFromText(resultText);
  if (!prize) {
    await stop("未能识别抽奖结果，已停止以避免重复操作");
    return;
  }
  state.balance = balance;
  const stats = await updateStats(prize, balance);
  await notify("DRAW_PROGRESS", stats);
  if (state.running) state.timer = setTimeout(drawOnce, state.intervalMs);
}

async function start(intervalMs) {
  if (state.running) return;
  state.running = true;
  state.intervalMs = Math.max(7000, Number(intervalMs) || 7000);
  state.stopReason = null;
  await chrome.storage.local.set({ running: true });
  drawOnce();
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "START_DRAWING") start(message.intervalMs).then(() => sendResponse({ ok: true }));
  else if (message.type === "STOP_DRAWING") stop("用户已停止").then(() => sendResponse({ ok: true }));
  else if (message.type === "GET_STATUS") sendResponse({ running: state.running, balance: state.balance, stopReason: state.stopReason });
  return true;
});

state.balance = readBalance();
