(function attachBackgroundCore(root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.HhanLuckyBackgroundCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  function createPendingAction(mode, intervalMs = null) {
    return { mode, intervalMs, createdAt: Date.now() };
  }

  function messageForPendingAction(action) {
    return action.mode === "start"
      ? { type: "START_DRAWING", intervalMs: action.intervalMs }
      : { type: "REFRESH_BALANCE" };
  }

  function shouldHandleTabUpdate(action, changeInfo) {
    return Boolean(action) && changeInfo.status === "complete";
  }

  return { createPendingAction, messageForPendingAction, shouldHandleTabUpdate };
});
