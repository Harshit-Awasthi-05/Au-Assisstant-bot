(() => {
  "use strict";

  // ---------- config (override with window.AU_CHAT_CONFIG before this script) ----------
  const CFG = Object.assign({
    api: new URLSearchParams(location.search).get("api") || "",   // "" = same origin
    helpline: "1800 1200 1200",
    helplineTel: "tel:18001200120",
    base: "https://www.aubank.in",
    loginUrl: "https://www.aubank.in",
    branchUrl: "https://www.aubank.in",
    complaintUrl: "https://www.aubank.in",
    contactUrl: "https://www.aubank.in",
    maxChars: 500,
  }, window.AU_CHAT_CONFIG || {});

  // ---------- UI strings. The backend auto-detects the reply language from the message;
  // this selector only changes the widget's own labels and suggested questions. ----------
  const T = {
    en: {
      hello: "Hi, I'm the AU Assistant", intro: "I answer from the AU Bank website: products, rates, charges and processes. Pick a question or type your own.",
      note: "General information only, not personal or financial advice. Never share your OTP, PIN, CVV or password here.",
      ph: "Ask about accounts, cards, loans, charges…", sources: "Sources", related: "You could also ask",
      suggest: ["What documents do I need to open a savings account?", "What are the charges on a savings account?", "Compare two savings accounts", "What is an EMI? Explain simply"],
      guard: "Looks like you're typing a card number, Aadhaar, OTP or PIN. For your safety, remove it before sending. AU Bank never asks for these in chat.",
      escTitle: "This needs a secure channel", escText: "I can't see or change your account, and I haven't done anything for you. Please use one of these official options:",
      call: "Call " , login: "Log in to AU", branch: "Find a branch", complaint: "Raise a complaint",
      miss1: "Try rephrasing, or pick a topic:", miss2Title: "Still no luck", miss2: "Our support team can help directly.", support: "Talk to support",
      err: "Something went wrong. Please try again.", retry: "Try again", copy: "Copy answer", copied: "Copied", up: "Helpful", down: "Not helpful", thanks: "Thanks for the feedback",
      simple: "Explain this simply", simpleQ: "Please explain that again in very simple words.", topics: ["Savings account", "Credit card", "Home loan", "Fixed deposit"],
      rate: "How was this chat?", listening: "Listening…", micErr: "Voice input isn't available in this browser.",
    },
    hi: {
      hello: "नमस्ते, मैं AU असिस्टेंट हूँ", intro: "मैं AU Bank वेबसाइट से जवाब देता हूँ: उत्पाद, ब्याज दरें, शुल्क और प्रक्रियाएँ। नीचे से सवाल चुनें या खुद लिखें।",
      note: "यह केवल सामान्य जानकारी है, व्यक्तिगत या वित्तीय सलाह नहीं। यहाँ OTP, PIN, CVV या पासवर्ड कभी साझा न करें।",
      ph: "खाते, कार्ड, लोन, शुल्क के बारे में पूछें…", sources: "स्रोत", related: "आप यह भी पूछ सकते हैं",
      suggest: ["बचत खाता खोलने के लिए कौन से दस्तावेज़ चाहिए?", "बचत खाते पर कितने शुल्क लगते हैं?", "दो बचत खातों की तुलना करें", "EMI क्या है? आसान भाषा में समझाइए"],
      guard: "लगता है आप कार्ड नंबर, आधार, OTP या PIN लिख रहे हैं। सुरक्षा के लिए इसे हटाकर भेजें। AU Bank चैट में ये कभी नहीं माँगता।",
      escTitle: "इसके लिए सुरक्षित माध्यम चाहिए", escText: "मैं आपका खाता देख या बदल नहीं सकता, और मैंने आपके लिए कुछ नहीं किया है। कृपया इन आधिकारिक विकल्पों का उपयोग करें:",
      call: "कॉल करें ", login: "AU में लॉगिन", branch: "शाखा खोजें", complaint: "शिकायत दर्ज करें",
      miss1: "दूसरे शब्दों में पूछें, या विषय चुनें:", miss2Title: "अभी भी जवाब नहीं मिला", miss2: "हमारी सहायता टीम सीधे मदद कर सकती है।", support: "सहायता से बात करें",
      err: "कुछ गड़बड़ हो गई। कृपया फिर कोशिश करें।", retry: "फिर कोशिश करें", copy: "जवाब कॉपी करें", copied: "कॉपी हो गया", up: "उपयोगी", down: "उपयोगी नहीं", thanks: "फ़ीडबैक के लिए धन्यवाद",
      simple: "आसान भाषा में समझाएँ", simpleQ: "कृपया इसे बहुत आसान शब्दों में फिर से समझाइए।", topics: ["बचत खाता", "क्रेडिट कार्ड", "होम लोन", "फिक्स्ड डिपॉजिट"],
      rate: "यह चैट कैसी रही?", listening: "सुन रहा हूँ…", micErr: "इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है।",
    },
    hinglish: {
      hello: "Namaste, main AU Assistant hoon", intro: "Main AU Bank website se jawab deta hoon: products, rates, charges aur process. Neeche se sawal chuno ya khud likho.",
      note: "Yeh sirf general information hai, personal ya financial advice nahi. Yahan OTP, PIN, CVV ya password kabhi share na karein.",
      ph: "Accounts, cards, loans, charges ke baare mein poochein…", sources: "Sources", related: "Aap yeh bhi pooch sakte hain",
      suggest: ["Savings account kholne ke liye kaun se documents chahiye?", "Savings account par kitne charges lagte hain?", "Do savings accounts compare karo", "EMI kya hai? Simple bhasha mein samjhao"],
      guard: "Lagta hai aap card number, Aadhaar, OTP ya PIN likh rahe hain. Safety ke liye ise hata kar bhejein. AU Bank chat mein yeh kabhi nahi maangta.",
      escTitle: "Iske liye secure channel chahiye", escText: "Main aapka account dekh ya badal nahi sakta, aur maine aapke liye kuch nahi kiya hai. Kripya yeh official options use karein:",
      call: "Call karein ", login: "AU mein login", branch: "Branch dhundhein", complaint: "Complaint darj karein",
      miss1: "Dusre shabdon mein poochein, ya topic chunein:", miss2Title: "Abhi bhi jawab nahi mila", miss2: "Support team seedha madad kar sakti hai.", support: "Support se baat karein",
      err: "Kuch gadbad ho gayi. Kripya phir try karein.", retry: "Phir try karein", copy: "Answer copy karein", copied: "Copy ho gaya", up: "Helpful", down: "Helpful nahi", thanks: "Feedback ke liye shukriya",
      simple: "Simple mein samjhao", simpleQ: "Please ise bahut simple words mein dobara samjhao.", topics: ["Savings account", "Credit card", "Home loan", "Fixed deposit"],
      rate: "Yeh chat kaisi rahi?", listening: "Sun raha hoon…", micErr: "Is browser mein voice input available nahi hai.",
    },
  };
  const SPEECH_LANG = { en: "en-IN", hi: "hi-IN", hinglish: "en-IN" };

  // ---------- state ----------
  const $ = (id) => document.getElementById(id);
  const el = { launcher: $("launcher"), panel: $("panel"), log: $("log"), form: $("form"), input: $("input"), send: $("send"),
    mic: $("mic"), lang: $("lang"), close: $("close"), newchat: $("newchat"), textsize: $("textsize"), banner: $("banner"),
    offline: $("offline"), count: $("count") };
  let lang = "en", busy = false, misses = 0, lastQuestion = "", abortCtl = null, recog = null, listening = false;
  let sessionId = newSession();

  function newSession() {
    const a = new Uint8Array(12); crypto.getRandomValues(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  const t = (k) => T[lang][k];

  // ---------- helpers ----------
  function h(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid != null) n.append(kid.nodeType ? kid : document.createTextNode(kid));
    return n;
  }
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function safeUrl(u) { try { const x = new URL(u, CFG.base); return /^https?:$/.test(x.protocol) ? x.href : "#"; } catch { return "#"; } }
  function scroll() { el.log.scrollTop = el.log.scrollHeight; }

  // minimal safe markdown: **bold**, lists, paragraphs, [n] -> citation links
  function render(text, sources) {
    const map = {}; (sources || []).forEach((s) => (map[s.id] = s));
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\[(\d+)\]/g, (m, n) => {
      const src = map[n];
      return src ? `<a class="cite" href="${esc(safeUrl(src.citation_url || src.url))}" target="_blank" rel="noopener" aria-label="Source ${n}: ${esc(src.title)}">${n}</a>` : m;
    });
    const out = []; let list = null;
    const flush = () => { if (list) { out.push(`<${list.t}>${list.items.join("")}</${list.t}>`); list = null; } };
    for (const line of text.split("\n")) {
      const li = line.match(/^\s*(?:([-*•])|(\d+)[.)])\s+(.*)/);
      if (li) { const tp = li[1] ? "ul" : "ol"; if (!list || list.t !== tp) { flush(); list = { t: tp, items: [] }; } list.items.push(`<li>${inline(li[3])}</li>`); }
      else { flush(); if (line.trim()) out.push(`<p>${inline(line)}</p>`); }
    }
    flush(); return out.join("");
  }

  // ---------- panel open/close + focus trap ----------
  function openPanel() {
    el.panel.hidden = false; el.launcher.setAttribute("aria-expanded", "true");
    if (!el.log.children.length) welcome();
    el.input.focus();
  }
  function closePanel() { el.panel.hidden = true; el.launcher.focus(); stopVoice(); }
  el.launcher.addEventListener("click", () => (el.panel.hidden ? openPanel() : closePanel()));
  el.close.addEventListener("click", closePanel);
  el.panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); closePanel(); return; }
    if (e.key !== "Tab") return;
    const f = [...el.panel.querySelectorAll("button, select, textarea, a[href], [tabindex='0']")].filter((n) => !n.disabled && !n.hidden && n.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  // ---------- welcome ----------
  function welcome() {
    const chips = t("suggest").map((q) => h("button", { class: "chip", type: "button", onclick: () => ask(q) }, q));
    el.log.append(h("div", { class: "msg bot welcome" },
      h("div", { class: "bubble" }, h("h3", { text: t("hello") }), h("p", { text: t("intro") }),
        h("div", { class: "chips" }, chips), h("p", { class: "note", text: t("note") }))));
  }

  // ---------- sensitive-data guard ----------
  const SENSITIVE = [
    /\b(?:\d[ -]?){13,19}\b/,                       // card / account-like
    /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/,                // Aadhaar-like
    /\b(?:otp|pin|cvv|cvc|password|passcode|mpin)\b\D{0,12}\d{3,8}\b/i,
    /\b\d{3,8}\b\D{0,12}\b(?:is my|as my)\s+(?:otp|pin|cvv|password)/i,
  ];
  const sensitive = (s) => SENSITIVE.some((r) => r.test(s));
  function checkGuard() {
    const bad = sensitive(el.input.value);
    el.banner.hidden = !bad; if (bad) el.banner.textContent = t("guard");
    el.send.disabled = bad || busy;
    return bad;
  }
  function autosize() { el.input.style.height = "auto"; el.input.style.height = Math.min(el.input.scrollHeight, 120) + "px"; }
  el.input.addEventListener("input", () => { autosize(); el.count.textContent = `${el.input.value.length}/${CFG.maxChars}`; checkGuard(); });
  el.input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); el.form.requestSubmit(); } });
  el.form.addEventListener("submit", (e) => { e.preventDefault(); const v = el.input.value.trim(); if (v) ask(v); });

  // ---------- chat ----------
  function userMsg(text) { el.log.append(h("div", { class: "msg user", text })); scroll(); }

  async function ask(text) {
    if (busy) return;
    if (sensitive(text)) { checkGuard(); return; }
    busy = true; el.send.disabled = true; stopVoice();
    lastQuestion = text;
    // remove stale chips from earlier answers
    el.log.querySelectorAll(".chips[data-followups]").forEach((n) => n.remove());
    userMsg(text);
    el.input.value = ""; autosize(); el.count.textContent = `0/${CFG.maxChars}`; el.banner.hidden = true;

    const bubble = h("div", { class: "bubble" }, h("span", { class: "typing", role: "status", "aria-label": "Assistant is typing" }, h("i"), h("i"), h("i")));
    const wrap = h("div", { class: "msg bot" }, bubble);
    el.log.append(wrap); scroll();

    let meta = {}, answer = "", sources = [], followups = [], gotToken = false, failed = false;
    abortCtl = new AbortController();
    try {
      const res = await fetch(`${CFG.api}/v1/chat/stream`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: abortCtl.signal,
        body: JSON.stringify({ message: text, session_id: sessionId }),
      });
      if (res.status === 429) throw new Error("rate");
      if (!res.ok || !res.body) throw new Error("http " + res.status);
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const line = block.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          let ev; try { ev = JSON.parse(line.slice(5)); } catch { continue; }
          if (ev.type === "meta") meta = ev;
          else if (ev.type === "token") { gotToken = true; answer += ev.text; bubble.innerHTML = render(answer, []); scroll(); }
          else if (ev.type === "sources") sources = ev.sources || [];
          else if (ev.type === "followups") followups = ev.items || [];
        }
      }
    } catch (err) {
      if (err.name === "AbortError") { busy = false; return; }
      failed = true;
      const msg = err.message === "rate" ? "Too many requests. Please wait a moment and try again." : navigator.onLine ? t("err") : T[lang].err;
      bubble.replaceChildren(h("p", { class: "err-text", text: msg }));
      wrap.append(h("div", { class: "chips" }, h("button", { class: "chip", type: "button", onclick: () => { const u = wrap.previousElementSibling; wrap.remove(); if (u && u.classList.contains("user")) u.remove(); lastRetry(); } }, t("retry"))));
    }
    busy = false; checkGuard();
    if (failed) return;
    if (!gotToken && !answer) { bubble.replaceChildren(h("p", { class: "err-text", text: t("err") })); return; }

    finishAnswer(wrap, bubble, meta, answer, sources, followups);
  }
  const lastRetry = () => { const q = lastQuestion; ask(q); };

  function finishAnswer(wrap, bubble, meta, answer, sources, followups) {
    const status = meta.status || "answered";
    bubble.innerHTML = render(answer, sources);
    misses = status === "not_found" ? misses + 1 : 0;

    if (sources.length) {
      wrap.append(h("div", { class: "sources-label", text: t("sources") }),
        h("div", { class: "sources" }, sources.map((s) =>
          h("a", { class: "src", href: safeUrl(s.citation_url || s.url), target: "_blank", rel: "noopener" },
            h("b", { text: String(s.id) }),
            h("span", {}, s.title + (s.section ? " · " + s.section : ""), h("small", { text: s.url }))))));
    }

    if (status === "redirect" || status === "declined") wrap.append(escalationCard());

    if (status === "not_found") {
      if (misses === 1) wrap.append(h("p", { class: "label", text: t("miss1") }),
        h("div", { class: "chips" }, t("topics").map((x) => h("button", { class: "chip", type: "button", onclick: () => ask(x) }, x))));
      else wrap.append(h("div", { class: "card" }, h("h4", { text: t("miss2Title") }), h("p", { text: t("miss2") }),
        h("div", { class: "chips" }, h("a", { class: "chip primary", href: safeUrl(CFG.contactUrl), target: "_blank", rel: "noopener" }, t("support")),
          h("a", { class: "chip", href: CFG.helplineTel }, t("call") + CFG.helpline))));
    }

    // follow-ups (+ "explain simply" on real answers)
    const items = followups.slice(0, 3);
    if (status === "answered" || items.length) {
      const chips = items.map((q) => h("button", { class: "chip", type: "button", onclick: () => ask(q) }, q));
      if (status === "answered") chips.push(h("button", { class: "chip", type: "button", onclick: () => ask(t("simpleQ")) }, t("simple")));
      wrap.append(h("div", { class: "chips", "data-followups": "1" }, chips));
    }

    if (status === "answered" || status === "not_found") wrap.append(actions(meta.message_id, answer));
    scroll();
  }

  function escalationCard() {
    return h("div", { class: "card", role: "group", "aria-label": t("escTitle") },
      h("h4", { text: t("escTitle") }), h("p", { text: t("escText") }),
      h("div", { class: "chips" },
        h("a", { class: "chip primary", href: CFG.helplineTel }, t("call") + CFG.helpline),
        h("a", { class: "chip", href: safeUrl(CFG.loginUrl), target: "_blank", rel: "noopener" }, t("login")),
        h("a", { class: "chip", href: safeUrl(CFG.branchUrl), target: "_blank", rel: "noopener" }, t("branch")),
        h("a", { class: "chip", href: safeUrl(CFG.complaintUrl), target: "_blank", rel: "noopener" }, t("complaint"))));
  }

  function actions(messageId, answer) {
    const status = h("span", { class: "visually-hidden", role: "status" });
    const mk = (cls, label, svg, fn) => h("button", { class: "act " + cls, type: "button", "aria-label": label, title: label, "aria-pressed": cls ? "false" : null, onclick: fn }, svg);
    const ico = (d) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", "18"); s.setAttribute("height", "18"); s.setAttribute("aria-hidden", "true");
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); p.setAttribute("fill", "none"); p.setAttribute("stroke", "currentColor"); p.setAttribute("stroke-width", "2"); p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round"); s.append(p); return s; };
    let up, down;
    const rate = (r, btn, other) => async () => {
      btn.setAttribute("aria-pressed", "true"); other.disabled = true; btn.disabled = true; status.textContent = t("thanks");
      if (messageId) { try { await fetch(`${CFG.api}/v1/feedback`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message_id: messageId, rating: r }) }); } catch {} }
    };
    up = mk("up", t("up"), ico("M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 2 2v4h6a2 2 0 0 1 2 2l-1 7a2 2 0 0 1-2 2H7"), () => rate("up", up, down)());
    down = mk("down", t("down"), ico("M7 13V4H4v9zM7 13l4 8a2 2 0 0 0 2-2v-4h6a2 2 0 0 0 2-2l-1-7a2 2 0 0 0-2-2H7"), () => rate("down", down, up)());
    const copy = mk("", t("copy"), ico("M9 9h10v12H9zM5 15V3h10"), async () => { try { await navigator.clipboard.writeText(answer); status.textContent = t("copied"); } catch {} });
    return h("div", { class: "actions" }, up, down, copy, status);
  }

  // ---------- voice ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { el.mic.hidden = true; }
  function startVoice() {
    if (!SR) return;
    recog = new SR(); recog.lang = SPEECH_LANG[lang]; recog.interimResults = true; recog.continuous = false;
    const base = el.input.value ? el.input.value + " " : "";
    recog.onresult = (e) => { el.input.value = (base + Array.from(e.results, (r) => r[0].transcript).join("")).slice(0, CFG.maxChars); autosize(); checkGuard(); el.count.textContent = `${el.input.value.length}/${CFG.maxChars}`; };
    recog.onerror = () => { stopVoice(); el.banner.hidden = false; el.banner.textContent = t("micErr"); };
    recog.onend = () => stopVoice(true);
    el.mic.setAttribute("aria-pressed", "true"); el.input.classList.add("listening"); el.input.placeholder = t("listening"); listening = true;
    try { recog.start(); } catch { stopVoice(); }
  }
  function stopVoice(ended) {
    if (!listening) return; listening = false;
    if (recog && !ended) { try { recog.stop(); } catch {} }
    el.mic.setAttribute("aria-pressed", "false"); el.input.classList.remove("listening"); el.input.placeholder = t("ph"); el.input.focus();
  }
  el.mic.addEventListener("click", () => (listening ? stopVoice() : startVoice()));

  // ---------- header controls ----------
  el.lang.addEventListener("change", () => {
    lang = el.lang.value; el.input.placeholder = t("ph"); el.panel.lang = lang === "hi" ? "hi" : "en";
    if (el.log.children.length === 1 && el.log.firstChild.classList.contains("welcome")) { el.log.replaceChildren(); welcome(); }
    checkGuard();
  });
  el.textsize.addEventListener("click", () => {
    const big = el.panel.classList.toggle("big");
    el.textsize.setAttribute("aria-label", big ? "Decrease text size" : "Increase text size");
  });
  el.newchat.addEventListener("click", async () => {
    if (abortCtl) abortCtl.abort(); busy = false; misses = 0;
    const old = sessionId; sessionId = newSession();
    try { fetch(`${CFG.api}/v1/session/reset`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ session_id: old }) }); } catch {}
    el.log.replaceChildren(); welcome(); el.input.value = ""; autosize(); checkGuard(); el.input.focus();
  });

  // offline notice
  const net = () => (el.offline.hidden = navigator.onLine);
  window.addEventListener("online", net); window.addEventListener("offline", net); net();

  el.input.placeholder = t("ph");
  if (new URLSearchParams(location.search).has("open")) openPanel();
})();
