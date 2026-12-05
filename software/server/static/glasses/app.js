(function () {
  const LIVE_MS = 2500;
  const SPEAK_GAP_MS = 4000;
  const DEFAULT_QUESTION = "请判断当前是否安全，并告诉我目标在哪个方向。";
  const CANNED_HEARD = "请帮我找目标商品，先提醒风险，再给出方向。";
  const SITUATIONS = {
    no_camera: "没有摄像头。我看不到眼前。",
    need_permission: "请允许使用摄像头。允许之后我才能看。",
    no_picture: "没有画面。我不能说东西在哪。",
    camera_stopped: "摄像头停了。点一下再打开。",
    not_heard: "没听清，请再说一次。",
    demo_cannot_hear: "这台是演示，听不到你刚说的话。",
    demo_cannot_see: "这台是演示，我没有真的看这张图，不能说东西在哪。",
    ask_again: "这一下没看清。请再对一下。",
  };
  const SAFETY = "朝前看，我说哪边、近不近。";
  const SILENCE_MS = 200;

  const els = {
    header: document.getElementById("header"),
    status: document.getElementById("status"),
    speech: document.getElementById("speech"),
    meta: document.getElementById("meta"),
    preview: document.getElementById("preview"),
    gate: document.getElementById("gate"),
    settings: document.getElementById("settings"),
    startBtn: document.getElementById("start-btn"),
    gateSettings: document.getElementById("gate-settings"),
    talkBtn: document.getElementById("talk-btn"),
    preciseBtn: document.getElementById("precise-btn"),
    stopBtn: document.getElementById("stop-btn"),
    apiInput: null,
    saveSettings: document.getElementById("save-settings"),
    closeSettings: document.getElementById("close-settings"),
  };

  const state = {
    running: false,
    inferring: false,
    taskEpoch: 0,
    cancelling: false,
    recording: false,
    holding: false,
    holdToken: null,
    ending: false,
    stopTimer: null,
    stream: null,
    timer: null,
    sessionId: sessionId(),
    sensors: { camera: false, tof: false },
    tofMm: "",
    question: DEFAULT_QUESTION,
    mainTask: "",
    finishedLabel: "",
    lastResult: null,
    lastSpeakAt: 0,
    holdLiveSpeech: 0,
    lastSpoken: "",
    audio: null,
    mediaRecorder: null,
    chunks: [],
    pressAt: 0,
    tapToTalk: false,
    silence: null,
    listenTimer: null,
    audioCtx: null,
  };

  dropUnchosenRemoteApi();

  if (els.startBtn) els.startBtn.addEventListener("click", startAssist);
  if (els.gateSettings) els.gateSettings.addEventListener("click", () => openSettings(true));
  if (els.saveSettings) els.saveSettings.addEventListener("click", saveSettings);
  if (els.closeSettings) els.closeSettings.addEventListener("click", () => closeSettings(false));
  if (els.preciseBtn) els.preciseBtn.addEventListener("click", () => captureAndInfer("precise"));
  if (els.stopBtn) els.stopBtn.addEventListener("click", stopAssist);
  const cancelTaskBtn = document.getElementById("cancel-task");
  if (cancelTaskBtn) cancelTaskBtn.addEventListener("click", cancelTask);
  bindHold(els.talkBtn, beginTalk, endTalk);
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopLiveTimer();
    } else if (state.running && !state.recording) {
      startLiveTimer(true);
    }
  });

  function storedApi() {
    return (localStorage.getItem("glassesApi") || "").replace(/\/$/, "");
  }

  function dropUnchosenRemoteApi() {
    if (localStorage.getItem("glassesApiChosen") === "1") return;
    const base = storedApi();
    if (!base) return;
    try {
      if (new URL(base, location.origin).origin !== location.origin) {
        localStorage.removeItem("glassesApi");
      }
    } catch (error) {
      localStorage.removeItem("glassesApi");
    }
  }

  function settings() {
    const chosen = localStorage.getItem("glassesApiChosen") === "1";
    return {
      apiBaseUrl: chosen ? storedApi() : "",
    };
  }

  function memoryKey() {
    let key = localStorage.getItem("glassesMemoryKey") || "";
    if (key.length >= 16 && key.length <= 128) return key;
    const bytes = new Uint8Array(24);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    key = Array.from(bytes, (item) => item.toString(16).padStart(2, "0")).join("");
    localStorage.setItem("glassesMemoryKey", key);
    return key;
  }

  function userId() {
    let id = localStorage.getItem("glassesUserId");
    if (!id) {
      id = `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem("glassesUserId", id);
    }
    return id;
  }

  const NOTE_TTL_MS = 24 * 60 * 60 * 1000;

  function readStoredNotes() {
    let prev = [];
    try {
      prev = JSON.parse(localStorage.getItem("memoryHighlights") || "[]");
    } catch (error) {
      prev = [];
    }
    const now = Date.now();
    const fresh = (Array.isArray(prev) ? prev : [])
      .map((item) => {
        if (item && typeof item === "object" && item.text) {
          return { text: String(item.text).trim(), at: Number(item.at) || 0 };
        }
        return null;
      })
      .filter((item) => item && item.text && now - item.at <= NOTE_TTL_MS)
      .slice(0, 20);
    localStorage.setItem("memoryHighlights", JSON.stringify(fresh));
    return fresh;
  }

  function saveHighlights(items) {
    const incoming = Array.isArray(items) ? items.map((item) => String(item || "").trim()).filter(Boolean) : [];
    const now = Date.now();
    const stored = readStoredNotes();
    incoming.forEach((text) => {
      const found = stored.find((item) => item.text === text);
      if (found) found.at = now;
      else stored.unshift({ text, at: now });
    });
    localStorage.setItem("memoryHighlights", JSON.stringify(stored.filter((item) => now - item.at <= NOTE_TTL_MS).slice(0, 20)));
    refreshHighlights();
  }

  function fillMemoryList(id, items) {
    const list = document.getElementById(id);
    if (!list) return;
    const rows = Array.isArray(items) ? items.map((item) => String(item || "").trim()).filter(Boolean) : [];
    list.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = "还没有。";
      list.appendChild(empty);
      return;
    }
    rows.slice(0, 20).forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item;
      list.appendChild(li);
    });
  }

  function renderMemory(memory, mainTask) {
    const groups = memory || {};
    fillMemoryList("kept-list", groups.kept);
    fillMemoryList("find-list", groups.finds);
    fillMemoryList("fix-list", groups.corrections);
    const now = document.getElementById("memory-now");
    const goal = displayGoal(mainTask);
    if (now) {
      if (goal) now.textContent = `正在找：${goal}`;
      else if (state.finishedLabel) now.textContent = `已经找到：${state.finishedLabel}`;
      else now.textContent = "正在找：还没有";
    }
    const cancel = document.getElementById("cancel-task");
    if (cancel) cancel.hidden = !goal;
  }

  async function refreshHighlights() {
    try {
      const res = await fetch(`${apiUrl("/highlights")}?user_id=${encodeURIComponent(userId())}`, {
        headers: headers(),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) return;
      renderMemory(payload.memory, state.mainTask);
    } catch (error) {
      /* 后台暂时读不到时，保留刚才画上的重点。 */
    }
  }

  function sessionId() {
    let id = localStorage.getItem("glassesSessionId");
    if (!id) {
      id = `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem("glassesSessionId", id);
    }
    return id;
  }

  function apiUrl(path) {
    return path.charAt(0) === "/" ? path : `/${path}`;
  }

  function situationLine(key) {
    return SITUATIONS[key] || SITUATIONS.ask_again;
  }

  function loadSituations() {
    fetch(apiUrl("/situations"))
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        const lines = payload && payload.lines;
        if (!lines) return;
        Object.keys(lines).forEach((key) => {
          const line = String(lines[key] || "").trim();
          if (line) SITUATIONS[key] = line;
        });
      })
      .catch(() => {});
  }

  function hasPicture() {
    return Boolean(els.preview && els.preview.videoWidth > 0 && els.preview.videoHeight > 0);
  }

  function showNoPicture(key) {
    const line = situationLine(key || "no_picture");
    els.preview.classList.remove("is-live");
    const button = document.getElementById("open-camera");
    if (button) button.textContent = "没有画面。点这里再打开。";
    return line;
  }

  async function waitForPicture(ms) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (hasPicture()) return true;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return hasPicture();
  }

  function showHeard(text) {
    const heard = document.getElementById("heard");
    if (heard) heard.textContent = text ? `听到：${text}` : "";
  }

  function headers(extra) {
    const next = extra ? Object.assign({}, extra) : {};
    next["X-Memory-Key"] = memoryKey();
    return next;
  }

  function setRiskClass(risk) {
    document.body.classList.remove("risk-high", "risk-medium", "risk-low");
    if (risk === "high" || risk === "medium" || risk === "low") {
      document.body.classList.add(`risk-${risk}`);
    }
  }

  function setStatus(text, speech) {
    els.status.textContent = text;
    if (speech) {
      els.speech.textContent = speech;
    }
  }

  function displayGoal(mainTask) {
    return String(mainTask || "").split("；补充")[0].trim();
  }

  const WEATHER_PLACES = /北京|上海|广州|深圳|杭州|成都|重庆|武汉|南京|天津|西安|苏州|[\u4e00-\u9fff]{2,8}市/;

  function skyText(code) {
    const value = Number(code);
    if (value === 0) return "晴";
    if (value <= 3) return "多云";
    if (value <= 48) return "有雾";
    if (value <= 67) return "下雨";
    if (value <= 77) return "下雪";
    if (value <= 82) return "阵雨";
    if (value <= 86) return "阵雪";
    if (value >= 95) return "有雷雨";
    return "天气有变化";
  }

  async function weatherNote(text) {
    const spoken = String(text || "");
    if (!/天气|气温|下雨|降温/.test(spoken) || WEATHER_PLACES.test(spoken)) return "";
    const timer = new AbortController();
    const timeout = setTimeout(() => timer.abort(), 4000);
    try {
      const geo = await fetch("https://get.geojs.io/v1/ip/geo.json", { signal: timer.signal }).then((res) => res.json());
      const lat = Number(geo.latitude);
      const lon = Number(geo.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "";
      const weather = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`,
        { signal: timer.signal }
      ).then((res) => res.json());
      const current = weather.current || {};
      const temp = Math.round(Number(current.temperature_2m));
      if (!Number.isFinite(temp)) return "";
      return `你这边现在${skyText(current.weather_code)}，大约${temp}度。`;
    } catch (error) {
      return "";
    } finally {
      clearTimeout(timeout);
    }
  }

  async function cancelTask() {
    state.taskEpoch += 1;
    state.cancelling = true;
    const body = new FormData();
    body.append("session_id", state.sessionId || "");
    try {
      const res = await fetch(apiUrl("/task/cancel"), {
        method: "POST",
        headers: headers(),
        body,
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.detail || "取消失败");
      state.mainTask = "";
      state.finishedLabel = "";
      state.question = DEFAULT_QUESTION;
      renderMemory({}, "");
      const speech = payload.speech || "好，这个不找了。";
      if (els.speech) els.speech.textContent = speech;
      setStatus("这次不找了");
      await speak(speech);
    } catch (error) {
      setStatus("取消失败", error.message || "取消失败");
    } finally {
      state.cancelling = false;
    }
  }

  function shortGoal(mainTask) {
    return displayGoal(mainTask)
      .replace(/请|帮我|一下/g, "")
      .replace(/找|买|拿/g, "")
      .replace(/[：:，,。；;]/g, "")
      .trim()
      .slice(0, 12);
  }

  function compactSpeech(text) {
    return String(text || "")
      .replace(/\s+/g, "")
      .replace(/[。．，,、！!？?；;：:]/g, "");
  }

  function shouldSpeak(previous, next) {
    if (!next) return false;
    const nextSpeech = compactSpeech(next.speech || next.action || "");
    if (!nextSpeech) return false;
    if (!previous) return true;
    if (next.risk_level === "high" && previous.risk_level !== "high") return true;
    if (nextSpeech === compactSpeech(previous.speech || previous.action || "")) return false;
    const direction = next.direction || "";
    if (!direction || direction === "未确定" || direction === (previous.direction || "")) return false;
    return true;
  }

  function wrapTaskSpeech(decision, mainTask, speech) {
    const spoken = String(speech || "").trim();
    const goal = shortGoal(mainTask);
    if (!goal || /正在帮你找|帮你找/.test(spoken)) return spoken;
    if (decision === "switch") return `好，改成找${goal}。${spoken}`;
    if (decision === "refine") return `继续帮你找${goal}。${spoken}`;
    return spoken;
  }

  function vibrate(level) {
    if (!navigator.vibrate) return;
    if (level === "high") navigator.vibrate([80, 60, 220]);
    else if (level === "medium") navigator.vibrate(80);
  }

  const ttsCache = new Map();

  function rememberSpeech(key, url) {
    if (ttsCache.has(key)) URL.revokeObjectURL(ttsCache.get(key));
    ttsCache.delete(key);
    ttsCache.set(key, url);
    while (ttsCache.size > 24) {
      const oldest = ttsCache.keys().next().value;
      URL.revokeObjectURL(ttsCache.get(oldest));
      ttsCache.delete(oldest);
    }
  }

  async function playSpeech(url) {
    state.audio = new Audio(url);
    await state.audio.play();
  }

  async function speak(text) {
    const spoken = String(text || "").trim().slice(0, 200);
    if (!spoken) return;
    stopSpeak();
    const token = state.speakToken;
    const cached = ttsCache.get(spoken);
    if (cached) {
      ttsCache.delete(spoken);
      ttsCache.set(spoken, cached);
      try {
        if (token !== state.speakToken) return;
        await playSpeech(cached);
        return;
      } catch (error) {
        /* 缓存播不出来时再向服务要一次 */
      }
    }
    try {
      const res = await fetch(apiUrl("/tts"), {
        method: "POST",
        headers: headers({ "Content-Type": "application/json" }),
        body: JSON.stringify({ text: spoken }),
      });
      if (token !== state.speakToken) return;
      if (!res.ok) throw new Error("tts");
      const url = URL.createObjectURL(await res.blob());
      if (token !== state.speakToken) return;
      rememberSpeech(spoken, url);
      await playSpeech(url);
    } catch (error) {
      if (token !== state.speakToken || !window.speechSynthesis) return;
      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.lang = "zh-CN";
      utterance.rate = 0.92;
      window.speechSynthesis.speak(utterance);
    }
  }

  function stopSpeak() {
    state.speakToken = (state.speakToken || 0) + 1;
    if (state.audio) {
      state.audio.pause();
      state.audio = null;
    }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  }

  async function startAssist() {
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
    } catch (error) {
      setStatus("无法打开摄像头", "请允许摄像头和麦克风后，再点开始。");
      await speak("请允许摄像头和麦克风后，再点开始。");
      return;
    }
    els.preview.srcObject = state.stream;
    els.preview.classList.add("is-live");
    if (els.gate) {
      els.gate.classList.add("hidden");
      els.gate.setAttribute("hidden", "");
      els.gate.setAttribute("aria-hidden", "true");
    }
    els.talkBtn.disabled = false;
    if (els.preciseBtn) els.preciseBtn.disabled = false;
    if (els.stopBtn) els.stopBtn.disabled = false;
    state.running = true;
    setStatus("正在看", SAFETY);
    els.meta.textContent = "可以说要找什么";
    await speak("开始看前方。可以说要找什么。");
    startLiveTimer(false);
  }

  function stopAssist() {
    state.running = false;
    stopLiveTimer();
    stopSpeak();
    if (state.recording) endTalk(true);
    if (state.stream) {
      state.stream.getTracks().forEach((track) => track.stop());
      state.stream = null;
    }
    els.preview.srcObject = null;
    els.preview.classList.remove("is-live");
    if (els.preciseBtn) els.preciseBtn.disabled = true;
    if (els.stopBtn) els.stopBtn.disabled = true;
    if (els.gate) {
      els.gate.classList.remove("hidden");
      els.gate.removeAttribute("hidden");
      els.gate.removeAttribute("aria-hidden");
    }
    setRiskClass("");
    setStatus("已停下", "需要时再说开始看。");
  }

  function startLiveTimer(skipImmediate) {
    stopLiveTimer();
    if (!state.running) return;
    if (!skipImmediate) captureAndInfer("live");
    state.timer = setInterval(() => captureAndInfer("live"), LIVE_MS);
  }

  function stopLiveTimer() {
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
  }

  function grabFrame(quality) {
    const video = els.preview;
    const canvas = document.createElement("canvas");
    const w = video.videoWidth || 960;
    const h = video.videoHeight || 540;
    const scale = Math.min(1, 960 / Math.max(w, 1));
    canvas.width = Math.max(320, Math.round(w * scale));
    canvas.height = Math.max(180, Math.round(h * scale));
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("拍照失败"))),
        "image/jpeg",
        quality
      );
    });
  }

  async function captureAndInfer(mode, spokenText) {
    const spoken = spokenText || "";
    if (!state.running || state.recording || state.cancelling) return;
    if (state.inferring && !(mode === "precise" && spoken)) return;
    if (!hasPicture()) {
      const line = showNoPicture("no_picture");
      if (mode === "precise") {
        setStatus("没有画面", line);
        await speak(line);
      }
      return;
    }
    state.inferring = true;
    const epoch = state.taskEpoch;
    const hunting = shortGoal(state.mainTask);
    if (mode === "precise") {
      setStatus(hunting ? `正在帮你找${hunting}` : "再看一眼");
    }
    try {
      const blob = await grabFrame(mode === "precise" ? 0.86 : 0.7);
      const body = new FormData();
      body.append("image", blob, "scene.jpg");
      body.append("question", state.question || DEFAULT_QUESTION);
      body.append("mode", mode);
      body.append("session_id", state.sessionId);
      body.append("user_id", userId());
      body.append("spoken_text", spoken);
      body.append("client", "glasses");
      const notes = await weatherNote(spoken);
      if (notes) body.append("web_notes", notes);
      if (state.sensors.tof && state.tofMm) {
        body.append("tof_mm", state.tofMm);
      }
      if (epoch !== state.taskEpoch) return;
      const res = await fetch(apiUrl("/infer"), {
        method: "POST",
        headers: headers(),
        body,
      });
      if (res.status === 429) return;
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.detail || `识别失败 ${res.status}`);
      if (epoch === state.taskEpoch) handlePayload(payload, mode);
    } catch (error) {
      if (epoch === state.taskEpoch && mode === "precise") {
        const message = error.message || "识别失败";
        setStatus("识别失败", message);
        await speak(message);
      }
    } finally {
      state.inferring = false;
    }
  }

  function handlePayload(payload, mode) {
    if (payload && payload.state_current === false) {
      const staleResult = payload.result || {};
      if (payload.speak === true) speak(staleResult.speech || staleResult.action || "");
      return;
    }
    if (!payload || payload.status === "error") {
      throw new Error((payload && payload.error) || "远程模型调用失败");
    }
    const result = payload.result || null;
    const task = payload.task || {};
    const found = Boolean(task.found) || task.decision === "done";
    const incoming = String(task.main_task || (result && result.main_task) || "").trim();
    if (task.decision === "cancel") {
      state.finishedLabel = "";
      state.mainTask = "";
      state.question = DEFAULT_QUESTION;
    } else if (found) {
      state.finishedLabel = shortGoal(incoming || state.mainTask) || state.finishedLabel || "它";
      state.mainTask = "";
      state.question = DEFAULT_QUESTION;
    } else if (incoming) {
      state.finishedLabel = "";
      state.mainTask = incoming;
    }
    const mainTask = state.mainTask;
    renderMemory(payload.memory, mainTask);
    saveHighlights(payload.highlights);
    const now = Date.now();
    if (payload.sensors && typeof payload.sensors.camera === "boolean") {
      state.sensors = payload.sensors;
    }
    const said = String(task.spoken_text || "").trim();
    if (said) showHeard(said);
    const speech = wrapTaskSpeech(
      task.decision,
      mainTask,
      (result && (result.speech || result.action)) || "请再试一次。"
    );
    const speakNow = payload.speak !== false &&
      (mode === "precise" || found || shouldSpeak(state.lastResult, result));
    if (mode === "live" && now < state.holdLiveSpeech && !found) {
      state.lastResult = result;
      return;
    }
    state.lastResult = result;
    state.mainTask = mainTask;
    if (!found && task.question) state.question = task.question;
    const hunting = shortGoal(mainTask);
    const risk = (result && result.risk_level) || "";
    setRiskClass(risk);
    if (found) {
      setStatus("已经找到", speakNow ? speech : "");
      const nowLine = document.getElementById("memory-now");
      if (nowLine) nowLine.textContent = "正在找：已经找到";
    } else {
      setStatus(hunting ? `正在帮你找${hunting}` : "正在看", speakNow ? speech : "");
    }
    els.meta.textContent = [
      result && result.direction ? result.direction : "",
      result && result.distance_band ? result.distance_band : "",
    ]
      .filter(Boolean)
      .join(" · ");
    vibrate(risk);
    if (speakNow && compactSpeech(speech) !== state.lastSpoken) {
      state.lastSpeakAt = now;
      state.lastSpoken = compactSpeech(speech);
      speak(speech);
    }
  }

  function ensureAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!state.audioCtx) state.audioCtx = new AudioCtx();
    if (state.audioCtx.state === "suspended") state.audioCtx.resume();
    return state.audioCtx;
  }

  function bindHold(button, onStart, onEnd) {
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      if (state.recording || state.holding) return;
      ensureAudioContext();
      onStart();
    });
    window.addEventListener("blur", () => {
      if (state.recording) onEnd(false);
    });
  }

  function releaseTalkButton() {
    state.tapToTalk = false;
    els.talkBtn.classList.remove("recording");
    els.talkBtn.textContent = "点一下说话";
  }

  function showListening() {
    if (!state.recording) return;
    els.talkBtn.classList.add("recording");
    els.talkBtn.textContent = "正在听";
    setStatus("正在听你说话", "说完停一下，我来听。");
  }

  function bindLongPress(node, onLong) {
    let timer = null;
    node.addEventListener("pointerdown", () => {
      timer = setTimeout(onLong, 800);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach((name) => {
      node.addEventListener(name, () => {
        if (timer) clearTimeout(timer);
        timer = null;
      });
    });
  }

  function onKeyDown(event) {
    if (event.repeat) return;
    if (event.code === "Space") {
      event.preventDefault();
      if (state.recording || state.holding) return;
      ensureAudioContext();
      state.pressAt = Date.now();
      beginTalk();
    } else if (event.code === "Enter") {
      captureAndInfer("precise");
    } else if (event.code === "Escape") {
      stopAssist();
    }
  }

  function setMicLine(text, connected) {
    const line = document.getElementById("mic-line");
    const retry = document.getElementById("reconnect-mic");
    if (line) line.textContent = text;
    if (retry) retry.hidden = connected;
  }

  function micTrackLive() {
    return Boolean(state.stream && state.stream.getAudioTracks().some((track) => track.readyState === "live"));
  }

  async function openMic(options) {
    const announce = !options || options.announce !== false;
    if (micTrackLive()) {
      setMicLine("麦克风已连接", true);
      return true;
    }
    setMicLine("正在连接麦克风", false);
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (!state.stream) state.stream = audioStream;
      else audioStream.getAudioTracks().forEach((track) => state.stream.addTrack(track));
      setMicLine("麦克风已连接", true);
      return true;
    } catch (error) {
      const denied = error && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError");
      const message = denied ? "请允许使用麦克风，再点重连。" : "没有找到可用的麦克风。";
      setMicLine(message, false);
      if (announce) await speak(denied ? "请允许使用麦克风。" : "没有找到可用的麦克风。");
      return false;
    }
  }

  async function openCamera(options) {
    const announce = !options || options.announce !== false;
    const videoLive =
      state.stream && state.stream.getVideoTracks().some((track) => track.readyState === "live");
    if (state.running && videoLive) return true;
    setStatus("正在打开摄像头");
    try {
      state.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (error) {
      const denied = error && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError");
      const missing = error && (error.name === "NotFoundError" || error.name === "DevicesNotFoundError");
      const key = denied ? "need_permission" : missing ? "no_camera" : "no_picture";
      const message = showNoPicture(key);
      setStatus(denied ? "需要摄像头权限" : "无法打开摄像头", message);
      if (announce) await speak(message);
      return false;
    }
    const track = state.stream.getVideoTracks()[0];
    if (track) {
      track.onended = () => {
        state.running = false;
        stopLiveTimer();
        const line = showNoPicture("camera_stopped");
        setStatus("摄像头停了", line);
      };
    }
    els.preview.srcObject = state.stream;
    els.preview.muted = true;
    try {
      await els.preview.play();
    } catch (error) {
      /* 还没点过屏幕时，有的浏览器会先拦住播放。 */
    }
    if (!(await waitForPicture(1200))) {
      const message = showNoPicture("no_picture");
      setStatus("没有画面", message);
      if (announce) await speak(message);
      return false;
    }
    els.preview.classList.add("is-live");
    state.running = true;
    els.talkBtn.disabled = false;
    if (!state.recording) setStatus("摄像头已打开", "点一下，说要找什么。");
    if (!state.recording && !state.timer) startLiveTimer(true);
    return true;
  }

  async function beginTalk() {
    if (state.recording || state.holding) return;
    stopSpeak();
    const token = {};
    state.holdToken = token;
    state.holding = true;
    state.ending = false;
    const opened = await openCamera();
    if (state.holdToken !== token || !state.holding) {
      if (opened && state.running && !state.timer) startLiveTimer(false);
      return;
    }
    if (!opened) {
      state.holding = false;
      state.holdToken = null;
      return;
    }
    state.recording = true;
    state.pressAt = Date.now();
    stopLiveTimer();
    stopSpeak();
    els.talkBtn.classList.add("recording");
    showListening();
    if (!state.tapToTalk) setStatus("正在录音，请说话", "正在听你说要找什么。");
    if (!(await openMic({ announce: true }))) {
      state.recording = false;
      releaseTalkButton();
      await speak("我听不见，请允许用麦克风。");
      startLiveTimer(true);
      return;
    }
    if (!state.recording || state.holdToken !== token) return;
    try {
      state.chunks = [];
      const audioTracks = state.stream.getAudioTracks().filter((track) => track.readyState === "live");
      if (!audioTracks.length) throw new Error("no-audio");
      const recordStream = new MediaStream(audioTracks);
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
      state.mediaRecorder = mime
        ? new MediaRecorder(recordStream, { mimeType: mime })
        : new MediaRecorder(recordStream);
      state.mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size) state.chunks.push(event.data);
      };
      state.mediaRecorder.start();
      setMicLine("正在收音", true);
      startBrowserSpeech();
      startSilenceWatch(recordStream);
      if (state.listenTimer) clearTimeout(state.listenTimer);
      state.listenTimer = setTimeout(() => {
        if (state.recording && !state.ending) endTalk(false);
      }, 20000);
    } catch (error) {
      state.recording = false;
      releaseTalkButton();
      await speak("我听不见，请允许用麦克风。");
      startLiveTimer(true);
    }
  }

  async function blobToWav(blob) {
    const audioCtx = new AudioContext();
    try {
      const decoded = await audioCtx.decodeAudioData(await blob.arrayBuffer());
      const rate = 16000;
      const frames = Math.max(1, Math.ceil(decoded.duration * rate));
      const offline = new OfflineAudioContext(1, frames, rate);
      const source = offline.createBufferSource();
      source.buffer = decoded;
      source.connect(offline.destination);
      source.start(0);
      const rendered = await offline.startRendering();
      return pcmToWav(rendered.getChannelData(0), rate);
    } finally {
      audioCtx.close();
    }
  }

  function pcmToWav(samples, rate) {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeStr = (offset, text) => {
      for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, samples.length * 2, true);
    let offset = 44;
    for (let i = 0; i < samples.length; i += 1, offset += 2) {
      const sample = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  function startSilenceWatch(stream) {
    stopSilenceWatch();
    const ctx = state.audioCtx;
    if (!ctx || !stream) return;
    let source;
    try {
      source = ctx.createMediaStreamSource(stream);
    } catch (error) {
      return;
    }
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    const watch = { source, heard: false, voiceSince: 0, quietSince: 0, timer: 0 };
    state.silence = watch;
    const tick = () => {
      if (!state.recording || state.ending || state.silence !== watch) return;
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      const now = Date.now();
      if (rms >= 0.02) {
        if (!watch.voiceSince) watch.voiceSince = now;
        if (now - watch.voiceSince >= 80) watch.heard = true;
        watch.quietSince = 0;
      } else {
        watch.voiceSince = 0;
        if (watch.heard) {
          if (!watch.quietSince) watch.quietSince = now;
          else if (now - watch.quietSince >= SILENCE_MS) {
            endTalk(false);
            return;
          }
        }
      }
      watch.timer = requestAnimationFrame(tick);
    };
    if (ctx.state === "suspended") ctx.resume();
    watch.timer = requestAnimationFrame(tick);
  }

  function stopSilenceWatch() {
    const watch = state.silence;
    if (!watch) return;
    state.silence = null;
    if (watch.timer) cancelAnimationFrame(watch.timer);
    try {
      watch.source.disconnect();
    } catch (error) {
      /* 音量监视已经拆掉。 */
    }
  }

  function startBrowserSpeech() {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) return false;
    const rec = new Rec();
    rec.lang = "zh-CN";
    rec.continuous = true;
    rec.interimResults = true;
    rec._stopRequested = false;
    rec._text = "";
    rec._prefix = "";
    rec.onresult = (event) => {
      rec._text = rec._prefix + Array.from(event.results)
        .map((item) => item[0].transcript)
        .join("")
        .trim();
      if (rec._text) showHeard(rec._text);
    };
    rec.onend = () => {
      if (!state.recording || rec._stopRequested || state.browserRec !== rec) return;
      rec._prefix = rec._text;
      setTimeout(() => {
        if (!state.recording || rec._stopRequested || state.browserRec !== rec) return;
        try {
          rec.start();
        } catch (error) {
          /* 这一段没接上，停顿检测仍会结束这一轮。 */
        }
      }, 200);
    };
    state.browserRec = rec;
    try {
      rec.start();
    } catch (error) {
      state.browserRec = null;
      return false;
    }
    return true;
  }

  function stopBrowserSpeech() {
    const rec = state.browserRec;
    if (!rec) return Promise.resolve("");
    rec._stopRequested = true;
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve(String(rec._text || "").trim());
      };
      rec.onend = finish;
      try {
        rec.stop();
      } catch (error) {
        finish();
      }
      setTimeout(finish, 800);
    });
  }

  async function takeRecording() {
    const recorder = state.mediaRecorder;
    state.mediaRecorder = null;
    if (!recorder) return null;
    if (recorder.state === "inactive") {
      return state.chunks.length ? new Blob(state.chunks, { type: recorder.mimeType || "audio/webm" }) : null;
    }
    return new Promise((resolve) => {
      recorder.onstop = () => resolve(new Blob(state.chunks, { type: recorder.mimeType || "audio/webm" }));
      try {
        recorder.stop();
      } catch (error) {
        resolve(null);
      }
    });
  }

  async function endTalk(silent) {
    state.holding = false;
    state.holdToken = null;
    stopSilenceWatch();
    if (state.listenTimer) {
      clearTimeout(state.listenTimer);
      state.listenTimer = null;
    }
    releaseTalkButton();
    if (!state.recording || state.ending) return;
    state.ending = true;
    setStatus("正在识别", "正在识别刚才的话。");
    const browserText = await stopBrowserSpeech();
    const blob = await takeRecording();
    if (silent) {
      finishTalk(null);
      return;
    }
    if (browserText) {
      finishTalk(browserText);
      return;
    }
    if (!blob || blob.size < 800) {
      finishTalk("");
      return;
    }
    let wav;
    try {
      wav = await blobToWav(blob);
    } catch (error) {
      finishTalk("");
      return;
    }
    try {
      const body = new FormData();
      body.append("audio", wav, "speech.wav");
      const res = await fetch(apiUrl("/asr"), { method: "POST", headers: headers(), body });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.detail || "没听清");
      if (payload.situation) {
        finishTalk(null, payload.situation);
        return;
      }
      finishTalk(String(payload.text || "").trim());
    } catch (error) {
      finishTalk("");
    }
  }

  async function finishTalk(text, situation) {
    if (!state.recording && !state.ending) return;
    state.ending = false;
    state.recording = false;
    state.holding = false;
    state.browserRec = null;
    stopSilenceWatch();
    if (state.listenTimer) {
      clearTimeout(state.listenTimer);
      state.listenTimer = null;
    }
    if (state.stopTimer) {
      clearTimeout(state.stopTimer);
      state.stopTimer = null;
    }
    releaseTalkButton();
    if (micTrackLive()) setMicLine("麦克风已连接", true);
    try {
      if (situation) {
        const line = situationLine(situation);
        showHeard("");
        setStatus(line, line);
        await speak(line);
        startLiveTimer(true);
        return;
      }
      if (text === null) {
        startLiveTimer(true);
        return;
      }
      if (!text || text === CANNED_HEARD) {
        const line = situationLine(text === CANNED_HEARD ? "demo_cannot_hear" : "not_heard");
        showHeard("");
        setStatus(line, line);
        await speak(line);
        startLiveTimer(true);
        return;
      }
      showHeard(text);
      setStatus(`听到：${text}`, `听到：${text}，正在帮你找`);
      await captureAndInfer("precise", text);
      state.holdLiveSpeech = Date.now() + 4000;
      startLiveTimer(true);
    } finally {
      if (state.running && !state.recording) openMic({ announce: false });
    }
  }

  function openSettings(fromGate) {
    if (!els.settings) return;
    if (els.apiInput) els.apiInput.value = "";
    els.settings.dataset.fromGate = fromGate ? "1" : "0";
    els.settings.classList.remove("hidden");
    els.tokenInput.focus();
  }

  function closeSettings(saved) {
    els.settings.classList.add("hidden");
    if (saved) speak("设置好了。");
  }

  function saveSettings() {
    localStorage.removeItem("glassesApi");
    localStorage.setItem("glassesApiChosen", "0");
    localStorage.removeItem("glassesToken");
    closeSettings(true);
  }

  const askForm = document.getElementById("ask-form");
  const askInput = document.getElementById("ask-input");
  if (askForm && askInput) {
    askForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = askInput.value.trim();
      if (!text) return;
      if (!state.running) {
        setStatus("先点开始看", "先点开始看，我才能用摄像头看这一帧。");
        return;
      }
      askInput.value = "";
      captureAndInfer("precise", text);
    });
  }
  const openCameraBtn = document.getElementById("open-camera");
  if (openCameraBtn) openCameraBtn.addEventListener("click", () => openCamera({ announce: true }));
  const reconnectMicBtn = document.getElementById("reconnect-mic");
  if (reconnectMicBtn) reconnectMicBtn.addEventListener("click", () => openMic({ announce: true }));
  loadSituations();
  readStoredNotes();
  refreshHighlights();
  setInterval(refreshHighlights, 2000);
  openCamera({ announce: false })
    .then(() => openMic({ announce: false }))
    .then(() => beginAssignedTask());

  function assignedTask() {
    const value = new URLSearchParams(location.search).get("task") || "";
    return value.replace(/\s+/g, " ").trim().slice(0, 80);
  }

  async function beginAssignedTask() {
    const task = assignedTask();
    if (!task) return;
    for (let i = 0; i < 20; i += 1) {
      if (state.running && els.preview.videoWidth) break;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    if (!state.running || !els.preview.videoWidth || state.recording) return;
    state.sessionId = `task${Date.now().toString(36)}`;
    localStorage.setItem("glassesSessionId", state.sessionId);
    state.mainTask = task;
    renderMemory(null, task);
    setStatus(`正在找${task}`, `正在找${task}`);
    await captureAndInfer("precise", task);
    if (!state.recording && state.sensors.camera) startLiveTimer(true);
  }

})();
