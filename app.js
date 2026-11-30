const API_KEY = "API KEY";   
const MODEL = "openai/gpt-oss-120b";
const TEMPERATURE = 0.7;
const SYSTEM_PROMPT = "You are a helpful, friendly assistant. Keep answers clear and concise. Reply in the same language the user writes in.";
const API_URL = "API API_URL";
const SUGGESTIONS = [
  "Explain AI in simple words",
  "Write a short poem about the sea",
  "Give me 5 study tips",
  "Write a JavaScript function to reverse a string"
];


const chatEl = document.getElementById("chat");
const inputEl = document.getElementById("input");
const sendBtn = document.getElementById("sendBtn");
const newBtn = document.getElementById("newBtn");
const themeBtn = document.getElementById("themeBtn");

let messages = load("gc_messages", []);
let theme = load("gc_theme", "light");
let busy = false;
let controller = null;

/* ---------- storage ---------- */
function load(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : JSON.parse(v);
  } catch (e) { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { }
}

/* ---------- helpers ---------- */
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 1800);
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast("Copied ✓")).catch(fallbackCopy);
  } else {
    fallbackCopy();
  }
  function fallbackCopy() {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast("Copied ✓"); } catch (e) { toast("Copy failed"); }
    ta.remove();
  }
}

function renderMd(text) {
  return text.split("```").map((part, i) => {
    if (i % 2 === 1) {
      const nl = part.indexOf("\n");
      const lang = nl > -1 ? part.slice(0, nl).trim() : "";
      const code = nl > -1 ? part.slice(nl + 1) : part;
      return '<div class="codeblock"><div class="codehead"><span>' + esc(lang || "code") +
        '</span><button data-copy="1">Copy</button></div><pre><code>' +
        esc(code.replace(/\n$/, "")) + "</code></pre></div>";
    }
    let h = esc(part);
    h = h.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    h = h.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    h = h.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    h = h.replace(/^#{1,3} (.*)$/gm, "<strong>$1</strong>");
    h = h.replace(/^[-*] (.*)$/gm, "• $1");
    return h.replace(/\n/g, "<br>");
  }).join("");
}

function scrollDown() { chatEl.scrollTop = chatEl.scrollHeight; }

/* ---------- rendering ---------- */
function showWelcome() {
  chatEl.innerHTML = "";
  const w = document.createElement("div");
  w.className = "welcome";
  w.innerHTML = '<div class="big">⚡</div><h2>Hi! How can I help you?</h2>' +
    '<p>Ask me anything. Pick an example below or type your own message.</p><div class="chips"></div>';
  const chips = w.querySelector(".chips");
  SUGGESTIONS.forEach((s) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = s;
    b.onclick = () => sendMessage(s);
    chips.appendChild(b);
  });
  chatEl.appendChild(w);
}

function buildMessage(role, content, opts) {
  opts = opts || {};
  const m = document.createElement("div");
  m.className = "msg " + role + (opts.error ? " error" : "");

  const av = document.createElement("div");
  av.className = "avatar";
  av.textContent = role === "user" ? "🙂" : "⚡";

  const col = document.createElement("div");
  col.className = "col";

  const b = document.createElement("div");
  b.className = "bubble";
  if (opts.typing) {
    b.innerHTML = '<div class="typing"><span></span><span></span><span></span></div>';
  } else if (role === "user") {
    b.innerHTML = esc(content).replace(/\n/g, "<br>");
  } else {
    b.innerHTML = opts.error ? esc(content) : renderMd(content);
  }
  col.appendChild(b);

  if (!opts.typing && !opts.error) {
    const actions = document.createElement("div");
    actions.className = "actions";
    const copyBtn = document.createElement("button");
    copyBtn.textContent = "📋 Copy";
    copyBtn.onclick = () => copyText(content);
    actions.appendChild(copyBtn);
    if (role === "assistant") {
      const regen = document.createElement("button");
      regen.textContent = "🔄 Regenerate";
      regen.onclick = regenerate;
      actions.appendChild(regen);
    }
    col.appendChild(actions);
  }

  m.appendChild(av);
  m.appendChild(col);
  return { m, b };
}

function renderAll() {
  if (!messages.length) { showWelcome(); return; }
  chatEl.innerHTML = "";
  messages.forEach((msg) => chatEl.appendChild(buildMessage(msg.role, msg.content).m));
  scrollDown();
}

function setBusy(value) {
  busy = value;
  sendBtn.textContent = value ? "■" : "➤";
  sendBtn.classList.toggle("stop", value);
  sendBtn.title = value ? "Stop" : "Send";
}

/* ---------- sending ---------- */
async function sendMessage(textArg) {
  if (busy) return;
  const text = (typeof textArg === "string" ? textArg : inputEl.value).trim();
  if (!text) return;

  inputEl.value = "";
  autoGrow();
  if (!messages.length) chatEl.innerHTML = "";

  messages.push({ role: "user", content: text });
  save("gc_messages", messages);
  chatEl.appendChild(buildMessage("user", text).m);
  await getReply();
}

async function getReply() {
  const ui = buildMessage("assistant", "", { typing: true });
  chatEl.appendChild(ui.m);
  scrollDown();
  setBusy(true);
  controller = new AbortController();
  let full = "";

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + API_KEY
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: TEMPERATURE,
        stream: true,
        messages: [{ role: "system", content: SYSTEM_PROMPT }].concat(messages.slice(-30))
      }),
      signal: controller.signal
    });

    if (!res.ok) {
      let detail = "";
      try { const j = await res.json(); detail = (j.error && j.error.message) || ""; } catch (e) { }
      if (res.status === 401) detail = "Invalid API key. Check API_KEY in script.js. " + detail;
      if (res.status === 429) detail = "Rate limit reached. Please wait a bit and try again. " + detail;
      throw new Error(detail || "Request failed (" + res.status + ")");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        const l = line.trim();
        if (!l.startsWith("data:")) continue;
        const data = l.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const j = JSON.parse(data);
          const delta = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
          if (delta) {
            full += delta;
            ui.b.innerHTML = renderMd(full);
            scrollDown();
          }
        } catch (e) { }
      }
    }
    finishReply(ui, full);
  } catch (err) {
    if (err.name === "AbortError") {
      if (full) finishReply(ui, full + " …(stopped)"); else ui.m.remove();
      toast("Stopped");
    } else {
      ui.m.remove();
      const msg = err.message === "Failed to fetch" ? "Network error. Check your internet connection." : err.message;
      chatEl.appendChild(buildMessage("assistant", "⚠️ " + msg, { error: true }).m);
      scrollDown();
    }
  } finally {
    setBusy(false);
    controller = null;
    inputEl.focus();
  }
}

function finishReply(ui, full) {
  if (!full) {
    ui.m.remove();
    chatEl.appendChild(buildMessage("assistant", "⚠️ Empty response from the model.", { error: true }).m);
    return;
  }
  messages.push({ role: "assistant", content: full });
  save("gc_messages", messages);
  renderAll();
}

function regenerate() {
  if (busy) return;
  if (messages.length && messages[messages.length - 1].role === "assistant") messages.pop();
  save("gc_messages", messages);
  renderAll();
  getReply();
}

/* ---------- input ---------- */
function autoGrow() {
  inputEl.style.height = "auto";
  inputEl.style.height = Math.min(inputEl.scrollHeight, 160) + "px";
}
inputEl.addEventListener("input", autoGrow);
inputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    sendMessage();
  }
});
sendBtn.addEventListener("click", () => {
  if (busy && controller) controller.abort();
  else sendMessage();
});

// copy button inside code blocks
chatEl.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-copy]");
  if (btn) copyText(btn.closest(".codeblock").querySelector("code").textContent);
});

/* ---------- header buttons ---------- */
newBtn.addEventListener("click", () => {
  if (busy && controller) controller.abort();
  messages = [];
  save("gc_messages", messages);
  renderAll();
  inputEl.focus();
});

function applyTheme() {
  document.documentElement.setAttribute("data-theme", theme);
  themeBtn.textContent = theme === "dark" ? "☀️" : "🌙";
}
themeBtn.addEventListener("click", () => {
  theme = theme === "dark" ? "light" : "dark";
  save("gc_theme", theme);
  applyTheme();
});

/* ---------- start ---------- */
applyTheme();
renderAll();
if (API_KEY === "API KEY") {
  toast("Add your Groq API key in app.js");
}
