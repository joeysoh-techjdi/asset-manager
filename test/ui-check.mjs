// Browser test of the web UI: the version from before the Playwright tests,
// kept as a backup. `npm run test:ui` runs test/ui/*.ui.ts instead; this file
// still works, and needs no Playwright browser download.
//
// Starts the built app (dist/main.js) on a free port with an in-memory
// database, opens it in a headless Edge or Chrome driven over the DevTools
// protocol, and checks the dialog: validation, the Save button, API errors,
// version conflicts on update and delete, delete, and HTML escaping.
//
//   npm run build && node test/ui-check.mjs
//   node test/ui-check.mjs          runs against the current dist/
//
// Environment:
//   BROWSER_PATH    a Chromium-based browser to use instead of Edge/Chrome
//   UI_SCREENSHOTS  a folder to save screenshots of a few states into
//
// Nothing to install: it uses Node's built-in fetch and WebSocket.

import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const projectDir = join(import.meta.dirname, '..');
const mainJs = join(projectDir, 'dist', 'main.js');
const shotsDir = process.env.UI_SCREENSHOTS;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const EMPTY_ROW = 'No assets yet. Click Add new to add one.';

// ------------------------------------------------------------ setup

function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA &&
      join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ];
  return candidates.find((path) => path && existsSync(path));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitUntil(condition, label, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      if (await condition()) return;
    } catch {
      // not ready yet
    }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/** A DevTools protocol connection over a WebSocket. */
async function connect(url) {
  const ws = new WebSocket(url);
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    const waiter = msg.id && pending.get(msg.id);
    if (!waiter) return;
    pending.delete(msg.id);
    if (msg.error) waiter.reject(new Error(JSON.stringify(msg.error)));
    else waiter.resolve(msg.result);
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  return {
    // Arrow functions, so `send` can be passed around on its own.
    send: (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      }),
    close: () => ws.close(),
  };
}

// ------------------------------------------------------------ checks

let failures = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${label}` +
      (ok
        ? ''
        : `\n      expected ${JSON.stringify(expected)}` +
          `\n      actual   ${JSON.stringify(actual)}`),
  );
}

async function runChecks(appUrl, send) {
  async function evaluate(expression) {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(
        'Page error: ' +
          (r.exceptionDetails.exception?.description ??
            r.exceptionDetails.text),
      );
    }
    return r.result.value;
  }
  const waitFor = (expression, label, timeout = 5000) =>
    waitUntil(() => evaluate(expression), label, timeout);
  async function shot(name) {
    if (!shotsDir) return;
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(shotsDir, `${name}.png`), Buffer.from(data, 'base64'));
  }
  /** Calls the API from outside the page, as "someone else". */
  async function api(method, path, body) {
    const res = await fetch(appUrl + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    return {
      status: res.status,
      body: res.status === 204 ? null : await res.json(),
    };
  }
  async function pressKey(key, code, keyCode, text) {
    const event = { key, code, windowsVirtualKeyCode: keyCode, text };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  }
  const openAdd = async () => {
    await evaluate(`$('add-button').click()`);
    await waitFor(
      `$('asset-dialog').open && $('categoryId').options.length > 1`,
      'add dialog',
    );
  };
  const openEdit = async (rowIndex = 0) => {
    await evaluate(
      `__calls.length = 0; document.querySelectorAll('#assets-body tr')[${rowIndex}].querySelector('button').click()`,
    );
    await waitFor(
      `$('asset-dialog').open && $('dialog-title').textContent === 'Edit asset' && $('serialNumber').value !== ''`,
      'edit dialog',
    );
  };
  const clickDelete = (rowIndex = 0) =>
    evaluate(
      `__calls.length = 0; document.querySelectorAll('#assets-body tr')[${rowIndex}].querySelectorAll('button')[1].click()`,
    );
  const save = () => evaluate(`$('save-button').click()`);
  const saveDisabled = () => evaluate(`$('save-button').disabled`);

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1100,
    height: 680,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.navigate', { url: appUrl + '/' });
  await waitFor(
    `document.readyState === 'complete' && document.querySelector('#assets-body td') && document.querySelector('#assets-body td').textContent !== 'Loading…'`,
    'page load',
  );

  // Helpers inside the page. fetch is wrapped to record what the page sends.
  await evaluate(`(() => {
    window.confirm = () => true;
    window.__calls = [];
    const realFetch = window.fetch.bind(window);
    window.fetch = (url, opts = {}) => {
      __calls.push({ method: opts.method || 'GET', url, body: opts.body });
      return realFetch(url, opts);
    };
    window.$ = (id) => document.getElementById(id);
    window.setField = (name, value) => {
      const f = $(name);
      f.value = value;
      f.dispatchEvent(new Event('input', { bubbles: true }));
      f.dispatchEvent(new Event('change', { bubbles: true }));
    };
    window.errors = () => Object.fromEntries(
      ['serialNumber', 'categoryId', 'brand', 'holder', 'description']
        .map((n) => [n, $(n + '-error').hidden ? null : $(n + '-error').textContent]));
    window.writes = () => __calls.filter((c) => c.method !== 'GET').map((c) => c.method + ' ' + c.url);
    window.lastWrite = () => __calls.filter((c) => c.method !== 'GET').at(-1);
    window.rows = () => [...document.querySelectorAll('#assets-body tr')]
      .map((tr) => [...tr.cells].slice(0, 6).map((td) => td.textContent));
    return true;
  })()`);

  // --- Empty state
  check('empty table shows the "No assets yet" row', await evaluate(`rows()`), [
    [EMPTY_ROW],
  ]);

  // Where the assets can be: locations 1 and 2, and employee 1. The dialog
  // loads them each time it opens.
  for (const [path, body] of [
    ['/locations', { description: 'HQ Floor 2' }],
    ['/locations', { description: 'HQ Floor 3' }],
    ['/employees', { name: 'Grace Okafor' }],
  ]) {
    await api('POST', path, body);
  }

  // --- Add dialog, everything empty
  await openAdd();
  check(
    'add: title is "Add asset"',
    await evaluate(`$('dialog-title').textContent`),
    'Add asset',
  );
  check('add: Save is enabled from the start', await saveDisabled(), false);
  check(
    'add: category drop-down lists the defaults',
    await evaluate(`[...$('categoryId').options].map((o) => o.textContent)`),
    ['Select a category…', 'Desktop', 'Laptop', 'Monitor', 'Phone', 'Printer'],
  );
  check(
    'add: "Held by" lists the locations, then the employees',
    await evaluate(
      `[...$('holder').querySelectorAll('optgroup')].map((g) => [g.label, ...[...g.children].map((o) => o.value + ' ' + o.textContent)])`,
    ),
    [
      ['Locations', 'location:1 HQ Floor 2', 'location:2 HQ Floor 3'],
      ['Employees (on loan)', 'employee:1 Grace Okafor'],
    ],
  );
  await save();
  await sleep(250);
  check(
    'empty form: an error under every required field',
    await evaluate(`errors()`),
    {
      serialNumber: 'Serial number is required.',
      categoryId: 'Choose a category.',
      brand: 'Brand is required.',
      holder: 'Choose a location or an employee.',
      description: null,
    },
  );
  check('empty form: nothing sent to the API', await evaluate(`writes()`), []);
  check(
    'empty form: dialog stays open',
    await evaluate(`$('asset-dialog').open`),
    true,
  );
  check(
    'empty form: focus moves to the first invalid field',
    await evaluate(`document.activeElement.id`),
    'serialNumber',
  );
  check(
    'empty form: invalid fields marked aria-invalid',
    await evaluate(`$('brand').getAttribute('aria-invalid')`),
    'true',
  );
  await shot('1-empty-form-errors');

  // --- Spaces only count as empty; fixing a field clears its message as you type
  await evaluate(
    `setField('serialNumber', '   '); setField('categoryId', '1'); setField('brand', 'Dell'); setField('holder', 'location:1')`,
  );
  check(
    'typing clears the messages of fixed fields only',
    await evaluate(`errors()`),
    {
      serialNumber: 'Serial number is required.',
      categoryId: null,
      brand: null,
      holder: null,
      description: null,
    },
  );
  await save();
  await sleep(250);
  check(
    'spaces-only serial number: still blocked, nothing sent',
    await evaluate(`[errors().serialNumber, writes()]`),
    ['Serial number is required.', []],
  );

  // --- Valid save
  await evaluate(
    `setField('serialNumber', '  SN-UI-1 '); setField('description', 'Latitude 7440')`,
  );
  check(
    'fixing the serial number clears its message',
    await evaluate(`errors().serialNumber`),
    null,
  );
  await save();
  await waitFor(`!$('asset-dialog').open`, 'dialog closes after save');
  await waitFor(`rows().length === 1 && rows()[0].length === 6`, 'row appears');
  check('new row in the table (values trimmed)', await evaluate(`rows()`), [
    ['1', 'SN-UI-1', 'Laptop', 'Dell', 'HQ Floor 2', 'Latitude 7440'],
  ]);
  check('exactly one POST sent', await evaluate(`writes()`), [
    'POST /api/assets',
  ]);

  // --- API error shown in the dialog; Esc closes it
  await openAdd();
  await evaluate(
    `setField('serialNumber', 'SN-UI-1'); setField('categoryId', '3'); setField('brand', 'LG'); setField('holder', 'location:2')`,
  );
  await save();
  await waitFor(`!$('form-error').hidden`, 'API error shown');
  check(
    'duplicate: API message shown in the dialog',
    await evaluate(`$('form-error').textContent`),
    'Serial number SN-UI-1 already exists',
  );
  check(
    'duplicate: dialog stays open',
    await evaluate(`$('asset-dialog').open`),
    true,
  );
  await pressKey('Escape', 'Escape', 27);
  await waitFor(`!$('asset-dialog').open`, 'Esc closes dialog');
  check(
    'Esc closes the dialog',
    await evaluate(`$('asset-dialog').open`),
    false,
  );

  // --- Edit: Save stays disabled until something changes
  await openEdit();
  check(
    'edit: title and filled fields',
    await evaluate(
      `[$('dialog-title').textContent, $('categoryId').value, $('brand').value, $('holder').value, $('description').value]`,
    ),
    ['Edit asset', '1', 'Dell', 'location:1', 'Latitude 7440'],
  );
  check(
    'edit: Save starts disabled, with a tooltip',
    await evaluate(`[$('save-button').disabled, $('save-button').title]`),
    [true, 'Nothing to save: no field has changed'],
  );
  await shot('2-edit-nothing-changed');
  await save();
  await evaluate(`$('brand').focus()`);
  await pressKey('Enter', 'Enter', 13, '\r');
  await sleep(250);
  check(
    'edit: clicking Save or pressing Enter sends nothing while unchanged',
    await evaluate(`[writes(), $('asset-dialog').open]`),
    [[], true],
  );
  await evaluate(`setField('brand', 'Dell  ')`);
  check('edit: a trailing space is not a change', await saveDisabled(), true);
  await evaluate(`setField('brand', 'HP')`);
  check(
    'edit: changing a field enables Save',
    await evaluate(`[$('save-button').disabled, $('save-button').title]`),
    [false, ''],
  );
  await evaluate(`setField('brand', 'Dell')`);
  check(
    'edit: changing it back disables Save again',
    await saveDisabled(),
    true,
  );
  await evaluate(`setField('categoryId', '3')`);
  check(
    'edit: changing the category enables Save',
    await saveDisabled(),
    false,
  );
  await evaluate(
    `setField('categoryId', '1'); setField('holder', 'employee:1')`,
  );
  check(
    'edit: lending it to an employee enables Save',
    await saveDisabled(),
    false,
  );
  await evaluate(
    `setField('holder', 'location:1'); setField('description', '')`,
  );
  check(
    'edit: clearing the description is a change',
    await saveDisabled(),
    false,
  );
  await evaluate(`$('cancel-button').click()`);

  // --- Edit with a stale version
  await openEdit();
  const other = await api('PATCH', '/assets/1', {
    brand: 'Changed elsewhere',
    version: 1,
  });
  check(
    'someone else saves first (version 1 -> 2)',
    [other.status, other.body.version],
    [200, 2],
  );
  await evaluate(`setField('brand', 'My change')`);
  await save();
  await waitFor(`!$('form-error').hidden`, 'conflict message');
  check(
    'stale edit: PATCH carried version 1',
    await evaluate(`JSON.parse(lastWrite().body).version`),
    1,
  );
  check(
    'stale edit: conflict message shown',
    await evaluate(`$('form-error').textContent`),
    'Someone else changed this asset after you opened it, so your changes were not saved. Click Cancel, then Edit to load the latest version.',
  );
  check(
    'stale edit: dialog stays open',
    await evaluate(`$('asset-dialog').open`),
    true,
  );
  await waitFor(
    `rows()[0] && rows()[0][3] === 'Changed elsewhere'`,
    'table refreshed in background',
  );
  check(
    'stale edit: table refreshed with the other change',
    await evaluate(`rows()[0][3]`),
    'Changed elsewhere',
  );
  check(
    'stale edit: server kept the other change',
    (await api('GET', '/assets/1')).body.brand,
    'Changed elsewhere',
  );
  await shot('3-version-conflict');
  await evaluate(`$('cancel-button').click()`);

  // --- Open again: latest version loads, and the save goes through
  await openEdit();
  check(
    'reopened edit shows the latest data',
    await evaluate(`$('brand').value`),
    'Changed elsewhere',
  );
  await evaluate(
    `setField('brand', 'My change'); setField('holder', 'employee:1')`,
  );
  await save();
  await waitFor(`!$('asset-dialog').open`, 'dialog closes after edit');
  await waitFor(`rows()[0] && rows()[0][3] === 'My change'`, 'row updated');
  check('retry: PATCH body', await evaluate(`JSON.parse(lastWrite().body)`), {
    serialNumber: 'SN-UI-1',
    categoryId: 1,
    brand: 'My change',
    holderType: 'employee',
    holderId: 1,
    description: 'Latitude 7440',
    version: 2,
  });
  check(
    'retry: the row shows the employee, on loan',
    await evaluate(`rows()[0][4]`),
    'Grace Okafor (on loan)',
  );
  check(
    'retry: server is at version 3',
    (await api('GET', '/assets/1')).body.version,
    3,
  );

  // --- Edit: a blank required field is blocked; clearing the description is allowed
  await openEdit();
  await evaluate(`setField('brand', '  ')`);
  await save();
  await sleep(250);
  check(
    'edit with a blank brand: blocked, nothing sent',
    await evaluate(`[errors().brand, writes()]`),
    ['Brand is required.', []],
  );
  await evaluate(`setField('brand', 'Dell'); setField('description', '')`);
  await save();
  await waitFor(`!$('asset-dialog').open`, 'dialog closes');
  check(
    'cleared description is sent as null',
    await evaluate(`JSON.parse(lastWrite().body).description`),
    null,
  );
  await waitFor(
    `rows()[0] && rows()[0][5] === ''`,
    'description cleared in the table',
  );
  await shot('4-table');

  // --- Text with markup is shown as text, not HTML
  const markup = '<img src=x onerror="window.__xss=1">';
  const xss = await api('POST', '/assets', {
    serialNumber: 'SN-XSS',
    categoryId: 4,
    brand: markup,
    holderType: 'location',
    holderId: 1,
  });
  await evaluate(`loadAssets()`);
  await waitFor(`rows().length === 2`, 'second row');
  check(
    'markup in a value is shown as text',
    await evaluate(
      `[rows()[1][3], document.querySelector('#assets-body img'), window.__xss ?? null]`,
    ),
    [markup, null, null],
  );
  await api(
    'DELETE',
    `/assets/${xss.body.assetId}?version=${xss.body.version}`,
  );
  await evaluate(`loadAssets()`);
  await waitFor(`rows().length === 1`, 'one row again');

  // --- Delete with a stale version
  const loaded = (await api('GET', '/assets/1')).body;
  await api('PATCH', '/assets/1', {
    brand: 'Changed by someone else',
    version: loaded.version,
  });
  await clickDelete();
  await waitFor(`!$('page-error').hidden`, 'delete conflict message');
  check(
    'stale delete: DELETE carried the version the table showed',
    await evaluate(`writes()`),
    [`DELETE /api/assets/1?version=${loaded.version}`],
  );
  check(
    'stale delete: message says it has been updated',
    await evaluate(`$('page-error').textContent`),
    'Asset SN-UI-1 was not deleted: it has been updated by someone else since the table was loaded. The table now shows the latest version. Check it, then delete it again if you still want to.',
  );
  check(
    'stale delete: the row is still there, with the other change',
    await evaluate(`rows()[0][3]`),
    'Changed by someone else',
  );
  check(
    'stale delete: the server still has it',
    (await api('GET', '/assets/1')).status,
    200,
  );
  await shot('5-delete-conflict');

  // --- Delete again, now at the latest version
  await clickDelete();
  await waitFor(
    `rows()[0] && rows()[0][0] === ${JSON.stringify(EMPTY_ROW)}`,
    'row removed',
  );
  check(
    'delete: DELETE carried the latest version',
    await evaluate(`writes()`),
    [`DELETE /api/assets/1?version=${loaded.version + 1}`],
  );
  check(
    'delete: the message banner is cleared',
    await evaluate(`$('page-error').hidden`),
    true,
  );
  check(
    'delete: the asset is gone from the API',
    (await api('GET', '/assets/1')).status,
    404,
  );

  // --- Narrow screen: dialog with errors
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 760,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await openAdd();
  await save();
  await sleep(250);
  check(
    'narrow screen: errors shown',
    (await evaluate(`errors()`)).brand,
    'Brand is required.',
  );
  await shot('6-narrow-errors');
}

// ------------------------------------------------------------ main

const browserPath = findBrowser();
if (!browserPath) {
  console.error(
    'No Edge or Chrome found. Set BROWSER_PATH to a Chromium-based browser.',
  );
  process.exit(1);
}
if (!existsSync(mainJs)) {
  console.error(
    'dist/main.js not found. Run `npm run build` first, or use `npm run test:ui`.',
  );
  process.exit(1);
}
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const appPort = await freePort();
const appUrl = `http://localhost:${appPort}`;
const profileDir = mkdtempSync(join(tmpdir(), 'asset-ui-check-'));
let serverLog = '';
let server;
let browser;
let browserWs;
let page;

try {
  server = spawn(process.execPath, [mainJs], {
    cwd: projectDir,
    env: { ...process.env, PORT: String(appPort), DB_PATH: ':memory:' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => (serverLog += chunk));
  server.stderr.on('data', (chunk) => (serverLog += chunk));
  await waitUntil(
    async () => (await fetch(`${appUrl}/api/categories`)).ok,
    'the app to start',
  );

  browser = spawn(
    browserPath,
    [
      '--headless=new',
      '--remote-debugging-port=0', // the browser picks a port and writes it to DevToolsActivePort
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-gpu',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const portFile = join(profileDir, 'DevToolsActivePort');
  await waitUntil(
    () => readFileSync(portFile, 'utf8').includes('\n'),
    'the browser to start',
  );
  const [cdpPort, browserPathOnPort] = readFileSync(portFile, 'utf8')
    .split('\n')
    .map((line) => line.trim());
  browserWs = `ws://127.0.0.1:${cdpPort}${browserPathOnPort}`;
  let pageWs;
  await waitUntil(async () => {
    const targets = await (
      await fetch(`http://127.0.0.1:${cdpPort}/json/list`)
    ).json();
    pageWs = targets.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
    return Boolean(pageWs);
  }, 'a browser page');

  console.log(`App ${appUrl}, browser ${browserPath}\n`);
  page = await connect(pageWs);
  await runChecks(appUrl, page.send);
} catch (error) {
  failures++;
  console.error(`\nERROR  ${error.message}`);
  if (serverLog) console.error(`\n--- app output ---\n${serverLog}`);
} finally {
  page?.close();
  if (browserWs) {
    try {
      const browserConnection = await connect(browserWs);
      await browserConnection.send('Browser.close').catch(() => {});
      browserConnection.close();
    } catch {
      // already gone; killed below if not
    }
  }
  if (browser && browser.exitCode === null) {
    await Promise.race([
      new Promise((resolve) => browser.once('exit', resolve)),
      sleep(3000),
    ]);
    if (browser.exitCode === null) browser.kill();
  }
  server?.kill();
  rmSync(profileDir, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 200,
  });
}

console.log(`\n${failures === 0 ? 'ALL PASSED' : `${failures} FAILED`}`);
process.exitCode = failures === 0 ? 0 : 1;
