/*!
 * AU Bank assistant widget. One script tag adds a chat button to any page:
 *
 *   <script src="https://YOUR-HOST/widget/embed.js"
 *           data-api="https://YOUR-HOST"          (default: where this script was loaded from)
 *           data-theme="#7B3FA0"                  (brand colour)
 *           data-position="bottom-right"          (or bottom-left)
 *           data-title="AU Bank Assistant"
 *           data-lang="en"                        (labels: en | hi)
 *           data-open="false"                     (open the panel on load)
 *           data-voice-autosend="true"></script>  (send as soon as speech ends)
 *
 * Everything lives in a Shadow DOM, so the host page's CSS cannot break the widget and the
 * widget's CSS cannot leak out. Answers are rendered with textContent only (no innerHTML).
 * Voice uses the browser's Web Speech API (Chrome, Edge, Safari); the mic button is hidden
 * where it is not supported.
 */
(function () {
  "use strict";
  if (window.__auAssistantLoaded) return;
  window.__auAssistantLoaded = true;

  var script = document.currentScript || (function () {
    var s = document.getElementsByTagName("script");
    return s[s.length - 1];
  })();
  var ds = (script && script.dataset) || {};
  var API = (ds.api || (script && script.src ? new URL(script.src).origin : "")).replace(/\/$/, "");
  var THEME = /^#[0-9a-f]{3,8}$/i.test(ds.theme || "") ? ds.theme : "#7B3FA0";
  var POS = ds.position === "bottom-left" ? "left" : "right";
  var UI_LANG = ds.lang === "hi" ? "hi" : "en";
  var AUTOSEND = ds.voiceAutosend !== "false";

  var T = {
    en: {
      title: ds.title || "AU Bank Assistant", open: "Open assistant", close: "Close",
      placeholder: "Ask about rates, fees, products…", send: "Send", mic: "Speak",
      listening: "Listening…", reset: "New chat", sources: "Sources", helpful: "Helpful", notHelpful: "Not helpful",
      thanks: "Thanks for the feedback", speakOn: "Voice replies on", speakOff: "Voice replies off",
      welcome: "Hi! I can answer questions using information from the AU Bank website, with links to the pages I used.",
      disclaimer: "Answers come only from au.bank.in. Never share OTP, PIN, CVV or card numbers here.",
      starters: ["What documents do I need to open a savings account?", "FD interest rates for senior citizens",
                 "debit card kho gaya, kaise block karu?"],
      errNet: "I couldn't reach the server. Please try again.", errBusy: "Too many questions at once. Please wait a moment.",
      errMic: "Microphone is blocked. Allow it in your browser settings to use voice.", noSpeech: "I didn't catch that. Try again.",
      voiceLang: "Voice language", page: "page",
    },
    hi: {
      title: ds.title || "AU Bank सहायक", open: "सहायक खोलें", close: "बंद करें",
      placeholder: "दरें, शुल्क, उत्पाद के बारे में पूछें…", send: "भेजें", mic: "बोलें",
      listening: "सुन रहा हूँ…", reset: "नई चैट", sources: "स्रोत", helpful: "उपयोगी", notHelpful: "उपयोगी नहीं",
      thanks: "प्रतिक्रिया के लिए धन्यवाद", speakOn: "आवाज़ में जवाब चालू", speakOff: "आवाज़ में जवाब बंद",
      welcome: "नमस्ते! मैं AU Bank वेबसाइट की जानकारी से आपके सवालों का जवाब दे सकता हूँ और उन पेजों के लिंक भी दूँगा।",
      disclaimer: "जवाब केवल au.bank.in से हैं। यहाँ OTP, PIN, CVV या कार्ड नंबर कभी साझा न करें।",
      starters: ["बचत खाता खोलने के लिए कौन से दस्तावेज़ चाहिए?", "वरिष्ठ नागरिकों के लिए FD की ब्याज दरें",
                 "debit card kho gaya, kaise block karu?"],
      errNet: "सर्वर से संपर्क नहीं हो सका। कृपया फिर कोशिश करें।", errBusy: "एक साथ बहुत सवाल हो गए। कृपया थोड़ी देर रुकें।",
      errMic: "माइक्रोफ़ोन बंद है। आवाज़ के लिए ब्राउज़र सेटिंग में अनुमति दें।", noSpeech: "मैं सुन नहीं पाया। फिर कोशिश करें।",
      voiceLang: "बोलने की भाषा", page: "पेज",
    },
  }[UI_LANG];

  // ------------------------------------------------------------------ small helpers
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function safeUrl(u) { return typeof u === "string" && /^https:\/\//i.test(u) ? u : null; }
  function store(k, v) {
    try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; }
  }
  function newId() {
    var a = new Uint8Array(12);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  var sessionId = store("au_assistant_session") || newId();
  store("au_assistant_session", sessionId);

  // ------------------------------------------------------------------ styles
  var CSS = [
    ":host{all:initial}",
    "*{box-sizing:border-box}",
    ".w{position:fixed;bottom:20px;" + POS + ":20px;z-index:2147483000;font:14px/1.45 system-ui,-apple-system,'Segoe UI','Noto Sans Devanagari',sans-serif;color:#1f1a24}",
    ".fab{width:58px;height:58px;border-radius:50%;border:0;background:" + THEME + ";color:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center}",
    ".fab:focus-visible,button:focus-visible,textarea:focus-visible,a:focus-visible{outline:3px solid #F2A33A;outline-offset:2px}",
    ".fab svg{width:28px;height:28px;fill:#fff}",
    ".panel{position:absolute;bottom:72px;" + POS + ":0;width:380px;max-width:calc(100vw - 24px);height:min(600px,calc(100vh - 110px));background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.28);display:none;flex-direction:column;overflow:hidden}",
    ".w.open .panel{display:flex}",
    ".hd{background:" + THEME + ";color:#fff;padding:12px 14px;display:flex;align-items:center;gap:8px}",
    ".hd h2{font-size:15px;margin:0;flex:1;font-weight:600}",
    ".ib{background:rgba(255,255,255,.16);border:0;color:#fff;border-radius:8px;min-width:32px;height:32px;padding:0 8px;cursor:pointer;font:inherit;font-size:12px}",
    ".ib:hover{background:rgba(255,255,255,.28)}",
    ".ib[aria-pressed=false]{opacity:.6}",
    ".log{flex:1;overflow-y:auto;padding:14px;background:#f7f3ee;display:flex;flex-direction:column;gap:10px}",
    ".m{max-width:88%;padding:9px 12px;border-radius:14px;word-wrap:break-word;overflow-wrap:anywhere}",
    ".m.u{align-self:flex-end;background:" + THEME + ";color:#fff;border-bottom-right-radius:4px;white-space:pre-wrap}",
    ".m.b{align-self:flex-start;background:#fff;border:1px solid #e6dfd6;border-bottom-left-radius:4px}",
    ".m.b.nf,.m.b.dc{background:#fff8ec;border-color:#f2d9a8}",
    ".m p{margin:0 0 6px}.m p:last-child{margin:0}.m ul{margin:4px 0 6px;padding-left:18px}.m li{margin:2px 0}",
    ".cite{display:inline-block;min-width:16px;padding:0 3px;margin:0 1px;border-radius:8px;background:" + THEME + ";color:#fff!important;font-size:10px;line-height:16px;text-align:center;text-decoration:none;vertical-align:super}",
    ".src{margin-top:8px;padding-top:6px;border-top:1px solid #eee3d6;font-size:12px;color:#5a5163}",
    ".src b{display:block;margin-bottom:2px;font-weight:600}",
    ".src a{display:block;color:" + THEME + ";text-decoration:none;margin:2px 0}",
    ".src a:hover{text-decoration:underline}",
    ".chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}",
    ".chip{background:#fff;border:1px solid " + THEME + ";color:" + THEME + ";border-radius:16px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer;text-align:left}",
    ".chip:hover{background:" + THEME + ";color:#fff}",
    ".fb{margin-top:6px;display:flex;gap:6px;align-items:center;font-size:12px;color:#5a5163}",
    ".fb button{background:none;border:1px solid #d9d0c5;border-radius:12px;padding:2px 8px;cursor:pointer;font:inherit;font-size:12px}",
    ".fb button:hover{background:#f0e9df}",
    ".typing{display:inline-flex;gap:3px}.typing i{width:6px;height:6px;border-radius:50%;background:#9a90a3;animation:b 1s infinite}",
    ".typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}",
    "@keyframes b{0%,60%,100%{opacity:.3}30%{opacity:1}}",
    ".note{font-size:11px;color:#6b6273;padding:6px 14px;background:#fff;border-top:1px solid #eee3d6}",
    ".in{display:flex;gap:6px;padding:10px;background:#fff;border-top:1px solid #eee3d6;align-items:flex-end}",
    ".in textarea{flex:1;resize:none;border:1px solid #d9d0c5;border-radius:12px;padding:8px 10px;font:inherit;max-height:96px;min-height:38px}",
    ".rb{width:38px;height:38px;border-radius:50%;border:0;cursor:pointer;background:" + THEME + ";color:#fff;display:flex;align-items:center;justify-content:center;flex:none}",
    ".rb svg{width:18px;height:18px;fill:#fff}",
    ".rb.mic{background:#fff;border:1px solid " + THEME + "}.rb.mic svg{fill:" + THEME + "}",
    ".rb.mic.on{background:#d33;border-color:#d33;animation:p 1.2s infinite}.rb.mic.on svg{fill:#fff}",
    "@keyframes p{0%{box-shadow:0 0 0 0 rgba(211,51,51,.5)}100%{box-shadow:0 0 0 10px rgba(211,51,51,0)}}",
    ".rb:disabled{opacity:.5;cursor:default}",
    ".vl{font-size:11px;border:1px solid " + THEME + ";background:#fff;color:" + THEME + ";border-radius:10px;padding:0 6px;height:22px;cursor:pointer;align-self:center}",
    ".sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}",
    "@media (max-width:520px){.panel{position:fixed;inset:0;width:100vw;max-width:none;height:100vh;height:100dvh;border-radius:0}.w{bottom:14px;" + POS + ":14px}}",
    "@media (prefers-reduced-motion:reduce){*{animation:none!important}}",
  ].join("\n");

  var ICON_CHAT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>';
  var ICON_SEND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 21l21-9L2 3v7l15 2-15 2z"/></svg>';
  var ICON_MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V22h2v-3.1A7 7 0 0 0 19 12z"/></svg>';

  // ------------------------------------------------------------------ DOM
  var host = document.createElement("div");
  host.id = "au-assistant-root";
  var root = host.attachShadow({ mode: "open" });
  var style = document.createElement("style");
  style.textContent = CSS;
  root.appendChild(style);

  var wrap = el("div", "w");
  var fab = el("button", "fab"); fab.type = "button"; fab.setAttribute("aria-label", T.open); fab.setAttribute("aria-expanded", "false");
  fab.innerHTML = ICON_CHAT;   // static trusted markup only
  var panel = el("section", "panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", T.title);

  var hd = el("div", "hd");
  var title = el("h2", null, T.title);
  var speakBtn = el("button", "ib", "🔊"); speakBtn.type = "button"; speakBtn.setAttribute("aria-pressed", "true"); speakBtn.setAttribute("aria-label", T.speakOn); speakBtn.title = T.speakOn;
  var resetBtn = el("button", "ib", "⟳"); resetBtn.type = "button"; resetBtn.setAttribute("aria-label", T.reset); resetBtn.title = T.reset;
  var closeBtn = el("button", "ib", "✕"); closeBtn.type = "button"; closeBtn.setAttribute("aria-label", T.close);
  hd.append(title, speakBtn, resetBtn, closeBtn);

  var log = el("div", "log"); log.setAttribute("role", "log"); log.setAttribute("aria-live", "polite");
  var note = el("div", "note", T.disclaimer);

  var inRow = el("div", "in");
  var micBtn = el("button", "rb mic"); micBtn.type = "button"; micBtn.innerHTML = ICON_MIC; micBtn.setAttribute("aria-label", T.mic); micBtn.title = T.mic;
  var vl = el("button", "vl", "EN"); vl.type = "button"; vl.setAttribute("aria-label", T.voiceLang); vl.title = T.voiceLang;
  var ta = el("textarea"); ta.rows = 1; ta.placeholder = T.placeholder; ta.setAttribute("aria-label", T.placeholder); ta.maxLength = 1000;
  var sendBtn = el("button", "rb"); sendBtn.type = "button"; sendBtn.innerHTML = ICON_SEND; sendBtn.setAttribute("aria-label", T.send);
  inRow.append(micBtn, vl, ta, sendBtn);

  panel.append(hd, log, note, inRow);
  wrap.append(panel, fab);
  root.appendChild(wrap);

  // ------------------------------------------------------------------ rendering
  function renderInline(parent, text, sources) {
    // **bold** and [n] citations, built with DOM nodes (never innerHTML)
    var parts = text.split(/(\*\*[^*]+\*\*|\[\d+\])/g);
    parts.forEach(function (p) {
      if (!p) return;
      var b = /^\*\*([^*]+)\*\*$/.exec(p);
      var c = /^\[(\d+)\]$/.exec(p);
      if (b) parent.appendChild(el("strong", null, b[1]));
      else if (c) {
        var src = (sources || []).filter(function (s) { return s.id === +c[1]; })[0];
        var url = src && safeUrl(src.citation_url);
        if (url) { var a = el("a", "cite", c[1]); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = src.title || ""; parent.appendChild(a); }
        else parent.appendChild(document.createTextNode(p));
      } else parent.appendChild(document.createTextNode(p));
    });
  }
  function renderBody(node, text, sources) {
    node.textContent = "";
    var list = null, para = null;
    text.split("\n").forEach(function (line) {
      var li = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
      if (li) {
        if (!list) { list = el("ul"); node.appendChild(list); }
        var item = el("li"); renderInline(item, li[1], sources); list.appendChild(item); para = null;
      } else if (line.trim() === "") { list = null; para = null; }
      else {
        list = null;
        if (!para) { para = el("p"); node.appendChild(para); } else para.appendChild(document.createElement("br"));
        renderInline(para, line, sources);
      }
    });
  }
  function scrollDown() { log.scrollTop = log.scrollHeight; }
  function userBubble(text) { var m = el("div", "m u", text); log.appendChild(m); scrollDown(); }

  // ------------------------------------------------------------------ voice out (text to speech)
  var speakOn = true, spokenByVoice = false;
  var synth = window.speechSynthesis;
  function speechText(text) {
    return text.replace(/\[\d+\]/g, "").replace(/https?:\/\/\S+/g, "").replace(/[*_`#>]/g, "")
               .replace(/^\s*[-•]\s+/gm, "").replace(/\s+/g, " ").replace(/\s+([.,;:!?।])/g, "$1").trim();
  }
  function pickVoice(lang) {
    var vs = synth.getVoices() || [];
    return vs.filter(function (v) { return v.lang === lang; })[0] ||
           vs.filter(function (v) { return v.lang && v.lang.toLowerCase().indexOf(lang.slice(0, 2)) === 0; })[0] || null;
  }
  function speak(text, lang) {
    if (!synth || !speakOn) return;
    synth.cancel();
    var u = new SpeechSynthesisUtterance(speechText(text));
    u.lang = lang === "hi" || lang === "hinglish" ? "hi-IN" : "en-IN";
    var v = pickVoice(u.lang); if (v) u.voice = v;
    synth.speak(u);
  }
  function stopSpeaking() { if (synth) synth.cancel(); }
  if (!synth) speakBtn.style.display = "none";
  speakBtn.addEventListener("click", function () {
    speakOn = !speakOn;
    speakBtn.setAttribute("aria-pressed", String(speakOn));
    var l = speakOn ? T.speakOn : T.speakOff; speakBtn.setAttribute("aria-label", l); speakBtn.title = l;
    if (!speakOn) stopSpeaking();
  });

  // ------------------------------------------------------------------ voice in (speech to text)
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var voiceLang = store("au_assistant_vlang") === "hi-IN" ? "hi-IN" : "en-IN";
  var rec = null, listening = false, finalText = "";
  function showVoiceLang() { vl.textContent = voiceLang === "hi-IN" ? "हिं" : "EN"; }
  showVoiceLang();
  if (!SR) { micBtn.style.display = "none"; vl.style.display = "none"; }
  vl.addEventListener("click", function () {
    voiceLang = voiceLang === "en-IN" ? "hi-IN" : "en-IN"; store("au_assistant_vlang", voiceLang); showVoiceLang();
    if (listening) rec.stop();
  });
  function stopListening() { if (rec && listening) { try { rec.stop(); } catch (e) {} } }
  function startListening() {
    stopSpeaking();
    rec = new SR();
    rec.lang = voiceLang; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    finalText = "";
    rec.onstart = function () { listening = true; micBtn.classList.add("on"); ta.placeholder = T.listening; };
    rec.onresult = function (e) {
      var interim = "";
      for (var i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
      }
      ta.value = (finalText + interim).trim();
    };
    rec.onerror = function (e) {
      listening = false; micBtn.classList.remove("on"); ta.placeholder = T.placeholder;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") botNote(T.errMic);
      else if (e.error === "no-speech") botNote(T.noSpeech);
    };
    rec.onend = function () {
      listening = false; micBtn.classList.remove("on"); ta.placeholder = T.placeholder;
      var said = ta.value.trim();
      if (said && AUTOSEND) { spokenByVoice = true; send(said); }
    };
    try { rec.start(); } catch (e) { /* already started */ }
  }
  micBtn.addEventListener("click", function () { listening ? stopListening() : startListening(); });

  // ------------------------------------------------------------------ chat
  var busy = false;
  function botNote(text) { var m = el("div", "m b dc", text); log.appendChild(m); scrollDown(); }

  function addChips(items, target) {
    var box = el("div", "chips");
    items.forEach(function (q) {
      var c = el("button", "chip", q); c.type = "button";
      c.addEventListener("click", function () { send(q); });
      box.appendChild(c);
    });
    target.appendChild(box);
  }

  function feedback(id, rating, box) {
    fetch(API + "/v1/feedback", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message_id: id, rating: rating }) }).catch(function () {});
    box.textContent = T.thanks;
  }

  function parseSSE(chunk, onEvent) {
    chunk.split("\n\n").forEach(function (block) {
      var data = ""; block.split("\n").forEach(function (l) { if (l.indexOf("data: ") === 0) data += l.slice(6); });
      if (data) { try { onEvent(JSON.parse(data)); } catch (e) { /* ignore a broken frame */ } }
    });
  }

  function send(text) {
    text = (text || "").trim();
    if (!text || busy) return;
    busy = true; sendBtn.disabled = true;
    var viaVoice = spokenByVoice; spokenByVoice = false;
    stopSpeaking(); ta.value = ""; ta.style.height = "auto";
    log.querySelectorAll(".chips.starter").forEach(function (n) { n.remove(); });
    userBubble(text);

    var bubble = el("div", "m b"); var typing = el("span", "typing"); typing.append(el("i"), el("i"), el("i")); bubble.appendChild(typing);
    log.appendChild(bubble); scrollDown();
    var full = "", sources = [], meta = {}, followups = [];

    function finish() {
      busy = false; sendBtn.disabled = false;
    }
    function render() { renderBody(bubble, full, sources); scrollDown(); }

    function onEvent(ev) {
      if (ev.type === "meta") {
        meta = ev;
        if (ev.status === "not_found") bubble.classList.add("nf");
        if (ev.status === "declined" || ev.status === "redirect" || ev.status === "error") bubble.classList.add("dc");
      } else if (ev.type === "token") { full += ev.text; render(); }
      else if (ev.type === "sources") {
        sources = ev.sources || []; render();
        if (sources.length) {
          var box = el("div", "src"); box.appendChild(el("b", null, T.sources));
          sources.forEach(function (s) {
            var u = safeUrl(s.citation_url); if (!u) return;
            var a = el("a", null, s.id + ". " + (s.title || u) + (s.page ? " (" + T.page + " " + s.page + ")" : ""));
            a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; box.appendChild(a);
          });
          bubble.appendChild(box);
        }
      } else if (ev.type === "followups") { followups = ev.items || []; }
      else if (ev.type === "done") {
        if (followups.length) addChips(followups, bubble);
        if (meta.message_id && (meta.status === "answered" || meta.status === "not_found")) {
          var fb = el("div", "fb");
          var up = el("button", null, "👍 " + T.helpful), down = el("button", null, "👎 " + T.notHelpful);
          up.type = down.type = "button";
          up.addEventListener("click", function () { feedback(meta.message_id, "up", fb); });
          down.addEventListener("click", function () { feedback(meta.message_id, "down", fb); });
          fb.append(up, down); bubble.appendChild(fb);
        }
        if (viaVoice && full) speak(full, meta.language);
        scrollDown();
      }
    }

    fetch(API + "/v1/chat/stream", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, session_id: sessionId }),
    }).then(function (res) {
      if (res.status === 429) throw new Error("busy");
      if (!res.ok || !res.body) throw new Error("http " + res.status);
      var reader = res.body.getReader(), dec = new TextDecoder(), buf = "";
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) { if (buf) parseSSE(buf, onEvent); return; }
          buf += dec.decode(r.value, { stream: true });
          var cut = buf.lastIndexOf("\n\n");
          if (cut >= 0) { parseSSE(buf.slice(0, cut + 2), onEvent); buf = buf.slice(cut + 2); }
          return pump();
        });
      }
      return pump();
    }).catch(function (e) {
      bubble.classList.add("dc"); bubble.textContent = e && e.message === "busy" ? T.errBusy : T.errNet;
    }).then(finish);
  }

  // ------------------------------------------------------------------ events
  function open(v) {
    wrap.classList.toggle("open", v);
    fab.setAttribute("aria-expanded", String(v));
    fab.setAttribute("aria-label", v ? T.close : T.open);
    if (v) { setTimeout(function () { ta.focus(); }, 50); } else { stopSpeaking(); stopListening(); }
  }
  fab.addEventListener("click", function () { open(!wrap.classList.contains("open")); });
  closeBtn.addEventListener("click", function () { open(false); fab.focus(); });
  panel.addEventListener("keydown", function (e) { if (e.key === "Escape") { open(false); fab.focus(); } });
  sendBtn.addEventListener("click", function () { send(ta.value); });
  ta.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(ta.value); }
  });
  ta.addEventListener("input", function () { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 96) + "px"; });
  resetBtn.addEventListener("click", function () {
    fetch(API + "/v1/session/reset", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId }) }).catch(function () {});
    sessionId = newId(); store("au_assistant_session", sessionId);
    stopSpeaking(); log.textContent = ""; welcome();
  });

  function welcome() {
    var m = el("div", "m b"); m.appendChild(el("p", null, T.welcome));
    var starters = el("div", "chips starter");
    T.starters.forEach(function (q) { var c = el("button", "chip", q); c.type = "button"; c.addEventListener("click", function () { send(q); }); starters.appendChild(c); });
    m.appendChild(starters); log.appendChild(m);
  }

  welcome();
  function mount() { document.body.appendChild(host); if (ds.open === "true") open(true); }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);

  window.AUAssistant = { open: function () { open(true); }, close: function () { open(false); } };
})();
