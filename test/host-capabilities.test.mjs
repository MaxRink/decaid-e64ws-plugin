// Every fork-only facility, exercised against a modelled UPSTREAM host and a
// modelled FORK host, in both release channels.
//
// The point of these tests is the promise the plugin makes to the user: a
// fork-only feature either works, or is explicitly disabled with one sentence
// that names the build which supports it. Silent failure and tracebacks are
// both failures here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {bakedChannel, connect, loadPlugin} from './support/host-stub.mjs';

const PIN = 'a'.repeat(64);
const HOST = '192.168.200.103';
const FORK_NAME = /the MaxRink\/decaid fork build/;

const instances = (extra = {}) => JSON.stringify([{id: 'one', name: 'E64', host: HOST, port: 9997, pollMs: 0, ...extra}]);

// A static token keeps the login fetch out of the way unless a test asks for it.
const settings = (extra = {}) => ({
  InstancesJson: instances(extra),
  TokensJson: JSON.stringify({one: {host: HOST, token: 'static'}}),
  PopulateGrinderRecord: 'false',
});

const minting = (extra = {}) => ({
  InstancesJson: instances(extra),
  TokensJson: '{}',
  MintTokens: 'true',
  PasswordsJson: JSON.stringify({one: {host: HOST, password: 'pw'}}),
  PopulateGrinderRecord: 'false',
});

const status = async (loaded) => {
  const response = await loaded.plugin.handleHttpRequest({
    endpoint: 'e64-diagnostics', method: 'GET',
    query: {deviceId: 'plugin:mahlkoenig-e64.reaplugin:e64:one', read: 'connection'},
  });
  return JSON.parse(response.body);
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 25));
const capNotices = (loaded) => loaded.state.notices.filter((notice) => String(notice.id).startsWith('cap-'));

// ---------------------------------------------------------------- upstream host

test('upstream host: the upstream artefact sends no fork-only fetch or transport option', async () => {
  const loaded = await loadPlugin({channel: 'upstream', kind: 'upstream', settings: minting({certSha256: PIN})});
  loaded.state.authorization = 'Bearer tok';
  try {
    await connect(loaded).catch(() => {});
    await settle();
    assert.equal(loaded.state.fetch.length > 0, true, 'the login fetch still happens');
    for (const call of loaded.state.fetch) {
      assert.equal(Object.hasOwn(call.init, 'tlsPinSha256'), false, `tlsPinSha256 must not be sent: ${call.url}`);
      assert.equal(Object.hasOwn(call.init, 'responseType'), false, 'responseType must not be sent');
    }
    for (const call of loaded.state.open) {
      assert.equal(Object.hasOwn(call, 'tlsPinSha256'), false, 'the wss open must not carry a pin');
    }
  } finally { await loaded.plugin.onUnload(); }
});

test('upstream host: the upstream artefact reports its channel and disables pinning by name', async () => {
  const loaded = await loadPlugin({channel: 'upstream', kind: 'upstream', settings: settings({certSha256: PIN})});
  try {
    const body = await status(loaded);
    assert.equal(body.capabilities.channel, 'upstream');
    assert.equal(body.capabilities.tlsPinSha256, 'channel-off');
    assert.equal(body.pinned, false, 'a configured pin is not claimed to be in force');
    // No Decaid build implements requestCancellation; the plugin never pretends otherwise.
    assert.equal(body.capabilities.requestCancellation, 'unused');
    assert.equal(body.capabilities.setupSurface, 'unrendered');
    const notices = capNotices(loaded);
    assert.equal(notices.filter((notice) => notice.id === 'cap-tlsPin').length, 1, 'one notice, not a stream');
    assert.equal(notices[0].message, body.capabilities.messages.tlsPin, 'the notice is the documented sentence');
    assert.match(notices[0].message, FORK_NAME);
  } finally { await loaded.plugin.onUnload(); }
});

test('upstream host: the setup wizard refuses to claim a certificate it cannot verify, and still names the stage', async () => {
  const loaded = await loadPlugin({channel: 'upstream', kind: 'upstream', settings: settings()});
  try {
    const setup = async (body) => JSON.parse((await loaded.plugin.handleHttpRequest({endpoint: 'setup', method: 'POST', query: {}, body})).body);
    const documented = (await status(loaded)).capabilities.messages.tlsPin;
    const probe = await setup({action: 'probe-cert', host: HOST});
    assert.deepEqual([probe.recognised, probe.pinning, probe.reason], [false, false, 'pin-unsupported']);
    // The documented sentence first, then what the host's own check reported.
    assert.equal(probe.message.startsWith(documented), true);
    assert.match(probe.message, /self signed certificate.*this Decaid build cannot pin.*CERTIFICATE_TRUST\.md/);
    for (const call of loaded.state.fetch) assert.equal(Object.hasOwn(call.init, 'tlsPinSha256'), false, 'the probe sends no pin');
    // The login test names the stage instead of a blanket "cannot pin".
    const login = await setup({action: 'test-login', host: HOST, certSha256: PIN, password: 'pw-secret'});
    assert.equal(login.result, 'certificate');
    assert.match(login.message, /Expected a certificate the host's platform trusts; this Decaid build cannot pin, so certSha256 AA:AA/);
    assert.match(login.message, /Next: certificate verification failed in the host; this Decaid build cannot pin/);
    assert.equal(JSON.stringify(login).includes('pw-secret'), false, 'the password is never echoed');
    // An unreachable grinder stops at its own stage, as on the fork.
    loaded.state.fetchOnlyProbe = () => true;
    const down = await setup({action: 'probe-cert', host: HOST});
    assert.deepEqual([down.recognised, down.reason], [false, 'refused']);
    assert.match(down.message, /192\.168\.200\.103:443/);
  } finally { await loaded.plugin.onUnload(); }
});

// #34: the stage-by-stage report a failed connect gives, on the upstream channel.
// Distinct secrets, so the redaction checks cannot match a field name.
const secretTokens = (base) => (extra) => ({...base(extra), ...(base === settings ? {TokensJson: JSON.stringify({one: {host: HOST, token: 'tok-9f3e-secret'}})} : {PasswordsJson: JSON.stringify({one: {host: HOST, password: 'pw-7c1d-secret'}})})});
const report = async (loaded) => {
  const read = async (query) => JSON.parse((await loaded.plugin.handleHttpRequest({endpoint: 'e64-diagnostics', method: 'GET',
    query: {deviceId: 'plugin:mahlkoenig-e64.reaplugin:e64:one', ...query}})).body);
  return {connection: await read({read: 'connection'}), bundle: await read({read: 'diagnostics'}), stages: await read({read: 'stages', verbose: '1'})};
};

test('upstream host: a TLS verification failure gets the stage report, and says this build cannot pin', async () => {
  for (const [label, base] of [['login', minting], ['websocket', settings]]) {
    const loaded = await loadPlugin({channel: 'upstream', kind: 'upstream', settings: secretTokens(base)({certSha256: PIN})});
    try {
      await assert.rejects(connect(loaded), /E64 connection failed at TLS certificate verification\./);
      const {connection, bundle, stages} = await report(loaded);
      assert.equal(connection.diagnosis.stage, 'certificate', label);
      assert.match(connection.diagnosis.observed, /CERTIFICATE_VERIFY_FAILED: self signed certificate/, 'what the host reported');
      assert.match(connection.diagnosis.next, /certificate verification failed in the host; this Decaid build cannot pin.*CERTIFICATE_TRUST\.md/);
      assert.match(connection.diagnosis.expected, /cannot pin, so certSha256 AA:AA/);
      assert.deepEqual([bundle.tls.pinned, bundle.error.class, bundle.lastFailure.class], [false, 'certificate', 'certificate']);
      assert.match(bundle.tls.enforcedByHost, /cannot pin/);
      assert.match(stages.lines.join('\n'), /(token|websocket) failed \(certificate\)/);
      const notice = loaded.state.notices.find((value) => value.id === 'connect-one');
      assert.match(notice.message, /connection failed at TLS certificate verification.*this Decaid build cannot pin/);
      assert.equal(JSON.stringify([connection, bundle, stages, loaded.state.notices]).match(/pw-7c1d-secret|tok-9f3e-secret/g), null, 'no password or token');
    } finally { await loaded.plugin.onUnload(); }
  }
});

test('upstream host: a connect failure gets the same stage report as on the fork', async () => {
  for (const channel of ['upstream', 'fork']) {
    const loaded = await loadPlugin({channel, kind: channel, settings: secretTokens(settings)({certSha256: PIN}), presented: PIN});
    loaded.transport.open = async () => { throw Object.assign(new Error('SocketException: Connection refused (OS Error: Connection refused, errno = 111), address = 192.168.200.103, port = 9997'), {code: 'ECONNREFUSED'}); };
    try {
      await assert.rejects(connect(loaded), /E64 connection failed at TCP connect \(connection refused\)\./);
      const {connection, bundle, stages} = await report(loaded);
      assert.equal(connection.diagnosis.stage, 'refused', channel);
      assert.match(connection.diagnosis.expected, /192\.168\.200\.103:9997/);
      assert.match(connection.diagnosis.observed, /Connection refused/);
      assert.equal(bundle.error.class, 'refused');
      assert.match(stages.lines.join('\n'), /websocket failed \(refused\)[\s\S]*last error: refused .*\[code: ECONNREFUSED\]/);
      assert.equal(JSON.stringify([connection, bundle, stages, loaded.state.notices]).includes('tok-9f3e-secret'), false, 'no token');
    } finally { await loaded.plugin.onUnload(); }
  }
});

test('upstream host: a dropped responseType degrades with the documented sentence, not silence', async () => {
  const loaded = await loadPlugin({channel: 'upstream', kind: 'upstream', settings: settings()});
  try {
    const documented = (await status(loaded)).capabilities.messages.base64;
    assert.match(documented, FORK_NAME);
    // The upstream shim returns a text body, so the plugin must read support off
    // the response instead of assuming it.
    const response = await loaded.fetchImpl('http://example.invalid/bin', {});
    assert.equal('base64' in response, false, 'an upstream host cannot return binary at all');
    assert.equal((await status(loaded)).capabilities.responseTypeBase64, 'unchecked');
  } finally { await loaded.plugin.onUnload(); }
});

// -------------------------------------------------------------------- fork host

test('fork host: the fork artefact pins the login fetch and the wss open', async () => {
  const loaded = await loadPlugin({channel: 'fork', kind: 'fork', settings: minting({certSha256: PIN}), presented: PIN});
  loaded.state.authorization = 'Bearer tok';
  try {
    await connect(loaded);
    assert.equal(loaded.state.fetch.some((call) => call.init.tlsPinSha256 === PIN), true, 'the login fetch is pinned');
    assert.equal(loaded.state.open.some((call) => call.tlsPinSha256 === PIN), true, 'the wss open is pinned');
    const body = await status(loaded);
    assert.equal(body.pinned, true, 'the pin is reported as in force');
    assert.equal(body.capabilities.channel, 'fork');
    assert.equal(capNotices(loaded).length, 0, 'a supporting host sees no degradation notice');
  } finally { await loaded.plugin.onUnload(); }
});

test('fork host: the pin probe classifies a supporting host as supported', async () => {
  const loaded = await loadPlugin({channel: 'fork', kind: 'fork',
    settings: settings({certSha256: PIN}), presented: 'b'.repeat(64)});
  try {
    await assert.rejects(connect(loaded), /E64 connection failed/);
    await settle();
    const body = await status(loaded);
    assert.equal(body.capabilities.tlsPinSha256, 'supported');
    assert.equal(capNotices(loaded).length, 0, 'support is never announced as a problem');
  } finally { await loaded.plugin.onUnload(); }
});

// The dangerous combination: the fork artefact installed on an upstream host.
test('upstream host: the fork artefact detects the dropped pin and degrades honestly', async () => {
  const loaded = await loadPlugin({channel: 'fork', kind: 'upstream', settings: settings({certSha256: PIN})});
  try {
    assert.equal((await status(loaded)).capabilities.tlsPinSha256, 'unchecked', 'nothing is assumed before evidence');
    // The pin is sent and the host ignores it, so the connection fails on the
    // self-signed certificate rather than on a pin mismatch.
    await assert.rejects(connect(loaded), /E64 connection failed/);
    await settle();
    const body = await status(loaded);
    assert.equal(body.capabilities.tlsPinSha256, 'unsupported', 'the probe proves the host drops the option');
    const notices = capNotices(loaded).filter((notice) => notice.id === 'cap-tlsPin');
    assert.equal(notices.length, 1);
    assert.equal(notices[0].message, body.capabilities.messages.tlsPin);
    // And the feature is now off, so the plugin stops sending a field that does nothing.
    const before = loaded.state.fetch.length;
    await connect(loaded).catch(() => {});
    await settle();
    for (const call of loaded.state.fetch.slice(before)) {
      assert.equal(Object.hasOwn(call.init, 'tlsPinSha256'), false, 'the pin is dropped once it is known to be ignored');
    }
    assert.equal((await status(loaded)).pinned, false);
  } finally { await loaded.plugin.onUnload(); }
});

test('neither host: requestCancellation is never used, so it is never promised', async () => {
  for (const kind of ['upstream', 'fork']) {
    const loaded = await loadPlugin({channel: 'fork', kind, settings: settings()});
    try {
      assert.equal((await status(loaded)).capabilities.requestCancellation, 'unused', kind);
      assert.equal(Object.hasOwn(loaded.state, 'requestCancellation'), false, `the stub exposes none: ${kind}`);
    } finally { await loaded.plugin.onUnload(); }
  }
});

// CI points this suite at a packaged artefact via E64_PLUGIN_SOURCE and requires
// the baked channel to match, so the shipped file is proven, not just the tree.
test('the file under test is baked for the channel the caller expects', () => {
  const expected = process.env.E64_EXPECT_CHANNEL || 'fork';
  assert.equal(bakedChannel(), expected,
    'the source tree ships as the fork channel; --channel upstream rewrites it at packaging time');
});
