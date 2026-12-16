/**
 * ŽYREN AI Companion v1.0 — Pure-English, Icon-Driven Flagship 2026 Client (`public/app.js`)
 * - ZERO `innerHTML` anywhere (safe DOM Markdown renderer + pure `createElement`/`textContent`)
 * - Persistent Multi-Conversation History (reload, switch, archive & restore threads — Zero-Delete!)
 * - Desktop + Mobile Collapsible Sidebar
 * - Inline Non-Blocking `gemini-4-live` Voice Dock inside Chat (talk live + type simultaneously!)
 * - `gemini-transcribe-live-1` streaming mic transcription
 * - Multi-Protocol Custom Providers (OpenAI, Anthropic Native, Google Gemini Native, Cohere v2)
 * - Guided GitHub Private Vault setup with live Test Connection
 */

(() => {
  "use strict";

  const TOKEN_KEY = "zyren_companion_bearer_token";
  const SETTINGS_KEY = "zyren_companion_settings_v3";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const DEFAULT_VOICES = [
    "Koda",
    "Sola",
    "Kore",
    "Aoede",
    "Puck",
    "Charon",
    "Fenrir",
    "Leda",
    "Orus",
    "Zephyr",
  ];

  const STARTER_PROMPTS = [
    {
      title: "Research & synthesize a topic",
      desc: "Search the live web and distill verified insights with direct citations.",
      prompt: "Search the latest official research on ",
      enableWeb: true,
    },
    {
      title: "Analyze a document, image, or binary",
      desc: "Attach PDFs, Office files, images, video, code, or DLLs for deep review.",
      action: "attach",
    },
    {
      title: "Recall my active projects & goals",
      desc: "Retrieve relevant decisions and context across your lifelong memory.",
      prompt: "Summarize my active projects, recent decisions, and next priorities.",
    },
    {
      title: "Connect Antigravity, Claude Code & OpenCode",
      desc: "Copy your 1-click remote MCP config to share memory across all IDEs.",
      action: "mcp",
    },
  ];

  function loadSettings() {
    try {
      const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return {
        providerId: parsed.providerId || "",
        model: parsed.model || "",
        chatThinkingLevel: parsed.chatThinkingLevel || "",
        webSearchEnabled: Boolean(parsed.webSearchEnabled),
        embedEngine: parsed.embedEngine || "cloudflare_bge_m3",
        transcribeModel: parsed.transcribeModel || "gemini-transcribe-live-1",
        liveThinkingLevel: parsed.liveThinkingLevel || "MINIMAL",
        liveVoice: parsed.liveVoice || "Koda",
        sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
        keys: {
          gemini: parsed.keys?.gemini || "",
          nvidia: parsed.keys?.nvidia || "",
          groq: parsed.keys?.groq || "",
          anthropic: parsed.keys?.anthropic || "",
          tavily: parsed.keys?.tavily || "",
          github: parsed.keys?.github || "",
        },
        customProviders: Array.isArray(parsed.customProviders) ? parsed.customProviders : [],
        github: {
          repo: parsed.github?.repo || "",
          branch: parsed.github?.branch || "main",
        },
        discoveredModels: parsed.discoveredModels || {},
      };
    } catch {
      return {
        providerId: "",
        model: "",
        chatThinkingLevel: "",
        webSearchEnabled: false,
        embedEngine: "cloudflare_bge_m3",
        transcribeModel: "gemini-transcribe-live-1",
        liveThinkingLevel: "MINIMAL",
        liveVoice: "Koda",
        sidebarCollapsed: false,
        keys: { gemini: "", nvidia: "", groq: "", anthropic: "", tavily: "", github: "" },
        customProviders: [],
        github: { repo: "", branch: "main" },
        discoveredModels: {},
      };
    }
  }

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || "",
    settings: loadSettings(),
    providers: [],
    conversations: [],
    archivedConversations: [],
    showArchivedChats: false,
    topRules: [],
    maxTopRules: 25,
    archivedFactCount: 0,
    vaultTab: "active",
    activeConversationId: null,
    activeChatTranscript: [],
    mcpUrl: `${window.location.origin}/mcp`,
    privateNoteOnly: false,
    currentView: "chat",
    voices: [...DEFAULT_VOICES],
    activeSpace: "",
    activeThinkingSpec: null,
    pendingAttachments: [],
    transcribeSession: null,
    fallbackRecorder: null,
    fallbackChunks: [],
    isMicActive: false,
    micBaseText: "",
    liveSession: null,
    liveMuted: false,
    liveCameraActive: false,
    liveMsgNodes: new Map(),
    styleState: null,
    styleBpLang: "ar_en",
    styleBlueprintDraft: null,
  };

  const el = (id) => document.getElementById(id);

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  }

  /** Push encrypted settings + API keys to Cloudflare D1 so any phone/PC auto-restores them. */
  async function syncSettingsToCloud(silent = true) {
    if (!state.token) return false;
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          providerId: state.settings.providerId,
          model: state.settings.model,
          chatThinkingLevel: state.settings.chatThinkingLevel,
          webSearchEnabled: state.settings.webSearchEnabled,
          embedEngine: state.settings.embedEngine,
          transcribeModel: state.settings.transcribeModel,
          liveThinkingLevel: state.settings.liveThinkingLevel,
          liveVoice: state.settings.liveVoice,
          keys: state.settings.keys,
          customProviders: state.settings.customProviders,
          github: state.settings.github,
        }),
      });
      return true;
    } catch (err) {
      if (!silent) showToast(`Cloud sync error: ${err.message}`);
      return false;
    }
  }

  function applyCloudSettings(cloud) {
    if (!cloud || typeof cloud !== "object") return;
    if (cloud.providerId) state.settings.providerId = cloud.providerId;
    if (cloud.model) state.settings.model = cloud.model;
    if (typeof cloud.chatThinkingLevel === "string") {
      state.settings.chatThinkingLevel = cloud.chatThinkingLevel;
    }
    if (typeof cloud.webSearchEnabled === "boolean") {
      state.settings.webSearchEnabled = cloud.webSearchEnabled;
    }
    if (cloud.embedEngine) state.settings.embedEngine = cloud.embedEngine;
    if (cloud.transcribeModel) state.settings.transcribeModel = cloud.transcribeModel;
    if (cloud.liveThinkingLevel) state.settings.liveThinkingLevel = cloud.liveThinkingLevel;
    if (cloud.liveVoice) state.settings.liveVoice = cloud.liveVoice;
    if (cloud.keys && typeof cloud.keys === "object") {
      state.settings.keys = {
        gemini: cloud.keys.gemini ?? "",
        nvidia: cloud.keys.nvidia ?? "",
        groq: cloud.keys.groq ?? "",
        anthropic: cloud.keys.anthropic ?? "",
        tavily: cloud.keys.tavily ?? "",
        github: cloud.keys.github ?? "",
      };
    }
    if (Array.isArray(cloud.customProviders)) {
      state.settings.customProviders = cloud.customProviders;
    }
    if (cloud.github && typeof cloud.github === "object") {
      state.settings.github = {
        repo: cloud.github.repo ?? "",
        branch: cloud.github.branch || "main",
      };
    }
    saveSettings();
  }

  /**
   * Dominant-Script BiDi Direction Detector (fixes HTML dir="auto" First-Strong bug!).
   * Sentences starting with a Latin word or punctuation followed by RTL text resolve cleanly to "rtl".
   */
  function detectDominantDirection(rawText) {
    const stripped = String(rawText || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`[^`]+`/g, " ")
      .replace(/https?:\/\/\S+/g, " ");
    const rtlMatches = stripped.match(
      /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g
    );
    const ltrMatches = stripped.match(/[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/g);
    const rtlCount = rtlMatches ? rtlMatches.length : 0;
    const ltrCount = ltrMatches ? ltrMatches.length : 0;
    if (rtlCount === 0) return "ltr";
    if (rtlCount >= 2 && (rtlCount >= ltrCount * 0.35 || rtlCount > ltrCount)) return "rtl";
    return "ltr";
  }

  /** Append plain text with `<bdi dir="ltr">` isolation around embedded Latin runs inside RTL lines. */
  function appendBidiText(parent, text, blockDir) {
    if (blockDir !== "rtl") {
      parent.appendChild(document.createTextNode(text));
      return;
    }
    const latinRun = /[A-Za-z][A-Za-z0-9._:/+-]*(?:\s+[A-Za-z0-9][A-Za-z0-9._:/+-]*)*/g;
    let last = 0;
    let m;
    while ((m = latinRun.exec(text)) !== null) {
      if (m.index > last) {
        parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      }
      const bdi = document.createElement("bdi");
      bdi.setAttribute("dir", "ltr");
      bdi.textContent = m[0];
      parent.appendChild(bdi);
      last = latinRun.lastIndex;
    }
    if (last < text.length) {
      parent.appendChild(document.createTextNode(text.slice(last)));
    }
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function createArchiveBoxSvg() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", "2");
    rect.setAttribute("y", "4");
    rect.setAttribute("width", "20");
    rect.setAttribute("height", "5");
    rect.setAttribute("rx", "1");
    svg.appendChild(rect);
    for (const d of ["M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9", "M10 13h4"]) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  }

  function showToast(msg) {
    const t = el("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    window.clearTimeout(showToast._timer);
    showToast._timer = window.setTimeout(() => t.classList.add("hidden"), 3600);
  }

  function buildAuthHeaders(extra = {}) {
    const headers = new Headers(extra);
    headers.set("Authorization", `Bearer ${state.token}`);
    const k = state.settings.keys;
    if (k.gemini) headers.set("X-Key-Gemini", k.gemini);
    if (k.nvidia) headers.set("X-Key-Nvidia", k.nvidia);
    if (k.groq) headers.set("X-Key-Groq", k.groq);
    if (k.anthropic) headers.set("X-Key-Anthropic", k.anthropic);
    if (k.tavily) headers.set("X-Key-Tavily", k.tavily);
    if (state.settings.customProviders.length > 0) {
      headers.set("X-Custom-Providers", JSON.stringify(state.settings.customProviders));
    }
    if (k.github) headers.set("X-Key-Github", k.github);
    if (state.settings.github.repo) headers.set("X-Github-Repo", state.settings.github.repo);
    if (state.settings.github.branch) headers.set("X-Github-Branch", state.settings.github.branch);
    return headers;
  }

  async function apiFetch(path, opts = {}) {
    const headers = buildAuthHeaders(opts.headers || {});
    if (!(opts.body instanceof FormData) && opts.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const resp = await fetch(path, { ...opts, headers });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `Request failed (${resp.status})`);
    return data;
  }

  function appendInlineMarkdown(parent, text, blockDir) {
    const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
    let last = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) {
        appendBidiText(parent, text.slice(last, match.index), blockDir);
      }
      const token = match[0];
      if (token.startsWith("**") && token.endsWith("**")) {
        const strong = document.createElement("strong");
        appendBidiText(strong, token.slice(2, -2), blockDir);
        parent.appendChild(strong);
      } else if (token.startsWith("`") && token.endsWith("`")) {
        const code = document.createElement("code");
        code.className = "md-code-inline";
        code.setAttribute("dir", "ltr");
        code.textContent = token.slice(1, -1);
        parent.appendChild(code);
      } else if (token.startsWith("*") && token.endsWith("*")) {
        const em = document.createElement("em");
        appendBidiText(em, token.slice(1, -1), blockDir);
        parent.appendChild(em);
      }
      last = pattern.lastIndex;
    }
    if (last < text.length) {
      appendBidiText(parent, text.slice(last), blockDir);
    }
  }

  function renderSafeMarkdown(container, rawText) {
    const segments = String(rawText || "").split(/(```[\s\S]*?```)/g);
    for (const seg of segments) {
      if (!seg) continue;
      if (seg.startsWith("```") && seg.endsWith("```")) {
        const inner = seg.slice(3, -3);
        const firstNl = inner.indexOf("\n");
        const lang = firstNl > 0 ? inner.slice(0, firstNl).trim() : "code";
        const codeText = firstNl > 0 ? inner.slice(firstNl + 1) : inner;

        const block = document.createElement("div");
        block.className = "md-code-block";
        block.setAttribute("dir", "ltr");

        const head = document.createElement("div");
        head.className = "md-code-head";
        const langSpan = document.createElement("span");
        langSpan.textContent = lang || "code";
        const headActions = document.createElement("div");
        headActions.className = "inline-row";

        const lowerLang = (lang || "").toLowerCase();
        if (lowerLang === "html" || lowerLang === "svg") {
          const prevBtn = document.createElement("button");
          prevBtn.type = "button";
          prevBtn.className = "link-btn";
          prevBtn.textContent = "Preview";
          prevBtn.addEventListener("click", () => {
            openArtifactPreview(lowerLang, codeText);
          });
          headActions.appendChild(prevBtn);
        }

        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "link-btn";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", () => {
          navigator.clipboard?.writeText(codeText).then(() => showToast("Code copied."));
        });
        headActions.appendChild(copyBtn);

        head.appendChild(langSpan);
        head.appendChild(headActions);

        const pre = document.createElement("pre");
        pre.className = "md-pre";
        const code = document.createElement("code");
        code.textContent = codeText;
        pre.appendChild(code);

        block.appendChild(head);
        block.appendChild(pre);
        container.appendChild(block);
        continue;
      }

      const lines = seg.split("\n");
      let ul = null;
      let ulDir = "ltr";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
          ul = null;
          continue;
        }
        const lineDir = detectDominantDirection(trimmed);
        if (/^#{1,3}\s+/.test(trimmed)) {
          ul = null;
          const h = document.createElement("div");
          h.className = "md-h";
          h.setAttribute("dir", lineDir);
          appendInlineMarkdown(h, trimmed.replace(/^#{1,3}\s+/, ""), lineDir);
          container.appendChild(h);
        } else if (/^[-*]\s+/.test(trimmed)) {
          if (!ul || ulDir !== lineDir) {
            ul = document.createElement("ul");
            ul.className = "md-ul";
            ul.setAttribute("dir", lineDir);
            ulDir = lineDir;
            container.appendChild(ul);
          }
          const li = document.createElement("li");
          li.setAttribute("dir", lineDir);
          appendInlineMarkdown(li, trimmed.replace(/^[-*]\s+/, ""), lineDir);
          ul.appendChild(li);
        } else {
          ul = null;
          const p = document.createElement("p");
          p.className = "md-p";
          p.setAttribute("dir", lineDir);
          appendInlineMarkdown(p, trimmed, lineDir);
          container.appendChild(p);
        }
      }
    }
  }

  function renderPlainBidiBlock(container, text) {
    const lines = String(text || "").split("\n");
    for (const line of lines) {
      const p = document.createElement("p");
      p.className = "md-p";
      const lineDir = detectDominantDirection(line);
      p.setAttribute("dir", lineDir);
      appendBidiText(p, line, lineDir);
      container.appendChild(p);
    }
  }

  function openArtifactPreview(lang, codeText) {
    const modal = el("artifact-modal");
    const iframe = el("artifact-iframe");
    el("artifact-title").textContent = `INTERACTIVE ${lang.toUpperCase()} PREVIEW (SANDBOXED)`;
    if (lang === "svg") {
      iframe.srcdoc =
        `<!DOCTYPE html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#0b101e">${codeText}</body></html>`;
    } else {
      iframe.srcdoc = codeText;
    }
    modal.classList.remove("hidden");
  }

  function downloadTextFile(filename, text) {
    const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function createActionSvg(kind) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const addPath = (d) => {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    };
    const addRect = (x, y, w, h, rx) => {
      const r = document.createElementNS(SVG_NS, "rect");
      r.setAttribute("x", x);
      r.setAttribute("y", y);
      r.setAttribute("width", w);
      r.setAttribute("height", h);
      if (rx) r.setAttribute("rx", rx);
      svg.appendChild(r);
    };
    if (kind === "copy") {
      addRect("9", "9", "13", "13", "2");
      addPath("M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1");
    } else if (kind === "retry") {
      addPath("M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8");
      addPath("M3 3v5h5");
      addPath("M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16");
    } else if (kind === "edit") {
      addPath("M12 20h9");
      addPath("M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z");
    } else if (kind === "share") {
      addPath("M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8");
      addPath("M16 6l-4-4-4 4");
      addPath("M12 2v13");
    } else if (kind === "download") {
      addPath("M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4");
      addPath("M7 10l5 5 5-5");
      addPath("M12 15V3");
    } else if (kind === "chevron") {
      addPath("M6 9l6 6 6-6");
    }
    return svg;
  }

  function makeIconActionBtn(kind, title, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "msg-icon-btn";
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.appendChild(createActionSvg(kind));
    btn.addEventListener("click", onClick);
    return btn;
  }

  function appendCompactBanner(text) {
    const feed = el("chat-feed");
    const pill = document.createElement("div");
    pill.className = "compact-pill";
    pill.textContent = text;
    feed.appendChild(pill);
  }

  function removeRowsFrom(targetRow) {
    const feed = el("chat-feed");
    let cur = targetRow;
    while (cur) {
      const next = cur.nextSibling;
      cur.remove();
      cur = next;
    }
    // Keep activeChatTranscript aligned with remaining message rows
    const remaining = feed.querySelectorAll(".msg-row").length;
    state.activeChatTranscript = state.activeChatTranscript.slice(0, remaining);
  }

  function findPrecedingUserPrompt(assistantRow) {
    let prev = assistantRow.previousElementSibling;
    while (prev) {
      if (prev.classList.contains("msg-row") && prev.classList.contains("user")) {
        return {
          row: prev,
          episodeId: prev.dataset.episodeId || "",
          text: prev.dataset.rawText || "",
        };
      }
      prev = prev.previousElementSibling;
    }
    return null;
  }

  function startInlineEditMessage(row, card, contentWrap, originalText) {
    if (card.querySelector(".inline-edit-wrap")) return;
    contentWrap.classList.add("hidden");

    const wrap = document.createElement("div");
    wrap.className = "inline-edit-wrap";

    const ta = document.createElement("textarea");
    ta.className = "inline-edit-ta";
    ta.rows = Math.min(8, Math.max(2, originalText.split("\n").length + 1));
    ta.value = originalText;
    ta.setAttribute("dir", detectDominantDirection(originalText));

    const btns = document.createElement("div");
    btns.className = "inline-edit-btns";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-ghost btn-xs";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", () => {
      wrap.remove();
      contentWrap.classList.remove("hidden");
    });

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn btn-primary btn-xs";
    saveBtn.textContent = "Save & Resend";
    saveBtn.addEventListener("click", async () => {
      const nextText = ta.value.trim();
      if (!nextText) return;
      const epId = row.dataset.episodeId || "";
      if (state.activeConversationId && epId) {
        try {
          await apiFetch(`/api/conversations/${encodeURIComponent(state.activeConversationId)}/rewind`, {
            method: "POST",
            body: JSON.stringify({ episodeId: epId }),
          });
        } catch (err) {
          showToast(`Rewind error: ${err.message}`);
        }
      }
      removeRowsFrom(row);
      if (typeof window.__zyrenSubmitStream === "function") {
        await window.__zyrenSubmitStream(nextText, [], false);
      }
    });

    btns.appendChild(cancelBtn);
    btns.appendChild(saveBtn);
    wrap.appendChild(ta);
    wrap.appendChild(btns);
    card.insertBefore(wrap, contentWrap);
    ta.focus();
  }

  async function retryFromAssistantRow(assistantRow) {
    const prevUser = findPrecedingUserPrompt(assistantRow);
    if (!prevUser || !prevUser.text) {
      showToast("No preceding user prompt found to retry.");
      return;
    }
    const rewindId = prevUser.episodeId || assistantRow.dataset.episodeId || "";
    if (state.activeConversationId && rewindId) {
      try {
        await apiFetch(`/api/conversations/${encodeURIComponent(state.activeConversationId)}/rewind`, {
          method: "POST",
          body: JSON.stringify({ episodeId: rewindId }),
        });
      } catch (err) {
        showToast(`Retry rewind error: ${err.message}`);
      }
    }
    removeRowsFrom(prevUser.row);
    if (typeof window.__zyrenSubmitStream === "function") {
      await window.__zyrenSubmitStream(prevUser.text, [], false);
    }
  }

  function appendChatMessage({
    role,
    text,
    meta,
    tooltipTime,
    episodeId,
    savedFacts,
    reasoningTrace,
    thinkingLabel,
    citations,
  }) {
    el("welcome-hero").classList.add("hidden");
    state.activeChatTranscript.push({ role, text, meta: meta || "" });
    const feed = el("chat-feed");
    const row = document.createElement("div");
    row.className = `msg-row ${role === "user" || role === "note" ? "user" : "assistant"}`;
    if (episodeId) row.dataset.episodeId = episodeId;
    row.dataset.rawText = text || "";

    if (role !== "user" && role !== "note") {
      const av = document.createElement("div");
      av.className = "msg-avatar";
      const img = document.createElement("img");
      img.src = "/brand/zyren-mark-2d.png";
      img.alt = "ŽYREN";
      av.appendChild(img);
      row.appendChild(av);
    }

    const card = document.createElement("div");
    card.className = `msg-card ${role}`;

    if (role === "assistant" && reasoningTrace) {
      const det = document.createElement("details");
      det.className = "thinking-drawer";
      const sum = document.createElement("summary");
      sum.className = "thinking-summary";
      const dot = document.createElement("span");
      dot.className = "thinking-dot";
      const lbl = document.createElement("span");
      lbl.textContent = thinkingLabel || "Thought process";
      const chev = createActionSvg("chevron");
      chev.classList.add("thinking-chev");
      sum.appendChild(dot);
      sum.appendChild(lbl);
      sum.appendChild(chev);

      const body = document.createElement("div");
      body.className = "thinking-body";
      renderSafeMarkdown(body, reasoningTrace);
      det.appendChild(sum);
      det.appendChild(body);
      card.appendChild(det);
    }

    const contentWrap = document.createElement("div");
    if (role === "assistant") {
      renderSafeMarkdown(contentWrap, text);
    } else {
      renderPlainBidiBlock(contentWrap, text);
    }
    card.appendChild(contentWrap);

    if (Array.isArray(citations) && citations.length > 0) {
      const citeRow = document.createElement("div");
      citeRow.className = "citation-row";
      for (const c of citations.slice(0, 8)) {
        if (!c.url) continue;
        const link = document.createElement("a");
        link.className = "citation-pill";
        link.href = c.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        let host = c.title || c.url;
        try {
          if (!c.title) host = new URL(c.url).hostname;
        } catch {}
        link.textContent = `↗ ${host}`;
        link.title = c.url;
        citeRow.appendChild(link);
      }
      card.appendChild(citeRow);
    }

    if (Array.isArray(savedFacts) && savedFacts.length > 0) {
      const chips = document.createElement("div");
      chips.className = "fact-chips";
      for (const f of savedFacts) {
        const c = document.createElement("span");
        c.className = "fact-chip";
        c.textContent = `+ [${f.space}] ${f.fact}`;
        chips.appendChild(c);
      }
      card.appendChild(chips);
    }

    const footer = document.createElement("div");
    footer.className = role === "user" || role === "note" ? "msg-footer user-footer" : "msg-footer";

    if (role === "assistant" && meta) {
      const m = document.createElement("div");
      m.className = "msg-meta";
      m.textContent = meta;
      if (tooltipTime) m.title = tooltipTime;
      footer.appendChild(m);
    } else if (role === "note") {
      const m = document.createElement("div");
      m.className = "msg-meta";
      m.textContent = "Private Vault";
      footer.appendChild(m);
    }

    const acts = document.createElement("div");
    acts.className = "msg-actions";

    if (role === "user") {
      acts.appendChild(
        makeIconActionBtn("edit", "Edit and resend message", () => {
          startInlineEditMessage(row, card, contentWrap, text);
        })
      );
      acts.appendChild(
        makeIconActionBtn("copy", "Copy message", () => {
          navigator.clipboard?.writeText(text).then(() => showToast("Message copied."));
        })
      );
      footer.appendChild(acts);
    } else if (role === "assistant" && text) {
      acts.appendChild(
        makeIconActionBtn("copy", "Copy reply", () => {
          navigator.clipboard?.writeText(text).then(() => showToast("Reply copied."));
        })
      );
      acts.appendChild(
        makeIconActionBtn("retry", "Regenerate reply", () => {
          retryFromAssistantRow(row);
        })
      );
      if (typeof navigator.share === "function") {
        acts.appendChild(
          makeIconActionBtn("share", "Share reply", () => {
            navigator.share({ title: "ŽYREN AI Companion", text }).catch(() => {});
          })
        );
      }
      acts.appendChild(
        makeIconActionBtn("download", "Download as Markdown", () => {
          downloadTextFile(`zyren-reply-${Date.now()}.md`, text);
        })
      );
      const offVoiceBtn = document.createElement("button");
      offVoiceBtn.type = "button";
      offVoiceBtn.className = "msg-offvoice-btn";
      offVoiceBtn.textContent = "Off-voice";
      offVoiceBtn.title = "Flag tone/style as off-voice or too much — locks a permanent anti-pattern rule";
      offVoiceBtn.addEventListener("click", async () => {
        const note = window.prompt(
          "What felt off-voice in this reply? (e.g. 'Too formal MSA', 'Avoid robotic intros', 'Too much slang')"
        );
        if (!note || !note.trim()) return;
        try {
          await apiFetch("/api/style/feedback", {
            method: "POST",
            body: JSON.stringify({ feedback: note.trim() }),
          });
          showToast("Locked into your Voice Guardrails.");
        } catch (err) {
          showToast(err.message);
        }
      });
      acts.appendChild(offVoiceBtn);
      footer.appendChild(acts);
    }

    if (footer.childNodes.length > 0) {
      card.appendChild(footer);
    }

    row.appendChild(card);
    feed.appendChild(row);
    const scroll = el("chat-scroll");
    scroll.scrollTop = scroll.scrollHeight;
    return contentWrap;
  }

  /**
   * Create a live-streaming Antigravity-style Assistant bubble:
   * - Animated Thinking & Planning Accordion with real-time elapsed timer
   * - Live Markdown rendering for both streamed thoughts and streamed answer tokens
   * - Automatically collapses thinking drawer neatly when the final reply starts streaming!
   */
  function createStreamingAssistantBubble() {
    el("welcome-hero").classList.add("hidden");
    const feed = el("chat-feed");
    const row = document.createElement("div");
    row.className = "msg-row assistant";

    const av = document.createElement("div");
    av.className = "msg-avatar";
    const img = document.createElement("img");
    img.src = "/brand/zyren-mark-2d.png";
    img.alt = "ŽYREN";
    av.appendChild(img);
    row.appendChild(av);

    const card = document.createElement("div");
    card.className = "msg-card assistant";

    const drawer = document.createElement("details");
    drawer.className = "thinking-drawer live";
    drawer.open = true;

    const sum = document.createElement("summary");
    sum.className = "thinking-summary";
    const dot = document.createElement("span");
    dot.className = "thinking-dot";
    const statusLbl = document.createElement("span");
    statusLbl.textContent = "Recalling memory...";
    const chev = createActionSvg("chevron");
    chev.classList.add("thinking-chev");
    sum.appendChild(dot);
    sum.appendChild(statusLbl);
    sum.appendChild(chev);

    const thoughtBody = document.createElement("div");
    thoughtBody.className = "thinking-body hidden";
    drawer.appendChild(sum);
    drawer.appendChild(thoughtBody);
    card.appendChild(drawer);

    const contentWrap = document.createElement("div");
    card.appendChild(contentWrap);

    row.appendChild(card);
    feed.appendChild(row);

    const startedAt = performance.now();
    let currentPhase = "Recalling memory...";
    let thoughtBuffer = "";
    let replyBuffer = "";
    let userManuallyToggled = false;
    let collapsedOnReply = false;
    let finished = false;

    sum.addEventListener("click", () => {
      userManuallyToggled = true;
    });

    const timer = window.setInterval(() => {
      if (finished) return;
      const secs = ((performance.now() - startedAt) / 1000).toFixed(1);
      statusLbl.textContent = `${currentPhase} · ${secs}s`;
    }, 150);

    const scrollToBottom = () => {
      const scroll = el("chat-scroll");
      scroll.scrollTop = scroll.scrollHeight;
    };

    return {
      row,
      setStatus(label) {
        currentPhase = label;
        const secs = ((performance.now() - startedAt) / 1000).toFixed(1);
        statusLbl.textContent = `${label} · ${secs}s`;
      },
      appendThought(delta) {
        thoughtBuffer += delta;
        currentPhase = "Thinking";
        thoughtBody.classList.remove("hidden");
        clearNode(thoughtBody);
        renderSafeMarkdown(thoughtBody, thoughtBuffer);
        thoughtBody.scrollTop = thoughtBody.scrollHeight;
        scrollToBottom();
      },
      appendReply(delta) {
        replyBuffer += delta;
        if (!collapsedOnReply) {
          collapsedOnReply = true;
          const secs = ((performance.now() - startedAt) / 1000).toFixed(1);
          drawer.classList.remove("live");
          if (thoughtBuffer.trim()) {
            statusLbl.textContent = `Thought for ${secs}s`;
            if (!userManuallyToggled) drawer.open = false;
          } else {
            drawer.classList.add("hidden");
          }
        }
        clearNode(contentWrap);
        renderSafeMarkdown(contentWrap, replyBuffer);
        scrollToBottom();
      },
      finalize(res) {
        finished = true;
        window.clearInterval(timer);
        const totalSecs = ((performance.now() - startedAt) / 1000).toFixed(1);
        const finalThought = (res.reasoningTrace || thoughtBuffer || "").trim();
        const finalReply = (res.reply || replyBuffer || "").trim();

        // Replace temporary streaming shell with final interactive bubble (with Copy/Retry/Share/Download & citations!)
        row.remove();
        const shortModel = (res.model || "").includes("/") ? res.model.split("/").pop() : res.model || "";
        const metaParts = [shortModel];
        if (res.thinkingUsed) metaParts.push(res.thinkingUsed);
        if (res.recalledCount > 0) metaParts.push(`${res.recalledCount} memories`);

        appendChatMessage({
          role: "assistant",
          text: finalReply,
          meta: metaParts.filter(Boolean).join(" · "),
          tooltipTime: new Date().toLocaleString(),
          episodeId: res.assistantEpisodeId,
          savedFacts: res.savedFacts,
          reasoningTrace: finalThought || undefined,
          thinkingLabel: finalThought ? `Thought for ${totalSecs}s` : undefined,
          citations: res.citations,
        });
      },
      fail(errMsg) {
        finished = true;
        window.clearInterval(timer);
        row.remove();
        appendChatMessage({
          role: "assistant",
          text: `Error: ${errMsg}`,
          meta: "system",
        });
      },
    };
  }

  function applySidebarState() {
    el("app-shell").classList.toggle("sidebar-collapsed", state.settings.sidebarCollapsed);
  }

  function toggleSidebar() {
    if (window.innerWidth <= 860) {
      const open = el("sidebar").classList.toggle("mobile-open");
      el("sidebar-backdrop").classList.toggle("hidden", !open);
    } else {
      state.settings.sidebarCollapsed = !state.settings.sidebarCollapsed;
      saveSettings();
      applySidebarState();
    }
  }

  function switchView(viewName, fromPopState = false) {
    const prevView = state.currentView;
    state.currentView = viewName;

    document.querySelectorAll(".side-item").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-view") === viewName);
    });
    document.querySelectorAll(".view").forEach((v) => {
      v.classList.toggle("active", v.id === `view-${viewName}`);
    });

    // Show unmistakable 1-tap "← Chat" button on all non-chat views & highlight active key icon
    const isChat = viewName === "chat";
    el("btn-back-to-chat").classList.toggle("hidden", isChat);
    el("btn-top-settings").classList.toggle("active", viewName === "settings");

    // Push real browser history entry so mobile Back button / swipe returns to Chat instead of closing PWA!
    if (!fromPopState && prevView !== viewName) {
      if (!isChat) {
        window.history.pushState({ zyrenView: viewName }, "", `#${viewName}`);
      } else if (window.location.hash && window.location.hash !== "#chat") {
        window.history.replaceState({ zyrenView: "chat" }, "", "#chat");
      }
    }

    el("sidebar").classList.remove("mobile-open");
    el("sidebar-backdrop").classList.add("hidden");
    if (viewName === "memories") {
      loadFacts().catch((err) => showToast(err.message));
    } else if (viewName === "voice") {
      loadVoiceStyleView().catch((err) => showToast(err.message));
    }
  }

  function startNewConversation() {
    state.activeConversationId = null;
    state.activeChatTranscript = [];
    clearNode(el("chat-feed"));
    el("welcome-hero").classList.remove("hidden");
    renderConversations();
    switchView("chat");
    el("chat-input").focus();
  }

  function renderStarterCards() {
    const grid = el("starter-grid");
    clearNode(grid);
    for (const s of STARTER_PROMPTS) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "starter-card";
      const t = document.createElement("div");
      t.className = "starter-title";
      t.textContent = s.title;
      const d = document.createElement("div");
      d.className = "starter-desc";
      d.textContent = s.desc;
      card.appendChild(t);
      card.appendChild(d);
      card.addEventListener("click", () => {
        if (s.action === "settings" || s.action === "mcp") {
          switchView("settings");
          if (s.action === "mcp") {
            el("mcp-connect-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }
          return;
        }
        if (s.action === "attach") {
          el("file-attach-input").click();
          return;
        }
        if (s.enableWeb && !state.settings.webSearchEnabled) {
          state.settings.webSearchEnabled = true;
          syncWebToggleUI();
          saveSettings();
        }
        const input = el("chat-input");
        input.value = s.prompt || "";
        input.focus();
      });
      grid.appendChild(card);
    }
  }

  function renderConversations() {
    const list = el("sidebar-chats");
    clearNode(list);
    if (!state.conversations || state.conversations.length === 0) {
      const empty = document.createElement("div");
      empty.className = "mono-muted";
      empty.textContent = "No saved chats yet";
      list.appendChild(empty);
      return;
    }

    for (const conv of state.conversations) {
      const row = document.createElement("div");
      row.className = `chat-hist-row${conv.id === state.activeConversationId ? " active" : ""}`;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chat-hist-btn";
      btn.setAttribute("dir", detectDominantDirection(conv.title));
      btn.title = conv.title;
      btn.textContent = conv.title;
      btn.addEventListener("click", () => openConversation(conv.id));

      const arch = document.createElement("button");
      arch.type = "button";
      arch.className = "chat-hist-del";
      arch.title = "Archive chat thread (reversible; Zero-Delete protected)";
      arch.setAttribute("aria-label", "Archive conversation");
      arch.appendChild(createArchiveBoxSvg());
      arch.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (!window.confirm(`Archive chat "${conv.title}"? (You can restore it anytime from Archived Chats)`)) {
          return;
        }
        try {
          await apiFetch(`/api/conversations/${encodeURIComponent(conv.id)}/archive`, {
            method: "POST",
          });
          if (state.activeConversationId === conv.id) {
            state.activeConversationId = null;
            clearNode(el("chat-feed"));
            el("welcome-hero").classList.remove("hidden");
          }
          await refreshBootstrap(false);
          showToast("Chat archived (reversible).");
        } catch (err) {
          showToast(err.message);
        }
      });

      row.appendChild(btn);
      row.appendChild(arch);
      list.appendChild(row);
    }

    renderArchivedConversations();
  }

  function renderArchivedConversations() {
    const wrap = el("archived-chats-wrap");
    const label = el("archived-chats-label");
    const list = el("sidebar-archived-chats");
    const items = state.archivedConversations || [];
    if (!wrap || !label || !list) return;

    wrap.classList.toggle("hidden", items.length === 0);
    label.textContent = `${state.showArchivedChats ? "Hide" : "Show"} Archived Chats (${items.length})`;
    list.classList.toggle("hidden", !state.showArchivedChats || items.length === 0);
    clearNode(list);

    if (!state.showArchivedChats || items.length === 0) return;
    for (const conv of items) {
      const row = document.createElement("div");
      row.className = "chat-hist-row";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chat-hist-btn";
      btn.setAttribute("dir", detectDominantDirection(conv.title));
      btn.title = conv.title;
      btn.textContent = conv.title;
      btn.addEventListener("click", () => openConversation(conv.id));

      const restoreBtn = document.createElement("button");
      restoreBtn.type = "button";
      restoreBtn.className = "chat-hist-restore";
      restoreBtn.textContent = "Restore";
      restoreBtn.title = "Restore chat back to active list";
      restoreBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        try {
          await apiFetch(`/api/conversations/${encodeURIComponent(conv.id)}/restore`, {
            method: "POST",
          });
          await refreshBootstrap(false);
          showToast("Chat restored.");
        } catch (err) {
          showToast(err.message);
        }
      });

      row.appendChild(btn);
      row.appendChild(restoreBtn);
      list.appendChild(row);
    }
  }

  function formatCleanEpisodeMeta(ep) {
    let parsedMeta = null;
    try {
      parsedMeta = ep.metadataJson ? JSON.parse(ep.metadataJson) : null;
    } catch {}
    const citations = Array.isArray(parsedMeta?.citations) ? parsedMeta.citations : undefined;
    const reasoningTrace =
      typeof parsedMeta?.reasoningTrace === "string" ? parsedMeta.reasoningTrace : undefined;
    const rawModel = parsedMeta?.model || parsedMeta?.live_model || "";
    const shortModel = rawModel.includes("/") ? rawModel.split("/").pop() : rawModel;
    const parts = [];
    if (shortModel) parts.push(shortModel);
    if (parsedMeta?.thinkingUsed) parts.push(parsedMeta.thinkingUsed);
    if (parts.length === 0 && ep.role === "assistant") {
      parts.push(ep.channel === "voice" ? "gemini-4-live" : "ŽYREN");
    }
    return {
      meta: parts.join(" · "),
      tooltipTime: ep.ts ? ep.ts.slice(0, 16).replace("T", " ") : "",
      citations,
      reasoningTrace,
    };
  }

  function renderMcpConnectSnippets() {
    const url = state.mcpUrl || `${window.location.origin}/mcp`;
    const urlInput = el("mcp-endpoint-display");
    if (urlInput) urlInput.value = url;

    const claudePre = el("snippet-claude-code");
    if (claudePre) {
      claudePre.textContent =
        `claude mcp add -s user --transport http zyren-ai-companion "${url}" \\\n  --header "Authorization: Bearer YOUR_COMPANION_TOKEN"`;
    }

    const openCodePre = el("snippet-opencode");
    if (openCodePre) {
      openCodePre.textContent = JSON.stringify(
        {
          mcp: {
            "zyren-ai-companion": {
              type: "remote",
              url,
              enabled: true,
              oauth: false,
              headers: {
                Authorization: "Bearer YOUR_COMPANION_TOKEN",
              },
            },
          },
        },
        null,
        2
      );
    }

    const agyPre = el("snippet-antigravity");
    if (agyPre) {
      agyPre.textContent = JSON.stringify(
        {
          mcpServers: {
            "zyren-ai-companion": {
              serverUrl: url,
              headers: {
                Authorization: "Bearer YOUR_COMPANION_TOKEN",
              },
            },
          },
        },
        null,
        2
      );
    }
  }

  async function openConversation(convId) {
    try {
      const data = await apiFetch(`/api/conversations/${encodeURIComponent(convId)}`);
      state.activeConversationId = convId;
      switchView("chat");
      renderConversations();
      const feed = el("chat-feed");
      clearNode(feed);
      state.activeChatTranscript = [];
      const eps = data.episodes || [];
      if (data.conversation?.compactedCount > 0) {
        appendCompactBanner(
          `Context auto-compacted · ${data.conversation.compactedCount} earlier turns summarized`
        );
      }
      if (eps.length === 0) {
        el("welcome-hero").classList.remove("hidden");
      } else {
        for (const ep of eps) {
          const info = formatCleanEpisodeMeta(ep);
          appendChatMessage({
            role: ep.role,
            text: ep.content,
            episodeId: ep.id,
            meta: info.meta,
            tooltipTime: info.tooltipTime,
            citations: info.citations,
            reasoningTrace: info.reasoningTrace,
          });
        }
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  function getModelsForProvider(provider) {
    const discovered = state.settings.discoveredModels[provider.id] || [];
    return Array.from(new Set([...(provider.models || []), ...discovered]));
  }

  function syncModelPopoverUI() {
    const provSel = el("pop-provider-select");
    const modSel = el("pop-model-select");
    clearNode(provSel);
    if (state.providers.length === 0) return;

    let chosen = state.providers.find((p) => p.id === state.settings.providerId);
    if (!chosen) {
      chosen = state.providers.find((p) => p.available) || state.providers[0];
      state.settings.providerId = chosen.id;
    }

    for (const p of state.providers) {
      const opt = document.createElement("option");
      opt.value = p.id;
      const tag = p.available ? "Ready" : "Add Key";
      opt.textContent = `${p.label} [${p.protocol}] (${tag})`;
      if (p.id === chosen.id) opt.selected = true;
      provSel.appendChild(opt);
    }

    const models = getModelsForProvider(chosen);
    clearNode(modSel);
    let activeModel = state.settings.model;
    if (!activeModel || (!models.includes(activeModel) && !el("pop-custom-model").value.trim())) {
      activeModel = models[0] || chosen.model;
      state.settings.model = activeModel;
    }

    for (const m of models) {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      if (m === activeModel) opt.selected = true;
      modSel.appendChild(opt);
    }

    el("pop-privacy-note").textContent = chosen.privacyNote || "";
    updateTopbarModelLabel(chosen, activeModel);
    el("active-provider-dot").className = `status-dot ${chosen.available ? "ok" : "warn"}`;

    const anyKey = Boolean(
      state.settings.keys.gemini ||
        state.settings.keys.nvidia ||
        state.settings.keys.groq ||
        state.settings.keys.anthropic ||
        state.settings.customProviders.length > 0
    );
    el("keys-alert-dot").classList.toggle("hidden", anyKey);

    // Fetch exact official thinking/reasoning spec for this model from the backend catalog
    refreshThinkingSpecForActiveModel(chosen, activeModel);
  }

  function updateTopbarModelLabel(chosen, activeModel) {
    if (!chosen) return;
    const shortModel = activeModel.includes("/") ? activeModel.split("/").pop() : activeModel;
    const spec = state.activeThinkingSpec;
    const lvl = spec && spec.supported && state.settings.chatThinkingLevel
      ? ` · ${state.settings.chatThinkingLevel}`
      : "";
    el("active-model-label").textContent = `${chosen.label} · ${shortModel}${lvl}`;
  }

  async function refreshThinkingSpecForActiveModel(chosen, activeModel) {
    const popSel = el("pop-thinking-select");
    const compSel = el("chat-thinking-select");
    const compWrap = el("composer-thinking-wrap");
    const note = el("pop-thinking-note");

    if (!state.token || !chosen || !activeModel) {
      state.activeThinkingSpec = null;
      compWrap.classList.add("hidden");
      return;
    }

    try {
      const qs = new URLSearchParams({
        providerId: chosen.id,
        protocol: chosen.protocol,
        model: activeModel,
      });
      const res = await apiFetch(`/api/thinking/spec?${qs.toString()}`);
      const spec = res.spec || { supported: false, mode: "none", options: [], note: "" };
      state.activeThinkingSpec = spec;

      clearNode(popSel);
      clearNode(compSel);

      if (!spec.supported || !Array.isArray(spec.options) || spec.options.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent =
          spec.mode === "fixed_builtin" ? "Built-in (always on)" : "Not supported by model";
        popSel.appendChild(opt);
        popSel.disabled = true;
        compWrap.classList.add("hidden");
        note.textContent = spec.note || "No official thinking parameter for this model.";
        state.settings.chatThinkingLevel = "";
        updateTopbarModelLabel(chosen, activeModel);
        return;
      }

      popSel.disabled = false;
      const validValues = spec.options.map((o) => o.value);
      if (!validValues.includes(state.settings.chatThinkingLevel)) {
        state.settings.chatThinkingLevel = spec.defaultValue || spec.options[0].value;
        saveSettings();
      }

      for (const o of spec.options) {
        const opt1 = document.createElement("option");
        opt1.value = o.value;
        opt1.textContent = o.label;
        if (o.value === state.settings.chatThinkingLevel) opt1.selected = true;
        popSel.appendChild(opt1);

        const opt2 = document.createElement("option");
        opt2.value = o.value;
        opt2.textContent = o.label;
        if (o.value === state.settings.chatThinkingLevel) opt2.selected = true;
        compSel.appendChild(opt2);
      }

      compWrap.classList.remove("hidden");
      note.textContent = `${spec.note} [API: ${spec.apiField}]`;
      updateTopbarModelLabel(chosen, activeModel);
    } catch {
      state.activeThinkingSpec = null;
      compWrap.classList.add("hidden");
    }
  }

  function syncWebToggleUI() {
    const btn = el("btn-web-toggle");
    const on = Boolean(state.settings.webSearchEnabled);
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
  }

  function renderAttachmentStrip() {
    const strip = el("attachment-strip");
    clearNode(strip);
    if (state.pendingAttachments.length === 0) {
      strip.classList.add("hidden");
      return;
    }
    strip.classList.remove("hidden");
    state.pendingAttachments.forEach((att, idx) => {
      const chip = document.createElement("div");
      chip.className = "att-chip";

      if (att.previewUrl) {
        const img = document.createElement("img");
        img.src = att.previewUrl;
        img.alt = att.name;
        img.className = "att-thumb";
        chip.appendChild(img);
      } else {
        const b = document.createElement("span");
        b.className = "att-badge";
        b.textContent = att.badge || att.kind.toUpperCase();
        chip.appendChild(b);
      }

      const name = document.createElement("span");
      name.className = "att-name";
      const sizeStr = window.ZyrenAttachments ? window.ZyrenAttachments.formatBytes(att.size) : "";
      name.textContent = `${att.name}${sizeStr ? ` (${sizeStr})` : ""}`;
      name.title = att.name;
      chip.appendChild(name);

      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "att-remove";
      rm.textContent = "×";
      rm.setAttribute("aria-label", `Remove ${att.name}`);
      rm.addEventListener("click", () => {
        if (att.previewUrl) URL.revokeObjectURL(att.previewUrl);
        state.pendingAttachments.splice(idx, 1);
        renderAttachmentStrip();
      });
      chip.appendChild(rm);
      strip.appendChild(chip);
    });
  }

  async function handleIncomingFiles(fileList) {
    if (!fileList || fileList.length === 0 || !window.ZyrenAttachments) return;
    const files = Array.from(fileList).slice(0, Math.max(0, 6 - state.pendingAttachments.length));
    if (files.length === 0) {
      showToast("Maximum 6 attachments per message.");
      return;
    }
    for (const file of files) {
      try {
        showToast(`Preparing ${file.name}...`);
        const processed = await window.ZyrenAttachments.processAttachmentFile(file, {
          geminiApiKey: state.settings.keys.gemini || "",
          onProgress: (msg) => showToast(msg),
        });
        state.pendingAttachments.push(processed);
        renderAttachmentStrip();
      } catch (err) {
        showToast(`Attach error (${file.name}): ${err.message}`);
      }
    }
    showToast(`${state.pendingAttachments.length} attachment(s) ready.`);
  }

  function renderVoiceSelects() {
    const targets = [el("cfg-live-voice"), el("live-voice-select")];
    for (const sel of targets) {
      clearNode(sel);
      for (const v of state.voices) {
        const opt = document.createElement("option");
        opt.value = v;
        opt.textContent = v;
        if (v === state.settings.liveVoice) opt.selected = true;
        sel.appendChild(opt);
      }
    }
  }

  function renderCustomProvidersList() {
    const wrap = el("custom-providers-list");
    clearNode(wrap);
    if (state.settings.customProviders.length === 0) return;

    for (const p of state.settings.customProviders) {
      const row = document.createElement("div");
      row.className = "custom-prov-item";

      const info = document.createElement("div");
      const title = document.createElement("div");
      title.textContent = `${p.label} · ${p.model}`;
      const sub = document.createElement("div");
      sub.className = "mono-muted";
      sub.textContent = `Protocol: ${p.protocol} | URL: ${p.baseUrl}`;
      info.appendChild(title);
      info.appendChild(sub);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-xs";
      delBtn.textContent = "Remove";
      delBtn.addEventListener("click", async () => {
        state.settings.customProviders = state.settings.customProviders.filter((x) => x.id !== p.id);
        saveSettings();
        renderCustomProvidersList();
        await syncSettingsToCloud(false);
        await refreshBootstrap(false);
        showToast(`Removed provider ${p.label}.`);
      });

      row.appendChild(info);
      row.appendChild(delBtn);
      wrap.appendChild(row);
    }
  }

  function hydrateSettingsForm() {
    el("key-gemini").value = state.settings.keys.gemini;
    el("key-nvidia").value = state.settings.keys.nvidia;
    el("key-groq").value = state.settings.keys.groq;
    el("key-anthropic").value = state.settings.keys.anthropic;
    el("key-tavily").value = state.settings.keys.tavily;
    el("key-github").value = state.settings.keys.github;

    el("cfg-transcribe-model").value = state.settings.transcribeModel;
    el("cfg-live-thinking").value = state.settings.liveThinkingLevel;
    el("cfg-github-repo").value = state.settings.github.repo;
    el("cfg-github-branch").value = state.settings.github.branch || "main";

    const mark = (id, present) => {
      const b = el(id);
      b.textContent = present ? "Connected" : "Not Set";
      b.className = `mini-badge ${present ? "ok" : ""}`;
    };
    mark("badge-key-gemini", Boolean(state.settings.keys.gemini));
    mark("badge-key-nvidia", Boolean(state.settings.keys.nvidia));
    mark("badge-key-groq", Boolean(state.settings.keys.groq));
    mark("badge-key-anthropic", Boolean(state.settings.keys.anthropic));
    mark("badge-key-github", Boolean(state.settings.keys.github && state.settings.github.repo));

    const tavBadge = el("badge-key-tavily");
    tavBadge.textContent = state.settings.keys.tavily ? "Tavily Active" : "Native / Keyless";
    tavBadge.className = "mini-badge ok";

    renderVoiceSelects();
    renderCustomProvidersList();
    syncThinkingPills();
    syncWebToggleUI();
  }

  function syncThinkingPills() {
    document.querySelectorAll("#live-thinking-pills .seg-btn").forEach((btn) => {
      btn.classList.toggle(
        "active",
        btn.getAttribute("data-level") === state.settings.liveThinkingLevel
      );
    });
  }

  function renderSpaces(spaces) {
    const sideWrap = el("sidebar-spaces");
    const pillWrap = el("space-pills");
    clearNode(sideWrap);
    clearNode(pillWrap);

    const allPill = document.createElement("button");
    allPill.type = "button";
    allPill.className = `space-pill${state.activeSpace === "" ? " active" : ""}`;
    allPill.textContent = "All Spaces";
    allPill.addEventListener("click", () => {
      state.activeSpace = "";
      loadFacts();
    });
    pillWrap.appendChild(allPill);

    if (!spaces || spaces.length === 0) {
      const empty = document.createElement("div");
      empty.className = "mono-muted";
      empty.textContent = "No spaces yet";
      sideWrap.appendChild(empty);
      return;
    }

    for (const s of spaces) {
      const link = document.createElement("button");
      link.type = "button";
      link.className = "space-link";
      const nameSpan = document.createElement("span");
      nameSpan.textContent = `# ${s.space}`;
      const cntSpan = document.createElement("span");
      cntSpan.className = "mono-muted";
      cntSpan.textContent = String(s.count);
      link.appendChild(nameSpan);
      link.appendChild(cntSpan);
      link.addEventListener("click", () => {
        state.activeSpace = s.space;
        switchView("memories");
      });
      sideWrap.appendChild(link);

      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = `space-pill${state.activeSpace === s.space ? " active" : ""}`;
      pill.textContent = `${s.space} (${s.count})`;
      pill.addEventListener("click", () => {
        state.activeSpace = s.space;
        loadFacts();
      });
      pillWrap.appendChild(pill);
    }
  }

  function syncVaultTabsUI() {
    const tabs = document.querySelectorAll("#vault-tabs .vault-tab");
    for (const tab of tabs) {
      const isActive = tab.dataset.vaultTab === state.vaultTab;
      tab.classList.toggle("active", isActive);
      tab.setAttribute("aria-selected", isActive ? "true" : "false");
    }
    const topPanel = el("top-rules-panel");
    if (topPanel) topPanel.classList.toggle("hidden", state.vaultTab !== "top");

    const topCnt = el("vault-top-count");
    if (topCnt) topCnt.textContent = `${state.topRules.length} / ${state.maxTopRules}`;
    const archCnt = el("vault-arch-count");
    if (archCnt) archCnt.textContent = String(state.archivedFactCount);
  }

  function renderFacts(facts) {
    const list = el("facts-list");
    clearNode(list);
    const isArchivedView = state.vaultTab === "archived";
    const isTopView = state.vaultTab === "top";

    if (!facts || facts.length === 0) {
      const empty = document.createElement("div");
      empty.className = "frame-card item-card muted";
      empty.textContent = isTopView
        ? "No Top Rules pinned yet. Pin any active memory or add a standing Top Rule above."
        : isArchivedView
          ? "Archive is empty. Archived memories stay here forever and can be restored anytime."
          : "No matching memories yet.";
      list.appendChild(empty);
      return;
    }

    for (const f of facts) {
      const isTop = Number(f.isTop) === 1;
      const isArchived = Number(f.archived) === 1 || isArchivedView;
      const card = document.createElement("div");
      card.className = `frame-card item-card${isTop ? " top-rule-card" : ""}${isArchived ? " archived-card" : ""}`;

      const head = document.createElement("div");
      head.className = "item-head";

      const left = document.createElement("div");
      left.className = "inline-row";

      if (isTop) {
        const topBadge = document.createElement("span");
        topBadge.className = "mini-badge top-badge";
        topBadge.textContent = "TOP RULE";
        left.appendChild(topBadge);
      }
      if (isArchived) {
        const archBadge = document.createElement("span");
        archBadge.className = "mini-badge arch-badge";
        archBadge.textContent = "ARCHIVED";
        left.appendChild(archBadge);
      }

      const badge = document.createElement("span");
      badge.className = "mini-badge ok";
      badge.textContent = f.space;
      left.appendChild(badge);

      const meta = document.createElement("span");
      meta.className = "mono-muted";
      if (isArchived) {
        const by = f.archivedBy ? `by ${f.archivedBy}` : "archived";
        const at = (f.archivedAt || f.updatedAt || "").slice(0, 10);
        const reason = f.archiveReason ? ` · ${f.archiveReason}` : "";
        meta.textContent = `${at} · ${by}${reason}`;
      } else {
        const priv = f.privacyTier === "private_no_llm" ? " · PRIVATE" : "";
        const src = Array.isArray(f.sources) ? ` · ${f.sources.join("+")}` : "";
        meta.textContent = `${(f.validFrom || "").slice(0, 10)} · ${f.epistemicClass}${priv}${src}`;
      }
      left.appendChild(meta);

      const actions = document.createElement("div");
      actions.className = "inline-row";

      if (isArchived) {
        const restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "btn btn-primary btn-xs";
        restoreBtn.textContent = "Restore";
        restoreBtn.title = "Restore back into active memory";
        restoreBtn.addEventListener("click", async () => {
          try {
            await apiFetch(`/api/facts/${encodeURIComponent(f.id)}/restore`, {
              method: "POST",
              body: JSON.stringify({ restoreTop: false }),
            });
            showToast("Memory restored to Active Memory.");
            await refreshBootstrap(false);
            await loadFacts();
          } catch (err) {
            showToast(err.message);
          }
        });

        const restoreTopBtn = document.createElement("button");
        restoreTopBtn.type = "button";
        restoreTopBtn.className = "btn btn-ghost btn-xs btn-top-pin";
        restoreTopBtn.textContent = "Restore as Top Rule";
        restoreTopBtn.title = "Restore directly into Pinned Top Rules";
        restoreTopBtn.addEventListener("click", async () => {
          try {
            await apiFetch(`/api/facts/${encodeURIComponent(f.id)}/restore`, {
              method: "POST",
              body: JSON.stringify({ restoreTop: true }),
            });
            showToast("Memory restored and pinned to Top Rules.");
            await refreshBootstrap(false);
            await loadFacts();
          } catch (err) {
            showToast(err.message);
          }
        });

        actions.appendChild(restoreBtn);
        actions.appendChild(restoreTopBtn);
      } else {
        const topBtn = document.createElement("button");
        topBtn.type = "button";
        topBtn.className = `btn btn-ghost btn-xs${isTop ? " btn-top-pin" : ""}`;
        topBtn.textContent = isTop ? "Remove from Top" : "Pin to Top";
        topBtn.title = isTop
          ? "Demote back to normal active memory (never archives or deletes)"
          : "Promote to Top Rules (always injected across all chats, voice & IDEs)";
        topBtn.addEventListener("click", async () => {
          try {
            const endpoint = isTop
              ? `/api/facts/${encodeURIComponent(f.id)}/unpin`
              : `/api/facts/${encodeURIComponent(f.id)}/pin`;
            await apiFetch(endpoint, { method: "POST" });
            showToast(
              isTop
                ? "Removed from Top Rules (kept intact in Active Memory)."
                : "Pinned to Top Rules."
            );
            await refreshBootstrap(false);
            await loadFacts();
          } catch (err) {
            showToast(err.message);
          }
        });

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-ghost btn-xs";
        editBtn.textContent = "Update";
        editBtn.addEventListener("click", async () => {
          const updated = window.prompt("Updated canonical English fact:", f.fact);
          if (!updated || updated.trim() === f.fact) return;
          try {
            await apiFetch("/api/facts/correct", {
              method: "POST",
              body: JSON.stringify({ oldFactId: f.id, newFact: updated.trim() }),
            });
            showToast("Fact superseded bi-temporally.");
            await refreshBootstrap(false);
            await loadFacts();
          } catch (err) {
            showToast(err.message);
          }
        });

        const archBtn = document.createElement("button");
        archBtn.type = "button";
        archBtn.className = "btn btn-ghost btn-xs";
        archBtn.textContent = "Archive";
        archBtn.title = "Move to Zero-Delete Archive (reversible anytime)";
        archBtn.addEventListener("click", async () => {
          if (!window.confirm("Move this memory to the Archive? (Permanent deletion is disabled; you can restore it anytime)")) return;
          try {
            await apiFetch(`/api/facts/${encodeURIComponent(f.id)}/archive`, {
              method: "POST",
              body: JSON.stringify({ reason: "Archived via Memory Vault" }),
            });
            showToast("Memory moved to Archive (reversible).");
            await refreshBootstrap(false);
            await loadFacts();
          } catch (err) {
            showToast(err.message);
          }
        });

        actions.appendChild(topBtn);
        actions.appendChild(editBtn);
        actions.appendChild(archBtn);
      }

      head.appendChild(left);
      head.appendChild(actions);

      const textDiv = document.createElement("div");
      textDiv.textContent = f.fact;

      const kwDiv = document.createElement("div");
      kwDiv.className = "mono-muted";
      kwDiv.textContent = `Keywords: ${f.keywordsBi || "--"}`;

      card.appendChild(head);
      card.appendChild(textDiv);
      card.appendChild(kwDiv);
      list.appendChild(card);
    }
  }

  function renderDiffs(diffs) {
    const badge = el("diff-badge");
    if (diffs.length > 0) {
      badge.textContent = String(diffs.length);
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }

    const list = el("diffs-list");
    clearNode(list);
    if (diffs.length === 0) {
      const empty = document.createElement("div");
      empty.className = "frame-card item-card muted";
      empty.textContent = "Inbox clear — no pending contradictions or supersessions.";
      list.appendChild(empty);
      return;
    }

    for (const d of diffs) {
      const card = document.createElement("div");
      card.className = "frame-card item-card";

      const head = document.createElement("div");
      head.className = "item-head";

      const tag = document.createElement("span");
      tag.className = "mini-badge warn";
      tag.textContent = `${d.kind} · ${d.proposedSpace}`;

      const btns = document.createElement("div");
      btns.className = "inline-row";

      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "btn btn-ok btn-xs";
      okBtn.textContent = "Approve";
      okBtn.addEventListener("click", () => resolveDiff(d.id, "approved"));

      const rejBtn = document.createElement("button");
      rejBtn.type = "button";
      rejBtn.className = "btn btn-danger btn-xs";
      rejBtn.textContent = "Reject";
      rejBtn.addEventListener("click", () => resolveDiff(d.id, "rejected"));

      btns.appendChild(okBtn);
      btns.appendChild(rejBtn);
      head.appendChild(tag);
      head.appendChild(btns);

      const prop = document.createElement("div");
      prop.textContent = `Proposed: ${d.proposedFact}`;
      const reason = document.createElement("div");
      reason.className = "muted";
      reason.textContent = `Reason: ${d.reason}`;

      card.appendChild(head);
      card.appendChild(prop);
      card.appendChild(reason);
      list.appendChild(card);
    }
  }

  async function resolveDiff(id, decision) {
    try {
      await apiFetch("/api/diffs/resolve", {
        method: "POST",
        body: JSON.stringify({ id, decision }),
      });
      showToast(`Diff ${decision}.`);
      await refreshBootstrap(false);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function loadFacts() {
    syncVaultTabsUI();
    const q = el("memory-search-input").value.trim();
    const params = new URLSearchParams();
    params.set("view", state.vaultTab || "active");
    if (q) params.set("q", q);
    if (state.activeSpace) params.set("space", state.activeSpace);
    params.set("embed_engine", el("embed-select").value);
    const data = await apiFetch(`/api/facts?${params.toString()}`);
    renderFacts(data.facts || []);
  }

  async function discoverProviderModels(providerId) {
    showToast(`Fetching live models from ${providerId}...`);
    try {
      const res = await apiFetch("/api/models/discover", {
        method: "POST",
        body: JSON.stringify({ providerId }),
      });
      state.settings.discoveredModels[providerId] = res.models || [];
      saveSettings();
      syncModelPopoverUI();
      showToast(`Loaded ${(res.models || []).length} models from ${providerId}.`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function refreshBootstrap(renderChat = true) {
    const data = await apiFetch("/api/bootstrap");
    // Auto-restore encrypted cloud settings & API keys when logging in on any new device!
    if (data.syncedSettings) {
      applyCloudSettings(data.syncedSettings);
    }
    state.providers = data.providers || [];
    state.conversations = data.conversations || [];
    state.archivedConversations = data.archivedConversations || [];
    state.topRules = data.topRules || [];
    state.maxTopRules = Number(data.maxTopRules || 25);
    state.archivedFactCount = Number(data.archivedFactCount || 0);
    if (data.mcpUrl) state.mcpUrl = data.mcpUrl;
    if (renderChat && data.activeConversationId) {
      state.activeConversationId = data.activeConversationId;
    }

    el("embed-select").value =
      state.settings.embedEngine || data.semantic?.activeEngine || "cloudflare_bge_m3";

    syncModelPopoverUI();
    syncVaultTabsUI();
    hydrateSettingsForm();
    renderMcpConnectSnippets();
    renderConversations();

    const dot = el("backup-dot");
    const label = el("backup-label");
    if (!data.backup.configured) {
      dot.className = "status-dot muted";
      label.textContent = "Vault: D1 Live Only";
    } else if (data.backup.healthy) {
      dot.className = "status-dot ok";
      label.textContent = `Vault: Synced ${data.backup.hoursSinceBackup ?? 0}h ago`;
    } else {
      dot.className = "status-dot warn";
      label.textContent = "Vault: Sync Due";
    }
    el("quota-label").textContent = `D1: ${data.quota.dailyWrites} / ${data.quota.dailyWriteCap}`;

    el("profile-editor").value = data.profile?.markdown || "";
    el("profile-meta").textContent = data.profile
      ? `v${data.profile.version} · ${data.profile.sourceFactCount} core facts · Updated ${data.profile.updatedAt.slice(0, 16)}`
      : "No living profile generated yet.";

    renderSpaces(data.spaces || []);
    renderDiffs(data.pendingDiffs || []);
    if (data.style?.config) {
      const dot = el("voice-active-dot");
      if (dot) dot.classList.toggle("hidden", !data.style.config.enabled);
    }

    if (renderChat) {
      const feed = el("chat-feed");
      clearNode(feed);
      state.activeChatTranscript = [];
      const eps = data.recentEpisodes || [];
      const activeConv = state.conversations.find((c) => c.id === state.activeConversationId);
      if (activeConv?.compactedCount > 0) {
        appendCompactBanner(
          `Context auto-compacted · ${activeConv.compactedCount} earlier turns summarized`
        );
      }
      if (eps.length === 0) {
        el("welcome-hero").classList.remove("hidden");
      } else {
        for (const ep of eps) {
          const info = formatCleanEpisodeMeta(ep);
          appendChatMessage({
            role: ep.role,
            text: ep.content,
            episodeId: ep.id,
            meta: info.meta,
            tooltipTime: info.tooltipTime,
            citations: info.citations,
            reasoningTrace: info.reasoningTrace,
          });
        }
      }
    }
  }

  /* =====================================================================
     MIC TRANSCRIPTION (`gemini-transcribe-live-1` primary, Groq fallback)
     ===================================================================== */
  function setMicButtonVisual(active) {
    el("btn-mic-transcribe").classList.toggle("recording", active);
    el("mic-svg-idle").classList.toggle("hidden", active);
    el("mic-svg-stop").classList.toggle("hidden", !active);
    el("transcribe-banner").classList.toggle("hidden", !active);
  }

  function detectFallbackMime() {
    if (typeof MediaRecorder === "undefined") return "";
    for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
      if (MediaRecorder.isTypeSupported(m)) return m;
    }
    return "";
  }

  async function toggleMicTranscribe() {
    const input = el("chat-input");

    if (state.isMicActive) {
      state.isMicActive = false;
      setMicButtonVisual(false);
      if (state.transcribeSession) {
        state.transcribeSession.stop();
        state.transcribeSession = null;
      }
      if (state.fallbackRecorder) {
        state.fallbackRecorder.stop();
        state.fallbackRecorder = null;
      }
      return;
    }

    const useGeminiLive =
      state.settings.transcribeModel !== "groq_whisper" && Boolean(state.settings.keys.gemini);

    if (useGeminiLive && window.ZyrenLiveAudio) {
      state.isMicActive = true;
      state.micBaseText = input.value ? input.value.trimEnd() + " " : "";
      let committed = "";
      setMicButtonVisual(true);
      el("transcribe-status-text").textContent = `Streaming via ${state.settings.transcribeModel}...`;

      state.transcribeSession = new window.ZyrenLiveAudio.GeminiTranscribeSession({
        apiKey: state.settings.keys.gemini,
        model: state.settings.transcribeModel,
        mode: "smart",
        onStatus: (s) => {
          el("transcribe-status-text").textContent = s;
        },
        onInterim: (txt) => {
          input.value = state.micBaseText + committed + txt;
          autoGrowTextarea(input);
        },
        onFinal: (txt) => {
          committed += txt + " ";
          input.value = (state.micBaseText + committed).trim();
          autoGrowTextarea(input);
        },
        onError: (errMsg) => {
          showToast(errMsg);
          state.isMicActive = false;
          setMicButtonVisual(false);
        },
      });

      try {
        await state.transcribeSession.start();
      } catch (err) {
        showToast(`Mic error: ${err.message}`);
        state.isMicActive = false;
        setMicButtonVisual(false);
      }
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      showToast("Microphone API unavailable in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = detectFallbackMime();
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      state.fallbackChunks = [];
      state.fallbackRecorder = rec;
      state.isMicActive = true;
      setMicButtonVisual(true);
      el("transcribe-status-text").textContent =
        "Recording audio (add Gemini key in Models & Keys for live gemini-transcribe-live-1)...";

      rec.addEventListener("dataavailable", (e) => {
        if (e.data && e.data.size > 0) state.fallbackChunks.push(e.data);
      });

      rec.addEventListener("stop", async () => {
        stream.getTracks().forEach((t) => t.stop());
        const actual = rec.mimeType || mime || "audio/webm";
        const ext = actual.includes("mp4") ? "mp4" : actual.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(state.fallbackChunks, { type: actual });
        if (blob.size === 0) return;
        showToast("Transcribing audio...");
        try {
          const fd = new FormData();
          fd.append("audio", blob, `voice.${ext}`);
          const res = await apiFetch("/api/voice", { method: "POST", body: fd });
          input.value = input.value ? `${input.value} ${res.text}` : res.text;
          autoGrowTextarea(input);
          showToast(`Transcribed via ${res.provider}`);
        } catch (err) {
          showToast(err.message);
        }
      });

      rec.start();
    } catch (err) {
      showToast(`Mic error: ${err.message}`);
    }
  }

  /* =====================================================================
     INLINE NON-BLOCKING GEMINI 4 LIVE DOCK (LIVE VOICE + TEXT TOGETHER!)
     ===================================================================== */
  function toggleLiveDock() {
    if (!state.settings.keys.gemini) {
      showToast("Add your Google Gemini API key in Models & Keys to start Gemini 4 Live.");
      switchView("settings");
      el("key-gemini").focus();
      return;
    }
    switchView("chat");
    const dock = el("live-dock");
    const opening = dock.classList.contains("hidden");
    if (opening) {
      renderVoiceSelects();
      syncThinkingPills();
      dock.classList.remove("hidden");
      el("btn-top-live").classList.add("active");
      el("btn-composer-live").classList.add("active");
    } else {
      hangupGemini4Live(true);
    }
  }

  function streamLiveTurnIntoChat(role, fullText) {
    const key = `${role}-live`;
    let contentNode = state.liveMsgNodes.get(key);
    if (!contentNode) {
      state.liveMsgNodes.delete(role === "user" ? "assistant-live" : "user-live");
      contentNode = appendChatMessage({
        role,
        text: fullText,
        meta: `gemini-4-live · ${state.settings.liveVoice} · ${state.settings.liveThinkingLevel}`,
      });
      state.liveMsgNodes.set(key, contentNode);
      return;
    }
    clearNode(contentNode);
    if (role === "assistant") {
      renderSafeMarkdown(contentNode, fullText);
    } else {
      renderPlainBidiBlock(contentNode, fullText);
    }
    const scroll = el("chat-scroll");
    scroll.scrollTop = scroll.scrollHeight;
  }

  async function startGemini4LiveCall() {
    if (!window.ZyrenLiveAudio) {
      showToast("Live audio engine failed to load.");
      return;
    }
    el("btn-live-connect").disabled = true;
    el("live-status-pill").textContent = "Loading memory...";

    let systemInstruction = "";
    try {
      const ctxRes = await apiFetch("/api/live/context", {
        method: "POST",
        body: JSON.stringify({ topic: el("space-input").value.trim() || undefined }),
      });
      systemInstruction = ctxRes.systemInstruction || "";
    } catch {
      systemInstruction = "You are ŽYREN Companion in a real-time multimodal voice and text session.";
    }

    const orb = el("live-orb");
    orb.classList.add("active");
    el("btn-live-connect").classList.add("hidden");
    el("btn-live-connect").disabled = false;
    el("btn-live-camera").classList.remove("hidden");
    el("btn-live-mute").classList.remove("hidden");
    el("btn-live-hangup").classList.remove("hidden");
    state.liveMuted = false;
    state.liveCameraActive = false;
    state.liveMsgNodes.clear();

    state.liveSession = new window.ZyrenLiveAudio.Gemini4LiveSession({
      apiKey: state.settings.keys.gemini,
      model: "gemini-4-live",
      voiceName: state.settings.liveVoice,
      thinkingLevel: state.settings.liveThinkingLevel,
      enableWebSearch: false,
      systemInstruction,
      onStatus: (s) => {
        el("live-status-pill").textContent = s;
      },
      onInteractionStatus: (status) => {
        const pill = el("live-interaction-pill");
        if (status === "IN_PROGRESS") {
          pill.textContent = `Deep Reasoning (${state.settings.liveThinkingLevel}): IN_PROGRESS`;
          pill.classList.remove("hidden");
        } else {
          pill.classList.add("hidden");
        }
      },
      onTranscript: (role, text) => streamLiveTurnIntoChat(role, text),
      onMicLevel: (lvl) => {
        orb.style.setProperty("--orb-scale", String(1 + lvl * 0.25));
      },
      onSpeakerLevel: (lvl) => {
        if (lvl > 0) orb.style.setProperty("--orb-scale", String(1 + lvl * 0.35));
      },
      onError: (msg) => {
        showToast(msg);
        el("live-status-pill").textContent = "Error";
      },
      onClose: () => {
        orb.classList.remove("active");
        orb.style.setProperty("--orb-scale", "1");
      },
    });

    await state.liveSession.start();
  }

  async function hangupGemini4Live(closeDock = true) {
    let turns = [];
    if (state.liveSession) {
      turns = state.liveSession.stop();
      state.liveSession = null;
    }
    state.liveMsgNodes.clear();
    state.liveCameraActive = false;
    el("live-orb").classList.remove("active");
    el("btn-live-connect").classList.remove("hidden");
    el("btn-live-camera").classList.add("hidden");
    el("btn-live-camera").classList.remove("active");
    el("btn-live-cam-flip").classList.add("hidden");
    el("live-camera-preview").classList.add("hidden");
    el("live-camera-preview").srcObject = null;
    el("btn-live-mute").classList.add("hidden");
    el("btn-live-hangup").classList.add("hidden");
    el("live-status-pill").textContent = "Ready";
    el("live-interaction-pill").classList.add("hidden");

    if (closeDock) {
      el("live-dock").classList.add("hidden");
      el("btn-top-live").classList.remove("active");
      el("btn-composer-live").classList.remove("active");
    }

    if (turns.length > 0) {
      showToast("Saving Live conversation & memories to D1...");
      try {
        const res = await apiFetch("/api/live/save", {
          method: "POST",
          body: JSON.stringify({
            turns,
            conversationId: state.activeConversationId || undefined,
            space: el("space-input").value.trim() || undefined,
            providerId: state.settings.providerId || undefined,
            model: state.settings.model || undefined,
          }),
        });
        if (res.conversationId) state.activeConversationId = res.conversationId;
        showToast(
          `Saved ${res.savedEpisodes} live turns & ${(res.savedFacts || []).length} canonical facts.`
        );
        await refreshBootstrap(false);
      } catch (err) {
        showToast(`Save error: ${err.message}`);
      }
    }
  }

  function autoGrowTextarea(ta) {
    ta.style.height = "auto";
    const next = Math.min(160, ta.scrollHeight);
    ta.style.height = next + "px";
    ta.style.overflowY = ta.scrollHeight > 160 ? "auto" : "hidden";
    ta.setAttribute("dir", ta.value.trim() ? detectDominantDirection(ta.value) : "ltr");
  }

  function wireEvents() {
    el("auth-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      el("auth-error").textContent = "";
      state.token = el("token-input").value.trim();
      try {
        await refreshBootstrap(true);
        localStorage.setItem(TOKEN_KEY, state.token);
        el("auth-gate").classList.add("hidden");
        el("app-shell").classList.remove("hidden");
        applySidebarState();
        await loadFacts();
      } catch (err) {
        state.token = "";
        el("auth-error").textContent = err.message;
      }
    });

    el("btn-lock").addEventListener("click", () => {
      localStorage.removeItem(TOKEN_KEY);
      state.token = "";
      el("token-input").value = "";
      el("app-shell").classList.add("hidden");
      el("auth-gate").classList.remove("hidden");
    });

    // Desktop + Mobile Sidebar Toggle
    el("btn-toggle-sidebar").addEventListener("click", toggleSidebar);
    el("btn-collapse-sidebar").addEventListener("click", toggleSidebar);
    el("sidebar-backdrop").addEventListener("click", () => {
      el("sidebar").classList.remove("mobile-open");
      el("sidebar-backdrop").classList.add("hidden");
    });

    // Navigation + Native Mobile Back Gesture Support
    document.querySelectorAll(".side-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.getAttribute("data-view")));
    });
    el("btn-back-to-chat").addEventListener("click", () => switchView("chat"));
    el("btn-top-settings").addEventListener("click", () => {
      switchView(state.currentView === "settings" ? "chat" : "settings");
    });
    el("btn-top-new-chat").addEventListener("click", startNewConversation);
    el("btn-new-chat").addEventListener("click", startNewConversation);
    el("btn-open-keys-from-pop").addEventListener("click", () => {
      el("model-popover").classList.add("hidden");
      el("btn-model-pill").setAttribute("aria-expanded", "false");
      switchView("settings");
    });

    window.addEventListener("popstate", (ev) => {
      // If mobile drawer or model popover is open, close it first
      if (el("sidebar").classList.contains("mobile-open")) {
        el("sidebar").classList.remove("mobile-open");
        el("sidebar-backdrop").classList.add("hidden");
        window.history.pushState({ zyrenView: state.currentView }, "", `#${state.currentView}`);
        return;
      }
      if (!el("model-popover").classList.contains("hidden")) {
        el("model-popover").classList.add("hidden");
        el("btn-model-pill").setAttribute("aria-expanded", "false");
        window.history.pushState({ zyrenView: state.currentView }, "", `#${state.currentView}`);
        return;
      }
      const target = ev.state?.zyrenView || "chat";
      switchView(target, true);
    });

    // Model Switcher Popover
    el("btn-model-pill").addEventListener("click", (e) => {
      e.stopPropagation();
      const pop = el("model-popover");
      const open = pop.classList.toggle("hidden") === false;
      el("btn-model-pill").setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (e) => {
      const pop = el("model-popover");
      if (!pop.contains(e.target) && !el("btn-model-pill").contains(e.target)) {
        pop.classList.add("hidden");
        el("btn-model-pill").setAttribute("aria-expanded", "false");
      }
    });

    el("pop-provider-select").addEventListener("change", (e) => {
      state.settings.providerId = e.target.value;
      const prov = state.providers.find((p) => p.id === state.settings.providerId);
      if (prov) state.settings.model = getModelsForProvider(prov)[0] || prov.model;
      el("pop-custom-model").value = "";
      saveSettings();
      syncModelPopoverUI();
      syncSettingsToCloud(true);
    });

    el("pop-model-select").addEventListener("change", (e) => {
      state.settings.model = e.target.value;
      el("pop-custom-model").value = "";
      saveSettings();
      syncModelPopoverUI();
      syncSettingsToCloud(true);
    });

    el("pop-custom-model").addEventListener("change", (e) => {
      const val = e.target.value.trim();
      if (val) {
        state.settings.model = val;
        saveSettings();
        syncModelPopoverUI();
        syncSettingsToCloud(true);
      }
    });

    el("btn-pop-fetch-models").addEventListener("click", () => {
      discoverProviderModels(el("pop-provider-select").value);
    });

    // Official Per-Model Thinking Selector (synced between Popover & Composer!)
    const onChatThinkingChange = (val) => {
      state.settings.chatThinkingLevel = val;
      el("pop-thinking-select").value = val;
      el("chat-thinking-select").value = val;
      const chosen = state.providers.find((p) => p.id === state.settings.providerId);
      updateTopbarModelLabel(chosen, state.settings.model);
      saveSettings();
      syncSettingsToCloud(true);
    };
    el("pop-thinking-select").addEventListener("change", (e) => onChatThinkingChange(e.target.value));
    el("chat-thinking-select").addEventListener("change", (e) => onChatThinkingChange(e.target.value));

    // Live Web Search Toggle
    el("btn-web-toggle").addEventListener("click", () => {
      state.settings.webSearchEnabled = !state.settings.webSearchEnabled;
      syncWebToggleUI();
      saveSettings();
      syncSettingsToCloud(true);
      showToast(
        state.settings.webSearchEnabled
          ? "Live Web Search enabled."
          : "Live Web Search disabled (pasted URLs still auto-read)."
      );
    });

    // Private Note Toggle Pill (no checkbox!)
    el("btn-private-toggle").addEventListener("click", () => {
      state.privateNoteOnly = !state.privateNoteOnly;
      const btn = el("btn-private-toggle");
      btn.classList.toggle("active", state.privateNoteOnly);
      btn.setAttribute("aria-pressed", String(state.privateNoteOnly));
      showToast(
        state.privateNoteOnly
          ? "Private Vault mode ON (saves directly to D1; never sent to external AI)."
          : "Private Vault mode OFF."
      );
    });

    // Manual 1-Tap Context Compaction Button
    el("btn-compact-chat").addEventListener("click", async () => {
      if (!state.activeConversationId) {
        showToast("Start a conversation first before compacting.");
        return;
      }
      showToast("Compacting earlier conversation turns...");
      try {
        const res = await apiFetch(
          `/api/conversations/${encodeURIComponent(state.activeConversationId)}/compact`,
          {
            method: "POST",
            body: JSON.stringify({
              providerId: state.settings.providerId || undefined,
              model: state.settings.model || undefined,
            }),
          }
        );
        if (res.compacted) {
          appendCompactBanner(
            `Context compacted · ${res.compactedCount} earlier turns summarized`
          );
          showToast(`Compacted ${res.newlySummarized} turn(s) into rolling summary.`);
          await refreshBootstrap(false);
        } else {
          showToast("Conversation is already compact (need > 6 recent turns).");
        }
      } catch (err) {
        showToast(err.message);
      }
    });

    // MCP Connect Copy Buttons
    const copySnippet = (id, label) => {
      const node = el(id);
      const txt = node ? (node.value ?? node.textContent ?? "") : "";
      if (txt) navigator.clipboard?.writeText(txt).then(() => showToast(`${label} copied.`));
    };
    el("btn-copy-mcp-url")?.addEventListener("click", () => copySnippet("mcp-endpoint-display", "MCP URL"));
    el("btn-copy-claude-code")?.addEventListener("click", () => copySnippet("snippet-claude-code", "Claude Code command"));
    el("btn-copy-opencode")?.addEventListener("click", () => copySnippet("snippet-opencode", "OpenCode config"));
    el("btn-copy-antigravity")?.addEventListener("click", () => copySnippet("snippet-antigravity", "Antigravity config"));

    // Universal Attachments (Paperclip + Drag & Drop + Clipboard Paste)
    el("btn-attach").addEventListener("click", () => el("file-attach-input").click());
    el("file-attach-input").addEventListener("change", async (e) => {
      await handleIncomingFiles(e.target.files);
      e.target.value = "";
    });

    const capsule = el("chat-form");
    capsule.addEventListener("dragover", (e) => {
      e.preventDefault();
      capsule.classList.add("drag-over");
    });
    capsule.addEventListener("dragleave", () => capsule.classList.remove("drag-over"));
    capsule.addEventListener("drop", async (e) => {
      e.preventDefault();
      capsule.classList.remove("drag-over");
      if (e.dataTransfer?.files?.length) {
        await handleIncomingFiles(e.dataTransfer.files);
      }
    });

    // Export Active Chat as Markdown (.md)
    el("btn-export-chat").addEventListener("click", () => {
      if (state.activeChatTranscript.length === 0) {
        showToast("No messages in current chat to export.");
        return;
      }
      const md = [
        "# ŽYREN AI Companion Conversation Export",
        `Exported: ${new Date().toISOString()}`,
        "",
        ...state.activeChatTranscript.map(
          (m) => `## ${m.role === "user" ? "User" : m.role === "note" ? "Private Note" : "ŽYREN AI Companion"}\n${m.text}\n`
        ),
      ].join("\n");
      downloadTextFile(`zyren-chat-${new Date().toISOString().slice(0, 10)}.md`, md);
      showToast("Conversation exported as Markdown.");
    });

    // Artifact Sandbox Preview Modal Close
    el("btn-close-artifact").addEventListener("click", () => {
      el("artifact-modal").classList.add("hidden");
      el("artifact-iframe").srcdoc = "";
    });
    el("artifact-modal").addEventListener("click", (e) => {
      if (e.target === el("artifact-modal")) {
        el("artifact-modal").classList.add("hidden");
        el("artifact-iframe").srcdoc = "";
      }
    });

    // Chat Composer (routes directly into active Gemini 4 Live session if talking live!)
    const chatInput = el("chat-input");
    chatInput.addEventListener("input", () => autoGrowTextarea(chatInput));
    chatInput.addEventListener("paste", async (e) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        e.preventDefault();
        await handleIncomingFiles(files);
      }
    });
    chatInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        el("chat-form").requestSubmit();
      }
    });

    async function executeStreamingChatSubmission(message, attachmentsToSend, privateNoteOnly) {
      const space = el("space-input").value.trim() || undefined;
      const requestId =
        typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;

      const userDisplay =
        attachmentsToSend.length > 0
          ? `${message}\n[Attached: ${attachmentsToSend.map((a) => a.name).join(", ")}]`.trim()
          : message;

      appendChatMessage({
        role: privateNoteOnly ? "note" : "user",
        text: userDisplay,
      });
      const userRow = el("chat-feed").lastElementChild;

      const sendBtn = el("btn-send");
      sendBtn.disabled = true;

      if (privateNoteOnly) {
        try {
          const res = await apiFetch("/api/chat", {
            method: "POST",
            body: JSON.stringify({
              message,
              conversationId: state.activeConversationId || undefined,
              requestId,
              space,
              privateNoteOnly: true,
            }),
          });
          if (res.conversationId) state.activeConversationId = res.conversationId;
          if (userRow && res.episodeId) userRow.dataset.episodeId = res.episodeId;
          appendChatMessage({
            role: "assistant",
            text: res.reply,
            meta: "Private Vault",
            savedFacts: res.savedFacts,
          });
          await refreshBootstrap(false);
        } catch (err) {
          appendChatMessage({ role: "assistant", text: `Error: ${err.message}`, meta: "system" });
        } finally {
          sendBtn.disabled = false;
        }
        return;
      }

      const liveBubble = createStreamingAssistantBubble();
      try {
        const headers = buildAuthHeaders({ "Content-Type": "application/json" });
        const resp = await fetch("/api/chat/stream", {
          method: "POST",
          headers,
          body: JSON.stringify({
            message,
            conversationId: state.activeConversationId || undefined,
            requestId,
            space,
            providerId: state.settings.providerId || undefined,
            model: state.settings.model || undefined,
            thinkingLevel:
              state.activeThinkingSpec?.supported && state.settings.chatThinkingLevel
                ? state.settings.chatThinkingLevel
                : undefined,
            webSearch: state.settings.webSearchEnabled,
            attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
            embedEngine: state.settings.embedEngine,
            privateNoteOnly: false,
          }),
        });

        if (!resp.ok || !resp.body) {
          const errJson = await resp.json().catch(() => ({}));
          throw new Error(errJson.error || `Request failed (${resp.status})`);
        }

        const reader = resp.body.getReader();
        const dec = new TextDecoder();
        let sseBuf = "";
        let currentEvent = "message";
        let finalPayload = null;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuf += dec.decode(value, { stream: true });
          const lines = sseBuf.split(/\r?\n/);
          sseBuf = lines.pop() ?? "";

          for (const line of lines) {
            if (line.startsWith("event:")) {
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              const rawData = line.slice(5).trim();
              if (!rawData) continue;
              let payload;
              try {
                payload = JSON.parse(rawData);
              } catch {
                continue;
              }
              if (currentEvent === "status" && payload.label) {
                liveBubble.setStatus(payload.label);
              } else if (currentEvent === "compacted") {
                appendCompactBanner(
                  `Context auto-compacted · ${payload.totalCompacted} earlier turns summarized`
                );
              } else if (currentEvent === "thought" && payload.delta) {
                liveBubble.appendThought(payload.delta);
              } else if (currentEvent === "reply" && payload.delta) {
                liveBubble.appendReply(payload.delta);
              } else if (currentEvent === "done") {
                finalPayload = payload;
              } else if (currentEvent === "error") {
                throw new Error(payload.error || "Streaming error");
              }
            }
          }
        }

        if (!finalPayload) {
          throw new Error("Stream ended before completion.");
        }
        if (finalPayload.conversationId) {
          state.activeConversationId = finalPayload.conversationId;
        }
        if (userRow && finalPayload.episodeId) {
          userRow.dataset.episodeId = finalPayload.episodeId;
        }
        liveBubble.finalize(finalPayload);
        await refreshBootstrap(false);
      } catch (err) {
        liveBubble.fail(err instanceof Error ? err.message : String(err));
      } finally {
        sendBtn.disabled = false;
      }
    }

    // Expose to Edit & Retry handlers cleanly via closure scope
    window.__zyrenSubmitStream = executeStreamingChatSubmission;

    el("chat-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const message = chatInput.value.trim();
      const attachmentsToSend = state.pendingAttachments.map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        size: a.size,
        kind: a.kind,
        base64: a.base64,
        fileUri: a.fileUri,
        extractedText: a.extractedText,
      }));
      if (!message && attachmentsToSend.length === 0) return;

      const privateNoteOnly = state.privateNoteOnly;
      chatInput.value = "";
      autoGrowTextarea(chatInput);
      for (const a of state.pendingAttachments) {
        if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
      }
      state.pendingAttachments = [];
      renderAttachmentStrip();

      // Simultaneous Live Voice + Text: if Gemini 4 Live is active & no attachments & not Private Note, send directly into Live!
      if (state.liveSession && state.liveSession.ready && !privateNoteOnly && attachmentsToSend.length === 0) {
        state.liveMsgNodes.delete("user-live");
        state.liveMsgNodes.delete("assistant-live");
        appendChatMessage({ role: "user", text: message });
        state.liveSession.sendText(message);
        return;
      }

      await executeStreamingChatSubmission(message, attachmentsToSend, privateNoteOnly);
    });

    // Live Camera Vision inside Gemini 4 Live Dock
    el("btn-live-camera").addEventListener("click", async () => {
      if (!state.liveSession || !state.liveSession.ready) {
        showToast("Start the Live session first.");
        return;
      }
      const videoEl = el("live-camera-preview");
      if (state.liveCameraActive) {
        state.liveSession.stopCamera(videoEl);
        state.liveCameraActive = false;
        videoEl.classList.add("hidden");
        el("btn-live-camera").classList.remove("active");
        el("btn-live-cam-flip").classList.add("hidden");
        showToast("Live camera stopped.");
      } else {
        try {
          await state.liveSession.startCamera(videoEl);
          state.liveCameraActive = true;
          videoEl.classList.remove("hidden");
          el("btn-live-camera").classList.add("active");
          el("btn-live-cam-flip").classList.remove("hidden");
          showToast("Live camera streaming to Gemini 4 Live (1 FPS).");
        } catch (err) {
          showToast(`Camera error: ${err.message}`);
        }
      }
    });

    el("btn-live-cam-flip").addEventListener("click", async () => {
      if (state.liveSession && state.liveCameraActive) {
        try {
          await state.liveSession.flipCamera(el("live-camera-preview"));
        } catch (err) {
          showToast(`Camera flip error: ${err.message}`);
        }
      }
    });

    // Mic Transcribe & Inline Gemini 4 Live
    el("btn-mic-transcribe").addEventListener("click", toggleMicTranscribe);
    el("btn-top-live").addEventListener("click", toggleLiveDock);
    el("btn-composer-live").addEventListener("click", toggleLiveDock);
    el("btn-live-connect").addEventListener("click", startGemini4LiveCall);
    el("btn-live-hangup").addEventListener("click", () => hangupGemini4Live(false));
    el("btn-live-close-dock").addEventListener("click", () => hangupGemini4Live(true));
    el("btn-live-mute").addEventListener("click", () => {
      state.liveMuted = !state.liveMuted;
      if (state.liveSession) state.liveSession.setMuted(state.liveMuted);
      el("btn-live-mute").classList.toggle("btn-danger", state.liveMuted);
      showToast(state.liveMuted ? "Microphone muted." : "Microphone active.");
    });

    document.querySelectorAll("#live-thinking-pills .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.settings.liveThinkingLevel = btn.getAttribute("data-level") || "MINIMAL";
        el("cfg-live-thinking").value = state.settings.liveThinkingLevel;
        saveSettings();
        syncThinkingPills();
        syncSettingsToCloud(true);
      });
    });

    el("live-voice-select").addEventListener("change", (e) => {
      state.settings.liveVoice = e.target.value;
      el("cfg-live-voice").value = state.settings.liveVoice;
      saveSettings();
      syncSettingsToCloud(true);
    });

    // Multi-Protocol Custom Provider Builder
    el("btn-add-custom-provider").addEventListener("click", async () => {
      const label = el("new-prov-label").value.trim();
      const protocol = el("new-prov-proto").value;
      const baseUrl = el("new-prov-url").value.trim().replace(/\/+$/, "");
      const model = el("new-prov-model").value.trim();
      const apiKey = el("new-prov-key").value.trim();
      if (!label || !baseUrl || !model) {
        showToast("Enter Name, Base URL, and Default Model.");
        return;
      }
      const id = label
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "") || `custom-${Date.now()}`;

      state.settings.customProviders = state.settings.customProviders.filter((p) => p.id !== id);
      state.settings.customProviders.push({ id, label, protocol, baseUrl, model, apiKey });
      saveSettings();

      el("new-prov-label").value = "";
      el("new-prov-url").value = "";
      el("new-prov-model").value = "";
      el("new-prov-key").value = "";
      renderCustomProvidersList();
      await syncSettingsToCloud(false);
      await refreshBootstrap(false);
      showToast(`Added ${label} (${protocol}) & synced to your encrypted cloud profile.`);
    });

    // Settings Save / Clear / Fetch / Test GitHub
    el("btn-save-settings").addEventListener("click", async () => {
      state.settings.keys.gemini = el("key-gemini").value.trim();
      state.settings.keys.nvidia = el("key-nvidia").value.trim();
      state.settings.keys.groq = el("key-groq").value.trim();
      state.settings.keys.anthropic = el("key-anthropic").value.trim();
      state.settings.keys.tavily = el("key-tavily").value.trim();
      state.settings.keys.github = el("key-github").value.trim();

      state.settings.transcribeModel = el("cfg-transcribe-model").value;
      state.settings.liveThinkingLevel = el("cfg-live-thinking").value;
      state.settings.liveVoice = el("cfg-live-voice").value || "Koda";

      state.settings.github.repo = el("cfg-github-repo").value.trim();
      state.settings.github.branch = el("cfg-github-branch").value.trim() || "main";

      saveSettings();
      const synced = await syncSettingsToCloud(false);
      await refreshBootstrap(false);
      showToast(
        synced
          ? "All API keys & settings encrypted and synced across all your devices."
          : "Saved locally (cloud sync failed)."
      );
    });

    el("btn-clear-keys").addEventListener("click", async () => {
      if (!window.confirm("Remove all stored API keys and custom providers from this browser AND your encrypted cloud profile?")) {
        return;
      }
      state.settings.keys = { gemini: "", nvidia: "", groq: "", anthropic: "", tavily: "", github: "" };
      state.settings.customProviders = [];
      saveSettings();
      await syncSettingsToCloud(false);
      await refreshBootstrap(false);
      showToast("All local and cloud-synced API keys cleared.");
    });

    el("btn-fetch-nvidia").addEventListener("click", async () => {
      state.settings.keys.nvidia = el("key-nvidia").value.trim();
      saveSettings();
      await discoverProviderModels("nvidia_nim");
    });

    el("btn-fetch-groq").addEventListener("click", async () => {
      state.settings.keys.groq = el("key-groq").value.trim();
      saveSettings();
      await discoverProviderModels("groq");
    });

    el("btn-fetch-anthropic").addEventListener("click", async () => {
      state.settings.keys.anthropic = el("key-anthropic").value.trim();
      saveSettings();
      await discoverProviderModels("anthropic");
    });

    el("btn-load-voices").addEventListener("click", async () => {
      state.settings.keys.gemini = el("key-gemini").value.trim();
      saveSettings();
      showToast("Loading Gemini 4 Live prebuilt voices...");
      try {
        const res = await apiFetch("/api/gemini/voices", { method: "POST" });
        const names = (res.voices || []).map((v) => v.name).filter(Boolean);
        if (names.length > 0) {
          state.voices = Array.from(new Set([...DEFAULT_VOICES, ...names]));
          renderVoiceSelects();
          showToast(`Loaded ${state.voices.length} preset voices (${res.source}).`);
        }
      } catch (err) {
        showToast(err.message);
      }
    });

    el("btn-test-github").addEventListener("click", async () => {
      state.settings.github.repo = el("cfg-github-repo").value.trim();
      state.settings.github.branch = el("cfg-github-branch").value.trim() || "main";
      state.settings.keys.github = el("key-github").value.trim();
      saveSettings();

      const status = el("github-test-status");
      status.textContent = "Testing connection...";
      try {
        const res = await apiFetch("/api/github/test", { method: "POST" });
        if (res.ok) {
          status.textContent = `Connected to ${res.repo} (${res.isPrivate ? "Private" : "PUBLIC WARNING"}, branch: ${res.defaultBranch})`;
          await refreshBootstrap(false);
          showToast("GitHub Private Vault verified.");
        } else {
          status.textContent = res.error || "Verification failed.";
          showToast(status.textContent);
        }
      } catch (err) {
        status.textContent = err.message;
        showToast(err.message);
      }
    });

    // Memories / Top Rules / Archive / Profile / Diffs / Sync
    for (const tab of document.querySelectorAll("#vault-tabs .vault-tab")) {
      tab.addEventListener("click", () => {
        state.vaultTab = tab.dataset.vaultTab || "active";
        syncVaultTabsUI();
        loadFacts().catch((err) => showToast(err.message));
      });
    }

    const topRuleForm = el("top-rule-form");
    if (topRuleForm) {
      topRuleForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = el("top-rule-input");
        const spaceInput = el("top-rule-space");
        const fact = input.value.trim();
        if (fact.length < 4) {
          showToast("Enter at least 4 characters for a Top Rule.");
          return;
        }
        try {
          const res = await apiFetch("/api/facts", {
            method: "POST",
            body: JSON.stringify({
              fact,
              space: spaceInput.value.trim() || "preferences",
              importance: 5,
              isTop: true,
            }),
          });
          input.value = "";
          showToast(
            res.topCapped
              ? `Saved to Active Memory (Top Rules limit of ${state.maxTopRules} reached).`
              : "Pinned new Top Rule."
          );
          await refreshBootstrap(false);
          await loadFacts();
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const toggleArchivedBtn = el("btn-toggle-archived-chats");
    if (toggleArchivedBtn) {
      toggleArchivedBtn.addEventListener("click", () => {
        state.showArchivedChats = !state.showArchivedChats;
        renderArchivedConversations();
      });
    }

    el("search-form").addEventListener("submit", (e) => {
      e.preventDefault();
      loadFacts().catch((err) => showToast(err.message));
    });

    el("embed-select").addEventListener("change", (e) => {
      state.settings.embedEngine = e.target.value;
      saveSettings();
    });

    el("btn-rebuild-vecs").addEventListener("click", async () => {
      const embedEngine = el("embed-select").value;
      if (embedEngine === "disabled") {
        showToast("Select Cloudflare bge-m3 or NVIDIA NIM first.");
        return;
      }
      showToast(`Rebuilding 1-bit vectors with ${embedEngine}...`);
      try {
        const res = await apiFetch("/api/embeddings/rebuild", {
          method: "POST",
          body: JSON.stringify({ embedEngine }),
        });
        showToast(`Indexed ${res.indexed} facts across ${res.shards} shard(s).`);
      } catch (err) {
        showToast(err.message);
      }
    });

    el("btn-profile-regen").addEventListener("click", async () => {
      try {
        const res = await apiFetch("/api/profile", {
          method: "PUT",
          body: JSON.stringify({ regenerate: true }),
        });
        el("profile-editor").value = res.profile.markdown;
        showToast("Living Profile deterministically regenerated.");
      } catch (err) {
        showToast(err.message);
      }
    });

    el("btn-profile-save").addEventListener("click", async () => {
      try {
        const res = await apiFetch("/api/profile", {
          method: "PUT",
          body: JSON.stringify({ markdown: el("profile-editor").value }),
        });
        el("profile-editor").value = res.profile.markdown;
        showToast("Living Profile saved.");
      } catch (err) {
        showToast(err.message);
      }
    });

    el("btn-run-dream").addEventListener("click", async () => {
      showToast("Running Dreaming consolidation pass...");
      try {
        const res = await apiFetch("/api/diffs/run", { method: "POST" });
        renderDiffs(res.diffs || []);
        showToast(
          `Dreaming done: ${res.result.episodesProcessed} episodes, ${res.result.diffsQueued} diff(s) queued.`
        );
      } catch (err) {
        showToast(err.message);
      }
    });

    el("btn-sync-now").addEventListener("click", async () => {
      showToast("Syncing immutable delta to Private GitHub Vault...");
      try {
        const res = await apiFetch("/api/sync", { method: "POST" });
        showToast(
          res.synced
            ? `Synced ${res.factsExported} facts + ${res.episodesExported} episodes.`
            : res.reason || "Nothing new to sync."
        );
        await refreshBootstrap(false);
      } catch (err) {
        showToast(err.message);
      }
    });

    wireVoiceStyleEvents();
  }

  /* =====================================================================
     ADAPTIVE PERSONAL VOICE & STYLE PROFILE (`#view-voice`, ZERO innerHTML!)
     ===================================================================== */
  function emptyVoiceBlueprint() {
    return {
      ar_en: { voice_summary: "", tone_rhythm: "", lexical_habits: [], directness_logic: "", anti_patterns: [] },
      en: { voice_summary: "", tone_rhythm: "", lexical_habits: [], directness_logic: "", anti_patterns: [] },
      global_anti_patterns: [],
      locked_fields: [],
    };
  }

  function flushCurrentBpLangToDraft() {
    if (!state.styleBlueprintDraft) state.styleBlueprintDraft = emptyVoiceBlueprint();
    const lang = state.styleBpLang === "en" ? "en" : "ar_en";
    const splitLines = (v) =>
      String(v || "")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

    state.styleBlueprintDraft[lang] = {
      voice_summary: el("bp-voice-summary").value.trim(),
      tone_rhythm: el("bp-tone-rhythm").value.trim(),
      directness_logic: el("bp-directness").value.trim(),
      lexical_habits: splitLines(el("bp-lexical").value),
      anti_patterns: splitLines(el("bp-anti").value),
    };
    state.styleBlueprintDraft.global_anti_patterns = splitLines(el("bp-global-anti").value);

    const locks = new Set(state.styleBlueprintDraft.locked_fields || []);
    const syncLock = (key, checked) => {
      if (checked) locks.add(key);
      else locks.delete(key);
    };
    syncLock(`${lang}.voice_summary`, el("lock-voice-summary").checked);
    syncLock(`${lang}.tone_rhythm`, el("lock-tone-rhythm").checked);
    syncLock(`${lang}.directness_logic`, el("lock-directness").checked);
    syncLock(`${lang}.lexical_habits`, el("lock-lexical").checked);
    syncLock(`${lang}.anti_patterns`, el("lock-anti").checked);
    syncLock("global_anti_patterns", el("lock-global-anti").checked);
    state.styleBlueprintDraft.locked_fields = Array.from(locks);
  }

  function renderBpLangFields() {
    const bp = state.styleBlueprintDraft || emptyVoiceBlueprint();
    const lang = state.styleBpLang === "en" ? "en" : "ar_en";
    const traits = bp[lang] || emptyVoiceBlueprint()[lang];
    const locks = new Set(bp.locked_fields || []);

    el("bp-voice-summary").value = traits.voice_summary || "";
    el("bp-tone-rhythm").value = traits.tone_rhythm || "";
    el("bp-directness").value = traits.directness_logic || "";
    el("bp-lexical").value = (traits.lexical_habits || []).join("\n");
    el("bp-anti").value = (traits.anti_patterns || []).join("\n");
    el("bp-global-anti").value = (bp.global_anti_patterns || []).join("\n");

    el("lock-voice-summary").checked = locks.has(`${lang}.voice_summary`);
    el("lock-tone-rhythm").checked = locks.has(`${lang}.tone_rhythm`);
    el("lock-directness").checked = locks.has(`${lang}.directness_logic`);
    el("lock-lexical").checked = locks.has(`${lang}.lexical_habits`);
    el("lock-anti").checked = locks.has(`${lang}.anti_patterns`);
    el("lock-global-anti").checked = locks.has("global_anti_patterns");

    document.querySelectorAll("#voice-lang-tabs .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.bpLang === lang);
    });
  }

  function populateVoiceSyncModelSelect(providerId, selectedModel) {
    const sel = el("voice-sync-model-select");
    const customInput = el("voice-sync-model");
    if (!sel || !customInput) return;
    clearNode(sel);

    if (!providerId) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = state.settings.model
        ? `Active Chat Model (${state.settings.model.split("/").pop()})`
        : "Use Active Chat Model";
      sel.appendChild(opt);
      sel.disabled = true;
      customInput.value = "";
      customInput.classList.add("hidden");
      return;
    }

    sel.disabled = false;
    const prov = (state.providers || []).find((p) => p.id === providerId);
    const discovered = state.settings.discoveredModels?.[providerId] || [];
    const models = Array.from(
      new Set([...(prov?.models || []), ...discovered].filter(Boolean))
    );

    const defOpt = document.createElement("option");
    defOpt.value = "";
    defOpt.textContent = prov?.model
      ? `Provider Default (${prov.model.split("/").pop()})`
      : "Provider Default";
    sel.appendChild(defOpt);

    let matched = !selectedModel;
    for (const m of models) {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      if (m === selectedModel) {
        opt.selected = true;
        matched = true;
      }
      sel.appendChild(opt);
    }

    const custOpt = document.createElement("option");
    custOpt.value = "__custom__";
    custOpt.textContent = "Custom model ID...";
    if (!matched && selectedModel) custOpt.selected = true;
    sel.appendChild(custOpt);

    if (!matched && selectedModel) {
      customInput.value = selectedModel;
      customInput.classList.remove("hidden");
    } else {
      customInput.value = "";
      customInput.classList.add("hidden");
    }
  }

  function getSelectedVoiceSyncTarget() {
    const syncProv = el("voice-sync-provider")?.value.trim() || "";
    const modelSelVal = el("voice-sync-model-select")?.value.trim() || "";
    const customModelVal = el("voice-sync-model")?.value.trim() || "";
    const syncModel = modelSelVal === "__custom__" ? customModelVal : modelSelVal;

    // Never leak active chat model from a DIFFERENT provider when user selected a specific sync provider!
    if (syncProv) {
      return {
        providerId: syncProv,
        model: syncModel || undefined,
      };
    }
    return {
      providerId: state.settings.providerId || undefined,
      model: state.settings.model || undefined,
    };
  }

  function populateVoiceSyncProviderSelect(selectedId) {
    const sel = el("voice-sync-provider");
    if (!sel) return;
    clearNode(sel);
    const defOpt = document.createElement("option");
    defOpt.value = "";
    defOpt.textContent = "Active Chat Model (Default)";
    sel.appendChild(defOpt);
    for (const p of state.providers || []) {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = `${p.label}${p.available ? "" : " (add key)"}`;
      if (p.id === selectedId) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  function renderVoiceStyleState(data) {
    state.styleState = data;
    const cfg = data.config || {};
    const active = data.activeProfile || null;
    state.styleBlueprintDraft = data.activeBlueprint
      ? JSON.parse(JSON.stringify(data.activeBlueprint))
      : emptyVoiceBlueprint();

    const dot = el("voice-active-dot");
    if (dot) dot.classList.toggle("hidden", !cfg.enabled);

    const badge = el("voice-status-badge");
    badge.textContent = cfg.enabled
      ? `ON${active ? ` · v${active.version}` : ""}`
      : active
        ? `OFF · v${active.version}`
        : "OFF · Not Trained Yet";
    badge.className = `mini-badge ${cfg.enabled ? "ok" : ""}`;

    const masterBtn = el("btn-voice-master-toggle");
    masterBtn.textContent = cfg.enabled ? "Turn Voice OFF" : "Enable Voice Style";
    masterBtn.className = cfg.enabled ? "btn btn-danger btn-sm" : "btn btn-primary btn-sm";

    const syncMeta = el("voice-sync-meta");
    syncMeta.textContent = cfg.lastSyncAt
      ? `Last sync: ${cfg.lastSyncAt.slice(0, 16).replace("T", " ")} (${cfg.lastSyncStatus || "ok"})`
      : "Not synced yet — click Bootstrap from Chats or paste samples";

    el("voice-intake-badge").textContent = `${data.pendingIntakeCount || 0} IDE queued`;

    document.querySelectorAll("#voice-intensity-seg .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.intensity === (cfg.intensity || "natural"));
    });

    el("voice-sync-mode").value = !cfg.autoSyncDaily
      ? "manual_only"
      : cfg.syncMode === "review_draft"
        ? "review_draft"
        : "auto_unlocked";

    populateVoiceSyncProviderSelect(cfg.syncProviderId || "");
    populateVoiceSyncModelSelect(cfg.syncProviderId || "", cfg.syncModel || "");

    const setChBtn = (id, on) => {
      const b = el(id);
      if (!b) return;
      b.classList.toggle("active", Boolean(on));
      b.setAttribute("aria-pressed", String(Boolean(on)));
    };
    setChBtn("btn-ch-pwa", cfg.channels?.pwa !== false);
    setChBtn("btn-ch-live", cfg.channels?.liveVoice !== false);
    setChBtn("btn-ch-ide", Boolean(cfg.channels?.ideHooks));
    setChBtn("btn-ch-mcp", Boolean(cfg.channels?.mcp));

    el("voice-manual-overrides").value = active?.manualOverridesMd || "";
    const compiledBlock = data.compiledPreviewBlock || "(No active style prompt yet)";
    const compiledPre = el("voice-compiled-pre");
    const compiledSum = el("voice-compiled-summary");
    if (compiledPre) compiledPre.textContent = compiledBlock;
    if (compiledSum) {
      compiledSum.textContent = `Inspect Exact Compiled Style Prompt Sent to AI (${(data.compiledPreviewBlock || "").length} / 950 chars)`;
    }
    renderBpLangFields();
    renderVoiceExemplars(data.exemplars || []);
    renderVoiceHistory(data.history || []);
  }

  function renderVoiceExemplars(exemplars) {
    const list = el("voice-exemplars-list");
    clearNode(list);
    if (!exemplars || exemplars.length === 0) {
      const empty = document.createElement("div");
      empty.className = "muted";
      empty.textContent =
        "No verified exemplars yet. Click 'Bootstrap from Chats' or paste raw samples above to extract authentic dialect-preserved voice anchors.";
      list.appendChild(empty);
      return;
    }
    for (const ex of exemplars) {
      const card = document.createElement("div");
      card.className = "frame-card item-card";

      const head = document.createElement("div");
      head.className = "item-head";

      const left = document.createElement("div");
      left.className = "inline-row";
      const langBadge = document.createElement("span");
      langBadge.className = "mini-badge ok";
      langBadge.textContent = ex.lang === "ar_en" ? "AR / EG MIX" : ex.lang.toUpperCase();
      left.appendChild(langBadge);

      const chBadge = document.createElement("span");
      chBadge.className = "mini-badge";
      chBadge.textContent = ex.sourceChannel;
      left.appendChild(chBadge);

      if (ex.ideSafe === 1) {
        const ideBadge = document.createElement("span");
        ideBadge.className = "mini-badge top-badge";
        ideBadge.textContent = "IDE-SAFE";
        left.appendChild(ideBadge);
      }

      const actions = document.createElement("div");
      actions.className = "inline-row";

      const ideBtn = document.createElement("button");
      ideBtn.type = "button";
      ideBtn.className = `btn btn-xs ${ex.ideSafe === 1 ? "btn-ok" : "btn-ghost"}`;
      ideBtn.textContent = ex.ideSafe === 1 ? "IDE-Safe: ON" : "IDE-Safe: OFF";
      ideBtn.addEventListener("click", async () => {
        try {
          await apiFetch(`/api/style/exemplars/${encodeURIComponent(ex.id)}`, {
            method: "PATCH",
            body: JSON.stringify({ ideSafe: ex.ideSafe !== 1 }),
          });
          await loadVoiceStyleView();
        } catch (err) {
          showToast(err.message);
        }
      });

      const lockBtn = document.createElement("button");
      lockBtn.type = "button";
      lockBtn.className = `btn btn-xs ${ex.lockedByUser === 1 ? "btn-top-pin" : "btn-ghost"}`;
      lockBtn.textContent = ex.lockedByUser === 1 ? "Locked" : "Lock";
      lockBtn.addEventListener("click", async () => {
        try {
          await apiFetch(`/api/style/exemplars/${encodeURIComponent(ex.id)}`, {
            method: "PATCH",
            body: JSON.stringify({ lockedByUser: ex.lockedByUser !== 1 }),
          });
          await loadVoiceStyleView();
        } catch (err) {
          showToast(err.message);
        }
      });

      const archBtn = document.createElement("button");
      archBtn.type = "button";
      archBtn.className = "btn btn-ghost btn-xs";
      archBtn.textContent = "Archive";
      archBtn.addEventListener("click", async () => {
        try {
          await apiFetch(`/api/style/exemplars/${encodeURIComponent(ex.id)}`, {
            method: "PATCH",
            body: JSON.stringify({ archived: true }),
          });
          showToast("Exemplar archived (reversible).");
          await loadVoiceStyleView();
        } catch (err) {
          showToast(err.message);
        }
      });

      actions.appendChild(ideBtn);
      actions.appendChild(lockBtn);
      actions.appendChild(archBtn);
      head.appendChild(left);
      head.appendChild(actions);

      const body = document.createElement("div");
      body.setAttribute("dir", detectDominantDirection(ex.cleanedText));
      body.textContent = ex.cleanedText;

      card.appendChild(head);
      card.appendChild(body);

      if (ex.genericAiContrast) {
        const contrast = document.createElement("div");
        contrast.className = "voice-contrast-line";
        contrast.setAttribute("dir", detectDominantDirection(ex.genericAiContrast));
        contrast.textContent = `Avoid generic AI: "${ex.genericAiContrast}"`;
        card.appendChild(contrast);
      }
      list.appendChild(card);
    }
  }

  function renderVoiceHistory(history) {
    const list = el("voice-history-list");
    clearNode(list);
    if (!history || history.length === 0) {
      const empty = document.createElement("div");
      empty.className = "muted";
      empty.textContent = "No style profile versions created yet.";
      list.appendChild(empty);
      return;
    }
    for (const h of history) {
      const row = document.createElement("div");
      row.className = `frame-card item-card${h.status === "active" ? " top-rule-card" : ""}`;

      const head = document.createElement("div");
      head.className = "item-head";

      const left = document.createElement("div");
      left.className = "inline-row";
      const ver = document.createElement("span");
      ver.className = `mini-badge ${h.status === "active" ? "ok" : h.status === "draft" ? "warn" : ""}`;
      ver.textContent = `v${h.version} · ${h.status.toUpperCase()}`;
      left.appendChild(ver);

      const meta = document.createElement("span");
      meta.className = "mono-muted";
      meta.textContent = `${h.createdBy} · ${h.sourceSampleCount} samples · ${(h.updatedAt || "").slice(0, 16).replace("T", " ")}`;
      left.appendChild(meta);

      const acts = document.createElement("div");
      acts.className = "inline-row";
      if (h.status !== "active") {
        const actBtn = document.createElement("button");
        actBtn.type = "button";
        actBtn.className = "btn btn-primary btn-xs";
        actBtn.textContent = h.status === "draft" ? "Approve & Activate" : "Rollback to v" + h.version;
        actBtn.addEventListener("click", async () => {
          try {
            await apiFetch(`/api/style/profiles/${encodeURIComponent(h.id)}/activate`, {
              method: "POST",
            });
            showToast(`Activated Style Profile v${h.version}.`);
            await loadVoiceStyleView();
          } catch (err) {
            showToast(err.message);
          }
        });
        acts.appendChild(actBtn);
      }
      if (h.status === "draft") {
        const rejBtn = document.createElement("button");
        rejBtn.type = "button";
        rejBtn.className = "btn btn-danger btn-xs";
        rejBtn.textContent = "Reject";
        rejBtn.addEventListener("click", async () => {
          try {
            await apiFetch(`/api/style/profiles/${encodeURIComponent(h.id)}/reject`, {
              method: "POST",
            });
            showToast(`Rejected draft v${h.version}.`);
            await loadVoiceStyleView();
          } catch (err) {
            showToast(err.message);
          }
        });
        acts.appendChild(rejBtn);
      }

      head.appendChild(left);
      head.appendChild(acts);
      row.appendChild(head);
      list.appendChild(row);
    }
  }

  async function loadVoiceStyleView() {
    const data = await apiFetch("/api/style");
    renderVoiceStyleState(data);
  }

  function wireVoiceStyleEvents() {
    const masterBtn = el("btn-voice-master-toggle");
    if (!masterBtn) return;

    masterBtn.addEventListener("click", async () => {
      const curOn = Boolean(state.styleState?.config?.enabled);
      try {
        await apiFetch("/api/style/config", {
          method: "PUT",
          body: JSON.stringify({ enabled: !curOn }),
        });
        showToast(!curOn ? "Personal Voice Style enabled." : "Personal Voice Style turned OFF.");
        await loadVoiceStyleView();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.querySelectorAll("#voice-intensity-seg .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll("#voice-intensity-seg .seg-btn").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
      });
    });

    for (const chId of ["btn-ch-pwa", "btn-ch-live", "btn-ch-ide", "btn-ch-mcp"]) {
      const btn = el(chId);
      if (btn) {
        btn.addEventListener("click", () => {
          const next = !btn.classList.contains("active");
          btn.classList.toggle("active", next);
          btn.setAttribute("aria-pressed", String(next));
        });
      }
    }

    el("voice-sync-provider").addEventListener("change", () => {
      populateVoiceSyncModelSelect(el("voice-sync-provider").value.trim(), "");
    });

    el("voice-sync-model-select").addEventListener("change", () => {
      const isCustom = el("voice-sync-model-select").value === "__custom__";
      el("voice-sync-model").classList.toggle("hidden", !isCustom);
      if (isCustom) el("voice-sync-model").focus();
    });

    el("btn-voice-save-config").addEventListener("click", async () => {
      const activeIntBtn = document.querySelector("#voice-intensity-seg .seg-btn.active");
      const intensity = activeIntBtn?.dataset.intensity === "subtle" ? "subtle" : "natural";
      const modeVal = el("voice-sync-mode").value;
      const syncProv = el("voice-sync-provider").value.trim();
      const modelSelVal = el("voice-sync-model-select").value.trim();
      const syncModel = syncProv
        ? modelSelVal === "__custom__"
          ? el("voice-sync-model").value.trim()
          : modelSelVal
        : "";
      const payload = {
        intensity,
        autoSyncDaily: modeVal !== "manual_only",
        syncMode: modeVal === "review_draft" ? "review_draft" : "auto_unlocked",
        syncProviderId: syncProv,
        syncModel,
        channels: {
          pwa: el("btn-ch-pwa").classList.contains("active"),
          liveVoice: el("btn-ch-live").classList.contains("active"),
          ideHooks: el("btn-ch-ide").classList.contains("active"),
          mcp: el("btn-ch-mcp").classList.contains("active"),
        },
      };
      try {
        await apiFetch("/api/style/config", {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        showToast("Voice settings saved.");
        await loadVoiceStyleView();
      } catch (err) {
        showToast(err.message);
      }
    });

    el("btn-voice-bootstrap").addEventListener("click", async () => {
      const btn = el("btn-voice-bootstrap");
      const origLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Analyzing...";
      showToast("Analyzing your recent chats & voice transcripts...");
      try {
        const target = getSelectedVoiceSyncTarget();
        const res = await apiFetch("/api/style/bootstrap", {
          method: "POST",
          body: JSON.stringify({
            providerId: target.providerId,
            model: target.model,
            autoEnable: true,
          }),
        });
        showToast(
          res.status === "skipped"
            ? `Skipped: ${res.reason}`
            : `Voice Profile v${res.profile?.version} learned from ${res.samplesAnalyzed} samples (${res.exemplarsAccepted} exemplars kept)!`
        );
        await loadVoiceStyleView();
      } catch (err) {
        showToast(err.message);
        await loadVoiceStyleView().catch(() => {});
      } finally {
        btn.disabled = false;
        btn.textContent = origLabel;
      }
    });

    el("btn-voice-sync-now").addEventListener("click", async () => {
      const btn = el("btn-voice-sync-now");
      const origLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Syncing...";
      showToast("Running incremental style sync...");
      try {
        const target = getSelectedVoiceSyncTarget();
        const res = await apiFetch("/api/style/sync", {
          method: "POST",
          body: JSON.stringify({
            providerId: target.providerId,
            model: target.model,
          }),
        });
        showToast(
          res.status === "skipped"
            ? `No update needed (${res.reason})`
            : `Synced v${res.profile?.version} (${res.status}) · ${res.exemplarsAccepted} exemplars accepted.`
        );
        await loadVoiceStyleView();
      } catch (err) {
        showToast(err.message);
        await loadVoiceStyleView().catch(() => {});
      } finally {
        btn.disabled = false;
        btn.textContent = origLabel;
      }
    });

    el("btn-voice-seed").addEventListener("click", async () => {
      const raw = el("voice-seed-input").value.trim();
      const samples = raw
        .split(/\r?\n\s*\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 24 && s.split(/\s+/).filter(Boolean).length >= 4);
      if (samples.length === 0) {
        showToast("Paste at least 1 authentic message (24+ chars and 4+ words) first.");
        return;
      }
      const btn = el("btn-voice-seed");
      const origLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Learning...";
      showToast(`Learning voice from ${samples.length} sample(s)...`);
      try {
        const target = getSelectedVoiceSyncTarget();
        const res = await apiFetch("/api/style/seed", {
          method: "POST",
          body: JSON.stringify({
            samples,
            providerId: target.providerId,
            model: target.model,
            autoEnable: true,
          }),
        });
        if (res.status === "skipped") {
          showToast(`Skipped: ${res.reason || "No qualifying human speech samples found."}`);
        } else {
          el("voice-seed-input").value = "";
          showToast(
            `Voice Profile v${res.profile?.version ?? "?"} ready (${res.exemplarsAccepted ?? 0} exemplars verified by Dialect Guard).`
          );
          await loadVoiceStyleView();
        }
      } catch (err) {
        showToast(err.message);
        await loadVoiceStyleView().catch(() => {});
      } finally {
        btn.disabled = false;
        btn.textContent = origLabel;
      }
    });

    document.querySelectorAll("#voice-lang-tabs .seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        flushCurrentBpLangToDraft();
        state.styleBpLang = b.dataset.bpLang === "en" ? "en" : "ar_en";
        renderBpLangFields();
      });
    });

    const saveManualProfile = async () => {
      flushCurrentBpLangToDraft();
      try {
        const res = await apiFetch("/api/style/profile", {
          method: "PUT",
          body: JSON.stringify({
            blueprint: state.styleBlueprintDraft,
            manualOverridesMd: el("voice-manual-overrides").value,
          }),
        });
        showToast(`Saved Style Profile v${res.profile?.version}.`);
        await loadVoiceStyleView();
      } catch (err) {
        showToast(err.message);
      }
    };
    el("btn-voice-save-profile").addEventListener("click", saveManualProfile);
    el("btn-voice-save-bp").addEventListener("click", saveManualProfile);

    const runVoicePreview = async () => {
      const prompt = el("voice-preview-input").value.trim();
      if (prompt.length < 4) {
        showToast("Enter a sample question to preview.");
        return;
      }
      const btn = el("btn-voice-preview");
      const origLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Comparing...";
      showToast("Generating ephemeral A/B comparison (zero DB writes)...");
      try {
        const target = getSelectedVoiceSyncTarget();
        const res = await apiFetch("/api/style/preview", {
          method: "POST",
          body: JSON.stringify({
            prompt,
            providerId: target.providerId,
            model: target.model,
          }),
        });
        el("voice-preview-results").classList.remove("hidden");
        const baseBox = el("voice-preview-baseline");
        const styledBox = el("voice-preview-styled");
        clearNode(baseBox);
        clearNode(styledBox);
        renderSafeMarkdown(baseBox, res.baselineReply || "(empty)");
        renderSafeMarkdown(styledBox, res.styledReply || "(empty)");
        if (res.providerUsed) {
          showToast(`A/B ready (${res.providerUsed})`);
        }
        if (res.styleBlockUsed) {
          const compiledPre = el("voice-compiled-pre");
          const compiledSum = el("voice-compiled-summary");
          if (compiledPre) compiledPre.textContent = res.styleBlockUsed;
          if (compiledSum) {
            compiledSum.textContent = `Inspect Exact Compiled Style Prompt Sent to AI (${res.styleBlockUsed.length} / 950 chars)`;
          }
        }
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = origLabel;
      }
    };
    el("btn-voice-preview").addEventListener("click", runVoicePreview);
    el("voice-preview-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        void runVoicePreview();
      }
    });
  }

  async function boot() {
    renderStarterCards();
    hydrateSettingsForm();
    wireEvents();
    window.history.replaceState({ zyrenView: "chat" }, "", "#chat");
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    if (state.token) {
      try {
        await refreshBootstrap(true);
        el("auth-gate").classList.add("hidden");
        el("app-shell").classList.remove("hidden");
        applySidebarState();
        await loadFacts();
      } catch {
        // Stay on unlock gate
      }
    }
  }

  boot();
})();
