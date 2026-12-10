/* AU Bank Assistant: full-page chat (React 18 + htm, no build step) */
const { useState, useRef, useEffect, useCallback } = React;
const html = htm.bind(React.createElement);

const API = (window.AU_API || "").replace(/\/$/, "");
const LS_KEY = "au_chat_v1";
const SUGGESTIONS = [
  "What is the FD interest rate for senior citizens?",
  "What documents are needed to open a savings account?",
  "senior citizen ke liye FD ka interest rate kya hai?",
  "बचत खाता खोलने के लिए कौन से दस्तावेज़ चाहिए?",
];
const LANGS = { "en-IN": "EN", "hi-IN": "हिं" };

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY) || "null");
    if (s && Array.isArray(s.messages) && s.sessionId) return s;
  } catch (e) {}
  return { sessionId: uid(), messages: [] };
}
function save(state) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
}

/* Turn "[1]" markers into links to the matching source. Text stays plain, so React escapes it. */
function renderAnswer(text, sources) {
  const parts = String(text || "").split(/(\[\d+\])/g);
  return parts.map((p, i) => {
    const m = p.match(/^\[(\d+)\]$/);
    if (m) {
      const src = (sources || []).find((s) => s.id === Number(m[1]));
      if (src) return html`<a key=${i} class="cite" href=${src.citation_url || src.url} target="_blank" rel="noopener noreferrer" title=${src.title}>${m[1]}</a>`;
    }
    return html`<span key=${i}>${p}</span>`;
  });
}

async function streamChat(message, sessionId, handlers) {
  const res = await fetch(API + "/v1/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, session_id: sessionId }),
  });
  if (!res.ok) {
    const detail = res.status === 429 ? "Too many requests. Please wait a moment." : "Server error " + res.status;
    throw new Error(detail);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const lines = block.split("\n");
      const evLine = lines.find((l) => l.startsWith("event:"));
      const line = lines.find((l) => l.startsWith("data:"));
      if (!line) continue;
      try {
        const raw = JSON.parse(line.slice(5).trim());
        const type = (evLine && evLine.slice(6).trim()) || raw.type || raw.event;
        // Normalise payload field names so small backend differences don't break the UI.
        handlers({
          type,
          message_id: raw.message_id || raw.id,
          status: raw.status,
          text: raw.text ?? raw.token ?? raw.delta ?? (typeof raw === "string" ? raw : ""),
          sources: raw.sources || (Array.isArray(raw) ? raw : undefined),
          items: raw.items || raw.followups || raw.suggestions || (Array.isArray(raw) ? raw : undefined),
        });
      } catch (e) {}
    }
  }
}

function Message({ m, onFollowup, onFeedback, onSpeak }) {
  const isUser = m.role === "user";
  return html`
    <div class=${"msg " + (isUser ? "user" : "bot")}>
      <div class="bubble">
        ${isUser ? m.text : renderAnswer(m.text, m.sources)}
        ${!isUser && m.pending && !m.text ? html`<span class="dots"><i></i><i></i><i></i></span>` : null}
      </div>
      ${!isUser && m.sources && m.sources.length
        ? html`<div class="sources">
            ${m.sources.map((s) => html`<a key=${s.id} href=${s.citation_url || s.url} target="_blank" rel="noopener noreferrer">
              <b>${s.id}</b> ${s.title}${s.page ? " (p. " + s.page + ")" : ""}</a>`)}
          </div>`
        : null}
      ${!isUser && !m.pending && m.messageId
        ? html`<div class="actions">
            <button title="Helpful" class=${m.rating === "up" ? "on" : ""} onClick=${() => onFeedback(m, "up")}>👍</button>
            <button title="Not helpful" class=${m.rating === "down" ? "on" : ""} onClick=${() => onFeedback(m, "down")}>👎</button>
            <button title="Read aloud" onClick=${() => onSpeak(m.text)}>🔊</button>
          </div>`
        : null}
      ${!isUser && m.followups && m.followups.length
        ? html`<div class="followups">
            ${m.followups.map((f) => html`<button key=${f} onClick=${() => onFollowup(f)}>${f}</button>`)}
          </div>`
        : null}
    </div>`;
}

function App() {
  const [state, setState] = useState(load);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [lang, setLang] = useState(localStorage.getItem("au_lang") || "en-IN");
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const endRef = useRef(null);
  const recRef = useRef(null);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  useEffect(() => { save(state); }, [state]);
  useEffect(() => { endRef.current && endRef.current.scrollIntoView({ behavior: "smooth" }); }, [state.messages]);
  useEffect(() => { localStorage.setItem("au_lang", lang); }, [lang]);

  const patchLast = (fn) =>
    setState((s) => {
      const msgs = s.messages.slice();
      msgs[msgs.length - 1] = fn(msgs[msgs.length - 1]);
      return { ...s, messages: msgs };
    });

  const speak = useCallback((text) => {
    if (!window.speechSynthesis || !text) return;
    window.speechSynthesis.cancel();
    const clean = String(text).replace(/\[\d+\]/g, "");
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = lang;
    window.speechSynthesis.speak(u);
  }, [lang]);

  const send = useCallback(async (text, viaVoice) => {
    text = (text || "").trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    setState((s) => ({
      ...s,
      messages: [...s.messages, { role: "user", text }, { role: "bot", text: "", pending: true, sources: [], followups: [] }],
    }));
    let final = "";
    try {
      await streamChat(text, state.sessionId, (ev) => {
        if (ev.type === "meta") patchLast((m) => ({ ...m, messageId: ev.message_id, status: ev.status }));
        else if (ev.type === "token") { final += ev.text; patchLast((m) => ({ ...m, text: m.text + ev.text })); }
        else if (ev.type === "sources") patchLast((m) => ({ ...m, sources: ev.sources }));
        else if (ev.type === "followups") patchLast((m) => ({ ...m, followups: ev.items }));
        else if (ev.type === "done") patchLast((m) => ({ ...m, pending: false }));
      });
      patchLast((m) => ({ ...m, pending: false }));
      if (viaVoice || speakReplies) speak(final);
    } catch (e) {
      patchLast((m) => ({ ...m, pending: false, text: m.text || e.message || "Something went wrong. Please try again." }));
    } finally {
      setBusy(false);
    }
  }, [busy, state.sessionId, speak, speakReplies]);

  const feedback = async (m, rating) => {
    setState((s) => ({ ...s, messages: s.messages.map((x) => (x === m ? { ...x, rating } : x)) }));
    try {
      await fetch(API + "/v1/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message_id: m.messageId, rating }),
      });
    } catch (e) {}
  };

  const newChat = async () => {
    window.speechSynthesis && window.speechSynthesis.cancel();
    try {
      await fetch(API + "/v1/session/reset", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: state.sessionId }),
      });
    } catch (e) {}
    setState({ sessionId: uid(), messages: [] });
  };

  const toggleMic = () => {
    if (!SR) return;
    if (listening && recRef.current) { recRef.current.stop(); return; }
    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let transcript = "";
    rec.onresult = (e) => {
      transcript = Array.from(e.results).map((r) => r[0].transcript).join("");
      setInput(transcript);
    };
    rec.onerror = (e) => {
      setListening(false);
      if (e.error === "not-allowed" || e.error === "service-not-allowed")
        alert("Microphone access was blocked. Allow it in your browser's site settings to use voice.");
    };
    rec.onend = () => { setListening(false); if (transcript.trim()) send(transcript, true); };
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const empty = state.messages.length === 0;
  return html`
    <div class="app">
      <header>
        <div class="brand"><span class="logo">AU</span>
          <div><h1>AU Bank Assistant</h1><p>Answers only from the AU Small Finance Bank website</p></div></div>
        <div class="tools">
          <div class="seg" role="group" aria-label="Voice language">
            ${Object.keys(LANGS).map((k) => html`<button key=${k} class=${lang === k ? "on" : ""} onClick=${() => setLang(k)}>${LANGS[k]}</button>`)}
          </div>
          <button class=${"icon " + (speakReplies ? "on" : "")} title="Read replies aloud" onClick=${() => setSpeakReplies(!speakReplies)}>🔊</button>
          <button class="ghost" onClick=${newChat}>New chat</button>
        </div>
      </header>
      <main>
        ${empty
          ? html`<section class="welcome">
              <h2>Ask about products, rates, fees and policies</h2>
              <p>Type or speak in English, Hindi or Hinglish. Every answer links to its source page.</p>
              <div class="chips">${SUGGESTIONS.map((q) => html`<button key=${q} onClick=${() => send(q)}>${q}</button>`)}</div>
            </section>`
          : state.messages.map((m, i) => html`<${Message} key=${i} m=${m} onFollowup=${send} onFeedback=${feedback} onSpeak=${speak} />`)}
        <div ref=${endRef}></div>
      </main>
      <footer>
        <form onSubmit=${(e) => { e.preventDefault(); send(input); }}>
          <input value=${input} maxlength="1000" placeholder=${listening ? "Listening…" : "Ask a question…"}
                 onInput=${(e) => setInput(e.target.value)} aria-label="Your question" />
          ${SR ? html`<button type="button" class=${"mic " + (listening ? "on" : "")} onClick=${toggleMic} title="Speak">🎤</button>` : null}
          <button type="submit" class="send" disabled=${busy || !input.trim()}>Send</button>
        </form>
        <small>Never share OTPs, PINs or card numbers here. Rates and fees can change, so confirm on the linked page.</small>
      </footer>
    </div>`;
}

ReactDOM.createRoot(document.getElementById("root")).render(html`<${App} />`);
