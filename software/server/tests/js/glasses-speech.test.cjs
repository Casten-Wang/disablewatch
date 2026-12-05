const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function harness() {
  const timers = [];
  const nodes = new Map();
  const storage = new Map();
  let stops = 0, microphoneRequests = 0, intervals = 0;
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {value: '', dataset: {}, textContent: '',
      addEventListener() {}, classList: {add() {}, remove() {}},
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
  source = source.replace(/  readStoredNotes\(\);\r?\n  refreshHighlights\(\);[\s\S]*?\.then\(\(\) => beginAssignedTask\(\)\);/, '');
  source = source.replace(/\}\)\(\);\s*$/, 'globalThis.api = {state, startBrowserSpeech, endTalk, cancelTask, captureAndInfer, handlePayload};})();');
  vm.runInNewContext(source, context);
  return {...context.api, timers, node, setFetch: fn => {context.fetch = fn;}, stops: () => stops,
    microphoneRequests: () => microphoneRequests, intervals: () => intervals};
}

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
