/* ClassFlow 自动化测试脚本（Node，可重复运行）
   运行：node 05-实施成果/tests/run-tests.js
   覆盖：A1 名单校验 / A3 教师码哈希 / A4 统计CSV / v1.0 回归
   不触碰云端生产数据，全部为纯函数与本地内存测试。 */
"use strict";
var assert = require("assert");
var fs = require("fs");
var path = require("path");

var ROOT = path.resolve(__dirname, "../..");
var pass = 0, fail = 0;
function test(name, fn){
  try { fn(); console.log("  ✓ " + name); pass++; }
  catch(e){ console.error("  ✗ " + name + " → " + e.message); fail++; }
}

/* ---- 从源码中抽取纯函数（在无 DOM 的 Node 中模拟最小 window） ---- */
var vm = require("vm");
function loadClassFlow(){
  var fakeEl = {href:"", download:"", click:function(){}, setAttribute:function(){}, focus:function(){}};
  var sandbox = {
    window: {},
    document: {
      addEventListener:function(){}, getElementById:function(){return null;},
      createElement:function(){ return Object.assign({}, fakeEl); },
      body: {appendChild:function(){}, removeChild:function(){}, classList:{add:function(){},remove:function(){}}},
      head: {appendChild:function(){}}
    },
    localStorage: {getItem:function(){return null;}, setItem:function(){}, removeItem:function(){}},
    console: console, setTimeout: setTimeout, clearTimeout: clearTimeout,
    setInterval: setInterval, clearInterval: clearInterval, Blob: function(){}, URL: {createObjectURL:function(){},revokeObjectURL:function(){}},
    Date: Date, Math: Math, JSON: JSON, TextEncoder: function(){}
  };
  sandbox.window = sandbox; // 让 window.ClassFlow 挂到 sandbox
  var code = fs.readFileSync(path.join(ROOT, "classflow.js"), "utf8");
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox.ClassFlow;
}
function loadCloud(){
  var sandbox = {
    window: {}, document: {addEventListener:function(){}, removeEventListener:function(){}, visibilityState:"visible"},
    localStorage: {getItem:function(){return null;}, setItem:function(){}, removeItem:function(){}},
    console: console, setTimeout: setTimeout, clearTimeout: clearTimeout
  };
  sandbox.window = sandbox;
  var code = fs.readFileSync(path.join(ROOT, "classflow-cloud.js"), "utf8");
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox.ClassFlowCloud;
}

console.log("\n== A1 名单导入健壮性 ==");
test("正确解析带表头 CSV 并映射列", function(){
  var CF = loadClassFlow();
  var parsed = CF.parseText("序号,学号,姓名,专业\n1,2503408001,张三,信息资源管理\n2,2503408002,李四,图书馆学");
  var g = CF.guessMapping(parsed);
  assert.strictEqual(g.学号, 1); assert.strictEqual(g.姓名, 2); assert.strictEqual(g.专业, 3);
});
test("重复学号被识别并标注行号", function(){
  var CF = loadClassFlow();
  var parsed = CF.parseText("学号,姓名,专业\n2503408001,张三,信息资源管理\n2503408001,李四,图书馆学");
  var r = CF.validateRosterRows(parsed, CF.guessMapping(parsed), {});
  assert.strictEqual(r.dup.length, 1);
  assert.strictEqual(r.dup[0].行, 3);
  assert.strictEqual(r.stats.成功, 1);
});
test("非法学号（非8-12位数字）给出行号并跳过", function(){
  var CF = loadClassFlow();
  var parsed = CF.parseText("学号,姓名,专业\nABC,张三,信息资源管理\n2503408002,李四,图书馆学");
  var r = CF.validateRosterRows(parsed, CF.guessMapping(parsed), {});
  assert.strictEqual(r.skipped.length, 1);
  assert.ok(/非法/.test(r.skipped[0].原因));
  assert.strictEqual(r.skipped[0].行, 2);
});
test("专业为空时填「未填写」", function(){
  var CF = loadClassFlow();
  var parsed = CF.parseText("学号,姓名,专业\n2503408003,王五,");
  var r = CF.validateRosterRows(parsed, CF.guessMapping(parsed), {});
  assert.strictEqual(r.accepted[0].专业, "未填写");
});
test("追加模式下与已有名单重复者被跳过", function(){
  var CF = loadClassFlow();
  var parsed = CF.parseText("学号,姓名,专业\n2503408001,张三,信息资源管理");
  var r = CF.validateRosterRows(parsed, CF.guessMapping(parsed), {"2503408001":true});
  assert.strictEqual(r.stats.跳过, 1);
});

console.log("\n== A3 教师身份改进 ==");
test("源码中不含明文口令 isad-teacher-2026", function(){
  var src = fs.readFileSync(path.join(ROOT, "classflow-cloud.js"), "utf8");
  assert.ok(src.indexOf("isad-teacher-2026") === -1);
});
test("SHA-256 实现与 Node 标准一致", function(){
  var cloud = loadCloud();
  assert.strictEqual(cloud.sha256Ascii("CF-TEACH-2026"), "40d900c10770a0331507717caf161c4ace258c4cfce051e5b28c3ba1fde0759e");
});
test("正确课堂码通过、错误课堂码拒绝", function(){
  var cloud = loadCloud();
  assert.strictEqual(cloud.checkTeacherCode("CF-TEACH-2026"), true);
  assert.strictEqual(cloud.checkTeacherCode("wrong-code"), false);
  assert.strictEqual(cloud.checkTeacherCode(""), false);
});

console.log("\n== A4 答题统计增强 ==");
test("CSV 含各选项人数占比、正确率、空状态字段", function(){
  var CF = loadClassFlow();
  var csv = CF.exportStatsCsv(7, {stem:"测试题", options:["A1","B1","C1","D1"]}, [2,1,0,0], 3, 67,
    [{display_name:"甲",choice:0},{display_name:"乙",choice:0},{display_name:"丙",choice:1}]);
  assert.ok(csv.indexOf("正确率") > -1);
  assert.ok(csv.indexOf("67%") > -1);
  assert.ok(csv.indexOf("选项内容") > -1);
  assert.ok(csv.charCodeAt(0) === 0xFEFF);
});

console.log("\n== 回归：v1.0 原有解析能力 ==");
test("JSON 名单仍可解析", function(){
  var CF = loadClassFlow();
  var json = JSON.stringify({学生:[{学号:"2503408001",姓名:"张三",专业:"信息资源管理"}]});
  var parsed = CF.parseText(json);
  assert.strictEqual(parsed.rows.length, 1);
});
test("无表头 3 列名单仍能推断映射", function(){
  var CF = loadClassFlow();
  var parsed = CF.parseText("2503408001,张三,信息资源管理");
  var g = CF.guessMapping(parsed);
  assert.strictEqual(g.学号, 0); assert.strictEqual(g.姓名, 1); assert.strictEqual(g.专业, 2);
});

console.log("\n========================================");
console.log("通过 " + pass + " / " + (pass + fail) + "，失败 " + fail);
console.log("========================================\n");
process.exit(fail ? 1 : 0);
