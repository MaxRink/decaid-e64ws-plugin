// Browser test of the setup assistant served by plugin.js, at phone and tablet
// widths in both themes. A small server stands in for Decaid: it routes the
// plugin endpoints, keeps the settings store, and reloads the plugin on save.
import {test, expect} from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../plugin.js', import.meta.url), 'utf8');
const FLEET = '91b412ee014f21c3bb2445430b6a3d77903334a1300ad84f1980ab2c5f53620b';
const base = '/api/v1/plugins/mahlkoenig-e64.reaplugin';

// The grinder as plugin fetch sees it: the fleet certificate and Owner password "right".
// `grinderOffline` makes it refuse the TCP connection instead, for the reachability test.
// `grinderCert` swaps in a certificate that is not the fleet one.
let grinderOffline = false, grinderCert = FLEET;
async function grinderFetch(url, init = {}) {
  if (grinderOffline) throw new Error('connect ECONNREFUSED 192.168.1.40:443');
  if (init.tlsPinSha256 !== grinderCert) throw new Error('HandshakeException');
  if (url.endsWith('/rest_api/ping')) return {ok: true, status: 200, headers: {get: () => null}, text: async () => 'expired'};
  const ok = JSON.parse(init.body || '{}').password === 'right';
  return {ok, status: ok ? 200 : 400, headers: {get: (name) => ok && name === 'authorization' ? 'Bearer t' : null}, text: async () => ''};
}

function decaid() {
  const store = {settings: {}, saves: []};
  let plugin;
  const reload = async () => {
    const sandbox = {setTimeout, clearTimeout, Promise, Map, Set, JSON, Object, Number, Array, Error, Date, Math, encodeURIComponent, btoa: globalThis.btoa, fetch: grinderFetch};
    vm.runInNewContext(`globalThis.createPlugin = (${source}\n);`, sandbox);
    plugin = sandbox.createPlugin({notify: () => {}, dismissNotification: () => {}, devices: {register: (definition) => Promise.resolve({deviceId: `plugin:mahlkoenig-e64.reaplugin:${definition.driverId}:${definition.instanceId}`})}});
    await plugin.onLoad({...store.settings, PopulateGrinderRecord: 'false'});
  };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let body = ''; for await (const chunk of req) body += chunk;
    const send = (status, value, type = 'application/json') => { res.writeHead(status, {'content-type': type}); res.end(typeof value === 'string' ? value : JSON.stringify(value)); };
    if (url.pathname === `${base}/settings`) {
      if (req.method === 'GET') {
        const visible = Object.fromEntries(Object.entries(store.settings).map(([key, value]) => [key, ['TokensJson', 'PasswordsJson'].includes(key) ? {isSet: true} : value]));
        return send(200, visible);
      }
      const update = JSON.parse(body);
      if (store.reject) return send(400, {error: store.reject});
      store.saves.push(update);
      for (const [key, value] of Object.entries(update)) if (!(value && typeof value === 'object' && value.isSet === true)) store.settings[key] = value;
      await reload();
      return send(200, {ok: true});
    }
    const endpoint = url.pathname.startsWith(`${base}/`) ? url.pathname.slice(base.length + 1) : null;
    if (!endpoint) return send(404, {error: 'not found'});
    const result = await plugin.handleHttpRequest({endpoint, method: req.method, query: Object.fromEntries(url.searchParams), body: body ? JSON.parse(body) : null});
    send(result.status, result.body, result.headers['Content-Type']);
  });
  return {store, reload, server};
}

let host, origin;
test.beforeAll(async () => {
  host = decaid();
  await host.reload();
  await new Promise((resolve) => host.server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${host.server.address().port}`;
});
test.afterAll(async () => { await new Promise((resolve) => host.server.close(resolve)); });

for (const theme of ['light', 'dark']) {
  for (const [label, viewport] of [['phone', {width: 390, height: 844}], ['tablet', {width: 1280, height: 800}]]) {
    test(`setup assistant end to end, ${theme} theme, ${label}`, async ({page}, info) => {
      host.store.settings = {}; host.store.saves.length = 0; await host.reload();
      await page.setViewportSize(viewport);
      await page.goto(`${origin}${base}/setup?theme=${theme}`);
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
      const layout = async () => {
        const result = await page.evaluate(() => ({
          overflow: document.scrollingElement.scrollWidth - window.innerWidth,
          small: [...document.querySelectorAll('.pu-btn, input:not([type=radio]):not([type=checkbox]), select, fieldset.pu-choice label')].filter((el) => el.offsetParent && el.getBoundingClientRect().height < 44).map((el) => el.id || el.textContent),
        }));
        expect(result.overflow, 'no horizontal scrolling').toBeLessThanOrEqual(0);
        expect(result.small, 'touch targets').toEqual([]);
      };
      const next = page.locator('[data-pu-next]');
      await expect(page.getByRole('heading', {name: 'Before you start'})).toBeVisible();
      await layout();
      await next.click();
      await page.locator('#host').fill('example.com');
      await next.click();
      await expect(page.locator('#hostOut')).toContainText('local network');
      await page.locator('#host').fill('192.168.1.40');
      await next.click();
      await expect(page.locator('#certOk')).toBeVisible();
      await expect(page.locator('#fp')).toHaveText(/^91:B4:12:EE:.*:62:0B$/);
      await layout();
      await page.locator('#trust').click();
      await next.click();
      await page.locator('#password').fill('wrong');
      await page.locator('#test').click();
      await expect(page.locator('#pwOut')).toContainText('refused this login with HTTP 400');
      await page.waitForTimeout(3100);
      await page.locator('#password').fill('right');
      await page.locator('#test').click();
      await expect(page.locator('#pwOut')).toContainText('Password accepted');
      await next.click();
      await expect(page.locator('#ownerDecaid')).toBeDisabled();
      await page.locator('label', {hasText: 'Let the grinder adjust itself'}).click();
      await layout();
      await next.click();
      await expect(page.getByRole('heading', {name: 'Grinder control (optional)'})).toBeVisible();
      await next.click();
      await expect(page.locator('#summary')).toContainText('Let the grinder adjust itself');
      await layout();
      await page.screenshot({path: info.outputPath(`wizard-${theme}-${label}.png`), fullPage: true});
      await page.locator('#save').click();
      await expect(page.locator('#saveOut')).toContainText('Saved');
      const [save] = host.store.saves;
      const instances = JSON.parse(save.InstancesJson);
      expect(instances).toEqual([{id: 'e64', name: 'Mahlkönig grinder', scheme: 'wss', host: '192.168.1.40', port: 9997, restPort: 443, pollMs: 1000, certSha256: FLEET}]);
      expect(JSON.parse(save.PasswordsJson)).toEqual({e64: {host: '192.168.1.40', password: 'right'}});
      expect([save.MintTokens, save.AdjustmentOwner, save.AllowControl, save.TokensJson]).toEqual(['true', 'grinder', 'false', '{}']);
      expect(save.AllowNoPasswordWorkaround).toBeUndefined();
      expect(await page.locator('#password').inputValue()).toBe('');
      const status = await (await fetch(`${origin}${base}/setup?status=1`)).json();
      expect(status.needsSetup).toBe(false);
    });
  }
}

test('an unreachable grinder stops the assistant and says why', async ({page}) => {
  host.store.settings = {}; host.store.saves.length = 0; await host.reload();
  grinderOffline = true;
  try {
    await page.goto(`${origin}${base}/setup`);
    const next = page.locator('[data-pu-next]');
    await next.click();
    await page.locator('#host').fill('192.168.1.40');
    await next.click();
    // The reason is the refused connection, not "this is not an E64 certificate".
    await expect(page.locator('#certOut')).toContainText('192.168.1.40:443');
    await expect(page.locator('#certOut')).toContainText('refused the TCP connection');
    await expect(page.getByRole('heading', {name: 'Trust the grinder\'s certificate'})).toHaveCount(0);
    expect(await page.evaluate(() => document.querySelectorAll('[data-pu-step]:not([hidden]) h2')[0].textContent)).toContain('Find your grinder');
  } finally { grinderOffline = false; }
});

test('a grinder with its own certificate reaches the trust step and takes a pasted openssl line', async ({page}) => {
  host.store.settings = {}; host.store.saves.length = 0; await host.reload();
  const own = 'ab'.repeat(32), grouped = own.toUpperCase().replace(/(..)(?!$)/g, '$1:');
  grinderCert = own;
  try {
    await page.goto(`${origin}${base}/setup`);
    const next = page.locator('[data-pu-next]');
    await next.click();
    await page.locator('#host').fill('192.168.1.40');
    await next.click();
    await expect(page.getByRole('heading', {name: 'Trust the grinder\'s certificate'})).toBeVisible();
    await page.locator('#paste').fill('sha256 Fingerprint=' + grouped);
    await page.locator('#trust').click();
    await page.locator('#trust').click();
    await expect(page.locator('#certOut')).toContainText('Trusted: ' + grouped);
  } finally { grinderCert = FLEET; }
});

// #35: a valid fingerprint in either form never looks rejected.
for (const [form, value] of [['lower-case plain hex', (own) => own], ['upper-case colons', (own) => own.toUpperCase().replace(/(..)(?!$)/g, '$1:')]]) {
  test(`a pasted fingerprint as ${form} is accepted and trusted`, async ({page}) => {
    host.store.settings = {}; host.store.saves.length = 0; await host.reload();
    const own = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
    grinderCert = own;
    try {
      await page.goto(`${origin}${base}/setup`);
      const next = page.locator('[data-pu-next]');
      await next.click();
      await page.locator('#host').fill('192.168.1.40');
      await next.click();
      await expect(page.locator('#certOut')).toHaveClass(/pu-error/);
      await page.locator('#paste').fill(value(own));
      await page.locator('#paste').blur();
      // The probe's failure gives way to a confirmation, not a rejection.
      await expect(page.locator('#certOut')).toHaveText('Fingerprint is valid. Tap Trust this grinder to use it.');
      await page.locator('#trust').click();
      await expect(page.locator('#certOut')).toHaveText('Tap again to trust this certificate.');
      await next.click();
      await expect(page.locator('#certOut')).toContainText('Tap Trust anyway');
      await page.locator('#trust').click();
      await expect(page.locator('#certOut')).toContainText('Trusted: 00:11:22:33');
      await next.click();
      await expect(page.getByRole('heading', {name: 'Owner password'})).toBeVisible();
    } finally { grinderCert = FLEET; }
  });
}

// #35: Done leaves from every state, and leaving saves nothing. A page opened
// straight in a browser view has no history, so history.back() does nothing.
test('Done leaves a failed setup without saving, even with nowhere to go back to', async ({page}) => {
  const saved = {InstancesJson: JSON.stringify([{id: 'e64', name: 'E64', scheme: 'wss', host: '192.168.1.40', port: 9997, restPort: 443, pollMs: 1000, certSha256: FLEET}]),
    TokensJson: '{}', MintTokens: 'true', PasswordsJson: JSON.stringify({e64: {host: '192.168.1.40', password: 'right'}}), AdjustmentOwner: 'grinder'};
  await page.addInitScript(() => { history.back = () => {}; });
  const done = page.locator('[data-pu-done]');
  const leftWithoutSaving = async () => {
    await expect(page.getByRole('heading', {name: 'Setup closed'})).toBeVisible();
    await expect(page.locator('#closedText')).toHaveText('Nothing was saved. Your previous settings are unchanged.');
    expect(await page.evaluate(() => document.querySelectorAll('[data-pu-step]:not([hidden]), .pu-sticky:not([hidden])').length)).toBe(0);
    expect(host.store.saves).toEqual([]);
    expect(host.store.settings).toEqual(saved);
  };
  host.store.settings = {...saved}; host.store.saves.length = 0; await host.reload();
  // An unreachable grinder: the address step refuses to move on.
  grinderOffline = true;
  try {
    await page.goto(`${origin}${base}/setup`);
    await page.locator('[data-pu-next]').click();
    await page.locator('#host').fill('192.168.1.41');
    await page.locator('[data-pu-next]').click();
    await expect(page.locator('#hostOut')).toContainText('refused the TCP connection');
    await done.click();
    await leftWithoutSaving();
  } finally { grinderOffline = false; }
  // A certificate that is not the expected one, with a pasted pin half-trusted.
  grinderCert = 'ab'.repeat(32);
  try {
    await page.goto(`${origin}${base}/setup`);
    await page.locator('[data-pu-next]').click();
    await page.locator('#host').fill('192.168.1.41');
    await page.locator('[data-pu-next]').click();
    await page.locator('#paste').fill('cd'.repeat(32));
    await page.locator('#trust').click();
    await expect(page.locator('#certOut')).toHaveText('Tap again to trust this certificate.');
    await done.click();
    await leftWithoutSaving();
    await page.locator('#restart').click();
    await expect(page.getByRole('heading', {name: 'Before you start'})).toBeVisible();
  } finally { grinderCert = FLEET; }
  // An invalid fingerprint.
  grinderCert = 'ab'.repeat(32);
  try {
    await page.goto(`${origin}${base}/setup`);
    await page.locator('[data-pu-next]').click();
    await page.locator('#host').fill('192.168.1.41');
    await page.locator('[data-pu-next]').click();
    await page.locator('#paste').fill('ab'.repeat(31));
    await page.locator('#paste').blur();
    await expect(page.locator('#certOut')).toContainText('62 hex characters');
    await done.click();
    await leftWithoutSaving();
  } finally { grinderCert = FLEET; }
});

// Done while Next still awaits the certificate probe: the answer that arrives
// after the close fallback must not move the closed assistant to the next step.
test('Done stays closed when a slow certificate probe answers afterwards', async ({page}) => {
  host.store.settings = {}; host.store.saves.length = 0; await host.reload();
  await page.addInitScript(() => { history.back = () => {}; });
  let probing;
  const probed = new Promise((resolve) => { probing = resolve; });
  await page.route(`**${base}/setup`, async (route) => {
    if (route.request().method() === 'POST' && route.request().postDataJSON().action === 'probe-cert') {
      probing(); await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue();
  });
  await page.goto(`${origin}${base}/setup`);
  await page.locator('[data-pu-next]').click();
  await page.locator('#host').fill('192.168.1.40');
  await page.locator('[data-pu-next]').click();
  await probed;
  const answered = page.waitForResponse((response) => response.request().postData()?.includes('probe-cert'));
  await page.locator('[data-pu-done]').click();
  await expect(page.getByRole('heading', {name: 'Setup closed'})).toBeVisible();
  await answered;
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.querySelectorAll('[data-pu-step]:not([hidden]), .pu-sticky:not([hidden])').length)).toBe(0);
  await expect(page.getByRole('heading', {name: 'Setup closed'})).toBeVisible();
  expect(host.store.saves).toEqual([]);
});

test('Done follows the page history when there is one, and saves nothing', async ({page}) => {
  host.store.settings = {}; host.store.saves.length = 0; await host.reload();
  await page.goto(`${origin}${base}/e64-diagnostics?ui=1`);
  await page.goto(`${origin}${base}/setup`);
  await page.locator('[data-pu-next]').click();
  await page.locator('[data-pu-done]').click();
  await expect(page).toHaveURL(/e64-diagnostics/);
  expect(host.store.saves).toEqual([]);
});

test('reopening keeps the saved password and asks again when the address changes', async ({page}) => {
  host.store.settings = {InstancesJson: JSON.stringify([{id: 'e64', name: 'E64', scheme: 'wss', host: '192.168.1.40', port: 9997, restPort: 443, pollMs: 1000, certSha256: FLEET}]),
    TokensJson: '{}', MintTokens: 'true', PasswordsJson: JSON.stringify({e64: {host: '192.168.1.40', password: 'right'}}), AdjustmentOwner: 'grinder'};
  host.store.saves.length = 0; await host.reload();
  await page.goto(`${origin}${base}/setup`);
  const next = page.locator('[data-pu-next]');
  await next.click();
  await expect(page.locator('#host')).toHaveValue('192.168.1.40');
  await next.click(); await page.locator('#trust').click(); await next.click();
  await expect(page.locator('#pwHint')).toContainText('Leave empty to keep it');
  await next.click(); await next.click(); await next.click();
  await page.locator('#save').click();
  await expect(page.locator('#saveOut')).toContainText('Saved');
  expect(host.store.saves[0].PasswordsJson).toEqual({isSet: true});
  await page.goto(`${origin}${base}/setup`);
  await next.click();
  await page.locator('#host').fill('192.168.1.41');
  await next.click();
  await expect(page.locator('#certOk')).toBeVisible();
  await page.locator('#trust').click(); await next.click();
  await expect(page.locator('#pwHint')).toContainText('enter the password again');
  await next.click();
  await expect(page.locator('#pwOut')).toContainText('Enter the Owner password');
});

test('a save Decaid rejects shows the reason Decaid gives', async ({page}) => {
  host.store.settings = {InstancesJson: JSON.stringify([{id: 'e64', name: 'E64', scheme: 'wss', host: '192.168.1.40', port: 9997, restPort: 443, pollMs: 1000, certSha256: FLEET}]),
    TokensJson: '{}', MintTokens: 'true', PasswordsJson: JSON.stringify({e64: {host: '192.168.1.40', password: 'right'}}), AdjustmentOwner: 'grinder'};
  host.store.saves.length = 0; await host.reload();
  host.store.reject = 'Setting "AdjustmentOwner" must be one of: off, grinder, decaid';
  try {
    await page.goto(`${origin}${base}/setup`);
    const next = page.locator('[data-pu-next]');
    await next.click(); await next.click(); await page.locator('#trust').click();
    await next.click(); await next.click(); await next.click(); await next.click();
    await page.locator('#save').click();
    await expect(page.locator('#saveOut')).toHaveText('Saving failed: Setting "AdjustmentOwner" must be one of: off, grinder, decaid');
    expect(host.store.saves).toEqual([]);
  } finally { delete host.store.reject; }
});

test('the diagnostics surface works without a deviceId at phone width', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  host.store.settings = {InstancesJson: JSON.stringify([{id: 'a', name: 'Bar E64', scheme: 'wss', host: '192.168.1.40', port: 9997, pollMs: 1000}]), TokensJson: JSON.stringify({a: {host: '192.168.1.40', token: 't'}})};
  await host.reload();
  await page.goto(`${origin}${base}/e64-diagnostics?ui=1&theme=dark`);
  await expect(page.getByRole('heading', {name: 'Bar E64'})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');

  host.store.settings = {InstancesJson: JSON.stringify([{id: 'a', name: 'Bar E64', scheme: 'wss', host: '192.168.1.40', port: 9997, pollMs: 1000},
    {id: 'b', name: 'Kitchen E64', scheme: 'wss', host: '192.168.1.41', port: 9997, pollMs: 1000}]),
    TokensJson: JSON.stringify({a: {host: '192.168.1.40', token: 't'}, b: {host: '192.168.1.41', token: 'u'}})};
  await host.reload();
  await page.goto(`${origin}${base}/e64-diagnostics?ui=1&theme=light`);
  await expect(page.getByRole('heading', {name: 'Grinder diagnostics'})).toBeVisible();
  const overflow = await page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.getByRole('link', {name: /open/}).nth(1).click();
  await expect(page.getByRole('heading', {name: 'Kitchen E64'})).toBeVisible();
  expect(new URL(page.url()).searchParams.get('theme')).toBe('light');
});
