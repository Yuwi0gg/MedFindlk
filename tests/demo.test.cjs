// Run with node --test tests/demo.test.cjs. No external packages or network.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { webcrypto } = require('node:crypto');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '..', 'app.js'), 'utf8');

function boot(search) {
  const root = { classList: { add() {}, remove() {} } };
  const storage = new Map();
  const sandbox = {
    URLSearchParams, crypto: webcrypto, navigator: {},
    location: { search, protocol: 'http:' },
    window: { addEventListener() {} },
    document: { getElementById: () => root, addEventListener() {}, body: root },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value)
    },
    FormData: class extends Map {
      constructor(fields) { super(Object.entries(fields)); }
    },
    setTimeout() {}, clearTimeout() {}
  };
  // Observe the startup decision without loading credentials or external modules.
  const code = source.replace('async function initLive(){',
    'async function initLive(){ globalThis.liveStarted = true; return;');
  assert.notEqual(code, source, 'Update the initLive stub if its signature changes');
  const api = vm.runInNewContext(code +
    '\n;({state, submitRequest, submitResponse, render})', sandbox);
  return { ...api, root, liveStarted: Boolean(sandbox.liveStarted) };
}

test('only an explicit demo link skips backend startup', () => {
  for (const query of ['', '?demo=0', '?demo=true']) {
    assert.equal(boot(query).liveStarted, true);
  }
  const demo = boot('?from=profile&demo=1');
  assert.equal(demo.liveStarted, false);
  assert.match(demo.root.innerHTML, /Demo mode/);
});

test('a local pharmacy can answer a sample request for 30 minutes', async () => {
  const { state, submitRequest, submitResponse, render, root } = boot('?demo=1');
  const before = state.data.requests.length;
  await submitRequest({
    medicine_name: 'Metformin', strength: '500 mg', dosage_form: 'Tablet',
    quantity: '30', city: 'Maharagama', radius_km: '10', urgency: 'normal'
  });
  assert.equal(state.data.requests.length, before + 1);
  const request = state.data.requests[0];
  assert.ok(request.targets.includes('p1'));
  state.page = 'pharmacy';
  state.activePharmacy = 'p1';
  render();
  assert.ok(root.innerHTML.includes(request.id));
  state.modal = { id: request.id, status: 'available' };
  await submitResponse({});
  const reply = state.data.responses.find(row => row.request_id === request.id);
  assert.equal(reply.status, 'available');
  const duration = Date.parse(reply.expires_at) - Date.parse(reply.confirmed_at);
  assert.ok(Math.abs(duration - 30 * 60 * 1000) < 1000);
  state.page = 'requests';
  render();
  assert.match(root.innerHTML, /Available/);
});
