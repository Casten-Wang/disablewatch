const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');

test('recognition restart sends an identical new phrase once', async () => {
  const handlers = {};
  const sent = [];
  const timers = new Map();
  let timerId = 0;
  let recognition;
  const element = {classList: {add() {}, remove() {}},
    addEventListener(name, fn) {handlers[name] = fn;}};
  class Recognition {
    constructor() {recognition = this;}
    start() {}
    stop() {}
  }
  const context = {
    document: {getElementById() {return element;}},
    window: {SpeechRecognition: Recognition,
      setTimeout(fn) {timers.set(++timerId, fn); return timerId;},
      clearTimeout(id) {timers.delete(id);}},
    setInterval() {},
    fetch: async (url, opts) => {
      if (url === '/say') sent.push(JSON.parse(opts.body).spoken_text);
      return {ok: true, json: async () => ({seq: 0})};
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,
    '../app/src/main/assets/speaker/speaker.js'), 'utf8'), context);
  const flush = () => {
    const pending = [...timers.values()]; timers.clear();
    pending.forEach(fn => fn());
  };
  handlers.pointerdown({preventDefault() {}});
  recognition.onresult({results: [[{transcript: '找可乐'}]]});
  flush();
  recognition.onend();
  recognition.onresult({results: [[{transcript: '找可乐'}]]});
  flush();
  handlers.pointerup();
  assert.deepEqual(sent, ['找可乐', '找可乐']);
});
