/*
  Jipime Udereva: driving theory practice in Swahili.

  Free: one short sample exam (from the server) and the road-signs library.
  Paid pass (Flutterwave through the Zenjishoppazz server): full timed exams,
  practice by topic with explanations, "repeat my mistakes", progress.

  Server: /api/jipime (backend-web). The pass is a code like JP-7K2M-9PQR,
  kept in this browser and usable on another phone ("Nina namba").
  Screens are hash routes: #/ #/exam #/practice #/signs #/progress.
*/
(function () {
  "use strict";

  // ------------------------------------------------------------ setup
  const PROD_API = "https://admin.zenjishoppazz.com/api/jipime";
  const params = new URLSearchParams(location.search);
  const isLocal = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if (isLocal && params.get("api")) sessionSet("jp:api", params.get("api"));
  const API = (isLocal && sessionGet("jp:api")) || PROD_API;
  const PASS_MARK = 70; // percent needed to pass the theory test
  const EXAM = { text: 15, signs: 10, minutes: 30 };

  function sessionGet(k) { try { return sessionStorage.getItem(k); } catch (_) { return null; } }
  function sessionSet(k, v) { try { sessionStorage.setItem(k, v); } catch (_) {} }
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
    del(k) { try { localStorage.removeItem(k); } catch (_) {} },
  };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const app = document.getElementById("app");
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const money = (cur, n) => cur === "TZS" ? "TSh " + Math.round(n).toLocaleString("en-US") : "$" + Number(n).toFixed(2);
  const signSrc = (img) => "signs/" + img;
  function toast(msg) { const t = h("div", { class: "jp-toast", text: msg }); document.body.append(t); setTimeout(() => t.remove(), 2600); }

  // ------------------------------------------------------------ API
  async function api(method, path, body, code, extra) {
    const headers = Object.assign({ Accept: "application/json" }, extra || {});
    if (code) headers["X-Jipime-Code"] = code;
    if (body) headers["Content-Type"] = "application/json";
    let res;
    try { res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined }); }
    catch (_) { return { ok: false, status: 0, message: "Hakuna mtandao. Angalia data au Wi-Fi yako kisha jaribu tena.", data: null }; }
    let json = {};
    try { json = await res.json(); } catch (_) {}
    let message = json.message || "";
    if (json.errors) { const f = Object.values(json.errors)[0]; if (f && f[0]) message = f[0]; }
    if (!message && !res.ok) message = res.status === 429 ? "Majaribio mengi mno. Subiri dakika moja." : "Hitilafu imetokea. Jaribu tena.";
    return { ok: res.ok && json.success !== false, status: res.status, message, data: json.data };
  }

  // ------------------------------------------------------------ counting
  // Tells the server a step happened, for the owner's dashboard: only the step's name,
  // once a day per phone.
  function count(event) {
    if (isLocal && !sessionGet("jp:api")) return;
    const day = new Date().toISOString().slice(0, 10);
    let seen = store.get("jp:counted", null);
    if (!seen || seen.day !== day) seen = { day, keys: [] };
    if (seen.keys.includes(event)) return;
    seen.keys.push(event);
    store.set("jp:counted", seen);
    try {
      fetch(API.replace(/\/jipime$/, "/holiday/count"), { method: "POST", body: JSON.stringify({ item: "jipime", event }), mode: "no-cors", credentials: "omit", keepalive: true }).catch(() => {});
    } catch (_) {}
  }

  // ------------------------------------------------------------ state
  // pass: {code, expires_at}; bank cached for offline use until the pass ends.
  let pass = store.get("jp:pass", null);
  let bank = store.get("jp:bank", null);
  let catalog = null;
  const SIGNS_FALLBACK = { cats: {} };

  function hasPass() { return !!(pass && pass.code && pass.expires_at && new Date(pass.expires_at) > new Date()); }
  function daysLeft() { return hasPass() ? Math.max(1, Math.ceil((new Date(pass.expires_at) - new Date()) / 864e5)) : 0; }

  async function loadCatalog() {
    if (catalog) return catalog;
    const r = await api("GET", "/catalog");
    catalog = r.ok ? r.data : { pass: { days: 30, TZS: 3000, USD: 1.49 }, stats: { questions: 80, signs: 157, exam_questions: 56 }, sample_size: 15, payments_ready: true };
    return catalog;
  }

  /** Full bank for pass holders; refreshes when online, falls back to the cached copy. */
  async function loadBank() {
    if (!hasPass()) return null;
    if (bank && bank._code === pass.code && bank._at && Date.now() - bank._at < 6 * 3600e3) return bank;
    const r = await api("GET", "/bank", null, pass.code);
    if (r.ok) {
      bank = Object.assign(r.data.bank, { _code: pass.code, _at: Date.now() });
      store.set("jp:bank", bank);
      pass = Object.assign({}, pass, { expires_at: r.data.pass.expires_at });
      store.set("jp:pass", pass);
      return bank;
    }
    if (r.status === 402) { pass = null; store.del("jp:pass"); store.del("jp:bank"); bank = null; return null; }
    return bank && bank._code === pass.code ? bank : null; // offline: use cached copy
  }

  // Public sign list (for the free library) comes from the cached bank or from signs.json.
  let signList = null;
  async function loadSigns() {
    if (bank && bank.signs) return { signs: bank.signs, cats: bank.sign_categories };
    if (signList) return signList;
    try { const r = await fetch("signs.json"); signList = await r.json(); } catch (_) { signList = { signs: [], cats: {} }; }
    return signList;
  }

  // ------------------------------------------------------------ question building
  function signQuestion(sign, all) {
    const same = shuffle(all.filter((s) => s.cat === sign.cat && s.id !== sign.id));
    const other = shuffle(all.filter((s) => s.cat !== sign.cat));
    const wrong = [];
    for (const s of same.concat(other)) { if (wrong.length === 3) break; if (s.meaning !== sign.meaning && !wrong.includes(s.meaning)) wrong.push(s.meaning); }
    const o = shuffle([sign.meaning].concat(wrong));
    return { id: "sign" + sign.id, src: "sign", cat: sign.cat, img: sign.img, q: "Alama hii ina maana gani?", o, a: o.indexOf(sign.meaning) };
  }
  function shuffleOptions(q) {
    if (q.src === "sign") return q;
    const order = shuffle(q.o.map((_, i) => i));
    // Keep "all/none of the above"-style answers in place: they refer to other options.
    if (q.o.some((t) => /majibu|jibu sahihi|yote ni sahihi|hakuna jawabu/i.test(t))) return q;
    return Object.assign({}, q, { o: order.map((i) => q.o[i]), a: order.indexOf(q.a) });
  }
  function buildExam(b) {
    const text = shuffle(b.questions).slice(0, EXAM.text).map(shuffleOptions);
    const signs = shuffle(b.signs).slice(0, EXAM.signs).map((s) => signQuestion(s, b.signs));
    return shuffle(text.concat(signs));
  }
  function topics(b) {
    const t = [
      { key: "exam", name: "Maswali ya mitihani halisi", icon: "📝", pick: () => b.questions.filter((q) => q.src === "exam").map(shuffleOptions) },
      { key: "rules", name: "Taa, maumbo na sheria za alama", icon: "🚦", pick: () => b.questions.filter((q) => q.src === "rules").map(shuffleOptions) },
    ];
    for (const [cat, name] of Object.entries(b.sign_categories || {})) {
      const list = b.signs.filter((s) => s.cat === cat);
      if (list.length) t.push({ key: "s:" + cat, name, icon: "🛑", count: list.length, pick: () => list.map((s) => signQuestion(s, b.signs)) });
    }
    return t;
  }

  // ------------------------------------------------------------ progress (this phone only)
  const progress = {
    all() { return store.get("jp:hist", []); },
    add(entry) { const h = this.all(); h.unshift(entry); store.set("jp:hist", h.slice(0, 60)); },
    mistakes() { return store.get("jp:miss", {}); },
    record(q, correct) {
      const m = this.mistakes();
      if (correct) { if (m[q.id]) { m[q.id].n--; if (m[q.id].n <= 0) delete m[q.id]; } }
      else m[q.id] = { n: (m[q.id]?.n || 0) + 1, cat: q.src === "sign" ? q.cat : q.src };
      store.set("jp:miss", m);
    },
  };

  // ------------------------------------------------------------ layout pieces
  function top(title, sub, back) {
    return h("header", { class: "jp-top" },
      back ? h("button", { class: "jp-btn ghost sm jp-back", "aria-label": "Rudi", onclick: () => go(back), text: "←" }) : h("div", { class: "jp-badge", text: "J" }),
      h("div", {}, h("h1", { text: title }), sub ? h("p", { text: sub }) : null),
      h("button", { class: "jp-pill" + (hasPass() ? " on" : ""), onclick: () => hasPass() ? passSheet() : paySheet(),
        text: hasPass() ? "Kifurushi: siku " + daysLeft() : "Fungua yote" }));
  }
  function foot() {
    return h("p", { class: "jp-foot" }, "Jipime Udereva · imeletwa na ",
      h("a", { href: "https://zenjishoppazz.com", target: "_blank", rel: "noopener", text: "Zenjishoppazz" }),
      " · Mazoezi tu: kwa mtihani rasmi fuata maelekezo ya chuo chako cha udereva.");
  }
  function screen(...kids) { app.replaceChildren(...kids.flat().filter((k) => k != null && k !== false)); window.scrollTo(0, 0); }
  function loading(msg) { screen(h("div", { class: "jp-loading" }, h("div", {}, h("div", { class: "jp-spin" }), msg || "Inapakia…"))); }

  // ------------------------------------------------------------ home
  async function home() {
    const c = await loadCatalog();
    const s = c.stats || {};
    const locked = !hasPass();
    const tile = (icon, title, sub, onclick, tag, lock) => h("button", { class: "jp-tile", onclick },
      h("div", { class: "ic", text: icon }), h("div", {}, h("b", { text: title }), h("span", { text: sub })),
      tag ? h("span", { class: "tag" + (lock ? " lock" : ""), text: tag }) : null);
    screen(
      top("Jipime Udereva", "Mazoezi ya mtihani wa nadharia"),
      h("section", { class: "jp-hero" },
        h("h2", {}, "Faulu mtihani wa ", h("em", { text: "udereva" }), " mara ya kwanza."),
        h("p", { text: "Maswali ya mitihani halisi ya vyuo vya udereva, alama zote za barabarani kwa picha, na mitihani yenye muda kama ule wa kweli." }),
        h("div", { class: "jp-stats" },
          h("div", { class: "jp-stat" }, h("b", { text: s.exam_questions || 56 }), h("span", { text: "maswali ya mitihani" })),
          h("div", { class: "jp-stat" }, h("b", { text: s.signs || 157 }), h("span", { text: "alama kwa picha" })),
          h("div", { class: "jp-stat" }, h("b", { text: PASS_MARK + "%" }), h("span", { text: "alama za kufaulu" })))),
      h("div", { class: "jp-tiles" },
        tile("🎯", "Mtihani wa majaribio", (c.sample_size || 15) + " maswali · bure, bila kujisajili", () => go("#/sample"), "BURE"),
        tile("⏱️", "Mtihani kamili", (EXAM.text + EXAM.signs) + " maswali · dakika " + EXAM.minutes + " · kama wa kweli", () => locked ? paySheet() : go("#/exam"), locked ? "🔒" : null, locked),
        tile("📚", "Mazoezi kwa mada", "Jibu na uone maelezo papo hapo", () => locked ? paySheet() : go("#/practice"), locked ? "🔒" : null, locked),
        tile("🔁", "Rudia makosa yangu", "Maswali uliyowahi kukosea", () => locked ? paySheet() : go("#/mistakes"), locked ? "🔒" : null, locked),
        tile("🛑", "Alama za barabarani", (s.signs || 157) + " alama kwa makundi, na maana zake", () => go("#/signs"), "BURE"),
        tile("📈", "Maendeleo yangu", "Matokeo yako na maeneo dhaifu", () => go("#/progress")),
        tile("🏫", "Kwa vyuo vya udereva", "Nunua namba za wanafunzi kwa punguzo", () => go("#/shule"))),
      locked ? h("div", { style: { marginTop: "16px" } },
        h("button", { class: "jp-btn block", onclick: paySheet, text: "Fungua yote: " + money("TZS", c.pass.TZS) + " kwa siku " + c.pass.days }),
        h("p", { style: { textAlign: "center", margin: "10px 0 0" } }, h("button", { class: "jp-link", onclick: restoreSheet, text: "Tayari umelipa? Weka namba ya kifurushi" }))) : null,
      foot());
  }

  // ------------------------------------------------------------ quiz engine
  // mode: "sample" | "exam" (exam paper: 10 questions a page, submit at the end, timed)
  //       | "practice" (one question at a time, instant feedback)
  function runQuiz(questions, opts) {
    const mode = opts.mode;
    const answers = new Array(questions.length).fill(null);
    let i = 0, timer = null, deadline = opts.minutes ? Date.now() + opts.minutes * 60e3 : null, finished = false;
    const instant = mode === "practice";

    function render() {
      const q = questions[i];
      const chosen = answers[i];
      const reveal = instant && chosen != null;
      const timerEl = deadline ? h("span", { class: "jp-timer", id: "jp-timer" }) : null;
      const opts$ = q.o.map((text, k) => {
        let cls = "jp-opt";
        if (reveal) { if (k === q.a) cls += " right"; else if (k === chosen) cls += " wrong"; }
        else if (k === chosen) cls += " sel";
        return h("button", { class: cls, disabled: reveal || null, onclick: () => choose(k) },
          h("span", { class: "k", text: "ABCD"[k] || k + 1 }), h("span", { text }));
      });
      const done = answers.filter((a) => a != null).length;
      screen(
        top(opts.title, null, "#/"),
        h("div", { class: "jp-bar" },
          h("span", { text: (i + 1) + "/" + questions.length }),
          h("div", { class: "jp-progress" }, h("i", { style: { width: (done / questions.length * 100) + "%" } })),
          timerEl),
        h("article", { class: "jp-card" },
          h("div", { class: "jp-qnum", text: "Swali " + (i + 1) + (q.src === "exam" ? " · kutoka mtihani halisi" : q.src === "sign" ? " · alama" : "") }),
          h("div", { class: "jp-q", text: q.q }),
          q.img ? h("div", { class: "jp-sign" }, h("img", { src: signSrc(q.img), alt: "Alama ya barabarani", loading: "eager" })) : null,
          h("div", { class: "jp-opts" }, opts$),
          reveal ? h("div", { class: "jp-explain" },
            h("b", { text: chosen === q.a ? "✅ Sahihi!" : "❌ Si sahihi. Jibu: " + q.o[q.a] }),
            q.e ? h("span", { text: q.e }) : null) : null),
        h("div", { class: "jp-nav" },
          h("button", { class: "jp-btn ghost", disabled: i === 0 || null, onclick: () => { i--; render(); }, text: "← Nyuma" }),
          i < questions.length - 1
            ? h("button", { class: "jp-btn", onclick: () => { i++; render(); }, text: "Mbele →" })
            : h("button", { class: "jp-btn", onclick: confirmFinish, text: "Maliza" })),
        h("div", { class: "jp-grid" }, questions.map((qq, k) => {
          let cls = answers[k] != null ? "done" : "";
          if (instant && answers[k] != null) cls = answers[k] === qq.a ? "right" : "wrong";
          if (k === i) cls += " cur";
          return h("button", { class: cls, "aria-label": "Swali " + (k + 1), onclick: () => { i = k; render(); }, text: k + 1 });
        })));
      tick();
    }
    // ---- Exam paper layout (sample and full exam): like the real exam,
    // 10 questions per page, choose answers, submit once at the end.
    const PER_PAGE = 10;
    const pages = Math.ceil(questions.length / PER_PAGE);
    let page = 0;
    function answeredCount() { return answers.filter((a) => a != null).length; }
    function pageDone(p) {
      for (let k = p * PER_PAGE; k < Math.min(questions.length, (p + 1) * PER_PAGE); k++) if (answers[k] == null) return false;
      return true;
    }
    function updateCounters() {
      const done = answeredCount();
      const c = document.getElementById("jp-count"); if (c) c.textContent = done + "/" + questions.length + " yamejibiwa";
      const bar = document.getElementById("jp-prog"); if (bar) bar.style.width = (done / questions.length * 100) + "%";
      document.querySelectorAll(".jp-pages button").forEach((btn, p) => btn.classList.toggle("done", pageDone(p)));
    }
    function paperCard(k) {
      const q = questions[k];
      const card = h("article", { class: "jp-card jp-paper-q" + (answers[k] != null ? " answered" : ""), id: "jp-q" + k });
      const btns = q.o.map((text, v) => h("button", {
        class: "jp-opt" + (answers[k] === v ? " sel" : ""),
        "aria-pressed": answers[k] === v ? "true" : "false",
        onclick: () => {
          answers[k] = v;
          btns.forEach((bt, n) => { bt.classList.toggle("sel", n === v); bt.setAttribute("aria-pressed", n === v ? "true" : "false"); });
          card.classList.add("answered");
          updateCounters();
        },
      }, h("span", { class: "k", text: "ABCD"[v] || v + 1 }), h("span", { text })));
      card.append(...[
        h("div", { class: "jp-qnum", text: "Swali " + (k + 1) + (q.src === "sign" ? " · alama" : "") }),
        h("div", { class: "jp-q", text: q.q }),
        q.img ? h("div", { class: "jp-sign" }, h("img", { src: signSrc(q.img), alt: "Alama ya barabarani", loading: "lazy" })) : null,
        h("div", { class: "jp-opts" }, btns)].filter(Boolean));
      return card;
    }
    function renderPaged(focusK) {
      const from = page * PER_PAGE, to = Math.min(questions.length, from + PER_PAGE);
      const last = page === pages - 1;
      const cards = [];
      for (let k = from; k < to; k++) cards.push(paperCard(k));
      screen(
        top(opts.title, pages > 1 ? "Ukurasa " + (page + 1) + " kati ya " + pages : null, "#/"),
        h("div", { class: "jp-bar jp-sticky" },
          h("span", { id: "jp-count", text: answeredCount() + "/" + questions.length + " yamejibiwa" }),
          h("div", { class: "jp-progress" }, h("i", { id: "jp-prog", style: { width: (answeredCount() / questions.length * 100) + "%" } })),
          deadline ? h("span", { class: "jp-timer", id: "jp-timer" }) : null),
        page === 0 ? h("p", { class: "jp-hint", text: "Chagua jibu moja kwa kila swali. Unaweza kubadilisha jibu kabla ya kuwasilisha. Bonyeza “Wasilisha majibu” ukimaliza." }) : null,
        h("div", { class: "jp-paper" }, cards),
        h("div", { class: "jp-nav" },
          page > 0 ? h("button", { class: "jp-btn ghost", onclick: () => { page--; renderPaged(); }, text: "← Ukurasa uliopita" }) : null,
          last
            ? h("button", { class: "jp-btn", onclick: confirmFinish, text: "Wasilisha majibu" })
            : h("button", { class: "jp-btn", onclick: () => { page++; renderPaged(); }, text: "Ukurasa unaofuata →" })),
        pages > 1 ? h("div", { class: "jp-pages" }, Array.from({ length: pages }, (_, p) => {
          const a = p * PER_PAGE + 1, z = Math.min(questions.length, (p + 1) * PER_PAGE);
          return h("button", { class: (pageDone(p) ? "done" : "") + (p === page ? " cur" : ""), onclick: () => { page = p; renderPaged(); }, text: "Maswali " + a + "–" + z });
        })) : null);
      tick();
      if (focusK != null) {
        const el = document.getElementById("jp-q" + focusK);
        if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); }
      }
    }

    function choose(k) {
      if (instant && answers[i] != null) return;
      answers[i] = k;
      if (instant) { progress.record(questions[i], k === questions[i].a); render(); return; }
      if (i < questions.length - 1) setTimeout(() => { i++; render(); }, 220); else render();
    }
    function tick() {
      if (!deadline) return;
      const el = document.getElementById("jp-timer");
      const left = Math.max(0, deadline - Date.now());
      if (el) { const m = Math.floor(left / 60e3), s = Math.floor(left / 1e3) % 60; el.textContent = "⏱ " + m + ":" + String(s).padStart(2, "0"); el.classList.toggle("low", left < 120e3); }
      if (left <= 0 && !finished) { toast("Muda umekwisha!"); finish(); }
    }
    if (deadline) timer = setInterval(tick, 1000);
    function confirmFinish() {
      const left = answers.filter((a) => a == null).length;
      if (left && !confirm("Bado maswali " + left + " hayajajibiwa. Wasilisha hata hivyo?")) {
        // Take them to the first unanswered question.
        if (!instant) { const k = answers.findIndex((a) => a == null); page = Math.floor(k / PER_PAGE); renderPaged(k); }
        return;
      }
      finish();
    }
    function finish() {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      window.removeEventListener("hashchange", stop);
      if (!instant) questions.forEach((q, k) => answers[k] != null && progress.record(q, answers[k] === q.a));
      const right = questions.reduce((n, q, k) => n + (answers[k] === q.a ? 1 : 0), 0);
      const pct = Math.round(right / questions.length * 100);
      progress.add({ t: Date.now(), mode, right, total: questions.length, pct });
      if (mode === "sample") { count("sample_done"); if (pct >= PASS_MARK) count("sample_pass"); }
      if (mode === "exam") count("exam_done");
      results(questions, answers, pct, right, opts);
    }
    function stop() { clearInterval(timer); finished = true; window.removeEventListener("hashchange", stop); }
    window.addEventListener("hashchange", stop);
    if (instant) render(); else renderPaged();
  }

  function results(questions, answers, pct, right, opts) {
    const passed = pct >= PASS_MARK;
    let filter = "wrong";
    const list = h("div", { class: "jp-review" });
    function draw() {
      list.replaceChildren(...questions.map((q, k) => ({ q, k })).filter(({ q, k }) => filter === "all" || (filter === "wrong" ? answers[k] !== q.a : answers[k] === q.a))
        .map(({ q, k }) => h("article", { class: "jp-card" },
          q.img ? h("img", { src: signSrc(q.img), alt: "" }) : null,
          h("div", { class: "jp-qnum", text: "Swali " + (k + 1) }),
          h("div", { class: "jp-q", text: q.q }),
          answers[k] !== q.a ? h("div", { class: "ans bad", text: "Jibu lako: " + (answers[k] == null ? "halikujibiwa" : q.o[answers[k]]) }) : null,
          h("div", { class: "ans good", text: "Jibu sahihi: " + q.o[q.a] }),
          q.e ? h("div", { class: "jp-explain", text: q.e }) : null)));
      if (!list.children.length) list.append(h("p", { class: "jp-empty", text: filter === "wrong" ? "Hakuna kosa hata moja. Hongera!" : "Hakuna maswali hapa." }));
      chips.forEach((c) => c.classList.toggle("on", c.dataset.f === filter));
    }
    const chips = [["wrong", "Niliyokosea"], ["right", "Niliyopata"], ["all", "Yote"]].map(([f, t]) => h("button", { class: "jp-chip", "data-f": f, onclick: () => { filter = f; draw(); }, text: t }));
    const isSample = opts.mode === "sample";
    screen(
      top("Matokeo", opts.title, "#/"),
      h("section", { class: "jp-card jp-score" },
        h("div", { class: "jp-ring", style: { "--p": pct, "--c": passed ? "var(--good)" : "var(--bad)" } }, h("div", { text: pct + "%" })),
        h("h2", { text: passed ? "Umefaulu! 🎉" : "Bado kidogo" }),
        h("p", { text: right + " sahihi kati ya " + questions.length + " · alama za kufaulu ni " + PASS_MARK + "%" }),
        isSample && !hasPass() ? h("div", { style: { marginTop: "16px" } },
          h("p", { style: { marginBottom: "10px" }, text: "Unataka mitihani isiyo na kikomo, mazoezi kwa mada na kurudia makosa yako?" }),
          h("button", { class: "jp-btn block", onclick: paySheet, text: "Fungua yote" })) :
          h("div", { class: "jp-nav", style: { marginTop: "16px" } },
            h("button", { class: "jp-btn ghost", style: { color: "var(--ink)", boxShadow: "inset 0 0 0 2px var(--paper-2)" }, onclick: () => go("#/"), text: "Nyumbani" }),
            h("button", { class: "jp-btn", onclick: () => opts.again ? opts.again() : go("#/"), text: "Jaribu tena" }))),
      h("div", { class: "jp-filters" }, chips),
      list, foot());
    draw();
  }

  // ------------------------------------------------------------ modes
  async function sample() {
    loading("Tunaandaa mtihani wako…");
    const r = await api("GET", "/sample");
    if (!r.ok) { screen(top("Mtihani wa majaribio", null, "#/"), h("div", { class: "jp-err", text: r.message }), h("button", { class: "jp-btn", onclick: sample, text: "Jaribu tena" })); return; }
    count("sample_start");
    runQuiz(r.data.questions.map(shuffleOptions), { mode: "sample", title: "Mtihani wa majaribio" });
  }
  async function needBank() {
    if (!hasPass()) { go("#/"); paySheet(); return null; }
    loading("Inapakia maswali…");
    const b = await loadBank();
    if (!b) { go("#/"); toast(hasPass() ? "Hakuna mtandao. Jaribu tena." : "Kifurushi chako kimeisha."); if (!hasPass()) paySheet(); return null; }
    return b;
  }
  async function exam() {
    const b = await needBank(); if (!b) return;
    const start = () => runQuiz(buildExam(b), { mode: "exam", title: "Mtihani kamili", minutes: EXAM.minutes, again: start });
    start();
  }
  async function practice() {
    const b = await needBank(); if (!b) return;
    const miss = progress.mistakes();
    screen(top("Mazoezi kwa mada", "Chagua mada; utaona jibu na maelezo papo hapo", "#/"),
      h("div", { class: "jp-tiles" }, topics(b).map((t) => {
        const qs = t.pick();
        const weak = Object.values(miss).filter((m) => m.cat === t.key.replace(/^s:/, "")).length;
        return h("button", { class: "jp-tile", onclick: () => { const go2 = () => runQuiz(shuffle(t.pick()).slice(0, 20), { mode: "practice", title: t.name, again: go2 }); go2(); } },
          h("div", { class: "ic", text: t.icon }), h("div", {}, h("b", { text: t.name }), h("span", { text: qs.length + " maswali" + (weak ? " · makosa " + weak : "") })));
      })), foot());
  }
  async function mistakes() {
    const b = await needBank(); if (!b) return;
    const miss = progress.mistakes();
    const qs = [];
    for (const id of Object.keys(miss)) {
      const q = b.questions.find((x) => x.id === id);
      if (q) { qs.push(shuffleOptions(q)); continue; }
      const s = b.signs.find((x) => "sign" + x.id === id);
      if (s) qs.push(signQuestion(s, b.signs));
    }
    if (!qs.length) {
      screen(top("Rudia makosa yangu", null, "#/"), h("p", { class: "jp-empty", text: "Bado huna makosa yaliyohifadhiwa. Fanya mtihani au mazoezi kwanza; maswali utakayokosea yatakuja hapa hadi uyapate." }),
        h("button", { class: "jp-btn block", onclick: () => go("#/exam"), text: "Anza mtihani kamili" }), foot());
      return;
    }
    const start = () => runQuiz(shuffle(qs).slice(0, 25), { mode: "practice", title: "Rudia makosa yangu", again: () => go("#/mistakes") });
    start();
  }

  async function signsLib() {
    count("signs");
    loading();
    const { signs, cats } = await loadSigns();
    let cat = "", term = "";
    const grid = h("div", { class: "jp-signs" });
    const chipRow = h("div", { class: "jp-filters" });
    function draw() {
      const t = term.trim().toLowerCase();
      const list = signs.filter((s) => (!cat || s.cat === cat) && (!t || s.meaning.toLowerCase().includes(t)));
      grid.replaceChildren(...list.map((s) => h("button", { onclick: () => signSheet(s, cats) },
        h("img", { src: signSrc(s.img), alt: s.meaning, loading: "lazy" }), h("span", { text: s.meaning }))));
      if (!list.length) grid.append(h("p", { class: "jp-empty", text: "Hakuna alama inayolingana." }));
      chipRow.replaceChildren(...[["", "Zote"]].concat(Object.entries(cats)).map(([k, v]) =>
        h("button", { class: "jp-chip" + (k === cat ? " on" : ""), onclick: () => { cat = k; draw(); }, text: ((t) => t.charAt(0).toUpperCase() + t.slice(1))(v.replace(/^Alama za (amri za )?/, "")) })));
    }
    screen(top("Alama za barabarani", signs.length + " alama · gusa alama kuona maana", "#/"),
      h("input", { class: "jp-search", type: "search", placeholder: "Tafuta alama… (mf. kona, treni, kuegesha)", oninput: (e) => { term = e.target.value; draw(); } }),
      chipRow, grid,
      !hasPass() ? h("div", { style: { marginTop: "18px" } }, h("button", { class: "jp-btn block", onclick: paySheet, text: "Jipime kwa alama hizi: fungua mazoezi" })) : null,
      foot());
    draw();
  }

  function progressScreen() {
    const hist = progress.all();
    const miss = progress.mistakes();
    const names = Object.assign({ exam: "Maswali ya mitihani", rules: "Taa na sheria" }, (bank && bank.sign_categories) || {});
    const byCat = {};
    for (const m of Object.values(miss)) byCat[m.cat] = (byCat[m.cat] || 0) + m.n;
    const weak = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const max = weak.length ? weak[0][1] : 1;
    const exams = hist.filter((x) => x.mode === "exam");
    const avg = exams.length ? Math.round(exams.slice(0, 5).reduce((n, x) => n + x.pct, 0) / Math.min(5, exams.length)) : null;
    screen(top("Maendeleo yangu", "Yamehifadhiwa kwenye simu hii", "#/"),
      avg != null ? h("section", { class: "jp-hero" }, h("h2", {}, "Wastani wa mitihani 5 ya mwisho: ", h("em", { text: avg + "%" })),
        h("p", { text: avg >= PASS_MARK ? "Uko tayari! Endelea kujipima ili kubaki imara." : "Lenga " + PASS_MARK + "% au zaidi mara tatu mfululizo kabla ya mtihani wako." })) : null,
      h("div", { class: "jp-sec", text: "Maeneo ya kuyafanyia kazi" }),
      weak.length ? h("div", { class: "jp-weak" }, weak.map(([c, n]) => h("div", { class: "row" },
        h("div", { text: (names[c] || c) + " · makosa " + n }), h("div", { class: "jp-meter" }, h("i", { style: { width: (n / max * 100) + "%" } }))))) :
        h("p", { class: "jp-empty", text: "Bado hakuna. Fanya mtihani ili tuone unapohitaji mazoezi zaidi." }),
      h("div", { class: "jp-sec", text: "Matokeo ya karibuni" }),
      hist.length ? h("div", { class: "jp-hist" }, hist.slice(0, 15).map((x) => h("div", { class: "row" },
        h("b", { style: { color: x.pct >= PASS_MARK ? "#7fd39b" : "#ff9a85" }, text: x.pct + "%" }),
        h("span", { text: ({ exam: "Mtihani kamili", sample: "Majaribio", practice: "Mazoezi" }[x.mode] || x.mode) + " · " + x.right + "/" + x.total + " · " + new Date(x.t).toLocaleDateString("sw-TZ") })))) :
        h("p", { class: "jp-empty", text: "Hujafanya mtihani bado." }),
      foot());
  }

  // ------------------------------------------------------------ sheets
  function sheet(...kids) {
    const bg = h("div", { class: "jp-sheet-bg", role: "dialog", "aria-modal": "true", onclick: (e) => { if (e.target === bg) close(); } });
    const close = () => { bg.remove(); document.removeEventListener("keydown", esc); };
    const esc = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc);
    bg.append(h("div", { class: "jp-sheet" }, kids));
    document.body.append(bg);
    return close;
  }
  function signSheet(s, cats) {
    const close = sheet(h("div", { class: "jp-bigsign" }, h("img", { src: signSrc(s.img), alt: s.meaning })),
      h("h3", { text: s.meaning }), h("p", { class: "sub", text: cats[s.cat] || "" }),
      h("button", { class: "jp-btn block dark", onclick: () => close(), text: "Sawa" }));
  }
  function guessCurrency() {
    const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || "");
    return /Dar_es_Salaam|Africa\//.test(tz) || /sw/i.test(navigator.language || "") ? "TZS" : "USD";
  }
  async function paySheet() {
    count("price");
    const c = await loadCatalog();
    let cur = store.get("jp:cur", guessCurrency());
    const priceEl = h("div", { class: "jp-price" });
    const methods = h("p", { class: "jp-note" });
    const err = h("div", { class: "jp-err", hidden: true });
    const phone = h("input", { type: "tel", inputmode: "tel", autocomplete: "tel", placeholder: "07XX XXX XXX", value: store.get("jp:phone", "") });
    const email = h("input", { type: "email", autocomplete: "email", placeholder: "jina@mfano.com (si lazima)", value: store.get("jp:email", "") });
    const seg = h("div", { class: "jp-seg" });
    const btn = h("button", { class: "jp-btn block", onclick: pay });
    function draw() {
      priceEl.replaceChildren(h("b", { text: money(cur, c.pass[cur]) }), h("span", { text: "kwa siku " + c.pass.days }));
      methods.textContent = cur === "TZS" ? "Lipa kwa M-Pesa, Mixx by Yas (Tigo Pesa), Airtel Money au kadi." : "Pay by card, Apple Pay or Google Pay.";
      seg.replaceChildren(...["TZS", "USD"].map((k) => h("button", { class: k === cur ? "on" : "", onclick: () => { cur = k; store.set("jp:cur", k); draw(); }, text: k === "TZS" ? "TSh (Tanzania)" : "USD (nje)" })));
      btn.textContent = "Lipa " + money(cur, c.pass[cur]);
    }
    async function pay() {
      err.hidden = true;
      btn.disabled = true; btn.textContent = "Inafungua malipo…";
      store.set("jp:phone", phone.value.trim()); store.set("jp:email", email.value.trim());
      count("pay");
      const r = await api("POST", "/checkout", {
        currency: cur, return_url: location.origin + location.pathname,
        phone: phone.value.trim() || null, email: email.value.trim() || null,
      });
      if (!r.ok) { err.textContent = r.message; err.hidden = false; btn.disabled = false; draw(); return; }
      store.set("jp:pending", r.data.tx_ref);
      location.href = r.data.checkout_url;
    }
    draw();
    sheet(h("h3", { text: "Fungua Jipime yote" }),
      h("p", { class: "sub", text: "Malipo mara moja. Hakuna usajili, hakuna makato ya kila mwezi." }),
      h("ul", { class: "jp-feats" },
        h("li", { text: "Mitihani kamili isiyo na kikomo, yenye muda kama wa kweli" }),
        h("li", { text: ((c.stats && c.stats.questions) || 80) + " maswali + " + ((c.stats && c.stats.signs) || 157) + " alama kwa picha" }),
        h("li", { text: "Mazoezi kwa mada, yenye majibu na maelezo papo hapo" }),
        h("li", { text: "Rudia makosa yako hadi uyapate yote" }),
        h("li", { text: "Inafanya kazi hata bila mtandao baada ya kupakia" })),
      seg, priceEl,
      h("label", { class: "jp-field" }, "Namba ya simu (kwa M-Pesa n.k.)", phone),
      h("label", { class: "jp-field" }, "Barua pepe", email),
      err, btn, methods,
      h("p", { style: { textAlign: "center", margin: "8px 0 0" } }, h("button", { class: "jp-link", style: { color: "var(--blue)" }, onclick: () => { document.querySelector(".jp-sheet-bg")?.remove(); restoreSheet(); }, text: "Tayari nina namba ya kifurushi" })));
  }
  function restoreSheet() {
    const input = h("input", { placeholder: "JP-XXXX-XXXX", autocapitalize: "characters", autocomplete: "off", style: { textTransform: "uppercase", letterSpacing: "2px" } });
    const err = h("div", { class: "jp-err", hidden: true });
    const btn = h("button", { class: "jp-btn block", text: "Fungua", onclick: async () => {
      err.hidden = true; btn.disabled = true;
      const r = await api("GET", "/pass/" + encodeURIComponent(input.value.trim()));
      btn.disabled = false;
      if (!r.ok) { err.textContent = r.message; err.hidden = false; return; }
      if (r.data.status !== "active") { err.textContent = "Kifurushi hiki kimeisha muda wake. Lipa tena ili kuendelea."; err.hidden = false; return; }
      setPass(r.data); close(); toast("Karibu tena! Kifurushi kimefunguliwa."); route();
    } });
    const close = sheet(h("h3", { text: "Weka namba ya kifurushi" }),
      h("p", { class: "sub", text: "Uliipata baada ya kulipa. Inafanya kazi kwenye simu yoyote." }),
      h("label", { class: "jp-field" }, "Namba", input), err, btn);
    setTimeout(() => input.focus(), 50);
  }
  function passSheet() {
    const close = sheet(h("h3", { text: "Kifurushi chako" }),
      h("p", { class: "sub", text: "Kinaisha baada ya siku " + daysLeft() + " (" + new Date(pass.expires_at).toLocaleDateString("sw-TZ") + "). Hifadhi namba hii ili kufungua kwenye simu nyingine:" }),
      h("div", { class: "jp-code", text: pass.code }),
      h("button", { class: "jp-btn block dark", onclick: () => { navigator.clipboard?.writeText(pass.code).then(() => toast("Imenakiliwa")); }, text: "Nakili namba" }),
      h("p", { style: { textAlign: "center", margin: "10px 0 0" } }, h("button", { class: "jp-link", style: { color: "var(--blue)" }, onclick: () => close(), text: "Funga" })));
  }
  function setPass(data) {
    pass = { code: data.code, expires_at: data.expires_at };
    store.set("jp:pass", pass);
    bank = null; store.del("jp:bank");
  }


  // ------------------------------------------------------------ driving schools
  // A school buys N student codes; each code starts its days when the student first uses it.
  // The school's page is opened with its manager code (JS-XXXX-XXXX), kept on this device.
  const appLink = () => location.origin + location.pathname;
  const schoolMsg = (code) => "Karibu Jipime Udereva! Jiandae kwa mtihani wa nadharia ya udereva.\n" +
    "1. Fungua: " + appLink() + "\n2. Bonyeza \"Tayari umelipa? Weka namba ya kifurushi\"\n3. Weka namba yako: " + code +
    "\nUna siku " + ((catalog && catalog.pass && catalog.pass.days) || 30) + " kuanzia unapoitumia mara ya kwanza.";

  async function schoolHome() {
    count("school");
    const c = await loadCatalog();
    const packs = c.school_packs || [];
    let size = (packs[1] || packs[0] || {}).size, cur = store.get("jp:cur", guessCurrency());
    const err = h("div", { class: "jp-err", hidden: true });
    const name = h("input", { autocomplete: "organization", placeholder: "Mf. Masingini Driving School", value: store.get("jp:school-name", "") });
    const phone = h("input", { type: "tel", inputmode: "tel", autocomplete: "tel", placeholder: "07XX XXX XXX", value: store.get("jp:phone", "") });
    const email = h("input", { type: "email", autocomplete: "email", placeholder: "si lazima", value: store.get("jp:email", "") });
    const cards = h("div", { class: "jp-tiles" });
    const seg = h("div", { class: "jp-seg" });
    const btn = h("button", { class: "jp-btn block", onclick: pay });
    function draw() {
      seg.replaceChildren(...["TZS", "USD"].map((k) => h("button", { class: k === cur ? "on" : "", onclick: () => { cur = k; store.set("jp:cur", k); draw(); }, text: k === "TZS" ? "TSh" : "USD" })));
      cards.replaceChildren(...packs.map((p) => {
        const each = p[cur] / p.size, single = c.pass[cur];
        const save = Math.round((1 - each / single) * 100);
        return h("button", { class: "jp-tile" + (p.size === size ? " pick" : ""), "aria-pressed": p.size === size ? "true" : "false", onclick: () => { size = p.size; draw(); } },
          h("div", { class: "ic", text: p.size }),
          h("div", {}, h("b", { text: "Wanafunzi " + p.size + " · " + money(cur, p[cur]) }), h("span", { text: money(cur, each) + " kwa mwanafunzi" })),
          save > 0 ? h("span", { class: "tag", text: "-" + save + "%" }) : null);
      }));
      const p = packs.find((x) => x.size === size);
      btn.textContent = p ? "Lipa " + money(cur, p[cur]) : "Chagua kifurushi";
      btn.disabled = !p || null;
    }
    async function pay() {
      err.hidden = true;
      if (name.value.trim().length < 2 || !phone.value.trim()) { err.textContent = "Weka jina la chuo na namba ya simu."; err.hidden = false; return; }
      store.set("jp:school-name", name.value.trim()); store.set("jp:phone", phone.value.trim()); store.set("jp:email", email.value.trim());
      btn.disabled = true; btn.textContent = "Inafungua malipo…";
      count("school_pay");
      const r = await api("POST", "/school/checkout", { size, currency: cur, school_name: name.value.trim(), phone: phone.value.trim(), email: email.value.trim() || null, return_url: appLink() });
      if (!r.ok) { err.textContent = r.message; err.hidden = false; draw(); return; }
      location.href = r.data.checkout_url;
    }
    draw();
    const mine = store.get("jp:school", null);
    screen(top("Kwa vyuo vya udereva", "Namba za wanafunzi kwa bei ya jumla", "#/"),
      mine ? h("button", { class: "jp-btn block dark", style: { marginBottom: "14px" }, onclick: () => go("#/shule/ukurasa"), text: "Fungua ukurasa wa chuo chako →" }) : null,
      h("section", { class: "jp-hero" },
        h("h2", {}, "Wape wanafunzi wako ", h("em", { text: "mazoezi" }), " kabla ya mtihani."),
        h("p", { text: "Nunua namba za wanafunzi kwa pamoja. Kila namba inaanza siku zake " + c.pass.days + " pale mwanafunzi anapoitumia mara ya kwanza, hivyo unaweza kuzigawa kadri wanafunzi wapya wanavyojiunga." }),
        h("ul", { class: "jp-feats light" },
          h("li", { text: "Ukurasa wa chuo: ona namba zipi zimetumika na zipi bado" }),
          h("li", { text: "Andika jina la mwanafunzi kwenye kila namba" }),
          h("li", { text: "Chapisha kadi za namba au zitume kwa WhatsApp" }))),
      h("div", { class: "jp-sec", text: "Chagua kifurushi" }), seg, cards,
      h("div", { class: "jp-card", style: { marginTop: "14px" } },
        h("label", { class: "jp-field" }, "Jina la chuo", name),
        h("label", { class: "jp-field" }, "Namba ya simu (ya malipo na mawasiliano)", phone),
        h("label", { class: "jp-field" }, "Barua pepe", email),
        err, btn,
        h("p", { class: "jp-note", text: cur === "TZS" ? "Lipa kwa M-Pesa, Mixx by Yas, Airtel Money au kadi." : "Pay by card, Apple Pay or Google Pay." })),
      h("p", { style: { textAlign: "center", margin: "14px 0 0" } }, h("button", { class: "jp-link", onclick: schoolRestore, text: "Tayari nina namba ya chuo (JS-…)" })),
      foot());
  }

  function schoolRestore() {
    const input = h("input", { placeholder: "JS-XXXX-XXXX", autocapitalize: "characters", autocomplete: "off", style: { textTransform: "uppercase", letterSpacing: "2px" } });
    const err = h("div", { class: "jp-err", hidden: true });
    const btn = h("button", { class: "jp-btn block", text: "Fungua ukurasa", onclick: async () => {
      err.hidden = true; btn.disabled = true;
      const r = await api("GET", "/school", null, null, { "X-School-Code": input.value.trim() });
      btn.disabled = false;
      if (!r.ok) { err.textContent = r.message; err.hidden = false; return; }
      store.set("jp:school", r.data.admin_code); close(); go("#/shule/ukurasa");
    } });
    const close = sheet(h("h3", { text: "Namba ya chuo" }),
      h("p", { class: "sub", text: "Uliipata baada ya kulipa (inaanza na JS-). Si namba ya mwanafunzi." }),
      h("label", { class: "jp-field" }, "Namba", input), err, btn);
    setTimeout(() => input.focus(), 50);
  }

  async function handleSchoolReturn(txRef) {
    loading("Tunathibitisha malipo ya chuo…");
    let r;
    for (let k = 0; k < 6; k++) {
      r = await api("POST", "/school/confirm", { tx_ref: txRef });
      if (r.ok || r.status !== 409) break;
      await new Promise((res) => setTimeout(res, 3000));
    }
    if (!r.ok) {
      screen(top("Malipo", null, "#/shule"), h("div", { class: "jp-err", text: r.message || "Hatukuweza kuthibitisha malipo bado." }),
        h("p", { text: "Kama pesa imekatwa, subiri dakika moja kisha bonyeza hapa:" }),
        h("button", { class: "jp-btn", onclick: () => { location.href = location.pathname + "?status=successful&tx_ref=" + encodeURIComponent(txRef); }, text: "Thibitisha tena" }), foot());
      return true;
    }
    store.set("jp:school", r.data.admin_code);
    history.replaceState(null, "", location.pathname + "#/shule/ukurasa"); // no hashchange: keep the "just paid" view
    schoolDash(r.data, true);
    return true;
  }

  async function schoolDash(preloaded, justPaid) {
    const admin = store.get("jp:school", null);
    if (!admin) { go("#/shule"); return; }
    let d = preloaded && preloaded.codes ? preloaded : null;
    if (!d) {
      loading();
      const r = await api("GET", "/school", null, null, { "X-School-Code": admin });
      if (!r.ok) { store.del("jp:school"); screen(top("Ukurasa wa chuo", null, "#/shule"), h("div", { class: "jp-err", text: r.message }), foot()); return; }
      d = r.data;
    }
    await loadCatalog();
    let filter = "unused";
    const list = h("div", { class: "jp-codes" });
    const chipsRow = h("div", { class: "jp-filters" });
    const stateName = { unused: "Haijatumika", active: "Inatumika", expired: "Imeisha" };
    function draw() {
      chipsRow.replaceChildren(...[["unused", "Hazijatumika (" + d.counts.unused + ")"], ["active", "Zinatumika (" + d.counts.active + ")"], ["expired", "Zimeisha (" + d.counts.expired + ")"], ["all", "Zote (" + d.size + ")"]]
        .map(([f, t]) => h("button", { class: "jp-chip" + (f === filter ? " on" : ""), onclick: () => { filter = f; draw(); }, text: t })));
      const rows = d.codes.filter((x) => filter === "all" || x.state === filter);
      list.replaceChildren(...rows.map((x) => {
        const label = h("input", { class: "jp-label", value: x.label || "", placeholder: "Jina la mwanafunzi", maxlength: 80,
          onchange: async (e) => {
            const v = e.target.value.trim();
            const r = await api("POST", "/school/codes/" + encodeURIComponent(x.code), { label: v || null }, null, { "X-School-Code": admin });
            if (r.ok) { x.label = v; toast("Imehifadhiwa"); } else toast(r.message);
          } });
        return h("div", { class: "jp-coderow" },
          h("div", { class: "c" }, h("b", { text: x.code }),
            h("span", { class: "st " + x.state, text: stateName[x.state] + (x.expires_at ? " · hadi " + new Date(x.expires_at).toLocaleDateString("sw-TZ") : "") })),
          label,
          h("div", { class: "a" },
            h("a", { class: "jp-btn sm", href: "https://wa.me/?text=" + encodeURIComponent(schoolMsg(x.code)), target: "_blank", rel: "noopener", text: "WhatsApp" }),
            h("button", { class: "jp-btn sm ghost", onclick: () => navigator.clipboard?.writeText(x.code).then(() => toast("Imenakiliwa")), text: "Nakili" })));
      }));
      if (!rows.length) list.append(h("p", { class: "jp-empty", text: "Hakuna namba hapa." }));
    }
    const printSheet = h("div", { class: "jp-print" }, d.codes.filter((x) => x.state === "unused").map((x) =>
      h("div", { class: "pc" }, h("b", { text: "Jipime Udereva" }), h("div", { class: "code", text: x.code }),
        h("p", { text: "Fungua " + appLink().replace(/^https?:\/\//, "") + " → \"Tayari umelipa? Weka namba ya kifurushi\". Siku " + d.days + " zinaanza unapoitumia." }),
        x.label ? h("i", { text: x.label }) : null, h("small", { text: d.school_name }))));
    screen(top(d.school_name, "Ukurasa wa chuo", "#/shule"),
      justPaid ? h("div", { class: "jp-card", style: { marginBottom: "14px" } },
        h("b", { text: "Malipo yamepokelewa. Asante! 🎉" }),
        h("p", { style: { margin: "6px 0" }, text: "Hii ni namba ya chuo chako. Itunze: ndiyo inayofungua ukurasa huu kwenye simu au kompyuta nyingine. Usiwape wanafunzi." }),
        h("div", { class: "jp-code", text: d.admin_code })) : null,
      h("div", { class: "jp-stats", style: { marginBottom: "10px" } },
        h("div", { class: "jp-stat" }, h("b", { text: d.counts.unused }), h("span", { text: "hazijatumika" })),
        h("div", { class: "jp-stat" }, h("b", { text: d.counts.active }), h("span", { text: "zinatumika" })),
        h("div", { class: "jp-stat" }, h("b", { text: d.counts.expired }), h("span", { text: "zimeisha" }))),
      h("div", { class: "jp-nav", style: { marginTop: "6px" } },
        h("button", { class: "jp-btn", onclick: () => window.print(), text: "🖨 Chapisha kadi" }),
        h("button", { class: "jp-btn ghost", onclick: () => navigator.clipboard?.writeText(d.codes.filter((x) => x.state === "unused").map((x) => x.code).join("\n")).then(() => toast("Namba zote zimenakiliwa")), text: "Nakili zote" })),
      chipsRow, list,
      h("p", { class: "jp-note", style: { color: "#b9bdc3", textAlign: "center" } }, "Namba ya chuo: ", h("b", { text: d.admin_code }), " · ",
        h("button", { class: "jp-link", onclick: () => go("#/shule"), text: "Nunua namba zaidi" })),
      foot(), printSheet);
    draw();
  }

  // ------------------------------------------------------------ back from Flutterwave
  async function handleReturn() {
    const txRef = params.get("tx_ref");
    if (!txRef || !/^jps?_/.test(txRef)) return false;
    const status = params.get("status");
    history.replaceState(null, "", location.pathname + location.hash);
    if (status && status !== "successful" && status !== "completed") {
      toast("Malipo hayakukamilika.");
      return false;
    }
    if (/^jps_/.test(txRef)) return handleSchoolReturn(txRef);
    loading("Tunathibitisha malipo yako…");
    let r;
    for (let k = 0; k < 6; k++) { // mobile money can take a few seconds to confirm
      r = await api("POST", "/confirm", { tx_ref: txRef });
      if (r.ok || r.status !== 409) break;
      await new Promise((res) => setTimeout(res, 3000));
    }
    if (!r.ok) {
      screen(top("Malipo", null, "#/"), h("div", { class: "jp-err", text: r.message || "Hatukuweza kuthibitisha malipo bado." }),
        h("p", { text: "Kama pesa imekatwa, subiri dakika moja kisha bonyeza hapa:" }),
        h("button", { class: "jp-btn", onclick: () => { location.href = location.pathname + "?status=successful&tx_ref=" + encodeURIComponent(txRef); }, text: "Thibitisha tena" }), foot());
      return true;
    }
    store.del("jp:pending");
    setPass(r.data);
    screen(top("Asante!", "Kifurushi kimefunguliwa"),
      h("section", { class: "jp-card", style: { textAlign: "center" } },
        h("h2", { style: { margin: "0 0 6px", font: "900 24px var(--display)" }, text: "Umefungua Jipime yote 🎉" }),
        h("p", { text: "Kwa siku " + daysLeft() + ". Hifadhi namba hii: itakusaidia kufungua kwenye simu nyingine." }),
        h("div", { class: "jp-code", text: r.data.code }),
        h("button", { class: "jp-btn block dark", onclick: () => { navigator.clipboard?.writeText(r.data.code).then(() => toast("Imenakiliwa")); }, text: "Nakili namba" }),
        h("div", { style: { height: "10px" } }),
        h("button", { class: "jp-btn block", onclick: () => go("#/exam"), text: "Anza mtihani kamili" })),
      foot());
    return true;
  }

  // ------------------------------------------------------------ router
  function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
  function route() {
    document.querySelector(".jp-sheet-bg")?.remove();
    const r = location.hash.replace(/^#/, "") || "/";
    ({ "/": home, "/sample": sample, "/exam": exam, "/practice": practice, "/mistakes": mistakes, "/signs": signsLib, "/progress": progressScreen, "/shule": schoolHome, "/shule/ukurasa": schoolDash }[r] || home)();
  }
  window.addEventListener("hashchange", route);
  (async () => {
    count("visit");
    if (await handleReturn()) return;
    route();
  })();
})();
