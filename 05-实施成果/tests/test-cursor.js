/* A2 游标持久化回归测试
   场景：发弹幕 -> 记录游标 -> 模拟刷新重进（内存游标归零）-> 只拉新消息，历史不重放。
   运行：node 05-实施成果/tests/test-cursor.js
*/
"use strict";
var pass = 0, fail = 0;
function ok(name, cond){ if(cond){ pass++; console.log("  ✓ " + name); } else { fail++; console.log("  ✗ " + name); } }

// 模拟浏览器 localStorage（含 key()/length，供 reset 使用）
var store = {};
var localStorage = {
  getItem: function(k){ return Object.prototype.hasOwnProperty.call(store,k) ? store[k] : null; },
  setItem: function(k,v){ store[k] = String(v); },
  removeItem: function(k){ delete store[k]; },
  get length(){ return Object.keys(store).length; },
  key: function(i){ return Object.keys(store)[i] || null; },
  clear: function(){ store = {}; }
};

// 复刻 classflow.js 的游标辅助逻辑（与其保持一致）
function cursorKey(room, kind){ return "cf_live_cursor_" + kind + "_" + (room || "ISAD"); }
function readCursor(room, kind){ var v = parseInt(localStorage.getItem(cursorKey(room,kind)),10); return v || 0; }
function writeCursor(room, kind, val){ localStorage.setItem(cursorKey(room,kind), String(val)); }

console.log("=== A2 游标持久化回归测试 ===");

// 模拟弹幕表（id 自增）
var danmaku = [
  {id:1, content:"欢迎", nickname:"甲", visible:true},
  {id:2, content:"第一弹", nickname:"乙", visible:true},
  {id:3, content:"第二弹", nickname:"丙", visible:true}
];
// 拉取：只返回 id > since
function fetchDanmaku(since){ return danmaku.filter(function(r){ return r.id > since; }); }

// --- 第一次进入：游标 0，拉全部历史 ---
var lastDm = 0;
var seenDm = {};
var first = fetchDanmaku(lastDm);
first.forEach(function(r){ lastDm = Math.max(lastDm, r.id); writeCursor("ISAD","dm",lastDm); seenDm[r.id]=true; });
ok("首次进入拉取 3 条历史弹幕", first.length === 3);
ok("游标推进到最大 id=3", lastDm === 3 && readCursor("ISAD","dm") === 3);

// --- 模拟刷新重进：内存游标与 seenDm 归零，从持久化恢复 ---
lastDm = 0; seenDm = {};
var room = "ISAD";
lastDm = Math.max(lastDm || 0, readCursor(room, "dm"));   // 关键恢复逻辑
var afterReenter = fetchDanmaku(lastDm);
ok("重进后游标恢复到 3（不归零）", lastDm === 3);
ok("重进后不再重放历史弹幕（拉到 0 条）", afterReenter.length === 0);

// --- 重进后新发一条弹幕 ---
danmaku.push({id:4, content:"新弹幕", nickname:"乙", visible:true});
var afterNew = fetchDanmaku(lastDm);
ok("重进后只拉到新发的 1 条", afterNew.length === 1 && afterNew[0].content === "新弹幕");
afterNew.forEach(function(r){ lastDm = Math.max(lastDm,r.id); writeCursor(room,"dm",lastDm); });

// --- 发完立即刷新（游标靠发送成功即时推进，而非等轮询）---
danmaku.push({id:5, content:"发完就刷新", nickname:"甲", visible:true});
// 模拟 sendLive：发送成功回传 id=5，立刻推进游标
lastDm = Math.max(lastDm || 0, 5); writeCursor(room,"dm",lastDm);
lastDm = 0; // 模拟刷新
lastDm = Math.max(lastDm || 0, readCursor(room,"dm"));
var afterQuickRefresh = fetchDanmaku(lastDm);
ok("发完立刻刷新也不重放该条", lastDm === 5 && afterQuickRefresh.length === 0);

// --- reset 清游标：模拟 resetLocalDemo 清空 cf_live_cursor_ 前缀 ---
Object.keys(store).forEach(function(k){ if(String(k).indexOf("cf_live_cursor_") === 0) delete store[k]; });
ok("清空数据后游标归零（新弹幕不会被当历史过滤）", readCursor("ISAD","dm") === 0);

console.log("\n结果: " + pass + " 通过, " + fail + " 失败");
process.exit(fail ? 1 : 0);
