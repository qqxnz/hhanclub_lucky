(function attachDrawCore(root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HhanLuckyCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const DRAW_COST = 2000;

  function cleanText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function emptyStats() {
    return { totalCount: 0, spentBeans: 0, prizes: {}, lastPrize: "", lastBalance: null, updatedAt: 0 };
  }

  function normalizeStats(stats = {}) {
    const totalCount = Math.max(0, Number(stats.totalCount) || 0);
    const storedSpent = Number(stats.spentBeans);
    return {
      ...emptyStats(),
      ...stats,
      totalCount,
      spentBeans: Number.isFinite(storedSpent) ? Math.max(0, storedSpent) : totalCount * DRAW_COST,
      prizes: { ...(stats.prizes || {}) }
    };
  }

  function recordPrize(stats, prize, balance) {
    const next = normalizeStats(stats);
    next.totalCount += 1;
    next.spentBeans += DRAW_COST;
    next.prizes[prize] = (next.prizes[prize] || 0) + 1;
    next.lastPrize = prize;
    next.lastBalance = balance;
    next.updatedAt = Date.now();
    return next;
  }

  function updateBalance(stats, balance) {
    return { ...normalizeStats(stats), lastBalance: balance, updatedAt: Date.now() };
  }

  function beanRewardFromPrize(prize) {
    const match = cleanText(prize).match(/憨豆\s*[：:]?\s*([\d,]+(?:\.\d+)?)/);
    return match ? Number(match[1].replace(/,/g, "")) : 0;
  }

  function calculateBalance(balance, prize) {
    const source = String(balance || "").replace(/,/g, "");
    const current = Number(source);
    if (!Number.isFinite(current)) return balance;
    const next = current - DRAW_COST + beanRewardFromPrize(prize);
    const decimals = source.includes(".") ? source.split(".")[1].length : 0;
    return decimals ? next.toFixed(decimals) : String(next);
  }

  function balanceForStatus({ running, currentBalance, pageBalance }) {
    return running ? currentBalance : (pageBalance ?? currentBalance);
  }

  function classifyOutcome(value) {
    const text = cleanText(value);
    if (!text) return { type: "pending" };
    if (/错误|失败|不足|登录|重复点击|请先/.test(text)) return { type: "fatal", message: text.slice(0, 120) };

    const match = text.match(/恭喜(?:本次)?抽奖获得\s*[：:]\s*(.+?)(?:\s*(?:确认|取消))?$/);
    return match ? { type: "success", prize: cleanText(match[1]) } : { type: "pending" };
  }

  function findLotteryButton(documentObject) {
    const element = documentObject?.querySelector("#lotteryButton");
    return element?.tagName === "CANVAS" ? element : null;
  }

  function getCycleAction({ running, hasButton = true, outcome = "pending" }) {
    if (!running) return "idle";
    if (!hasButton || outcome === "pending") return "retry";
    if (outcome === "fatal") return "stop";
    return "record";
  }

  return { DRAW_COST, cleanText, emptyStats, normalizeStats, recordPrize, updateBalance, beanRewardFromPrize, calculateBalance, balanceForStatus, classifyOutcome, findLotteryButton, getCycleAction };
});
