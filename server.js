/* ===========================================================
   ClassFlow 局域网服务器（教师端模拟服务器 · 零依赖）
   -----------------------------------------------------------
   用途：把教师端电脑变成服务器，同一局域网内的同学用浏览器
         访问 http://教师IP:端口/ 即可实时收发弹幕/题目/答案。
   运行：node server.js            （默认端口 8080）
         node server.js 9000       （指定端口）
         PORT=9000 node server.js  （环境变量指定端口）
   数据：内存 + server-data.json 持久化，重启不丢；/api/reset 清空。
   依赖：仅 Node.js 内置模块，无需 npm install。
   =========================================================== */
"use strict";

var http = require("http");
var fs = require("fs");
var path = require("path");
var os = require("os");

var ROOT = __dirname;
/* 允许通过 CLASSFLOW_DATA_FILE 指定数据文件（自动化测试隔离用，避免清掉演示数据/seq） */
var DATA_FILE = process.env.CLASSFLOW_DATA_FILE
  ? path.resolve(process.env.CLASSFLOW_DATA_FILE)
  : path.join(ROOT, "server-data.json");
var PORT = parseInt(process.env.PORT, 10) || parseInt(process.argv[2], 10) || 8080;

/* ---------------- 数据层：三表 + 全局自增 id ---------------- */
var db = { seq: 0, danmaku: [], questions: [], answers: [] };

function loadDb(){
  try {
    if(fs.existsSync(DATA_FILE)){
      var obj = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
      db.seq = parseInt(obj.seq, 10) || 0;
      db.danmaku = Array.isArray(obj.danmaku) ? obj.danmaku : [];
      db.questions = Array.isArray(obj.questions) ? obj.questions : [];
      db.answers = Array.isArray(obj.answers) ? obj.answers : [];
    }
  } catch(e){
    console.warn("[ClassFlow] 读取数据文件失败，使用空数据：" + e.message);
  }
}
function saveDb(){
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2), "utf8"); }
  catch(e){ console.warn("[ClassFlow] 写入数据文件失败：" + e.message); }
}
function nextId(){ db.seq += 1; saveDb(); return db.seq; }
function trim(v){ return String(v == null ? "" : v).trim(); }

/* ---------------- HTTP 工具 ---------------- */
function json(res, code, obj){
  var body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS"
  });
  res.end(body);
}
function readBody(req){
  return new Promise(function(resolve, reject){
    var chunks = [], size = 0;
    req.on("data", function(c){
      size += c.length;
      if(size > 2 * 1024 * 1024){ reject(new Error("请求体过大")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", function(){
      var raw = Buffer.concat(chunks).toString("utf8");
      if(!raw){ resolve({}); return; }
      try { resolve(JSON.parse(raw)); }
      catch(e){ reject(new Error("JSON 格式错误")); }
    });
    req.on("error", reject);
  });
}

/* ---------------- API 路由 ---------------- */
function api(req, res, pathname, query){
  var method = req.method;

  if(method === "OPTIONS"){ json(res, 200, {ok:true}); return; }

  /* 健康/信息：前端可用它探测服务器是否就绪 */
  if(pathname === "/api/health" && method === "GET"){
    json(res, 200, {
      ok: true,
      service: "ClassFlow LAN Server",
      seq: db.seq,
      time: new Date().toISOString(),
      counts: { danmaku: db.danmaku.length, questions: db.questions.length, answers: db.answers.length }
    });
    return;
  }

  /* 调试：导出当前全部数据（教师端核对用） */
  if(pathname === "/api/state" && method === "GET"){
    json(res, 200, {ok:true, data:db});
    return;
  }

  /* 清空互动数据（教师演示重置用）；保留 seq，避免旧游标过滤新消息 */
  if(pathname === "/api/reset" && method === "POST"){
    db.danmaku = []; db.questions = []; db.answers = [];
    saveDb();
    console.log("[ClassFlow] 已清空互动数据（seq 保留为 " + db.seq + "）");
    json(res, 200, {ok:true, reset:true});
    return;
  }

  /* ---------- 弹幕 ---------- */
  if(pathname === "/api/danmaku" && method === "GET"){
    var room = query.room || "";
    var since = parseInt(query.since, 10) || 0;
    var limit = Math.min(parseInt(query.limit, 10) || 50, 100);
    var rows = db.danmaku.filter(function(r){
      return (!room || r.room === room) && (Number(r.id) > since);
    }).sort(function(a,b){ return a.id - b.id; }).slice(0, limit);
    json(res, 200, {ok:true, data:rows});
    return;
  }
  if(pathname === "/api/danmaku" && method === "POST"){
    readBody(req).then(function(b){
      var content = trim(b.content).slice(0, 200);
      if(!content) return json(res, 400, {ok:false, error:"弹幕内容不能为空"});
      var row = {
        id: nextId(),
        room: trim(b.room) || "ISAD",
        content: content,
        nickname: trim(b.nickname) || "同学",
        visible: true,
        created_at: new Date().toISOString()
      };
      db.danmaku.push(row); saveDb();
      console.log("[弹幕] #" + row.id + " [" + row.room + "] " + row.nickname + "：" + content);
      json(res, 200, {ok:true, data:[row]});
    }).catch(function(e){ json(res, 400, {ok:false, error:e.message}); });
    return;
  }
  if(pathname === "/api/danmaku/hide" && method === "POST"){
    readBody(req).then(function(b){
      var id = String(b.id);
      db.danmaku.forEach(function(r){ if(String(r.id) === id) r.visible = false; });
      saveDb();
      json(res, 200, {ok:true, data:[{id:b.id, visible:false}]});
    }).catch(function(e){ json(res, 400, {ok:false, error:e.message}); });
    return;
  }

  /* ---------- 题目 ---------- */
  if(pathname === "/api/questions" && method === "GET"){
    var qroom = query.room || "";
    var qsince = parseInt(query.since, 10) || 0;
    var qrows = db.questions.filter(function(r){
      return (!qroom || r.room === qroom) && r.published !== false && (Number(r.id) > qsince);
    }).sort(function(a,b){ return a.id - b.id; }).slice(0, 100);
    json(res, 200, {ok:true, data:qrows});
    return;
  }
  if(pathname === "/api/questions" && method === "POST"){
    readBody(req).then(function(b){
      var stem = trim(b.stem).slice(0, 500);
      if(!stem) return json(res, 400, {ok:false, error:"题干不能为空"});
      var options = b.options;
      if(typeof options === "string"){
        try { options = JSON.parse(options); } catch(e){ options = []; }
      }
      options = (Array.isArray(options) ? options : []).map(function(o){ return trim(o).slice(0, 120); }).filter(Boolean);
      var row = {
        id: nextId(),
        room: trim(b.room) || "ISAD",
        stem: stem,
        options: JSON.stringify(options),
        answer_index: parseInt(b.answer_index, 10) >= 0 ? parseInt(b.answer_index, 10) : 0,
        explanation: trim(b.explanation || "").slice(0, 500),
        published: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      db.questions.push(row); saveDb();
      console.log("[题目] #" + row.id + " [" + row.room + "] " + stem);
      json(res, 200, {ok:true, data:[row]});
    }).catch(function(e){ json(res, 400, {ok:false, error:e.message}); });
    return;
  }
  if(pathname === "/api/questions/withdraw" && method === "POST"){
    readBody(req).then(function(b){
      var id = String(b.id);
      db.questions.forEach(function(r){ if(String(r.id) === id){ r.published = false; r.updated_at = new Date().toISOString(); } });
      saveDb();
      json(res, 200, {ok:true, data:[{id:b.id, published:false}]});
    }).catch(function(e){ json(res, 400, {ok:false, error:e.message}); });
    return;
  }

  /* ---------- 答卷 ---------- */
  if(pathname === "/api/answers" && method === "GET"){
    var aroom = query.room || "";
    var qid = String(query.question_id || "");
    var arows = db.answers.filter(function(r){
      return (!aroom || r.room === aroom) && (!qid || String(r.question_id) === qid);
    }).sort(function(a,b){ return a.id - b.id; }).slice(0, 500);
    json(res, 200, {ok:true, data:arows});
    return;
  }
  if(pathname === "/api/answers" && method === "POST"){
    readBody(req).then(function(b){
      var questionId = parseInt(b.question_id, 10);
      var choice = parseInt(b.choice, 10);
      if(!questionId || choice < 0 || choice > 25) return json(res, 400, {ok:false, error:"作答无效"});
      var room = trim(b.room) || "ISAD";
      var name = trim(b.display_name) || "同学";
      /* 约束：每人每题只能提交一次（服务端权威校验，防止连点四个选项或重复请求） */
      var key = name.toLowerCase();
      var dup = db.answers.some(function(r){
        return Number(r.question_id) === questionId
          && (trim(r.room) || "ISAD") === room
          && trim(r.display_name || "同学").toLowerCase() === key;
      });
      if(dup){
        console.log("[作答拒绝] q" + questionId + " " + name + " 重复提交（每人每题仅限一次）");
        return json(res, 409, {ok:false, duplicate:true, error:"该题你已作答，每人每题只能提交一次"});
      }
      var row = {
        id: nextId(),
        question_id: questionId,
        room: room,
        display_name: name,
        student_id: trim(b.student_id) || "",
        choice: choice,
        created_at: new Date().toISOString()
      };
      db.answers.push(row); saveDb();
      console.log("[作答] #" + row.id + " q" + questionId + " " + name + " → " + choice);
      json(res, 200, {ok:true, data:[row]});
    }).catch(function(e){ json(res, 400, {ok:false, error:e.message}); });
    return;
  }

  json(res, 404, {ok:false, error:"未知接口：" + pathname});
}

/* ---------------- 静态文件服务 ---------------- */
var MIME = {
  ".html":"text/html; charset=utf-8", ".htm":"text/html; charset=utf-8",
  ".js":"application/javascript; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".json":"application/json; charset=utf-8", ".md":"text/markdown; charset=utf-8",
  ".csv":"text/csv; charset=utf-8", ".txt":"text/plain; charset=utf-8",
  ".png":"image/png", ".jpg":"image/jpeg", ".jpeg":"image/jpeg",
  ".gif":"image/gif", ".svg":"image/svg+xml", ".ico":"image/x-icon",
  ".pdf":"application/pdf", ".woff":"font/woff", ".woff2":"font/woff2"
};
function serveStatic(req, res, pathname){
  var rel;
  try { rel = decodeURIComponent(pathname); } catch(e){ rel = pathname; }
  if(rel === "/" || rel === "") rel = "/index.html";
  var filePath = path.resolve(ROOT, "." + rel);
  /* 防目录穿越：解析后的绝对路径必须仍在 ROOT 内 */
  if(filePath !== ROOT && filePath.indexOf(ROOT + path.sep) !== 0){
    res.writeHead(403); res.end("Forbidden"); return;
  }
  fs.stat(filePath, function(err, stat){
    if(err || !stat.isFile()){
      res.writeHead(404, {"Content-Type":"text/plain; charset=utf-8"});
      res.end("404 Not Found：" + rel);
      return;
    }
    var ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": "no-cache"
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

/* ---------------- 启动 ---------------- */
function lanAddresses(){
  var out = [];
  var nets = os.networkInterfaces();
  Object.keys(nets).forEach(function(name){
    (nets[name] || []).forEach(function(addr){
      if(addr.family === "IPv4" && !addr.internal) out.push(addr.address);
    });
  });
  return out;
}

loadDb();

var server = http.createServer(function(req, res){
  var u;
  try { u = new URL(req.url, "http://localhost"); }
  catch(e){ res.writeHead(400); res.end("Bad Request"); return; }
  var pathname = u.pathname;
  var query = {};
  u.searchParams.forEach(function(v, k){ query[k] = v; });
  if(pathname.indexOf("/api/") === 0){ api(req, res, pathname, query); }
  else { serveStatic(req, res, pathname); }
});

server.listen(PORT, "0.0.0.0", function(){
  var ips = lanAddresses();
  var lines = [];
  lines.push("");
  lines.push("  ╔══════════════════════════════════════════════════════════╗");
  lines.push("  ║        ClassFlow 局域网服务器已启动（教师端）           ║");
  lines.push("  ╚══════════════════════════════════════════════════════════╝");
  lines.push("");
  lines.push("  本机访问：   http://localhost:" + PORT + "/");
  ips.forEach(function(ip){
    lines.push("  同学访问：   http://" + ip + ":" + PORT + "/   ← 把这个发给同学");
  });
  if(!ips.length) lines.push("  ⚠ 未检测到局域网 IP，请检查是否已连接 WiFi/网线。");
  lines.push("");
  lines.push("  数据与日志： " + DATA_FILE);
  lines.push("  停止服务：   在此窗口按 Ctrl + C");
  lines.push("");
  console.log(lines.join("\n"));
});

server.on("error", function(err){
  if(err.code === "EADDRINUSE"){
    console.error("[ClassFlow] 端口 " + PORT + " 已被占用。请换端口：node server.js 9000");
  } else {
    console.error("[ClassFlow] 服务器错误：" + err.message);
  }
  process.exit(1);
});
