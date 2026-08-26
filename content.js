const CORE = globalThis.HhanLuckyCore;
const state = { running: false, intervalMs: 7000, timer: null, balance: null, stopReason: null };

if (!CORE) throw new Error("HhanClub Lucky 核心脚本未加载");

function visibleText(element) {
  if (!element) return "";
  const style = getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden" || !element.getClientRects().length) return "";
  return CORE.cleanText(element.textContent);
}

function parseBalance(value) {
  const match = CORE.cleanText(value).match(/(?:^|\s)(\d[\d,]*(?:\.\d+)?)(?:\s|$)/);
  return match ? match[1].replace(/,/g, "") : null;
}

function readBalance() {
  const headerBalance = document.querySelector(".head-user .bean-number, .head-user [class*=bean-number]");
  const directBalance = parseBalance(visibleText(headerBalance));
  if (directBalance != null) return directBalance;

  const beanIcon = document.querySelector('img[src*="bean_icon"]');
  const header = beanIcon?.closest(".head-user") || beanIcon?.parentElement;
  const iconBalance = parseBalance(visibleText(header));
  if (iconBalance != null) return iconBalance;

  const candidates = [...document.querySelectorAll("body *")]
    .filter((element) => visibleText(element).includes("憨豆") && element.children.length <= 2)
    .map(visibleText);
  return parseBalance((candidates.sort((a, b) => a.length - b.length)[0] || "").replace(/^憨豆\s*/, ""));
}

function getDialogText() {
  return visibleText(document.querySelector("#open-window"));
}

function waitForOutcome(previousRecordCount) {
  return new Promise((resolve) => {
    const dialog = document.querySelector("#open-window");
    const recordContainer = document.querySelector("#lucky-details-table-info");
    let settled = false;
    let timeoutId;

    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      clearTimeout(timeoutId);
      resolve(outcome);
    };

    const inspect = () => {
      const dialogOutcome = CORE.classifyOutcome(getDialogText());
      if (dialogOutcome.type !== "pending") return finish(dialogOutcome);

      const records = document.querySelectorAll("#lucky-details-table-info .lucky-details-win");
      if (records.length > previousRecordCount) {
        const prize = CORE.cleanText(records[0]?.textContent);
        if (prize) return finish({ type: "success", prize });
      }
    };

    const observer = new MutationObserver(inspect);
    if (dialog) observer.observe(dialog, { attributes: true, attributeFilter: ["style"], childList: true, subtree: true });
    if (recordContainer) observer.observe(recordContainer, { childList: true, subtree: true });
    timeoutId = setTimeout(() => finish({ type: "pending" }), 35000);
  });
}

async function getStats() {
  const { stats = CORE.emptyStats() } = await chrome.storage.local.get("stats");
  return CORE.normalizeStats(stats);
}

async function updateStats(prize, balance) {
  const next = CORE.recordPrize(await getStats(), prize, balance);
  await chrome.storage.local.set({ stats: next, running: true });
  return next;
}

async function updateStoredBalance(balance) {
  const next = CORE.updateBalance(await getStats(), balance);
  await chrome.storage.local.set({ stats: next });
  return next;
}

async function notify(type, stats, message = null) {
  chrome.runtime.sendMessage({ type, payload: { stats, balance: state.balance, stopReason: message } }).catch(() => {});
}

function scheduleNext(delay = state.intervalMs) {
  if (state.running) state.timer = setTimeout(drawOnce, delay);
}

async function reportStatus(message) {
  await notify("DRAW_STATUS", await getStats(), message);
}

async function closeResultDialog() {
  const closeButton = document.querySelector("#open-window .tips button");
  if (!closeButton || !getDialogText()) return;
  closeButton.click();
  await new Promise((resolve) => setTimeout(resolve, 100));
}

async function correctBalanceAfterDraw(previousBalance) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const actualBalance = readBalance();
    if (actualBalance != null && actualBalance !== previousBalance) {
      state.balance = actualBalance;
      await notify("DRAW_BALANCE", await updateStoredBalance(actualBalance));
      return;
    }
  }
}

async function stop(reason) {
  state.running = false;
  state.stopReason = reason || null;
  clearTimeout(state.timer);
  await chrome.storage.local.set({ running: false });
  await notify("DRAW_STOPPED", await getStats(), state.stopReason);
}

async function drawOnce() {
  const button = CORE.findLotteryButton(document);
  if (!button) {
    await reportStatus("未找到抽奖按钮，正在等待页面加载");
    scheduleNext(1000);
    return;
  }

  state.balance = readBalance() ?? state.balance;
  if (state.balance != null) await updateStoredBalance(state.balance);
  const previousBalance = state.balance;
  const recordCount = document.querySelectorAll("#lucky-details-table-info .lucky-details-win").length;
  button.click();
  const outcome = await waitForOutcome(recordCount);
  const action = CORE.getCycleAction({ running: state.running, hasButton: Boolean(button), outcome: outcome.type });

  if (action === "idle") return;
  if (action === "stop") {
    await stop(outcome.message);
    return;
  }
  if (action === "retry") {
    state.balance = readBalance() ?? state.balance;
    if (state.balance != null) await updateStoredBalance(state.balance);
    await reportStatus("本轮结果未返回，将继续尝试");
    scheduleNext();
    return;
  }

  state.balance = CORE.calculateBalance(previousBalance, outcome.prize);
  const stats = await updateStats(outcome.prize, state.balance);
  await closeResultDialog();
  await notify("DRAW_PROGRESS", stats);
  correctBalanceAfterDraw(previousBalance);
  scheduleNext();
}

async function start(intervalMs) {
  if (state.running) return;
  state.running = true;
  state.intervalMs = Math.max(7000, Number(intervalMs) || 7000);
  state.stopReason = null;
  state.balance = readBalance();
  if (state.balance != null) await updateStoredBalance(state.balance);
  await chrome.storage.local.set({ running: true });
  drawOnce();
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "START_DRAWING") start(message.intervalMs).then(() => sendResponse({ ok: true }));
  else if (message.type === "STOP_DRAWING") stop("用户已停止").then(() => sendResponse({ ok: true }));
  else if (message.type === "REFRESH_BALANCE") {
    state.balance = readBalance();
    updateStoredBalance(state.balance).then(() => sendResponse({ ok: true, balance: state.balance }));
  } else if (message.type === "GET_STATUS") {
    state.balance = readBalance();
    sendResponse({ running: state.running, balance: state.balance, stopReason: state.stopReason });
  }
  return true;
});

state.balance = readBalance();
