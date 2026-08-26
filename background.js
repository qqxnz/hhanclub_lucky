importScripts("background-core.js");

const BACKGROUND_CORE = globalThis.HhanLuckyBackgroundCore || {
  createPendingAction(mode, intervalMs = null) {
    return { mode, intervalMs, createdAt: Date.now() };
  },
  messageForPendingAction(action) {
    return action.mode === "start"
      ? { type: "START_DRAWING", intervalMs: action.intervalMs }
      : { type: "REFRESH_BALANCE" };
  },
  shouldHandleTabUpdate(action, changeInfo) {
    return Boolean(action) && changeInfo.status === "complete";
  }
};
const LUCKY_URL = "https://hhanclub.net/lucky.php";
const pendingKey = (tabId) => `pendingLuckyAction:${tabId}`;

async function findOrCreateLuckyTab(preferredTabId) {
  if (preferredTabId != null) {
    const preferred = await chrome.tabs.get(preferredTabId).catch(() => null);
    if (preferred?.url?.startsWith(LUCKY_URL)) return { tab: preferred, created: false };
  }

  const [existing] = await chrome.tabs.query({ url: LUCKY_URL });
  if (existing) return { tab: existing, created: false };
  return { tab: await chrome.tabs.create({ url: LUCKY_URL, active: true }), created: true };
}

async function sendToContentScript(tabId, message) {
  let lastError;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  throw lastError || new Error("抽奖页面脚本未加载");
}

async function schedulePageAction(mode, preferredTabId, intervalMs) {
  const { tab, created } = await findOrCreateLuckyTab(preferredTabId);
  const action = BACKGROUND_CORE.createPendingAction(mode, intervalMs);
  await chrome.storage.session.set({ [pendingKey(tab.id)]: action });
  await chrome.storage.local.set({ pendingAction: { mode, tabId: tab.id } });

  if (!created) await chrome.tabs.reload(tab.id);
  return { tabId: tab.id, created };
}

async function completePageAction(tabId) {
  const key = pendingKey(tabId);
  const { [key]: action } = await chrome.storage.session.get(key);
  if (!action) return;

  try {
    const result = await sendToContentScript(tabId, BACKGROUND_CORE.messageForPendingAction(action));
    await chrome.storage.session.remove(key);
    await chrome.storage.local.set({ pendingAction: null });
    chrome.runtime.sendMessage({ type: "BACKGROUND_PAGE_READY", payload: { mode: action.mode, ...result } }).catch(() => {});
  } catch (error) {
    await chrome.storage.local.set({ pendingAction: null, running: false });
    chrome.runtime.sendMessage({ type: "BACKGROUND_PAGE_ERROR", payload: { message: error.message } }).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "START_AFTER_RELOAD") {
    schedulePageAction("start", message.tabId, message.intervalMs)
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
  } else if (message.type === "REFRESH_BALANCE_PAGE") {
    schedulePageAction("refresh", message.tabId)
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
  } else if (message.type === "CANCEL_PENDING_START") {
    chrome.storage.session.remove(pendingKey(message.tabId)).then(() => chrome.storage.local.set({ pendingAction: null, running: false }))
      .then(() => sendResponse({ ok: true }));
  } else {
    return false;
  }
  return true;
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  const key = pendingKey(tabId);
  chrome.storage.session.get(key).then(({ [key]: action }) => {
    if (BACKGROUND_CORE.shouldHandleTabUpdate(action, changeInfo)) completePageAction(tabId);
  });
});
