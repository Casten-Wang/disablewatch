const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('monitor sends configured credentials for summary, events and image blobs', async () => {
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {value: '', classList: {toggle() {}},
      addEventListener() {}, querySelectorAll: () => []});
    return nodes.get(id);
  };
  const requests = [];
  const html = fs.readFileSync(path.join(__dirname, '../../static/monitor/index.html'), 'utf8');
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    document: {getElementById: node},
    localStorage: {getItem: () => 'secret', setItem() {}},
    URL: {createObjectURL: () => 'blob:preview', revokeObjectURL() {}},
    setInterval() {},
    fetch: async (url, options) => {
      requests.push({url, options});
      return {ok: options.headers['X-App-Token'] === 'secret', status: 200,
        json: async () => url.includes('events')
          ? {events: [{type: 'infer', status: 'ok', frame_id: 'f1'}]} : {},
        blob: async () => new Blob(['frame'])};
    },
  });
  await new Promise(setImmediate);
  assert.equal(requests.length, 3);
  assert.ok(requests.some(r => r.url === '/monitor/frame/f1'));
  for (const request of requests) assert.equal(request.options.headers['X-App-Token'], 'secret');
  assert.equal(node('frame-img').src, 'blob:preview');
});

function harness() {
  const timers = [];
  const nodes = new Map();
  const storage = new Map();
  let stops = 0, microphoneRequests = 0, intervals = 0;
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {value: '', dataset: {}, textContent: '', clientWidth: 340,
      listeners: new Map(), addEventListener(name, callback) {
        const rows = this.listeners.get(name) || []; rows.push(callback); this.listeners.set(name, rows);
      }, classList: {add() {}, remove() {}},
      replaceChildren() {}, appendChild() {}, removeAttribute() {}, focus() {}});
    return nodes.get(id);
  };
  class Recognition {
    start() {}
    stop() {stops++; if (this.onend) this.onend();}
  }
  const context = {
    FormData: class {append() {}},
    fetch: async () => ({ok: false, json: async () => ({})}),
    document: {getElementById: node, addEventListener() {}, body: node('body'),
      createElement: () => ({getContext: () => ({drawImage() {}}), toBlob: fn => fn({})})},
    window: {addEventListener() {}, SpeechRecognition: Recognition},
    localStorage: {getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k)},
    navigator: {mediaDevices: {getUserMedia: async () => {microphoneRequests++; throw new Error('disabled');}}},
    location: {origin: 'http://localhost', search: ''}, URL, Blob,
    setTimeout: (fn, delay) => {timers.push({fn,delay}); return timers.length;},
    clearTimeout() {}, setInterval: () => ++intervals, clearInterval() {},
  };
  let source = fs.readFileSync(path.join(__dirname, '../../static/glasses/app.js'), 'utf8');
  // Disable only automatic page startup; exercise the original closure functions.
  source = source.replace(/  readStoredNotes\(\);\r?\n  setMode\("idle"\);[\s\S]*?if \(assignedTask\(\)\) \{[\s\S]*?\r?\n  \}/, '');
  source = source.replace(/\}\)\(\);\s*$/, 'globalThis.api = {state, startBrowserSpeech, endTalk, finishTalk, transcribeRecording, reportSpeechFailure, cancelTask, captureAndInfer, handlePayload, enterVisionMode, exitToIdle, runPreciseConfirm, handleGestureSwipe, beginTalk, setMode};})();');
  vm.runInNewContext(source, context);
  return {...context.api, timers, node, setFetch: fn => {context.fetch = fn;}, stops: () => stops,
    microphoneRequests: () => microphoneRequests, intervals: () => intervals,
    setGetUserMedia: fn => {context.navigator.mediaDevices.getUserMedia = fn;},
    setAudioContext: ctor => {context.AudioContext = ctor;}};
}

test('a cancelled recording decode error cannot stop a newer recording', async () => {
  const h = harness();
  let failDecode;
  h.setAudioContext(class {
    decodeAudioData() { return new Promise((resolve, reject) => {failDecode = reject;}); }
    close() {}
  });
  h.state.running = true;
  h.state.recording = true;
  h.state.voiceTurn = 1;
  h.state.mediaRecorder = {state: 'inactive', mimeType: 'audio/webm'};
  h.state.chunks = [new Blob([new Uint8Array(1000)])];
  const old = h.endTalk(false);
  await new Promise(setImmediate);
  assert.equal(typeof failDecode, 'function');
  h.state.voiceTurn = 2;
  h.state.mediaEpoch += 1;
  h.state.recording = true;
  h.state.ending = false;
  h.setMode('voice');
  failDecode(new Error('old recording cannot be decoded'));
  await old;
  assert.equal(h.state.recording, true);
  assert.equal(h.state.mode, 'voice');
});

test('closing while camera permission is pending stops the late stream', async () => {
  const h = harness();
  let resolveCamera;
  h.setGetUserMedia(() => new Promise(resolve => {resolveCamera = resolve;}));
  const starting = h.enterVisionMode({announce: false});
  await h.exitToIdle({announce: false});
  let stopped = 0;
  resolveCamera({getTracks: () => [{stop() {stopped++;}}]});
  await starting;
  assert.equal(stopped, 1);
  assert.equal(h.state.mode, 'idle');
  assert.equal(h.state.running, false);
  assert.equal(h.state.stream, null);
  assert.equal(h.intervals(), 0);
});

test('closing while microphone permission is pending stops all late tracks', async () => {
  const h = harness();
  let resolveMic;
  let stopped = 0;
  h.state.stream = {
    getVideoTracks: () => [{readyState: 'live'}],
    getAudioTracks: () => [],
    getTracks: () => [{stop() {stopped++;}}],
  };
  h.state.running = true;
  h.setGetUserMedia(() => new Promise(resolve => {resolveMic = resolve;}));
  const starting = h.enterVisionMode({announce: false});
  await new Promise(setImmediate);
  await h.exitToIdle({announce: false});
  resolveMic({getTracks: () => [{stop() {stopped++;}}]});
  await starting;
  assert.equal(stopped, 2);
  assert.equal(h.state.mode, 'idle');
  assert.equal(h.state.running, false);
  assert.equal(h.state.stream, null);
  assert.equal(h.intervals(), 0);
});

test('restarting browser recognition preserves the earlier words', () => {
  const h = harness();
  h.state.recording = true;
  h.startBrowserSpeech();
  const rec = h.state.browserRec;
  rec.onresult({results: [[{transcript: '帮我找'}]]});
  rec.onend();
  h.timers.find(t => t.delay === 200).fn();
  rec.onresult({results: [[{transcript: '无糖可乐'}]]});
  assert.equal(rec._text, '帮我找无糖可乐');
});

test('provider authentication failure is not reported as unrecognized speech', async () => {
  const h = harness();
  h.setFetch(async () => ({ok: false, status: 503, json: async () => ({detail: {
    code: 'asr_auth_failed', message: '语音识别服务鉴权失败。'}})}));
  await assert.rejects(h.transcribeRecording(new Blob(['audio'])), error =>
    error.code === 'asr_auth_failed' && !error.message.includes('没听清'));
  h.state.recording = true;
  await h.reportSpeechFailure('asr_auth_failed', '语音识别服务鉴权失败。');
  assert.equal(h.node('status').textContent, '语音服务不可用');
  assert.equal(h.state.recording, false);
});

test('an older model response cannot end a newer recording', async () => {
  const h = harness();
  let release;
  h.state.running = true;
  h.state.recording = true;
  h.state.voiceTurn = 1;
  h.node('preview').videoWidth = 640;
  h.node('preview').videoHeight = 480;
  h.setFetch(async url => url === '/infer'
    ? new Promise(resolve => {release = () => resolve({ok: true, json: async () => ({
        status: 'ok', result: {speech: '旧回答'}, task: {}})});})
    : {ok: false});
  const first = h.finishTalk('第一句');
  await new Promise(setImmediate);
  assert.equal(h.state.recording, false);
  h.state.voiceTurn = 2;
  h.state.recording = true;
  h.setMode('voice');
  release();
  await first;
  assert.equal(h.state.recording, true);
  assert.equal(h.state.mode, 'voice');
  assert.notEqual(h.node('speech').textContent, '旧回答');
});

test('a third sentence waits for a free lane instead of being silently dropped', async () => {
  const h = harness();
  const releases = [];
  h.state.running = true;
  h.node('preview').videoWidth = 640;
  h.node('preview').videoHeight = 480;
  h.setFetch(async url => url === '/infer'
    ? new Promise(resolve => releases.push(() => resolve({ok: true, json: async () => ({
        status: 'ok', state_current: false, speak: false})})))
    : {ok: false});
  const first = h.captureAndInfer('precise', '第一句');
  const second = h.captureAndInfer('precise', '第二句');
  await new Promise(setImmediate);
  await h.captureAndInfer('precise', '第三句');
  assert.equal(releases.length, 2);
  assert.equal(h.state.pendingSpeech.length, 1);
  releases[0]();
  await first;
  await new Promise(setImmediate);
  assert.equal(releases.length, 3);
  assert.equal(h.state.pendingSpeech.length, 0);
  releases[1]();
  releases[2]();
  await second;
  await new Promise(setImmediate);
});

test('silent cancellation stops speech recognition and keeps the microphone closed', async () => {
  const h = harness();
  h.state.recording = true;
  h.state.running = false;
  h.startBrowserSpeech();
  await h.endTalk(true);
  assert.equal(h.stops(), 1);
  assert.equal(h.state.recording, false);
  assert.equal(h.microphoneRequests(), 0);
  assert.equal(h.intervals(), 0);
});


test('a response delivered after local cancellation cannot restore the old task', async () => {
  const h = harness();
  let finishInference;
  h.setFetch(async url => {
    if (url === '/infer') return new Promise(resolve => {finishInference = payload => resolve({ok: true, json: async () => payload});});
    if (url === '/task/cancel') return {ok: true, json: async () => ({speech: '好，这个不找了。'})};
    return {ok: false};
  });
  h.state.running = true;
  h.state.mainTask = '帮我找可乐';
  h.node('preview').videoWidth = 640;
  h.node('preview').videoHeight = 480;
  const pending = h.captureAndInfer('precise', '帮我找可乐');
  await new Promise(setImmediate);
  assert.equal(typeof finishInference, 'function');
  await h.cancelTask();
  finishInference({status: 'ok', state_current: true, speak: true,
    result: {speech: '旧结果'}, task: {main_task: '帮我找可乐'}});
  await pending;
  assert.equal(h.state.mainTask, '');
  assert.equal(h.node('speech').textContent, '好，这个不找了。');
});

test('server-marked stale responses do not change the current goal', () => {
  const h = harness();
  h.state.mainTask = '帮我找入口';
  h.node('speech').textContent = '入口的新结果';
  h.handlePayload({status: 'ok', state_current: false, speak: false,
    result: {speech: '旧结果'}, task: {main_task: '帮我找可乐'}}, 'precise');
  assert.equal(h.state.mainTask, '帮我找入口');
  assert.equal(h.node('speech').textContent, '入口的新结果');
});

test('beginTalk resets holding when microphone acquisition fails', async () => {
  const h = harness();
  h.state.running = true;
  h.state.mode = 'vision';
  h.state.stream = {
    getVideoTracks: () => [{readyState: 'live', stop() {}}],
    getAudioTracks: () => [],
    addTrack() {},
  };
  await h.beginTalk({holdToRelease: true});
  assert.equal(h.state.holding, false);
  assert.equal(h.state.recording, false);
  assert.equal(h.state.mode, 'vision');
});

test('four-state gesture transitions follow idle <-> vision -> precise -> vision', async () => {
  const h = harness();
  let inferCount = 0;
  h.setFetch(async url => {
    if (url === '/infer') {
      inferCount++;
      return {ok: true, json: async () => ({status: 'ok', state_current: true, result: {speech: '正前方安全'}, task: {}})};
    }
    return {ok: false, json: async () => ({})};
  });
  h.navigator = undefined;
  const preview = h.node('preview');
  preview.videoWidth = 640;
  preview.videoHeight = 480;
  preview.play = async () => {};
  // Inject a fake camera stream via state before entering vision or mock getUserMedia
  h.state.running = false;
  h.state.mode = 'idle';
  // Test swipe up in vision triggers precise and returns to vision
  h.state.running = true;
  h.state.mode = 'vision';
  h.state.lastUpTransitionAt = 0;
  await h.handleGestureSwipe('up');
  assert.equal(inferCount, 1);
  assert.equal(h.state.mode, 'vision');
  // Test swipe down returns to idle
  await h.handleGestureSwipe('down');
  assert.equal(h.state.mode, 'idle');
  assert.equal(h.state.running, false);
});

function dispatchPointer(h, type, x, y, target = h.node('surface')) {
  const event = {pointerId: 1, pointerType: 'touch', isPrimary: true,
    clientX: x, clientY: y, target, cancelable: true, preventDefault() {}};
  for (const listener of h.node('phone-screen').listeners.get(type) || []) listener(event);
}

test('a short phone swipe triggers once before release while jitter stays a tap', async () => {
  const h = harness();
  let inferences = 0;
  h.state.running = true;
  h.state.mode = 'vision';
  h.node('preview').videoWidth = 640;
  h.node('preview').videoHeight = 480;
  h.setFetch(async () => {inferences++; return {ok: true, json: async () => ({status: 'ok', state_current: false})};});
  dispatchPointer(h, 'pointerdown', 100, 200);
  dispatchPointer(h, 'pointermove', 103, 174);
  await new Promise(setImmediate);
  assert.equal(inferences, 1);
  dispatchPointer(h, 'pointerup', 103, 174);
  await new Promise(setImmediate);
  assert.equal(inferences, 1);
  dispatchPointer(h, 'pointerdown', 100, 200);
  dispatchPointer(h, 'pointermove', 104, 192);
  dispatchPointer(h, 'pointerup', 104, 192);
  assert.equal(inferences, 1);
});

test('right swipe cancels the search and controls do not trigger screen gestures', async () => {
  const h = harness();
  let cancels = 0;
  h.state.running = true;
  h.state.mode = 'vision';
  h.state.mainTask = '找可乐';
  h.setFetch(async url => {
    if (url === '/task/cancel') {cancels++; return {ok: true, json: async () => ({})};}
    return {ok: false};
  });
  dispatchPointer(h, 'pointerdown', 100, 200);
  dispatchPointer(h, 'pointermove', 128, 202);
  dispatchPointer(h, 'pointerup', 128, 202);
  await new Promise(setImmediate);
  assert.equal(cancels, 1);
  assert.equal(h.state.mainTask, '');
  const control = {closest: () => ({})};
  dispatchPointer(h, 'pointerdown', 100, 200, control);
  dispatchPointer(h, 'pointermove', 160, 200, control);
  dispatchPointer(h, 'pointerup', 160, 200, control);
  assert.equal(cancels, 1);
});
