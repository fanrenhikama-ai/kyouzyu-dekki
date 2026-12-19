const streamId = new URLSearchParams(location.search).get("streamId");
const stage = document.getElementById("stage");
const toggleBtn = document.getElementById("toggleBtn");
const panicBtn = document.getElementById("panicBtn");
const addEqBtn = document.getElementById("addEqBtn");
const frameBtn = document.getElementById("frameBtn");
const labelBtn = document.getElementById("labelBtn");
const peakBtn = document.getElementById("peakBtn");
const layoutBtn = document.getElementById("layoutBtn");
const editorBtn = document.getElementById("editorBtn");
const closeEditor = document.getElementById("closeEditor");
const editor = document.getElementById("editor");
const alphaRange = document.getElementById("alphaRange");
const trackInput = document.getElementById("trackInput");
const trackMarquee = document.getElementById("trackMarquee");
const marqueeBtn = document.getElementById("marqueeBtn");
const statusEl = document.getElementById("status");
const pCtx = document.getElementById("platter").getContext("2d");

const DEFAULT_LAYOUT = {
  "w-deck": { left: "18px", top: "62px", width: "196px", height: "210px" },
  "w-title": { left: "558px", top: "62px", width: "300px", height: "80px" },
  "w-k-delay": { left: "226px", top: "220px", width: "96px", height: "112px" },
  "w-k-fb": { left: "332px", top: "220px", width: "96px", height: "112px" },
  "w-k-bass": { left: "438px", top: "220px", width: "96px", height: "112px" },
  "w-k-vocal": { left: "544px", top: "220px", width: "96px", height: "112px" },
  "w-k-dub": { left: "650px", top: "220px", width: "96px", height: "112px" },
  "w-k-space": { left: "756px", top: "220px", width: "96px", height: "112px" }
};

const COLS = 16, ROWS = 12;
let eqWidgets = []; // { id, el, matrix, peakLabel }

let audioCtx, stream, srcNode, bassNode, vocalNode, delayNode, fbNode, dubNode, wetGain, dryGain, reverbNode, reverbGain, analyser;
let running = false, angle = 0, layoutMode = false, noFrame = false, noLabels = false, peakWarn = true, marqueeOn = true;
const fxState = { delay: 0.45, fb: 0.72, bass: 6, vocal: 0, dub: 1600, space: 0.55 };

function bindWidgetDragResize(w) {
  let drag = false, resizing = false, ox = 0, oy = 0, sw = 0, sh = 0;
  const handle = w.querySelector(".resize-handle");
  if (handle) {
    handle.addEventListener("mousedown", (e) => {
      if (!layoutMode) return;
      e.stopPropagation();
      resizing = true;
      ox = e.clientX; oy = e.clientY;
      sw = w.offsetWidth; sh = w.offsetHeight;
    });
  }
  w.addEventListener("mousedown", (e) => {
    if (!layoutMode || e.target.closest(".resize-handle") || e.target.closest("button")) return;
    if (e.target.tagName === "INPUT") return;
    drag = true;
    const r = w.getBoundingClientRect();
    ox = e.clientX - r.left; oy = e.clientY - r.top;
  });
  window.addEventListener("mousemove", (e) => {
    if (resizing) {
      w.style.width = `${Math.max(68, sw + (e.clientX - ox))}px`;
      w.style.height = `${Math.max(48, sh + (e.clientY - oy))}px`;
    } else if (drag) {
      w.style.left = `${Math.max(4, e.clientX - ox)}px`;
      w.style.top = `${Math.max(48, e.clientY - oy)}px`;
    }
  });
  window.addEventListener("mouseup", () => {
    if (!drag && !resizing) return;
    drag = false; resizing = false;
    saveState();
  });
}

function createEqWidget(cfg = {}) {
  const id = cfg.id || `w-eq-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const el = document.createElement("div");
  el.className = "widget widget-eq";
  el.id = id;
  el.style.left = cfg.left || `${226 + (eqWidgets.length % 5) * 28}px`;
  el.style.top = cfg.top || `${62 + (eqWidgets.length % 5) * 22}px`;
  el.style.width = cfg.width || "320px";
  el.style.height = cfg.height || "144px";

  const label = document.createElement("div");
  label.className = "w-label";
  const titleSpan = document.createElement("span");
  titleSpan.textContent = "EQ LAMPS";
  const rightBox = document.createElement("span");
  rightBox.style.display = "flex";
  rightBox.style.gap = "6px";
  rightBox.style.alignItems = "center";
  const peakLabel = document.createElement("span");
  peakLabel.textContent = "0dB";
  const delBtn = document.createElement("button");
  delBtn.className = "del-eq danger";
  delBtn.textContent = "×";
  delBtn.title = "このEQを削除";
  delBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    el.remove();
    eqWidgets = eqWidgets.filter((item) => item.id !== id);
    saveState();
  });
  rightBox.appendChild(peakLabel);
  rightBox.appendChild(delBtn);
  label.appendChild(titleSpan);
  label.appendChild(rightBox);

  const bars = document.createElement("div");
  bars.className = "eq-bars";
  const matrix = [];
  for (let c = 0; c < COLS; c++) {
    const col = document.createElement("div"); col.className = "eq-col";
    const cells = [];
    for (let r = 0; r < ROWS; r++) {
      const led = document.createElement("div"); led.className = "eq-led";
      col.appendChild(led); cells.push(led);
    }
    bars.appendChild(col); matrix.push(cells);
  }

  const handle = document.createElement("div");
  handle.className = "resize-handle";

  el.appendChild(label);
  el.appendChild(bars);
  el.appendChild(handle);
  stage.appendChild(el);
  bindWidgetDragResize(el);
  eqWidgets.push({ id, el, matrix, peakLabel });
}

document.querySelectorAll(".widget").forEach(bindWidgetDragResize);

addEqBtn.addEventListener("click", () => {
  createEqWidget();
  saveState();
  statusEl.textContent = `EQを追加しました（合計 ${eqWidgets.length} 個）`;
});

function makeImpulse(ctx, dur = 3.2, decay = 2.5) {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

function applyFx() {
  document.getElementById("v-delay").textContent = `${fxState.delay.toFixed(2)}s`;
  document.getElementById("v-fb").textContent = `${Math.round(fxState.fb * 100)}%`;
  document.getElementById("v-bass").textContent = `${fxState.bass >= 0 ? "+" : ""}${fxState.bass.toFixed(1)}dB`;
  document.getElementById("v-vocal").textContent = `${fxState.vocal >= 0 ? "+" : ""}${fxState.vocal.toFixed(1)}dB`;
  document.getElementById("v-dub").textContent = fxState.dub >= 1000 ? `${(fxState.dub / 1000).toFixed(1)}k` : `${Math.round(fxState.dub)}`;
  document.getElementById("v-space").textContent = `${Math.round(fxState.space * 100)}%`;
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  bassNode.gain.setTargetAtTime(fxState.bass, now, 0.02);
  vocalNode.gain.setTargetAtTime(fxState.vocal, now, 0.02);
  delayNode.delayTime.setTargetAtTime(fxState.delay, now, 0.03);
  fbNode.gain.setTargetAtTime(fxState.fb, now, 0.03);
  dubNode.frequency.setTargetAtTime(fxState.dub, now, 0.03);
  wetGain.gain.setTargetAtTime(0.75, now, 0.03);
  reverbGain.gain.setTargetAtTime(fxState.space * 1.1, now, 0.03);
}

document.querySelectorAll(".knob").forEach((knob) => {
  const key = knob.dataset.key, min = parseFloat(knob.dataset.min), max = parseFloat(knob.dataset.max);
  function setKnob(val) {
    const clamped = Math.max(min, Math.min(max, val));
    fxState[key] = clamped;
    knob.style.transform = `rotate(${-135 + ((clamped - min) / (max - min)) * 270}deg)`;
    applyFx();
  }
  setKnob(fxState[key]);
  let startY = 0, startVal = 0, dragging = false;
  knob.addEventListener("mousedown", (e) => {
    if (layoutMode) return;
    dragging = true; startY = e.clientY; startVal = fxState[key]; e.stopPropagation();
  });
  window.addEventListener("mousemove", (e) => { if (dragging) setKnob(startVal + ((startY - e.clientY) / 120) * (max - min)); });
  window.addEventListener("mouseup", () => { dragging = false; });
  knob.addEventListener("wheel", (e) => { e.preventDefault(); setKnob(fxState[key] + (max - min) * (e.deltaY < 0 ? 0.04 : -0.04)); }, { passive: false });
});

panicBtn.addEventListener("click", () => {
  fxState.fb = 0; fxState.space = 0;
  document.querySelectorAll(".knob").forEach((k) => {
    const key = k.dataset.key;
    if (key === "fb" || key === "space") {
      const min = parseFloat(k.dataset.min), max = parseFloat(k.dataset.max);
      k.style.transform = `rotate(${-135 + ((fxState[key] - min) / (max - min)) * 270}deg)`;
    }
  });
  applyFx();
  statusEl.textContent = "エコー残響を緊急カット";
});

toggleBtn.addEventListener("click", async () => {
  if (running) {
    stream?.getTracks().forEach((t) => t.stop());
    await audioCtx?.close();
    running = false; toggleBtn.textContent = "AUDIO: OFF"; toggleBtn.classList.remove("active");
    statusEl.textContent = "停止中"; return;
  }
  if (!streamId) { statusEl.textContent = "streamIdなし：拡張アイコンから開き直して"; return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } }, video: false });
    audioCtx = new AudioContext();
    srcNode = audioCtx.createMediaStreamSource(stream);
    bassNode = audioCtx.createBiquadFilter(); bassNode.type = "lowshelf"; bassNode.frequency.value = 130;
    vocalNode = audioCtx.createBiquadFilter(); vocalNode.type = "peaking"; vocalNode.frequency.value = 1500; vocalNode.Q.value = 1.1;
    delayNode = audioCtx.createDelay(3.0); fbNode = audioCtx.createGain();
    dubNode = audioCtx.createBiquadFilter(); dubNode.type = "lowpass";
    wetGain = audioCtx.createGain(); dryGain = audioCtx.createGain();
    reverbNode = audioCtx.createConvolver(); reverbNode.buffer = makeImpulse(audioCtx); reverbGain = audioCtx.createGain();
    analyser = audioCtx.createAnalyser(); analyser.fftSize = 256;
    applyFx();
    srcNode.connect(bassNode);
    bassNode.connect(vocalNode);
    vocalNode.connect(dryGain); dryGain.connect(analyser);
    vocalNode.connect(delayNode); delayNode.connect(dubNode); dubNode.connect(fbNode); fbNode.connect(delayNode); dubNode.connect(wetGain); wetGain.connect(analyser);
    vocalNode.connect(reverbNode); wetGain.connect(reverbNode); reverbNode.connect(reverbGain); reverbGain.connect(analyser);
    analyser.connect(audioCtx.destination);
    running = true; toggleBtn.textContent = "AUDIO: ON"; toggleBtn.classList.add("active");
    statusEl.textContent = "DECK稼働中（+EQ追加で好きなだけ増やせる）";
  } catch (err) { statusEl.textContent = `取得失敗: ${err.message}`; }
});

function syncChromeButtons() {
  document.body.classList.toggle("no-frame", noFrame);
  document.body.classList.toggle("no-labels", noLabels);
  document.body.classList.toggle("marquee-on", marqueeOn);
  frameBtn.textContent = `枠: ${noFrame ? "OFF" : "ON"}`;
  labelBtn.textContent = `文字: ${noLabels ? "OFF" : "ON"}`;
  peakBtn.textContent = `ピーク赤: ${peakWarn ? "ON" : "OFF"}`;
  marqueeBtn.textContent = `流れ: ${marqueeOn ? "ON" : "OFF"}`;
  frameBtn.classList.toggle("active", noFrame);
  labelBtn.classList.toggle("active", noLabels);
  peakBtn.classList.toggle("active", !peakWarn);
  marqueeBtn.classList.toggle("active", marqueeOn);
  trackMarquee.textContent = trackInput.value.trim() || "NOW PLAYING";
}

marqueeBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  marqueeOn = !marqueeOn;
  syncChromeButtons();
  saveState();
});
trackMarquee.addEventListener("click", () => {
  if (layoutMode) return;
  marqueeOn = false;
  syncChromeButtons();
  trackInput.focus();
});
trackInput.addEventListener("input", () => {
  trackMarquee.textContent = trackInput.value.trim() || "NOW PLAYING";
  saveState();
});

frameBtn.addEventListener("click", () => { noFrame = !noFrame; syncChromeButtons(); saveState(); });
labelBtn.addEventListener("click", () => { noLabels = !noLabels; syncChromeButtons(); saveState(); });
peakBtn.addEventListener("click", () => { peakWarn = !peakWarn; syncChromeButtons(); saveState(); });
alphaRange.addEventListener("input", () => {
  document.documentElement.style.setProperty("--panel-alpha", alphaRange.value);
  saveState();
});

editorBtn.addEventListener("click", () => editor.classList.toggle("open"));
closeEditor.addEventListener("click", () => editor.classList.remove("open"));
document.querySelectorAll("#editor input[type='color']").forEach((inp) => inp.addEventListener("input", () => { document.documentElement.style.setProperty(inp.dataset.var, inp.value); saveState(); }));
document.getElementById("fontSelect").addEventListener("change", (e) => { document.documentElement.style.setProperty("--font", e.target.value); saveState(); });

function bindImageInput(inputId, storageKey, cssVar) {
  document.getElementById(inputId).addEventListener("change", (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const dataUrl = `url("${r.result}")`;
      if (cssVar) {
        document.documentElement.style.setProperty(cssVar, dataUrl);
      } else {
        document.body.style.backgroundImage = dataUrl;
      }
      localStorage.setItem(storageKey, r.result);
    };
    r.readAsDataURL(f);
  });
}

bindImageInput("bgInput", "echoDeckBg", null);
bindImageInput("switchInput", "echoDeckSwitchBg", "--switch-img");
bindImageInput("knobInput", "echoDeckKnobBg", "--knob-img");

document.getElementById("fontInput").addEventListener("change", async (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  const name = "DeckFont_" + Date.now();
  const ff = new FontFace(name, await f.arrayBuffer());
  await ff.load(); document.fonts.add(ff);
  document.documentElement.style.setProperty("--font", `"${name}", sans-serif`);
});

layoutBtn.addEventListener("click", () => {
  layoutMode = !layoutMode; document.body.classList.toggle("edit-mode", layoutMode);
  layoutBtn.textContent = `配置編集: ${layoutMode ? "ON" : "OFF"}`; layoutBtn.classList.toggle("active", layoutMode);
});

function saveState() {
  const vars = {}; document.querySelectorAll("#editor input[type='color']").forEach((i) => vars[i.dataset.var] = i.value);
  const pos = {};
  document.querySelectorAll(".widget").forEach((w) => {
    pos[w.id] = {
      left: w.style.left,
      top: w.style.top,
      width: w.style.width,
      height: w.style.height
    };
  });
  const eqs = eqWidgets.map((item) => ({
    id: item.id,
    left: item.el.style.left,
    top: item.el.style.top,
    width: item.el.style.width,
    height: item.el.style.height
  }));
  const data = {
    vars,
    alpha: alphaRange.value,
    noFrame,
    noLabels,
    peakWarn,
    marqueeOn,
    trackTitle: trackInput.value,
    font: getComputedStyle(document.documentElement).getPropertyValue("--font").trim(),
    pos,
    eqs
  };
  localStorage.setItem("echoDeckState", JSON.stringify(data));
  return data;
}

function loadState() {
  const savedBg = localStorage.getItem("echoDeckBg"); if (savedBg) document.body.style.backgroundImage = `url("${savedBg}")`;
  const savedSwitch = localStorage.getItem("echoDeckSwitchBg"); if (savedSwitch) document.documentElement.style.setProperty("--switch-img", `url("${savedSwitch}")`);
  const savedKnob = localStorage.getItem("echoDeckKnobBg"); if (savedKnob) document.documentElement.style.setProperty("--knob-img", `url("${savedKnob}")`);

  // 既存EQをクリア
  eqWidgets.forEach((item) => item.el.remove());
  eqWidgets = [];

  const raw = localStorage.getItem("echoDeckState");
  if (!raw) {
    createEqWidget({ id: "w-eq-1", left: "226px", top: "62px", width: "320px", height: "144px" });
    syncChromeButtons();
    return;
  }
  try {
    const d = JSON.parse(raw);
    Object.entries(d.vars || {}).forEach(([k, v]) => { document.documentElement.style.setProperty(k, v); const inp = document.querySelector(`#editor input[data-var="${k}"]`); if (inp) inp.value = v; });
    if (d.alpha !== undefined) { alphaRange.value = d.alpha; document.documentElement.style.setProperty("--panel-alpha", d.alpha); }
    noFrame = Boolean(d.noFrame);
    noLabels = Boolean(d.noLabels);
    if (d.peakWarn !== undefined) peakWarn = Boolean(d.peakWarn);
    if (d.marqueeOn !== undefined) marqueeOn = Boolean(d.marqueeOn);
    if (typeof d.trackTitle === "string") trackInput.value = d.trackTitle;
    if (d.font) document.documentElement.style.setProperty("--font", d.font);

    if (Array.isArray(d.eqs) && d.eqs.length > 0) {
      d.eqs.forEach((eqCfg) => createEqWidget(eqCfg));
    } else {
      createEqWidget({ id: "w-eq-1", left: "226px", top: "62px", width: "320px", height: "144px" });
    }

    Object.entries(d.pos || {}).forEach(([id, p]) => {
      const el = document.getElementById(id);
      if (el) {
        if (p.left) el.style.left = p.left;
        if (p.top) el.style.top = p.top;
        if (p.width) el.style.width = p.width;
        if (p.height) el.style.height = p.height;
      }
    });
  } catch (_) {
    createEqWidget({ id: "w-eq-1", left: "226px", top: "62px", width: "320px", height: "144px" });
  }
  syncChromeButtons();
}

document.getElementById("exportTheme").addEventListener("click", () => { document.getElementById("themeJson").value = JSON.stringify(saveState(), null, 2); });
document.getElementById("importTheme").addEventListener("click", () => { try { localStorage.setItem("echoDeckState", document.getElementById("themeJson").value); loadState(); statusEl.textContent = "テーマ＆配置を読み込みました"; } catch (_) { statusEl.textContent = "JSONが不正です"; } });
document.getElementById("resetLayout").addEventListener("click", () => {
  Object.entries(DEFAULT_LAYOUT).forEach(([id, p]) => {
    const el = document.getElementById(id);
    if (el) Object.assign(el.style, p);
  });
  eqWidgets.forEach((item) => item.el.remove());
  eqWidgets = [];
  createEqWidget({ id: "w-eq-1", left: "226px", top: "62px", width: "320px", height: "144px" });
  saveState();
});
document.getElementById("resetTheme").addEventListener("click", () => {
  localStorage.removeItem("echoDeckState");
  localStorage.removeItem("echoDeckBg");
  localStorage.removeItem("echoDeckSwitchBg");
  localStorage.removeItem("echoDeckKnobBg");
  location.reload();
});
loadState();

const freqBuf = new Uint8Array(128);
let frameCount = 0;
function draw() {
  requestAnimationFrame(draw);
  frameCount++;
  if (frameCount % 2 !== 0) return;

  const cs = getComputedStyle(document.documentElement);
  const accent = cs.getPropertyValue("--accent").trim(), ledColor = cs.getPropertyValue("--led").trim();
  let peak = 0;

  if (analyser && running) {
    analyser.getByteFrequencyData(freqBuf);
    for (let c = 0; c < COLS; c++) {
      const v = freqBuf[c * 3] / 255;
      if (v > peak) peak = v;
      const lit = Math.round(v * ROWS);
      for (const eq of eqWidgets) {
        for (let r = 0; r < ROWS; r++) {
          const el = eq.matrix[c][r];
          const warnColor = peakWarn ? (r > 9 ? "#ef4444" : r > 7 ? "#f59e0b" : ledColor) : ledColor;
          el.style.background = r < lit ? warnColor : "rgba(255,255,255,0.08)";
          el.style.opacity = r < lit ? "1" : (noFrame ? "0" : "0.4");
        }
      }
    }
  } else {
    for (const eq of eqWidgets) {
      for (let c = 0; c < COLS; c++) {
        for (let r = 0; r < ROWS; r++) {
          eq.matrix[c][r].style.background = "rgba(255,255,255,0.08)";
          eq.matrix[c][r].style.opacity = noFrame ? "0" : "0.35";
        }
      }
    }
  }

  const dbText = running ? `${Math.round((peak - 1) * 36)}dB` : "0dB";
  for (const eq of eqWidgets) eq.peakLabel.textContent = dbText;

  angle += running ? 0.04 + peak * 0.14 : 0;
  const w = pCtx.canvas.width, h = pCtx.canvas.height, cx = w / 2, cy = h / 2;
  pCtx.clearRect(0, 0, w, h); pCtx.save(); pCtx.translate(cx, cy); pCtx.rotate(angle);
  pCtx.fillStyle = "#0e131a"; pCtx.beginPath(); pCtx.arc(0, 0, 168, 0, Math.PI * 2); pCtx.fill();
  pCtx.strokeStyle = "rgba(255,255,255,0.1)"; for (let r = 56; r < 158; r += 16) { pCtx.beginPath(); pCtx.arc(0, 0, r, 0, Math.PI * 2); pCtx.stroke(); }
  pCtx.fillStyle = "#f97316"; pCtx.fillRect(116, -5, 44, 10);
  pCtx.fillStyle = accent; pCtx.beginPath(); pCtx.arc(0, 0, 44, 0, Math.PI * 2); pCtx.fill();
  pCtx.restore();
}
draw();


(() => {
  const btn = document.getElementById("autoSyncBtn");
  if (!btn) return;
  const srcTabId = Number(new URLSearchParams(location.search).get("tabId")) || null;
  let timer = null;
  let on = false;

  function applyTitle(raw) {
    if (!raw) return;
    const cleaned = raw.replace(/^\(\d+\)\s*/, "").replace(/\s*-\s*YouTube$/i, "").replace(/\s*\|\s*SoundCloud$/i, "").trim();
    const inp = document.getElementById("trackInput");
    const mq = document.getElementById("trackMarquee");
    if (!cleaned || !inp || inp.value === cleaned) return;
    inp.value = cleaned;
    if (mq) mq.textContent = cleaned;
    if (typeof saveState === "function") saveState();
  }

  function poll() {
    if (!chrome?.tabs) return;
    const handle = (tab) => {
      if (!tab?.title) return;
      if (tab.url && tab.url.startsWith("chrome-extension://")) return;
      applyTitle(tab.title);
    };
    if (srcTabId) {
      chrome.tabs.get(srcTabId, (t) => { if (!chrome.runtime.lastError && t) handle(t); });
    } else {
      chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
        const t = (tabs || []).find((x) => x.url && !x.url.startsWith("chrome-extension://"));
        if (t) handle(t);
      });
    }
  }

  function setSync(next) {
    on = Boolean(next);
    btn.textContent = `AUTO同期: ${on ? "ON" : "OFF"}`;
    btn.classList.toggle("active", on);
    clearInterval(timer);
    timer = null;
    if (on) {
      poll();
      timer = setInterval(poll, 500);
      if (chrome?.tabs?.onUpdated && !btn.dataset.boundUpdated) {
        btn.dataset.boundUpdated = "1";
        chrome.tabs.onUpdated.addListener((tabId, info) => {
          if (!on) return;
          if (srcTabId ? tabId === srcTabId : true) {
            if (info.title || info.status === "complete") poll();
          }
        });
      }
    }
  }

  btn.addEventListener("mousedown", (e) => e.stopPropagation(), true);
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    setSync(!on);
  }, true);
})();

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && typeof syncTabTitle === "function") syncTabTitle();
});
window.addEventListener("focus", () => {
  if (typeof syncTabTitle === "function") syncTabTitle();
});


// === WINDOW_RESIZE_LOCK ===
(() => {
  const initW = window.outerWidth;
  const initH = window.outerHeight;
  let locking = false;
  window.addEventListener("resize", () => {
    if (locking || !initW || !initH) return;
    if (window.outerWidth !== initW || window.outerHeight !== initH) {
      locking = true;
      try { window.resizeTo(initW, initH); } catch (_) {}
      setTimeout(() => { locking = false; }, 120);
    }
  });
})();
