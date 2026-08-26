const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../background-core.js");

test("后台待执行动作会生成正确的内容脚本消息", () => {
  const start = core.createPendingAction("start", 7000);
  assert.deepEqual(core.messageForPendingAction(start), { type: "START_DRAWING", intervalMs: 7000 });
  assert.deepEqual(core.messageForPendingAction(core.createPendingAction("refresh")), { type: "REFRESH_BALANCE" });
});

test("仅在页面加载完成时执行待处理动作", () => {
  const action = core.createPendingAction("refresh");
  assert.equal(core.shouldHandleTabUpdate(action, { status: "loading" }), false);
  assert.equal(core.shouldHandleTabUpdate(action, { status: "complete" }), true);
  assert.equal(core.shouldHandleTabUpdate(null, { status: "complete" }), false);
});
