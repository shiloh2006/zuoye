/* ===========================================================
   ClassFlow Cloud · 师生双向互动数据层（局域网服务器模式）
   -----------------------------------------------------------
   教师端电脑运行 server.js 充当服务器；同一局域网内的同学用
   浏览器访问 http://教师IP:端口/ ，所有弹幕/题目/答案统一存
   在教师端服务器，实现真正的多端实时互通。
   数据层通过 fetch 调用 /api/* 接口，返回 Promise + 数组，
   与界面层 classflow.js 的调用契约保持一致。
   身份：课堂号 + 昵称；教师需口令，仅用于 UI 角色区分。
   =========================================================== */
(function(){
  "use strict";

  /* 运行模式与服务器地址：
     - 页面由教师端服务器提供（http://教师IP:端口/...）时，默认同源即可；
     - 用 file:// 直接打开时，可在地址栏加 ?server=http://教师IP:端口 指定。 */
  var SERVER_BASE = (function(){
    if(typeof location === "undefined") return "http://127.0.0.1:8080";
    if(location.search){
      var m = location.search.match(/[?&]server=([^&]+)/);
      if(m){ try { return decodeURIComponent(m[1]).replace(/\/+$/, ""); } catch(e){} }
    }
    if(/^https?:$/.test(location.protocol)) return location.origin;
    return "http://127.0.0.1:8080";
  })();

  var CFG = {
    serverBase: SERVER_BASE,
    teacherCodeHash: "40d900c10770a0331507717caf161c4ace258c4cfce051e5b28c3ba1fde0759e",
    defaultRoom: "ISAD",
    pollMs: 2000,
    requestTimeoutMs: 8000,
    mode: "lan"
  };

  /* A3: 纯同步 SHA-256 哈希器（用于 Node 自动化测试；浏览器可统一用此实现）。
     仅覆盖课堂演示口令字符集（ASCII），用于避免明文比对，不等同服务端鉴权。 */
  function sha256Ascii(str){
    var K = [
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ];
    function rr(x,n){ return (x>>>n)|(x<<(32-n)); }
    var s = String(str == null ? "" : str);
    var bytes = [];
    for(var i=0;i<s.length;i++){ var c=s.charCodeAt(i)&0xff; bytes.push(c); }
    var bitLen = bytes.length*8;
    bytes.push(0x80);
    while(bytes.length % 64 !== 56) bytes.push(0);
    var hi = Math.floor(bitLen/0x100000000), lo = bitLen>>>0;
    bytes.push((hi>>>24)&255,(hi>>>16)&255,(hi>>>8)&255,hi&255,
               (lo>>>24)&255,(lo>>>16)&255,(lo>>>8)&255,lo&255);
    var h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    for(var b=0;b<bytes.length;b+=64){
      var w=new Array(64);
      for(var t=0;t<16;t++) w[t]=(bytes[b+t*4]<<24)|(bytes[b+t*4+1]<<16)|(bytes[b+t*4+2]<<8)|bytes[b+t*4+3];
      for(t=16;t<64;t++){
        var s0=rr(w[t-15],7)^rr(w[t-15],18)^(w[t-15]>>>3);
        var s1=rr(w[t-2],17)^rr(w[t-2],19)^(w[t-2]>>>10);
        w[t]=(w[t-16]+s0+w[t-7]+s1)>>>0;
      }
      var a=h[0],bb=h[1],cc=h[2],dd=h[3],ee=h[4],ff=h[5],gg=h[6],hh=h[7];
      for(t=0;t<64;t++){
        var S1=rr(ee,6)^rr(ee,11)^rr(ee,25);
        var ch=(ee&ff)^((~ee)&gg);
        var t1=(hh+S1+ch+K[t]+w[t])>>>0;
        var S0=rr(a,2)^rr(a,13)^rr(a,22);
        var maj=(a&bb)^(a&cc)^(bb&cc);
        var t2=(S0+maj)>>>0;
        hh=gg;gg=ff;ff=ee;ee=(dd+t1)>>>0;dd=cc;cc=bb;bb=a;a=(t1+t2)>>>0;
      }
      h[0]=(h[0]+a)>>>0;h[1]=(h[1]+bb)>>>0;h[2]=(h[2]+cc)>>>0;h[3]=(h[3]+dd)>>>0;
      h[4]=(h[4]+ee)>>>0;h[5]=(h[5]+ff)>>>0;h[6]=(h[6]+gg)>>>0;h[7]=(h[7]+hh)>>>0;
    }
    return h.map(function(x){ return ("00000000"+x.toString(16)).slice(-8); }).join("");
  }

  var ID_KEY = "isad_classflow_live_identity_v1";
  var SID_KEY = "isad_classflow_student_id_v1";
  var state = { identity: null };

  function trim(v){ return String(v == null ? "" : v).trim(); }
  function roomOf(){ return (state.identity && state.identity.room) || CFG.defaultRoom; }
  /* 每台设备稳定的学生标识，随答卷一并上报供教师端核对（判重以课堂号+昵称为准） */
  function studentId(){
    try {
      var sid = localStorage.getItem(SID_KEY);
      if(sid) return sid;
      sid = "S" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      localStorage.setItem(SID_KEY, sid);
      return sid;
    } catch(e){ return ""; }
  }

  /* ---------------- 局域网请求封装 ---------------- */
  function fetchTimeout(url, init, ms){
    if(typeof AbortController === "function"){
      var ctl = new AbortController();
      var timer = setTimeout(function(){ ctl.abort(); }, ms);
      init = init || {}; init.signal = ctl.signal;
      return fetch(url, init).then(function(r){ clearTimeout(timer); return r; }, function(e){ clearTimeout(timer); throw e; });
    }
    return fetch(url, init);
  }
  function api(path, opt){
    opt = opt || {};
    var url = SERVER_BASE + path;
    var init = {
      method: opt.method || "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store"
    };
    if(opt.body != null) init.body = JSON.stringify(opt.body);
    return fetchTimeout(url, init, CFG.requestTimeoutMs).then(function(res){
      return res.json().catch(function(){ return null; }).then(function(body){
        if(!res.ok) throw new Error((body && body.error) || ("服务器响应 HTTP " + res.status));
        if(!body || body.ok !== true) throw new Error((body && body.error) || "服务器请求失败");
        return body.data || [];
      });
    });
  }
  function qs(obj){
    var parts = [];
    Object.keys(obj).forEach(function(k){
      if(obj[k] != null) parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(obj[k]));
    });
    return parts.length ? "?" + parts.join("&") : "";
  }

  /* ---------------- 数据层：与云端/本地演示同构的方法 ---------------- */
  var Lan = {
    sendDanmaku: function(text){
      var id = state.identity;
      if(!id) return Promise.reject(new Error("请先进入课堂"));
      var content = trim(text).slice(0, 200);
      if(!content) return Promise.reject(new Error("弹幕内容不能为空"));
      return api("/api/danmaku", {method:"POST", body:{
        room:id.room, content:content, nickname:id.nickname
      }});
    },
    fetchDanmaku: function(sinceId, limit){
      return api("/api/danmaku" + qs({
        room: roomOf(), since: parseInt(sinceId,10) || 0,
        limit: Math.min(parseInt(limit,10) || 50, 100)
      }));
    },
    hideDanmaku: function(id){
      if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可隐藏弹幕"));
      return api("/api/danmaku/hide", {method:"POST", body:{id:id}});
    },
    publishQuestion: function(q){
      if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可发布题目"));
      var stem = trim(q.stem).slice(0, 500);
      if(!stem) return Promise.reject(new Error("题干不能为空"));
      return api("/api/questions", {method:"POST", body:{
        room: roomOf(), stem: stem,
        options: (q.options || []).map(function(o){ return trim(o).slice(0, 120); }).filter(Boolean),
        answer_index: parseInt(q.answer_index, 10) >= 0 ? parseInt(q.answer_index, 10) : 0,
        explanation: trim(q.explanation || "").slice(0, 500)
      }});
    },
    fetchQuestions: function(sinceId){
      return api("/api/questions" + qs({
        room: roomOf(), since: parseInt(sinceId, 10) || 0
      }));
    },
    withdrawQuestion: function(id){
      if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可撤回题目"));
      return api("/api/questions/withdraw", {method:"POST", body:{id:id}});
    },
    submitAnswer: function(questionId, choice){
      if(!state.identity) return Promise.reject(new Error("请先进入课堂"));
      var qid = parseInt(questionId, 10), idx = parseInt(choice, 10);
      if(!qid || idx < 0) return Promise.reject(new Error("作答无效"));
      return api("/api/answers", {method:"POST", body:{
        question_id: qid, room: roomOf(),
        display_name: state.identity.nickname,
        student_id: studentId(), choice: idx
      }});
    },
    fetchAnswers: function(questionId){
      return api("/api/answers" + qs({ room: roomOf(), question_id: questionId }));
    },
    reset: function(){
      return api("/api/reset", {method:"POST", body:{}}).then(function(){ return true; });
    }
  };

  /* ---------------- 身份管理（存本机浏览器，标识当前使用者） ---------------- */
  function loadIdentity(){
    try {
      var raw = localStorage.getItem(ID_KEY);
      var obj = raw ? JSON.parse(raw) : null;
      return obj && obj.role && obj.nickname ? obj : null;
    } catch(e){ return null; }
  }
  function setIdentity(role, room, nickname){
    state.identity = {role: role, room: trim(room) || CFG.defaultRoom, nickname: trim(nickname) || "同学"};
    try { localStorage.setItem(ID_KEY, JSON.stringify(state.identity)); } catch(e){}
    return state.identity;
  }
  function clearIdentity(){
    state.identity = null;
    try { localStorage.removeItem(ID_KEY); } catch(e){}
  }
  function checkTeacherCode(code){
    var input = trim(code);
    if(!input) return false;
    return sha256Ascii(input) === CFG.teacherCodeHash;
  }

  /* 服务器就绪探测：页面加载时确认能连上教师端 */
  function ready(){
    return fetchTimeout(SERVER_BASE + "/api/health", {cache:"no-store"}, CFG.requestTimeoutMs)
      .then(function(res){ return res.json(); })
      .then(function(res){
        if(!res || res.ok !== true) throw new Error("教师端服务器未就绪");
        return res;
      }).catch(function(e){
        throw new Error("无法连接教师端服务器（" + SERVER_BASE + "）：" + e.message);
      });
  }

  /* ---------------- 轮询调度（A2 可靠性改进，保留） ----------------
     - 递归 setTimeout 串行调度，杜绝定时器叠加；
     - 连续失败计数，达阈值触发降级提示并退避，恢复后自动重置；
     - visibilitychange 窗口重新可见时立即补拉一次；
     - 返回幂等 stop()。 */
  var FAIL_DEGRADE_THRESHOLD = 3;
  var FAIL_BACKOFF_MS = 6000;
  function poll(task, ms, onDegraded, onRecover){
    var timer = null, stopped = false, running = false;
    var failCount = 0, degraded = false;
    var interval = Math.max(500, ms || CFG.pollMs);
    function schedule(delay){
      if(stopped) return;
      clearTimeout(timer);
      timer = setTimeout(run, delay);
    }
    function run(){
      if(stopped || running) return;
      running = true;
      Promise.resolve().then(task).then(function(){
        running = false;
        if(failCount > 0){ failCount = 0; if(degraded && onRecover){ degraded = false; onRecover(); } }
        schedule(interval);
      }).catch(function(err){
        running = false;
        failCount++;
        if(failCount >= FAIL_DEGRADE_THRESHOLD){
          if(!degraded && onDegraded){ degraded = true; onDegraded(err); }
          schedule(FAIL_BACKOFF_MS);
        }else{
          schedule(interval);
        }
      });
    }
    function onVisible(){
      if(document.visibilityState === "visible" && !stopped) run();
    }
    if(typeof document !== "undefined" && document.addEventListener){
      document.addEventListener("visibilitychange", onVisible);
    }
    run();
    return function stop(){
      stopped = true;
      clearTimeout(timer);
      if(typeof document !== "undefined" && document.removeEventListener){
        document.removeEventListener("visibilitychange", onVisible);
      }
    };
  }

  state.identity = loadIdentity();

  window.ClassFlowCloud = {
    config: CFG,
    mode: function(){ return "lan"; },
    isLanMode: function(){ return true; },
    serverBase: function(){ return SERVER_BASE; },
    /* 兼容旧调用名：本地演示模式已由局域网服务器模式替代 */
    isLocalDemo: function(){ return false; },
    resetLocalDemo: Lan.reset,
    resetServer: Lan.reset,
    sha256Ascii: sha256Ascii,
    studentId: studentId,
    ready: ready,
    getIdentity: function(){ return state.identity; },
    setIdentity: setIdentity,
    clearIdentity: clearIdentity,
    checkTeacherCode: checkTeacherCode,
    sendDanmaku: Lan.sendDanmaku,
    fetchDanmaku: Lan.fetchDanmaku,
    hideDanmaku: Lan.hideDanmaku,
    publishQuestion: Lan.publishQuestion,
    fetchQuestions: Lan.fetchQuestions,
    withdrawQuestion: Lan.withdrawQuestion,
    submitAnswer: Lan.submitAnswer,
    fetchAnswers: Lan.fetchAnswers,
    poll: poll
  };
})();
