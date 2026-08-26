const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../draw-core.js");

test("定位无文本的抽奖 canvas", () => {
  const canvas = { tagName: "CANVAS" };
  assert.equal(core.findLotteryButton({ querySelector: () => canvas }), canvas);
  assert.equal(core.findLotteryButton({ querySelector: () => ({ tagName: "BUTTON" }) }), null);
});

test("从成功和失败弹窗判断抽奖结果", () => {
  assert.deepEqual(core.classifyOutcome("大转盘 恭喜本次抽奖获得: 魔力 5000 确认"), { type: "success", prize: "魔力 5000" });
  assert.equal(core.classifyOutcome("大转盘错误 憨豆不足 确认").type, "fatal");
  assert.equal(core.classifyOutcome("").type, "pending");
});

test("成功奖品按 2000 憨豆累计消耗，并兼容旧统计", () => {
  const migrated = core.normalizeStats({ totalCount: 3, prizes: { "魔力 100": 3 } });
  assert.equal(migrated.spentBeans, 6000);

  const next = core.recordPrize(migrated, "魔力 5000", "7800000.0");
  assert.equal(next.totalCount, 4);
  assert.equal(next.spentBeans, 8000);
  assert.equal(next.prizes["魔力 5000"], 1);
  assert.equal(next.lastBalance, "7800000.0");
  assert.deepEqual(core.emptyStats(), { totalCount: 0, spentBeans: 0, prizes: {}, lastPrize: "", lastBalance: null, updatedAt: 0 });
});

test("中奖憨豆会实时回补当前余额", () => {
  assert.equal(core.beanRewardFromPrize("憨豆 100"), 100);
  assert.equal(core.beanRewardFromPrize("魔力 5000"), 0);
  assert.equal(core.calculateBalance("7820069.0", "憨豆：100"), "7818169.0");
  assert.equal(core.calculateBalance("7820069.0", "魔力 5000"), "7818069.0");
  assert.equal(core.calculateBalance(core.calculateBalance("10000.0", "魔力 100"), "憨豆 100"), "6100.0");
});

test("运行中状态读取保留计算余额，空闲时读取页面余额", () => {
  assert.equal(core.balanceForStatus({ running: true, currentBalance: "7800.0", pageBalance: "9800.0" }), "7800.0");
  assert.equal(core.balanceForStatus({ running: false, currentBalance: "7800.0", pageBalance: "9800.0" }), "9800.0");
});

test("连续抽奖状态只在明确失败时停止", () => {
  assert.equal(core.getCycleAction({ running: true, outcome: "success" }), "record");
  assert.equal(core.getCycleAction({ running: true, outcome: "pending" }), "retry");
  assert.equal(core.getCycleAction({ running: true, outcome: "fatal" }), "stop");
  assert.equal(core.getCycleAction({ running: false, outcome: "success" }), "idle");
});
