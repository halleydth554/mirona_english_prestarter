import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { verifyPages } from '../scripts/verify-pages.mjs';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { build } from 'vite';
import { exerciseBrowser } from './exercise-browser.mjs';
import { practiceBrowser } from './practice-browser.mjs';
import { assignmentsBrowser } from './assignments-browser.mjs';
import { alphabetIslandBrowser } from './alphabet-island-browser.mjs';
import { numberExpressBrowser } from './number-express-browser.mjs';
import { studioBrowser } from './studio-browser.mjs';
import { colorWorldsBrowser } from './color-worlds-browser.mjs';
import { betaBrowser } from './beta-browser.mjs';

const chromePath = process.env.MIRONA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const tmp = await mkdtemp(join(tmpdir(), 'mirona-v2-browser-'));
const screenshotDir = resolve('docs/design-review/phase-2c');
const staffScreenshotDir = resolve('docs/design-review/phase-2d');
const questionScreenshotDir = resolve('docs/design-review/phase-3a');
const dev = process.env.MIRONA_V2_URL || 'http://127.0.0.1:4282/';
const lesson = '/courses/first-adventure/units/first-letters/lessons/alphabet-warmup';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

await mkdir(screenshotDir, { recursive: true });
await mkdir(staffScreenshotDir, { recursive: true });
await mkdir(questionScreenshotDir, { recursive: true });
await build({ configFile: 'frontend/vite.config.ts', mode: 'learning-check', logLevel: 'error', build: { outDir: join(tmp, 'v2'), emptyOutDir: true } });
await build({ configFile: 'frontend/vite.config.ts', mode: 'beta', logLevel: 'error', build: { outDir: join(tmp, 'beta'), emptyOutDir: true } });
await verifyPages(join(tmp, 'beta'), true);
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ttf': 'font/ttf' };
const mounts = {
  '/mirona_english_prestarter/': join(tmp, 'beta'),
  '/learning-check/': join(tmp, 'v2'),
  '/': join(tmp, 'v2'),
};
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const mount = Object.keys(mounts).find(key => path.startsWith(key));
    if (!mount) { res.writeHead(404).end(); return; }
    const root = mounts[mount];
    const file = resolve(root, path.slice(mount.length) || 'index.html');
    if (!file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' }).end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const school = base + '/mirona_english_prestarter/';
const production = base + '/learning-check/learning-lab.html';
const profile = join(tmp, 'chrome');
const args = [
  '--headless=new', '--disable-gpu', '--disable-software-rasterizer', '--disable-background-networking',
  '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
];
if (process.env.MIRONA_BROWSER_NO_SANDBOX === '1') args.unshift('--no-sandbox');
const child = spawn(chromePath, args, { stdio: 'ignore', windowsHide: true });
let startupError;
child.on('error', error => { startupError = error; });
let ws;
try {
  let target;
  for (let retry = 0; retry < 50 && !target; retry++) {
    if (startupError) throw startupError;
    try {
      const [port] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
      target = (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(item => item.type === 'page');
    } catch { await pause(120); }
  }
  assert.ok(target, 'Chrome CDP was not available');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', event => reject(new Error('Chrome WebSocket handshake failed: ' +
      (event.message || event.error?.message || target.webSocketDebuggerUrl))), { once: true });
  });
  const pending = new Map();
  const errors = [];
  const betaConfigUrl = school + 'auth-config.json';
  const missingBetaConfigResponses = [];
  const requests = new Set();
  let id = 0;
  ws.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    }
    if (msg.method === 'Network.requestWillBeSent') requests.add(msg.params.request.url);
    if (msg.method === 'Network.responseReceived' && msg.params.response.status >= 400 && !msg.params.response.url.endsWith('/favicon.ico')) {
      const { url, status } = msg.params.response;
      if (url === betaConfigUrl && status === 404) missingBetaConfigResponses.push(status);
      else errors.push(url + ': ' + status);
    }
    if (pending.has(msg.id)) {
      const tail = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(tail.timer);
      if (msg.error) tail.reject(Error(JSON.stringify(msg.error)));
      else tail.resolve(msg.result);
    }
  });
  function rpc(method, params = {}) {
    return new Promise((resolve, reject) => {
      const next = ++id;
      const timer = setTimeout(() => { pending.delete(next); reject(new Error('Chrome timeout: ' + method)); }, 8000);
      pending.set(next, { resolve, reject, timer });
      ws.send(JSON.stringify({ id: next, method, params }));
    });
  }
  await rpc('Page.enable'); await rpc('Runtime.enable'); await rpc('Network.enable');
  async function value(expression) {
    const { result, exceptionDetails } = await rpc('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  async function waitFor(expression, label) {
    for (let retry = 0; retry < 45; retry++) {
      try { if (await value(expression)) return; } catch { /* Navigation can replace the current context. */ }
      await pause(100);
    }
    throw new Error('Did not see ' + label + '. ' + (await value('document.body?.innerText.slice(0, 350)')) + '\n' + errors.join('\n'));
  }
  const see = text => waitFor('document.body?.innerText.toLowerCase().includes(' + JSON.stringify(text.toLowerCase()) + ')', text);
  async function go(url, text) {
    await rpc('Page.navigate', { url });
    await waitFor('location.href === ' + JSON.stringify(url), url);
    await see(text);
    await value('document.fonts.ready');
    await pause(140);
  }
  async function viewport(width, height, touch = false) {
    await rpc('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
    await rpc('Emulation.setTouchEmulationEnabled', { enabled: touch });
  }
  async function click(text, selector = 'button, a') {
    const control = 'Array.from(document.querySelectorAll(' + JSON.stringify(selector) + ')).find(e=>!e.matches(":disabled") && e.textContent.trim() === ' + JSON.stringify(text) + ')';
    await waitFor('Boolean(' + control + ')', text);
    await value('(' + control + ').click()');
  }
  async function fill(selector, input) {
    await waitFor('Boolean(document.querySelector(' + JSON.stringify(selector) + '))', selector);
    await value('(() => {const el=document.querySelector(' + JSON.stringify(selector) + ');' +
      'const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;' +
      'Object.getOwnPropertyDescriptor(proto,"value").set.call(el,' + JSON.stringify(input) +
      ');el.dispatchEvent(new Event("input",{bubbles:true}));return true;})()');
  }
  async function choose(selector, input) {
    await waitFor('Boolean(document.querySelector(' + JSON.stringify(selector) + '))', selector);
    await value('(() => {const el=document.querySelector(' + JSON.stringify(selector) + ');el.value=' + JSON.stringify(input) +
      ';el.dispatchEvent(new Event("change",{bubbles:true}));return true;})()');
  }
  async function enter(selector) {
    await value('document.querySelector(' + JSON.stringify(selector) + ').focus()');
    await rpc('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
    await rpc('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  }
  async function touch(selector) {
    const { x, y } = await value('(() => {const el=document.querySelector(' + JSON.stringify(selector) + ');el.scrollIntoView({block:"center"});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
    await rpc('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await rpc('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  async function image(name, directory = screenshotDir) {
    if (process.env.MIRONA_V2_NO_SCREENSHOTS === '1') return;
    const result = await rpc('Page.captureScreenshot', { format: 'png', fromSurface: true }).catch(error => {
      if (!String(error).includes('Chrome timeout: Page.captureScreenshot')) throw error;
      return rpc('Page.captureScreenshot', { format: 'png', fromSurface: true });
    });
    writeFileSync(join(directory, name + '.png'), Buffer.from(result.data, 'base64'));
  }
  async function bounds(width) {
    const result = await value('({width:innerWidth,scroll:document.documentElement.scrollWidth,images:[...document.images].every(i=>i.complete && i.naturalWidth)})');
    assert.equal(result.width, width);
    assert.ok(result.scroll <= width, 'Overflow: ' + JSON.stringify(result));
    assert.ok(result.images, 'An illustration was not loaded');
  }

  for (const width of [320, 390, 768, 1440]) {
    await viewport(width, width === 1440 ? 1000 : 900, width <= 390);
    await go(production + '#/', 'Learning Worlds');
    await bounds(width);
    assert.ok(await value('!document.querySelector("a[href*=review],a[href*=teacher], select")'));
    if (width === 390 || width === 1440) await image('home-' + width);
    await go(production + '#' + lesson + '/explore', 'A is for apple');
    await bounds(width);
    await go(dev + 'learning-lab.html#/dev/studio', 'This trail isn’t available');
    await bounds(width);
    if (width === 390 || width === 1440) await image('studio-' + width);
    await go(dev + 'learning-lab.html#/dev/factory', 'This trail isn’t available');
    await bounds(width);
    if (width === 390 || width === 1440) await image('factory-' + width);
  }

  await go(production + '#/dev/studio', 'This trail isn’t available');
  await go(production + '#' + lesson.replace('alphabet-warmup', 'unpublished-title'), 'This trail isn’t available');
  await go(production + '#' + lesson + '/mini-games', 'Choose a learning profile');
  await go(production + '#' + lesson + '/skills', 'Choose a learning profile');
  await go(production + '#' + lesson + '/mistakes', 'Choose a learning profile');
  await go(production + '#/courses/first-adventure', 'First English Adventure');
  await go(production + '#/courses/first-adventure/units/first-letters', 'Alphabet Warm-up');
  await go(production + '#' + lesson, 'In this lesson');

  await go(production + '#/profile', 'Learning profiles');
  await fill('#new-name', 'Pilot Fox');
  await click('Create profile');
  await see('Profile created.');
  await fill('#edit-name', 'Pilot Robin');
  await click('Save settings');
  await see('Profile settings saved.');
  await go(production + '#' + lesson + '/mixed', 'Which letter starts apple?');
  await click('B');
  await see('Good try');
  await click('A');
  await see('Which letter starts bear?');
  await rpc('Page.reload');
  await see('Which letter starts bear?');
  await go(production + '#/', 'Continue learning');
  await see('1 of 3 matched');
  await image('resume-desktop');
  await viewport(390, 900, true);
  await image('resume-mobile');
  await click('Continue activity');
  await see('Which letter starts bear?');
  await click('B'); await see('Which letter starts cat?');
  await click('C'); await see('2 of 3 correct on the first try.');
  await go(production + '#/rewards', 'Activity finished');

  await go(production + '#/profile', 'Learning profiles');
  await fill('#new-name', 'Pilot Owl');
  await click('Create profile');
  await see('Profile created.');
  await click('Switch');
  await see('Switch learning profile?');
  await click('Switch profile');
  await see('Active profile changed.');
  await go(production + '#' + lesson + '/results', 'No completed attempts yet');
  await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (['/learning-check/', '/mirona_english_prestarter/'].some(path => location.pathname.startsWith(path)) && window.speechSynthesis) {
      const test = window.mironaSpeechTest = { voices: [], spoken: [], cancels: 0 };
      const synth = window.speechSynthesis;
      Object.defineProperties(synth, {
        getVoices: { value: () => test.voices },
        speak: { value: utterance => {
          test.current = utterance;
          test.spoken.push([utterance.text, utterance.rate, utterance.pitch, utterance.volume]);
        } },
        cancel: { value: () => { test.current = undefined; test.cancels++; } },
      });
    }
  ` });
  await go(production + '#' + lesson + '/mixed', 'Which letter starts apple?');
  await rpc('Page.reload');
  await see('Audio unavailable. Follow the words on screen.');
  await go(production + '#' + lesson + '/explore', 'A is for apple');
  await value(`(() => {
    const voice = { name: 'Microsoft Zira - English (United States)', lang: 'en-US', voiceURI: 'windows-zira', localService: true };
    // Chromium's native utterance.voice setter requires a native SpeechSynthesisVoice.
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    mironaSpeechTest.voices = [{ ...voice, name: 'Unapproved voice' }, voice];
    speechSynthesis.dispatchEvent(new Event('voiceschanged'));
  })()`);
  await see('Play all letter names');
  await click('Play all letter names');
  assert.deepEqual(await value('mironaSpeechTest.spoken'), [['The letter A.', 0.90, 1, 1]]);
  await value('mironaSpeechTest.current.onend()');
  assert.equal(await value('mironaSpeechTest.spoken.length'), 1);
  await see('B is for bear');
  assert.equal(await value('mironaSpeechTest.spoken.length'), 2);
  await go(production + '#/profile', 'Learning profiles');
  await waitFor('mironaSpeechTest.cancels === 1 && !mironaSpeechTest.current', 'route change cancelled audio');
  await see('Voice on this device: Microsoft Zira');
  await fill('#speech-normal', '0.95');
  await fill('#speech-slow', '0.70');
  await value(`(() => { const mode = document.querySelector('#speech-speed'); mode.value = 'slow'; mode.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await click('Save settings');
  await see('Profile settings saved.');
  await click('Preview voice');
  assert.deepEqual(await value('mironaSpeechTest.spoken.at(-1)'), ['It is a red book.', 0.70, 1, 1]);
  await click('Switch');
  await see('Switch learning profile?');
  await click('Switch profile');
  await waitFor('mironaSpeechTest.cancels === 2 && !mironaSpeechTest.current', 'profile switch cancelled audio');
  assert.equal(await value('document.querySelector("#speech-normal").value'), '0.9');
  await click('Switch');
  await click('Switch profile');
  await see('Active profile changed.');
  await rpc('Page.reload');
  await see('Learning profiles');
  await waitFor('document.querySelector("#speech-slow")?.value === "0.7"', 'persisted profile rate');
  assert.equal(await value('document.querySelector("#speech-speed").value'), 'slow');
  await go(production + '#' + lesson + '/mixed', 'Which letter starts apple?');
  await value(`new Promise((resolve,reject) => {
    const id = sessionStorage.getItem('mirona-v2:active-profile');
    const open = indexedDB.open('mirona-v2-local');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('sessions','readwrite');
      tx.objectStore('sessions').put({schema:99, profileId:id}, JSON.stringify([id,'warmup-mixed']));
      tx.oncomplete = () => { open.result.close(); resolve(true); };
      tx.onabort = () => reject(tx.error);
    };
  })`);
  await rpc('Page.reload');
  await see('Set damaged session aside');
  await click('Set damaged session aside');
  await see('Start a fresh session?');
  await click('Set aside and start');
  await see('Which letter starts apple?');

  await go(dev + 'audio-lab.html', 'Audio Lab');
  await viewport(390, 900, true);
  await bounds(390);
  await see('Local file · Bản thu có sẵn');
  await see('Piper offline · en_US-lessac-medium');
  assert.ok(await value('!document.querySelector("option[value=\'azure-jenny\']")'));
  assert.ok(await value('document.querySelector("option[value=\'local-recording\']").selected'));
  await touch('input[type=checkbox]');
  await see('Microsoft · en-US-JennyNeural');
  await touch('input[type=checkbox]');
  assert.ok(await value('!document.body.innerText.includes("en-US-JennyNeural")'));
  assert.ok(await value('document.querySelector("form button[type=submit]").disabled'));
  // A short, synthetic silent WAV verifies file import and ended events, not pronunciation.
  const silence = Buffer.alloc(44 + 6400);
  silence.write('RIFF', 0); silence.writeUInt32LE(silence.length - 8, 4);
  silence.write('WAVEfmt ', 8); silence.writeUInt32LE(16, 16);
  silence.writeUInt16LE(1, 20); silence.writeUInt16LE(1, 22);
  silence.writeUInt32LE(16000, 24); silence.writeUInt32LE(32000, 28);
  silence.writeUInt16LE(2, 32); silence.writeUInt16LE(16, 34);
  silence.write('data', 36); silence.writeUInt32LE(6400, 40);
  await value(`(() => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(silence.toString('base64'))}), c => c.charCodeAt(0));
    const input = document.querySelector('input[type=file]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'cat.normal.wav', { type: 'audio/wav' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await see('Đã nạp 1 mẫu');
  await touch('[aria-label="Nghe Bản thu có sẵn"]:not(:disabled)');
  await see('Mẫu đã phát xong');
  await click('Lưu đánh giá');
  await see('Đã lưu đánh giá trên thiết bị.');
  await viewport(1440, 1000);
  await rpc('Page.reload');
  await see('Audio Lab');
  await value('document.fonts.ready');
  await value('window.scrollTo(0, 0)');
  await image('audio-lab-1440');

  await go(dev + 'question-lab.html', 'Question Lab');
  await click('Generate candidates');
  await see('97 validated');
  await click('Run Quick 10');
  await see('10 of 10 selected');
  await value(`(() => {
    const create = URL.createObjectURL;
    const click = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = blob => {
      if (blob.type === 'application/json') window.questionExport = blob.text();
      return create.call(URL, blob);
    };
    HTMLAnchorElement.prototype.click = function () { if (!this.download.endsWith('.json')) click.call(this); };
  })()`);
  await click('Export validated JSON');
  const exported = JSON.parse(await value('window.questionExport'));
  assert.equal(exported.source, 'synthetic-question-lab');
  assert.equal(exported.questions.length, 97);
  assert.ok(exported.questions.every(row => row.origin === 'fixture' && row.status === 'draft'));
  await bounds(1440);
  await image('question-lab-desktop', questionScreenshotDir);
  await choose('select[name=lesson]', 'qa-contracts');
  await choose('select[name=exercise]', 'listen-and-count');
  await choose('select[name=scenario]', 'duplicate');
  await click('Generate candidates');
  await see('DUPLICATE_CONTENT');
  assert.ok(await value('Array.from(document.querySelectorAll("button")).find(button => button.textContent === "Export validated JSON").disabled'));
  await viewport(390, 930, true);
  await bounds(390);
  await value('window.scrollTo(0, 0)');
  await image('question-lab-mobile', questionScreenshotDir);
  await viewport(1440, 1000);

  const staff = dev + 'management-lab.html#';
  await go(staff + '/admin', 'Organization overview');
  await see('Synthetic data');
  await image('admin-overview-1440', staffScreenshotDir);
  await click('Students', '.staff-nav a');
  await see('1–8 of 12');
  await image('admin-roster-1440', staffScreenshotDir);
  await click('Next');
  await see('9–12 of 12');
  await fill('input[type=search]', '12');
  await waitFor('document.querySelector("tbody")?.innerText.includes("Demo learner 12")', 'filtered roster');
  await choose('.table-controls label:last-child select', 'active');
  await see('No records match your filters.');
  await choose('.table-controls label:last-child select', '');
  await fill('input[type=search]', '');
  await value('document.querySelector("th button").click()');
  await waitFor('Boolean(document.querySelector("th[aria-sort=ascending]"))', 'ascending sort');
  await value('document.querySelector("th button").click()');
  await waitFor('document.querySelector("tbody tr").innerText.includes("Demo learner 12")', 'descending sort');
  await click('Add student');
  await fill('dialog input[name=name]', '   ');
  await click('Create student');
  await see('Student name must contain');
  await fill('dialog input[name=name]', 'Demo learner 01');
  await click('Create student');
  await waitFor('!document.querySelector("dialog")', 'student form closed');
  await fill('input[type=search]', 'Demo learner 01');
  await waitFor('document.querySelectorAll("tbody tr").length === 2', 'duplicate names with separate IDs');
  const newStudentLink = await value('Array.from(document.querySelectorAll("tbody a")).find(a => !a.href.endsWith("learner-01")).href');
  await go(newStudentLink, 'Current placement');
  await click('Edit student');
  await fill('dialog input[name=name]', 'Demo learner QA');
  await click('Save student');
  await see('Demo learner QA');
  await click('Assign to class');
  await choose('dialog select[name=classId]', 'class-01');
  await click('Confirm enrollment');
  await see('Transfer student');
  await click('Transfer student');
  await choose('dialog select[name=classId]', 'class-02');
  await click('Confirm transfer');
  await see('Cedar Afternoon');
  await waitFor('document.querySelectorAll("tbody tr").length === 2', 'preserved enrollment history');
  await click('Classes', '.staff-nav a');
  await click('Add class');
  await fill('dialog input[name=name]', 'Elm Review Class');
  await fill('dialog input[name=code]', 'ELM-05');
  await click('Create class');
  await see('Elm Review Class');
  await click('Elm Review Class', 'tbody a');
  await click('Assign teacher');
  await choose('dialog select[name=teacherId]', 'teacher-01');
  await click('Confirm assignment');
  await see('Demo teacher A');

  await click('Curriculum', '.staff-nav a');
  await click('New lesson draft');
  await fill('dialog input[name=title]', 'QA synthetic lesson');
  await fill('dialog input[name=slug]', 'qa-synthetic-lesson');
  await fill('dialog input[name=order]', '51');
  await fill('dialog textarea[name=summary]', 'Sample editorial workflow.');
  await choose('dialog select[name=unit]', 'unit-01');
  await click('Create draft');
  await see('QA synthetic lesson');
  await click('QA synthetic lesson', 'tbody a');
  await click('Edit draft');
  await fill('dialog input[name=objective]', 'Recognize the letter E.');
  await fill('dialog input[name=glyph]', 'E');
  await fill('dialog input[name=word]', 'egg');
  await click('Save draft');
  await see('Recognize the letter E.');
  await click('Send to review'); await click('Confirm', 'dialog button');
  await see('Publish in preview');
  await click('Publish in preview'); await click('Confirm', 'dialog button');
  await see('Create new version');
  await go(staff + '/student-catalog', 'Published lessons');
  await see('QA synthetic lesson');
  assert.ok(await value('!document.querySelector(".staff-nav") && !document.body.innerText.includes("My Classroom")'));
  await click('QA synthetic lesson', '.record-link');
  await see('Recognize the letter E.');
  await go(staff + '/student-catalog/courses/first-english-adventures/units/everyday-english/lessons/my-classroom', 'This lesson is unavailable.');
  await go(staff + '/admin/questions', 'Filter questions');
  await choose('.table-controls label:nth-of-type(3) select', 'listen');
  await see('Listen and choose the word.');
  assert.equal(await value('document.querySelectorAll("tbody tr").length'), 1);
  await click('Listen and choose the word.', 'tbody button');
  await see('Moon (expected)');

  await click('Open Teacher preview');
  await see('Teacher overview');
  await see('Elm Review Class');
  assert.ok(await value('!document.body.innerText.includes("Willow Workshop")'));
  await image('teacher-overview-1440', staffScreenshotDir);
  await go(staff + '/teacher/classes/class-03', 'Class unavailable');
  await go(staff + '/teacher/students/learner-09', 'Student unavailable');
  await click('Assignments', '.staff-nav a');
  await see('Assign a published lesson');
  await choose('select[name=class]', 'class-01');
  const publishedOption = await value('Array.from(document.querySelectorAll("select[name=lesson] option")).find(o=>o.textContent.includes("QA synthetic lesson")).value');
  await choose('select[name=lesson]', publishedOption);
  await click('Assign lesson', 'form button');
  await waitFor('document.querySelector("tbody")?.innerText.includes("QA synthetic lesson")', 'new published lesson available to teacher');
  await go(staff + '/teacher/students/learner-01', 'No learning results available.');
  await fill('textarea[name=comment]', 'Synthetic browser test note');
  await click('Add comment');
  await see('Synthetic browser test note');
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width, 950, width <= 390);
    await go(staff + '/admin/students', 'Manage learner profiles');
    await bounds(width);
    if (width === 390) {
      await image('admin-roster-390', staffScreenshotDir);
      await touch('.staff-menu');
      await waitFor('document.querySelector(".staff-menu").getAttribute("aria-expanded") === "true"', 'mobile staff navigation');
    }
    await go(staff + '/teacher', 'Teacher overview');
    await bounds(width);
    if (width === 390) await image('teacher-overview-390', staffScreenshotDir);
  }

  await exerciseBrowser({ dev, rpc, value, waitFor, go, viewport, click, fill, choose, enter, touch, image, bounds, requests });
  await practiceBrowser({ production, dev, lesson, rpc, value, waitFor, go, see, viewport, click, fill, choose, enter, image, bounds });
  await assignmentsBrowser({ production, dev, lesson, rpc, value, waitFor, go, see, viewport, click, fill, choose, image, bounds });
  await alphabetIslandBrowser({ production, dev, rpc, value, waitFor, go, see, viewport, click, choose, touch, image, bounds });
  await numberExpressBrowser({ production, dev, rpc, value, waitFor, go, see, viewport, click, choose, fill, image, bounds });
  await studioBrowser({ production, dev, rpc, value, waitFor, go, see, viewport, click, choose, fill, image, bounds, enter, touch });
  await colorWorldsBrowser({ production, dev, rpc, value, waitFor, go, see, viewport, click, fill, choose, image, bounds, enter, touch });
  await go(dev + 'learning-lab.html', 'Learning Worlds');
  await waitFor('document.querySelectorAll(".review-world-card").length === 5', 'five lesson cards');
  for (const width of [1440, 390]) {
    await viewport(width, 920, width === 390);
    await waitFor('[...document.images].every(img => img.complete && img.naturalWidth)', 'lesson covers loaded');
    await bounds(width);
    assert.equal(await value('document.querySelectorAll(".review-world-card").length'), 5);
    assert.ok(await value('!(/Alphabet Warm-up|Start learning|Teacher review|Rewards/.test(document.body.innerText))'));
    await image('clean-home-' + width);
  }
  await value('sessionStorage.removeItem("mirona-v2:active-profile")');
  await rpc('Page.reload');
  await see('Choose a lesson to practise on this device.');
  await waitFor('Boolean(document.querySelector(\'.review-world-card[href="#/review/butterfly-garden"]\'))', 'Garden card');
  await value('document.querySelector(\'.review-world-card[href="#/review/butterfly-garden"]\').click()');
  await click('Paint the Butterfly5 activities · Start', '.studio-challenges button');
  await see('Who’s practising?');
  await image('clean-local-profile');
  await fill('#practice-nickname', 'Garden Explorer');
  await click('Continue to the activity');
  await see('How to Play');
  await click('Let’s Play', 'dialog[open] button');
  await see('Activity 1 of 5');
  assert.ok(await value('location.hash.startsWith("#/review/butterfly-garden?view=paint")'));
  await image('clean-home-first-activity');
  const paint = await value(`Promise.all([import('/services/practice-storage.ts'), import('/content/color-worlds.ts')])
    .then(async ([storage, content]) => {
      const profileId = 'butterfly-garden-review.' + sessionStorage.getItem('mirona-v2:active-profile');
      const saved = await storage.practiceStorage(content.butterflyGarden.localContext, 'lab').list(profileId);
      return saved.items[0]?.session.header.questions[0].task.colors;
    })`);
  for (const [region, color] of Object.entries(paint)) {
    for (const control of ['pick-' + color, 'place-' + region]) {
      const selector = JSON.stringify('.journey .exercise-game [data-control="' + control + '"]');
      await waitFor('Boolean(document.querySelector(' + selector + '))', control);
      await value('document.querySelector(' + selector + ').dispatchEvent(new MouseEvent("click",{bubbles:true}))');
    }
  }
  await click('Check answer');
  await click('Next activity');
  await see('Activity 2 of 5');
  const authFixture = await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.origin === ${JSON.stringify(new URL(dev).origin)} && location.pathname.endsWith('/management.html')) {
      const fetchConfig = window.fetch.bind(window);
      window.fetch = (input, options) => String(input).endsWith('/auth-config.json') ?
        Promise.resolve(new Response(null, {status: 404})) : fetchConfig(input, options);
    }
  ` });
  await go(dev + 'management.html', 'Teacher Login');
  await rpc('Page.removeScriptToEvaluateOnNewDocument', { identifier: authFixture.identifier });
  assert.ok(await value('!(/Demo learner|Synthetic data|Assignment Lab/.test(document.body.innerText))'));
  await image('clean-teacher-sign-in');
  await go(dev + 'management-lab.html#/teacher', 'Synthetic data');
  await betaBrowser({ beta: school, rpc, value, waitFor, go, see, viewport, click, choose, fill, image, bounds });
  assert.ok(missingBetaConfigResponses.length > 0, 'Beta tested school sign-in with no runtime configuration file');
  await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.pathname.endsWith('/auth.html')) {
      const original = window.fetch.bind(window);
      const isolated = location.hash !== '#unavailable';
      window.fetch = (input, options) => {
        if (String(input).endsWith('/auth-config.json')) return Promise.resolve(new Response(JSON.stringify(isolated ? {
          environment: 'local', url: 'http://127.0.0.1:45531', publishableKey: 'sb_publishable_fixture'
        } : {
          environment: 'production', url: 'https://example.test', publishableKey: 'sb_publishable_fixture'
        }), { headers: { 'Content-Type': 'application/json' } }));
        if (isolated && String(input).endsWith('/rest/v1/rpc/environment')) return Promise.resolve(
          new Response(JSON.stringify('local'), { headers: { 'Content-Type': 'application/json' } }));
        return original(input, options);
      };
    }
  ` });
  await go(school + 'auth.html#unavailable', 'School sign-in is temporarily unavailable.');
  await viewport(390, 850, true);
  await bounds(390);
  assert.ok(await value('!document.querySelector("input[type=password]")'));
  await go(school + 'auth.html?staff-fixture=ready#teacher', 'Teacher sign-in');
  await bounds(390);
  await click('Forgot password?');
  await see('Reset your password');
  await click('Back to sign-in');
  await click('Administrator', '.auth-role button');
  await see('Administrator sign-in');

  for (const mount of ['/', '/learning-check/']) {
    const prefix = base + mount;
    const route = prefix + 'learning-lab.html#' + lesson + '/explore';
    await go(route, 'A is for apple');
    await rpc('Page.reload');
    await see('A is for apple');
    await bounds(390);
    await go(prefix + 'learning-lab.html#/profile', 'Learning profiles');
    assert.ok(await value('[...document.querySelectorAll("a")].some(link => link.textContent === "School sign-in" && link.href === ' + JSON.stringify(prefix + '#student') + ')'));
  }

  await rpc('Page.navigate', { url: school + 'auth.html#student' });
  await waitFor('location.href === ' + JSON.stringify(school + '#student'), 'student entry redirect');
  await see('Hello, Another learner!');

  const privateEntries = await Promise.all(['review.html', 'audio-lab.html', 'question-lab.html', 'exercise-playground.html', 'practice-lab.html', 'learning-lab.html', 'management-lab.html', 'teaching-materials/', 'features/preview/Workshops.tsx', 'auth-config.json']
    .map(name => fetch(school + name).then(response => response.status)));
  assert.ok(privateEntries.every(status => status === 404));
  await verifyPages(join(tmp, 'beta'));
  assert.ok([...requests].every(url => url.startsWith(base) || url.startsWith(dev) ||
    url.startsWith('blob:' + base + '/') || url.startsWith('blob:' + dev) || url.startsWith('data:')), 'Unexpected external request');
  assert.deepEqual(errors, []);
  console.log('PASS: Chrome, four widths, Pages base, Question Lab, reload and recovery, audio, Admin/Teacher workflows, and standalone release exclusions.');
} finally {
  ws?.close();
  child.kill();
  server.close();
}
