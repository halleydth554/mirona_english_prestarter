import { selectOption } from '../../../frontend/tests/chrome-select.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { totp } from '../local/totp.mjs';

const origin = 'http://127.0.0.1:4282';
const review = process.argv.includes('--review');
const output = resolve(review ? 'docs/design-review/phase-6d3' : 'docs/design-review/phase-6d2');
const chrome = process.env.MIRONA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const fixture = JSON.parse(await readFile('.local/local-fixture.json', 'utf8'));
const config = JSON.parse(await readFile('frontend/auth-config.json', 'utf8'));
assert.equal(config.url, 'http://127.0.0.1:45431');
assert.equal(config.webOrigin, origin);
await mkdir(output, { recursive: true });
const scratch = await mkdtemp(join(tmpdir(), 'mirona-local-browser-'));
const running = new Set();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function browser(name, width = 1260) {
  const profile = join(scratch, name);
  const args = ['--headless=new', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'];
  if (process.env.MIRONA_BROWSER_NO_SANDBOX === '1') args.unshift('--no-sandbox');
  const child = spawn(chrome, args, { stdio: 'ignore', windowsHide: true });
  let failure;
  child.on('error', error => { failure = error.code; });
  running.add(child);
  child.once('exit', () => running.delete(child));
  let page;
  for (let retry = 0; retry < 80 && !page; retry++) {
    assert.ok(!failure, 'Chrome startup failed.');
    try {
      const [port] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      page = targets.find(target => target.type === 'page');
    } catch { await pause(200); }
  }
  assert.ok(page, 'Chrome DevTools endpoint unavailable for ' + name);
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('Chrome WebSocket failed.')), { once: true });
  });
  let serial = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const event = JSON.parse(data);
    const call = pending.get(event.id);
    if (call) {
      pending.delete(event.id); clearTimeout(call.timer);
      if (event.error) call.reject(new Error('Chrome command failed.'));
      else call.resolve(event.result);
    }
  });
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('Chrome timed out: ' + method)); }, 9000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function value(expression) {
    const response = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!response.exceptionDetails, 'Could not evaluate browser control.');
    return response.result.value;
  }
  async function wait(expression, label) {
    for (let time = 0; time < 100; time++) {
      if (await value(expression)) return;
      await pause(140);
    }
    throw new Error('Missing browser state: ' + name + ' ' + label);
  }
  const see = text => wait('document.body?.innerText.includes(' + JSON.stringify(text) + ')', text);
  async function go(url, label) { await call('Page.navigate', { url }); await see(label); }
  async function fill(selector, text) {
    const query = 'document.querySelector(' + JSON.stringify(selector) + ')';
    await wait('!!' + query, selector);
    await value('(() => { const input=' + query + '; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")' +
      '.set.call(input,' + JSON.stringify(text) + '); input.dispatchEvent(new Event("input",{bubbles:true})); })()');
  }
  async function click(label, selector = 'button,a,summary') {
    const query = '[...document.querySelectorAll(' + JSON.stringify(selector) + ')].find(e=>!e.disabled&&e.getClientRects().length&&e.textContent.trim()===' + JSON.stringify(label) + ')';
    await wait('!!(' + query + ')', label);
    await value('(' + query + ').click()');
  }
  async function picture(name) {
    if (process.env.MIRONA_V2_NO_SCREENSHOTS === '1') return;
    const image = await call('Page.captureScreenshot', { format: 'png', fromSurface: true });
    await writeFile(join(output, name + '.png'), Buffer.from(image.data, 'base64'));
  }
  async function close() {
    const closed = once(child, 'exit');
    await call('Browser.close').catch(() => {});
    await closed;
    socket.close();
  }
  await call('Page.enable');
  await call('Network.enable');
  await call('Emulation.setDeviceMetricsOverride', { width, height: 860, mobile: width < 500, deviceScaleFactor: 1 });
  return { value, see, wait, go, fill, click, picture, close, call };
}

async function staff(browser, role, credentials) {
  await browser.go(origin + '/management.html#' + role, 'Use the account issued by your school.');
  await browser.fill('input[name=email]', credentials.email);
  await browser.fill('input[name=password]', credentials.password);
  await browser.click('Sign in');
}

try {
  const admin = await browser('admin');
  await staff(admin, 'admin', fixture.admin);
  await admin.see('Administrator verification');
  await admin.fill('input[name=totp]', totp(fixture.adminTotp));
  await admin.click('Verify code');
  await admin.see('Administrator workspace');
  if (review) {
    await admin.click('Teachers');
    await admin.wait('document.querySelector(".live-staff-table tbody tr") !== null', 'teacher directory loads through Supabase');
    await admin.click('Classes');
    await admin.see('Class management');
    await admin.wait('[...document.querySelector(".beta-workspace select").options].some(option => option.text === "G1 01")', 'local class choices loaded');
    const groupName = 'Review browser class';
    const groupOption = '[...document.querySelector(".beta-workspace select").options].find(option => option.text === ' + JSON.stringify(groupName) + ')';
    if (!await admin.value('!!(' + groupOption + ')')) {
      await admin.click('Create class', 'summary');
      await admin.fill('input[name=title]', groupName);
      await admin.fill('form:has(input[name=title]) input[name=code]', 'RV-BROWSER');
      await admin.click('Create class', 'button');
      await admin.see('Class created.');
    }
    await admin.wait('!!(' + groupOption + ')', 'review class selected');
    await admin.click('Students');
    await admin.wait('!!(' + groupOption + ')', 'student class choices loaded');
    await admin.value('(() => { const select=document.querySelector(".beta-workspace select"); select.value=(' +
      groupOption + ').value; select.dispatchEvent(new Event("change",{bubbles:true})); })()');
    await admin.wait('document.querySelector(".beta-panel h2")?.textContent === ' + JSON.stringify(groupName), 'review class roster');
    await admin.see('Add learner');
    if (!await admin.value('document.body.innerText.includes("Review Browser Learner")')) {
      await admin.click('Add learner', 'summary');
      await admin.fill('input[name=name]', 'Review Browser Learner');
      await admin.fill('form:has(input[name=name]) input[name=code]', 'RV-LEARNER');
      await admin.click('Add learner', 'button');
      await admin.see('Review Browser Learner');
    }
    await admin.picture('admin-local-class');
  } else {
    await admin.picture('admin-after-mfa');
  }
  await admin.close();

  const teacher = await browser('teacher');
  await staff(teacher, 'teacher', fixture.teacher);
  await teacher.see('Teacher workspace');
  await teacher.click('My Class');
  await teacher.see('Student 07');
  assert.equal(await teacher.value('document.querySelector(".beta-workspace select").options.length'), 1);
  await teacher.picture('teacher-roster');
  if (review) {
    await teacher.click('Assignments');
    for (let i = 0; i < 5; i++) {
      const lessons = 'document.querySelector(".beta-panel select")';
      await teacher.wait(lessons + '?.options.length===5', 'five review lessons in builder');
      const activeLesson = await teacher.value(lessons + '.options[' + i + '].value');
      await selectOption(teacher.call, teacher.value, '.beta-panel select', i);
      await teacher.wait('document.querySelector(".beta-panel fieldset[data-lesson]")?.dataset.lesson === ' +
        JSON.stringify(activeLesson), 'assignment configuration for the selected lesson');
      if (!(await teacher.value('[...document.querySelectorAll("[data-lesson] > fieldset legend")].some(legend => legend.textContent.startsWith("Challenge "))'))) {
        await teacher.click('Add challenge');
        await teacher.wait('!!document.querySelector(".assignment-bank-picker, [data-lesson] input[name=question-count]")', 'challenge form visible');
      }
      if (await teacher.value('!!document.querySelector(".assignment-bank-picker") && '
        + '!document.querySelector(".assignment-bank-picker input:checked")')) {
        await teacher.wait('!!document.querySelector(".assignment-bank-picker input[type=checkbox]")', 'bank question visible');
        await teacher.value('document.querySelector(".assignment-bank-picker input[type=checkbox]").click()');
      }
      const revisionValue = 'Number(document.querySelector(".beta-panel details li")?.textContent.match(/Version ([0-9]+)/)?.[1] ?? 0)';
      if (i === 0) {
        await teacher.click('Preview as student');
        await teacher.picture('teacher-assignment-builder');
        const beforeDraft = await teacher.value(revisionValue);
        await teacher.click('Save Draft');
        await teacher.wait(revisionValue + '===' + (beforeDraft + 1) +
          ' && document.querySelector(".beta-panel details li")?.textContent.includes("Draft")', 'draft saved');
      }
      const latestRevision = await teacher.value(revisionValue);
      await teacher.click('Publish Changes');
      await teacher.wait(revisionValue + '===' + (latestRevision + 1) +
        ' && document.querySelector(".beta-panel details li")?.textContent.includes("Published")',
      'published version in history, lesson ' + (i + 1)).catch(async error => {
        const notice = await teacher.value('document.querySelector(".beta-panel [role=alert]")?.textContent');
        throw new Error(error.message + (notice ? '. ' + notice : ''));
      });
    }
    await teacher.click('My Class');
    await teacher.see('Student 07');
  }
  const issued = async index => {
    const row = '.beta-reading > li:nth-child(' + index + ')';
    await teacher.click('Device access', row + ' summary');
    await teacher.click('Create private activation link', row + ' button');
    await teacher.wait('!!document.querySelector(' + JSON.stringify(row + ' .auth-codes input') + ')', 'private link issued');
    const url = await teacher.value('document.querySelector(' + JSON.stringify(row + ' .auth-codes input') + ').value');
    assert.ok(new URL(url).origin === origin && new URL(url).pathname === '/' && /#activate\/[a-f0-9]{64}$/.test(url), 'Unexpected private link target.');
    return url;
  };

  let student = await browser('student-01', 390);
  await student.go(origin + '/', 'Ready to learn?');
  await student.click('Basic Practice');
  await student.wait('!document.querySelector("fieldset")?.disabled && document.querySelector("select")?.selectedOptions[0]?.text==="G1 01"', 'public login classes');
  await student.picture('student-login-mobile');
  await student.fill('input[name=name]', '  Student   01 ');
  await student.value('document.querySelector(".student-entry form").requestSubmit()');
  await student.see('Hello, Student 01!');
  await student.click('Open lesson', '.beta-worlds article:first-child a');
  await student.see(review ? 'Explore A–Z' : 'A is for apple');
  await student.call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await student.see('You\u2019re offline.');
  await student.see(review ? 'Explore A–Z' : 'A is for apple');
  await student.call('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const firstLink = await issued(1);
  await student.go(firstLink, 'Set up this device');
  await student.click('Open schoolwork');
  await student.see('Hello, Student 01!');
  await student.see('My Learning Worlds');
  await student.close();
  student = await browser('student-01', 390);
  await student.go(origin + '/', 'My Learning Worlds');
  await student.see('Hello, Student 01!');
  assert.ok(await student.value('!document.querySelector(".beta-welcome button")'));
  await student.picture('trusted-home-after-restart');
  await student.go(firstLink, 'Set up this device');
  await student.click('Open schoolwork');
  await student.see('This link could not be opened.');
  await student.see('Hello, Student 01!');
  await student.call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await student.see('You\u2019re offline.');
  assert.ok(await student.value('!document.body.innerText.includes("Hello, Student 01!")'), 'Offline mode kept a private view.');
  await student.call('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await student.see('Hello, Student 01!');
  if (review) {
    await student.wait('document.querySelectorAll(".beta-worlds article").length===5', 'five worlds');
    await student.picture('student-homepage');
    for (let i = 1; i <= 5; i++) {
      await student.click('Open lesson', '.beta-worlds article:nth-child(' + i + ') a');
      await student.click('Start Challenge', '.beta-panel button');
      await student.see('How to Play');
      await student.click('Let’s Play', '.game-tutorial button');
      await student.see('Question 1 of 1');
      if (i === 1) { await student.call('Page.reload'); await student.click('Continue learning', '.beta-panel button'); }
      await student.wait('document.querySelectorAll(".beta-assigned-practice .choice-board button").length>0', 'question choices loaded');
      const choices = await student.value('document.querySelectorAll(".beta-assigned-practice .choice-board button").length');
      for (let option = 0; option < choices; option++) {
        const panel = 'document.querySelector(".beta-assigned-practice")';
        await student.wait('!' + panel + '?.querySelector("fieldset")?.disabled', 'answer controls ready');
        await student.value(panel + '.querySelectorAll(".choice-board button")[' + option + '].click()');
        await student.click('Check answer');
        await student.wait('' + panel + '?.textContent.includes("Practice complete!") || ' +
          '(!!' + panel + '?.querySelector("fieldset") && !' + panel + '.querySelector("fieldset").disabled && !' +
          panel + '.querySelector(".choice-board [aria-pressed=true]"))', 'server saved answer');
        if (await student.value(panel + '.textContent.includes("Practice complete!")')) break;
      }
      await student.see('Practice complete!');
      await student.click('Back to My Learning Worlds');
    }
    await teacher.click('Student Results');
    await teacher.see('Completed');
    await teacher.see('Rainbow Safari');
    await teacher.picture('teacher-results');
    await teacher.click('My Class');
    await teacher.see('Student 07');
  } else {
    await student.click('Open lesson', '.beta-worlds article:nth-child(2) a');
    await student.see('One, two, three');
    await student.click('Back to My Learning Worlds');
    await student.click('Open lesson', '.beta-worlds article:nth-child(3) a');
    await student.see('This is red');
  }
  const other = await browser('student-02', 390);
  await other.go(await issued(2), 'Set up this device');
  await other.value('document.querySelector(".student-entry input[type=checkbox]").click()');
  await other.click('Open schoolwork');
  await other.see('Hello, Student 02!');
  assert.ok(await other.value('!document.body.innerText.includes("Hello, Student 01!")'));
  await other.close();
  const fresh = await browser('student-02', 390);
  await fresh.go(origin + '/', 'Ready to learn?');
  await fresh.wait('!document.querySelector("fieldset")?.disabled && !!document.querySelector("select option[value]:checked")', 'session not remembered');
  await fresh.close();

  await student.close();
  await teacher.close();
  console.log('PASS two separate Chrome profiles for Teacher and Student, separate Student 02 and Admin, MFA, offline Basic Explore, and remembered/non-remembered browser restart.');
  if (review) console.log('PASS Admin creates roster, Teacher publishes, and Student completes assigned practice from all five review lessons.');
} finally {
  for (const child of running) child.kill();
}
