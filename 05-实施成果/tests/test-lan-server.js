/* ===========================================================
   端到端测试：教师端局域网服务器 + 多客户端互通
   -----------------------------------------------------------
   本脚本自行启动 server.js（随机端口），用 Node fetch 模拟
   教师端 / 同学A / 同学B 三个客户端，验证：
   1) 服务器健康与静态托管
   2) 弹幕跨客户端互通、增量拉取、limit、隐藏
   3) 题目发布/撤回跨客户端可见
   4) 答卷提交/统计、非法作答拒绝、每人每题仅限一次
   5) reset 清空且保留 seq
   6) 前端数据层 classflow-cloud.js 的导出契约与摘要校验
   运行：node 05-实施成果/tests/test-lan-server.js
   =========================================================== */
"use strict";

var assert = require("assert");
var path = require("path");
var http = require("http");
var fs = require("fs");
var cp = require("child_process");

var ROOT = path.resolve(__dirname, "../..");
var PORT = 8170 + Math.floor(Math.random() * 200);
var BASE = "http://127.0.0.1:" + PORT;
var DATA_FILE = path.join(require("os").tmpdir(), "classflow-e2e-" + PORT + ".json");
var pass = 0, fail = 0;
function ok(name, fn){
  return Promise.resolve().then(fn).then(function(){
    pass++; console.log("  ✓ " + name);
  }, function(e){
    fail++; console.log("  ✗ " + name + " → " + (e && e.message ? e.message : e));
  });
}
function post(p, body){
  return fetch(BASE + p, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body||{})})
    .then(function(r){ return r.json(); });
}
function get(p){
  return fetch(BASE + p).then(function(r){ return r.json(); });
}
function waitServer(){
  var tries = 0;
  return new Promise(function(resolve, reject){
    (function tick(){
      get("/api/health").then(function(j){ if(j && j.ok) return resolve(); retry(); }, retry);
      function retry(){ if(++tries > 40) return reject(new Error("服务器启动超时")); setTimeout(tick, 150); }
    })();
  });
}

/* 在 Node 中加载浏览器数据层：注入最小 window/document/localStorage/location */
function loadCloud(){
  var store = {};
  global.window = {};
  global.document = { addEventListener:function(){}, removeEventListener:function(){}, visibilityState:"visible" };
  global.localStorage = {
    getItem:function(k){ return Object.prototype.hasOwnProperty.call(store,k) ? store[k] : null; },
    setItem:function(k,v){ store[k] = String(v); },
    removeItem:function(k){ delete store[k]; }
  };
  global.location = { protocol:"http:", origin:BASE, search:"" };
  var code = fs.readFileSync(path.join(ROOT, "classflow-cloud.js"), "utf8");
  (new Function(code))();
  return global.window.ClassFlowCloud;
}

var child = null;
function cleanup(){
  if(child){ try{ child.kill("SIGTERM"); }catch(e){} child = null; }
  try{ fs.unlinkSync(DATA_FILE); }catch(e){}
}

(async function(){
  console.log("=== 端到端测试：局域网服务器 + 多客户端互通 ===\n");
  // 使用独立临时数据文件，绝不触碰项目根目录的 server-data.json（避免演示 seq 归零）
  try{ fs.unlinkSync(DATA_FILE); }catch(e){}
  child = cp.spawn(process.execPath, [path.join(ROOT, "server.js")], {
    cwd: ROOT, env: Object.assign({}, process.env, {PORT:String(PORT), CLASSFLOW_DATA_FILE:DATA_FILE}), stdio:"ignore"
  });
  await waitServer();

  await ok("1. 服务器健康检查 ok=true 且含 seq（供前端游标自愈）", async function(){
    var j = await get("/api/health");
    assert.strictEqual(j.ok, true);
    assert.strictEqual(j.service, "ClassFlow LAN Server");
    assert.strictEqual(typeof j.seq, "number");
  });

  await ok("2. 静态托管首页返回 HTML", async function(){
    var r = await fetch(BASE + "/index.html");
    var t = await r.text();
    assert.strictEqual(r.status, 200);
    assert.ok(t.indexOf("<html") >= 0);
  });

  await ok("3. 同学A发弹幕 → 教师端能拉到（跨客户端互通）", async function(){
    var s = await post("/api/danmaku", {room:"ISAD", content:"同学甲的弹幕", nickname:"同学甲"});
    assert.strictEqual(s.ok, true);
    var j = await get("/api/danmaku?room=ISAD&since=0");
    assert.ok(j.data.some(function(r){ return r.content === "同学甲的弹幕" && r.nickname === "同学甲"; }));
  });

  await ok("4. 增量拉取：since 只返回更大的 id", async function(){
    var all = await get("/api/danmaku?room=ISAD&since=0");
    var maxId = Math.max.apply(null, all.data.map(function(r){ return r.id; }));
    var s = await post("/api/danmaku", {room:"ISAD", content:"新弹幕", nickname:"同学乙"});
    var newer = await get("/api/danmaku?room=ISAD&since=" + maxId);
    assert.ok(newer.data.length >= 1);
    assert.ok(newer.data.every(function(r){ return r.id > maxId; }));
  });

  await ok("5. limit 限制返回条数", async function(){
    var j = await get("/api/danmaku?room=ISAD&since=0&limit=1");
    assert.strictEqual(j.data.length, 1);
  });

  await ok("6. 隐藏弹幕 visible=false", async function(){
    var s = await post("/api/danmaku", {room:"ISAD", content:"要隐藏", nickname:"同学甲"});
    var id = s.data[0].id;
    await post("/api/danmaku/hide", {id:id});
    var j = await get("/api/danmaku?room=ISAD&since=0");
    var row = j.data.filter(function(r){ return r.id === id; })[0];
    assert.strictEqual(row.visible, false);
  });

  await ok("7. 房间隔离：不同课堂号互不串", async function(){
    await post("/api/danmaku", {room:"OTHER", content:"别的课堂", nickname:"外部"});
    var j = await get("/api/danmaku?room=ISAD&since=0");
    assert.ok(j.data.every(function(r){ return r.room === "ISAD"; }));
  });

  await ok("8. 教师发题 → 同学端能拉到", async function(){
    var s = await post("/api/questions", {room:"ISAD", stem:"分析阶段产出？", options:["需求规格说明书","代码","用例","部署"], answer_index:0});
    assert.strictEqual(s.ok, true);
    var j = await get("/api/questions?room=ISAD&since=0");
    assert.ok(j.data.some(function(r){ return r.stem === "分析阶段产出？"; }));
    var opts = JSON.parse(j.data.filter(function(r){ return r.stem === "分析阶段产出？"; })[0].options);
    assert.strictEqual(opts.length, 4);
  });

  await ok("9. 同学提交答案 → 教师端统计可见", async function(){
    var q = await get("/api/questions?room=ISAD&since=0");
    var qid = q.data[q.data.length - 1].id;
    await post("/api/answers", {question_id:qid, room:"ISAD", display_name:"甲", choice:0});
    await post("/api/answers", {question_id:qid, room:"ISAD", display_name:"乙", choice:2});
    var a = await get("/api/answers?room=ISAD&question_id=" + qid);
    assert.strictEqual(a.data.length, 2);
    var correct = a.data.filter(function(r){ return r.choice === 0; }).length;
    assert.strictEqual(correct, 1);
  });

  await ok("10. 非法作答被拒绝", async function(){
    var s = await post("/api/answers", {question_id:1, room:"ISAD", display_name:"X", choice:-1});
    assert.strictEqual(s.ok, false);
  });

  await ok("10b. 每人每题只能作答一次：同一学生改选其他选项被 409 拒绝", async function(){
    var r = await post("/api/questions", {room:"ONEANS", stem:"一人一题一答？", options:["A","B","C","D"], answer_index:0});
    var qid = r.data[0].id;
    var first = await post("/api/answers", {question_id:qid, room:"ONEANS", display_name:"张三", choice:0});
    assert.strictEqual(first.ok, true);
    var second = await post("/api/answers", {question_id:qid, room:"ONEANS", display_name:"张三", choice:1});
    assert.strictEqual(second.ok, false);
    assert.strictEqual(second.duplicate, true);
    assert.ok(second.error.indexOf("已作答") >= 0);
    var third = await post("/api/answers", {question_id:qid, room:"ONEANS", display_name:"张三", choice:2});
    assert.strictEqual(third.ok, false);
    var a = await get("/api/answers?room=ONEANS&question_id=" + qid);
    assert.strictEqual(a.data.length, 1);
    assert.strictEqual(a.data[0].choice, 0);
    /* 不同学生仍可各自作答一次 */
    var other = await post("/api/answers", {question_id:qid, room:"ONEANS", display_name:"李四", choice:3});
    assert.strictEqual(other.ok, true);
    var a2 = await get("/api/answers?room=ONEANS&question_id=" + qid);
    assert.strictEqual(a2.data.length, 2);
    /* 同一学生换另一道题仍可作答 */
    var r2 = await post("/api/questions", {room:"ONEANS", stem:"第二题", options:["A","B"], answer_index:1});
    var another = await post("/api/answers", {question_id:r2.data[0].id, room:"ONEANS", display_name:"张三", choice:1});
    assert.strictEqual(another.ok, true);
  });

  await ok("10c. 前端 submitAnswer 重复提交时抛中文错误", async function(){
    var C = loadCloud();
    C.setIdentity("student", "ONEANS", "王五");
    var q = await get("/api/questions?room=ONEANS&since=0");
    var qid = q.data[0].id;
    var first = await C.submitAnswer(qid, 0);
    assert.strictEqual(first.length, 1);
    var dup = null;
    try { await C.submitAnswer(qid, 1); } catch(e){ dup = e.message; }
    assert.ok(dup && dup.indexOf("已作答") >= 0, "应返回明确中文提示，实际：" + dup);
  });

  await ok("11. 撤回题目后不再返回", async function(){
    var q = await get("/api/questions?room=ISAD&since=0");
    var target = q.data[q.data.length - 1];
    await post("/api/questions/withdraw", {id:target.id});
    var after = await get("/api/questions?room=ISAD&since=0");
    assert.ok(!after.data.some(function(r){ return r.id === target.id; }));
  });

  await ok("12. 前端数据层契约：mode/serverBase/isLanMode", async function(){
    var C = loadCloud();
    assert.strictEqual(C.mode(), "lan");
    assert.strictEqual(C.isLanMode(), true);
    assert.strictEqual(C.serverBase(), BASE);
    assert.strictEqual(typeof C.isLocalDemo, "function");
    assert.strictEqual(C.isLocalDemo(), false);
  });

  await ok("13. 教师摘要校验：正确口令通过、错误口令拒绝", async function(){
    var C = global.window.ClassFlowCloud;
    assert.strictEqual(C.checkTeacherCode("CF-TEACH-2026"), true);
    assert.strictEqual(C.checkTeacherCode("wrong"), false);
  });

  await ok("14. 前端 setIdentity + publishQuestion 端到端写服务器", async function(){
    var C = global.window.ClassFlowCloud;
    C.setIdentity("teacher", "ISAD", "老师");
    var r = await C.publishQuestion({stem:"前端发的题", options:["A","B"], answer_index:"0"});
    assert.ok(Array.isArray(r) && r.length === 1);
    var j = await get("/api/questions?room=ISAD&since=0");
    assert.ok(j.data.some(function(x){ return x.stem === "前端发的题"; }));
  });

  await ok("15. 前端 fetchDanmaku 从服务器读到房间数据", async function(){
    var C = global.window.ClassFlowCloud;
    C.setIdentity("student", "ISAD", "同学甲");
    var rows = await C.fetchDanmaku(0, 100);
    assert.ok(Array.isArray(rows) && rows.length >= 1);
    assert.ok(rows.every(function(r){ return r.room === "ISAD"; }));
  });

  await ok("16. reset 清空三表但保留 seq（游标不失效）", async function(){
    var before = await get("/api/state");
    var seqBefore = before.data.seq;
    var r = await post("/api/reset", {});
    assert.strictEqual(r.ok, true);
    var after = await get("/api/state");
    assert.strictEqual(after.data.danmaku.length, 0);
    assert.strictEqual(after.data.questions.length, 0);
    assert.strictEqual(after.data.answers.length, 0);
    assert.strictEqual(after.data.seq, seqBefore);
  });

  cleanup();
  console.log("\n=== 结果：" + pass + " 通过 / " + fail + " 失败 ===");
  process.exit(fail ? 1 : 0);
})().catch(function(e){
  console.error("测试异常：", e && e.stack || e);
  cleanup();
  process.exit(1);
});
