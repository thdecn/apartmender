import test from "node:test";
import assert from "node:assert/strict";
import { createWarmUpSetting } from "../docs/login/warm-up-setting.js";
import { createBrowserData } from "../docs/login/browser-data.js";
const actor = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const authenticated = async () => ({ outcome: "authenticated", userId: actor });
const gate = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
function setting(data, extra = {}) {
  return createWarmUpSetting({ expectedActorId: actor, identity: authenticated,
    request: async (name, args) => { assert.equal(name, "student_warm_up_v1"); assert.deepEqual(args, {}); return { data }; }, ...extra });
}
for (const enabled of [true, false]) test(`strict own-row boolean ${enabled} is independently verified`, async () => {
  let identities = 0;
  const view = setting({ enabled }, { identity: async () => { identities++; return authenticated(); } });
  assert.deepEqual(await view.read(), { outcome: "warm_up_setting_loaded", enabled });
  assert.equal(identities, 2);
});
for (const data of [[], [{ enabled: true }], {}, { enabled: "true" }, { enabled: 1 },
  { enabled: null }, { enabled: true, studentId: actor }, true]) {
  test(`invalid result hides entry: ${JSON.stringify(data)}`, async () => {
    assert.deepEqual(await setting(data).read(), { outcome: "warm_up_setting_invalid" });
  });
}
for (const data of [null, undefined]) test(`missing setting ${data} is unavailable`, async () => {
  assert.deepEqual(await setting(data).read(), { outcome: "warm_up_setting_unavailable" });
});
test("permission, missing RPC and network failures never fall back to table reads", async () => {
  for (const [result, outcome] of [[{ error: { code: "42501" } }, "warm_up_access_denied"],
    [{ status: 401 }, "unauthenticated"], [{ error: { code: "PGRST202" } }, "warm_up_setting_unavailable"]]) {
    assert.deepEqual(await setting(null, { request: async () => result }).read(), { outcome });
  }
  assert.deepEqual(await setting(null, { request: async () => { throw Error("network"); } }).read(), { outcome: "warm_up_setting_unavailable" });
});
test("unknown or unverified actor cannot request a setting", async () => {
  for (const context of [{ outcome: "unauthenticated" }, { outcome: "password_completion_required" },
    { outcome: "authenticated", userId: other }, { outcome: "auth_unavailable" }]) {
    let requests = 0;
    const view = setting(null, { identity: async () => context, request: async () => { requests++; } });
    const value = await view.read();
    assert.notEqual(value.outcome, "warm_up_setting_loaded"); assert.equal(requests, 0);
  }
});
test("real identity recheck rejects a changed actor without an Auth event", async () => {
  let count = 0;
  const view = setting({ enabled: true }, { identity: async () => ({ outcome: "authenticated", userId: ++count === 1 ? actor : other }) });
  assert.deepEqual(await view.read(), { outcome: "warm_up_access_denied" });
});
for (const action of ["logout", "account switch", "dispose"]) test(`late true response cannot revive view after ${action}`, async () => {
  const pending = gate(); let invalidations = 0;
  const view = setting(null, { request: () => pending.promise, onInvalidated: () => invalidations++ });
  const response = view.read(); await new Promise(setImmediate);
  if (action === "dispose") view.destroy(); else view.authChanged(action === "logout" ? null : other);
  pending.resolve({ data: { enabled: true } });
  assert.deepEqual(await response, { outcome: "warm_up_access_denied" });
  assert.equal(invalidations, action === "dispose" ? 0 : 1);
});
test("an older positive read cannot beat a newer disabled read", async () => {
  const pending = gate(); let count = 0;
  const view = setting(null, { request: async () => ++count === 1 ? pending.promise : { data: { enabled: false } } });
  const old = view.read(); await new Promise(setImmediate);
  assert.deepEqual(await view.read(), { outcome: "warm_up_setting_loaded", enabled: false });
  pending.resolve({ data: { enabled: true } });
  assert.deepEqual(await old, { outcome: "warm_up_access_denied" });
});
test("browser wrapper subscribes to identity changes, sends no selector and preserves the seven-field Student projection", async () => {
  const callbacks = new Set(), calls = [], selects = [];
  const client = { auth: { getUser: async () => ({ data: { user: { id: actor } } }),
    onAuthStateChange(cb) { callbacks.add(cb); queueMicrotask(() => cb("INITIAL_SESSION", { user: { id: actor } }));
      return { data: { subscription: { unsubscribe() { callbacks.delete(cb); } } } }; } },
    rpc: async (name, args) => { calls.push({ name, args }); return { data: { enabled: true } }; },
    from: (table) => { assert.equal(table, "students"); return { select: async (fields) => {
      selects.push(fields); return { data: [{ name: "Fixture" }] }; } }; } };
  const data = createBrowserData({ config: { projectUrl: "https://example.invalid", publishableKey: "fixture" },
    createClient: () => client, storage: { getItem: () => null }, location: { hash: "" } });
  assert.equal((await data.readStudent()).outcome, "student_loaded");
  let invalidated = 0;
  const view = data.createWarmUpSetting({ expectedActorId: actor, onInvalidated: () => invalidated++ });
  assert.deepEqual(await view.read(), { outcome: "warm_up_setting_loaded", enabled: true });
  assert.deepEqual(calls, [{ name: "student_warm_up_v1", args: {} }]);
  assert.deepEqual(selects, ["name,teacher_note_1,teacher_note_2,teacher_note_3,piece_1,piece_2,piece_3"]);
  for (const callback of callbacks) callback("SIGNED_IN", { user: { id: other } });
  assert.equal(invalidated, 1);
  assert.equal((await view.read()).outcome, "warm_up_access_denied");
  view.destroy(); assert.equal(callbacks.size, 1); // only existing initialization observer remains
});
test("timeout fails closed and a late positive reply cannot replace the next read", async () => {
  const pending = gate(); let count = 0;
  const view = setting(null, { timeoutMs: 10, request: async () => ++count === 1 ? pending.promise : { data: { enabled: false } } });
  assert.deepEqual(await view.read(), { outcome: 'warm_up_setting_unavailable' });
  assert.deepEqual(await view.read(), { outcome: 'warm_up_setting_loaded', enabled: false });
  pending.resolve({ data: { enabled: true } });
  await new Promise(setImmediate); view.destroy();
});
for (const [label, result] of [['401', { status: 401 }], ['403', { status: 403 }], ['42501', { error: { code: '42501' } }]]) {
  for (const laterAuth of ['unavailable', 'throws', 'hangs']) {
    test(`authoritative ${label} denial survives ${laterAuth} follow-up Auth`, async () => {
      let identities = 0;
      const view = setting(null, { timeoutMs: 20, request: async () => result,
        identity: async () => {
          if (++identities === 1) return authenticated();
          if (laterAuth === 'throws') throw Error('Auth unavailable');
          if (laterAuth === 'hangs') return new Promise(() => {});
          return { outcome: 'auth_unavailable' };
        } });
      assert.deepEqual(await view.read(), { outcome: label === '401' ? 'unauthenticated' : 'warm_up_access_denied' });
      assert.equal(identities, 1, 'known denial must not depend on another Auth lookup');
      view.destroy();
    });
  }
}
for (const stage of ['before', 'after']) test(`unauthenticated identity ${stage} the RPC retains its tab-local cause`, async () => {
  let identities = 0, requests = 0;
  const view = setting(null, {
    identity: async () => ++identities === 1 && stage === 'after' ? authenticated() : { outcome: 'unauthenticated' },
    request: async () => { requests++; return { data: { enabled: true } }; },
  });
  assert.deepEqual(await view.read(), { outcome: 'unauthenticated' });
  assert.equal(requests, stage === 'before' ? 0 : 1);
});

for (const at of [1,2]) test('a timed-out setting still reports a confirmed switch at lookup '+at, async () => {
  const delayed = gate(), invalidated = gate();
  let calls = 0;
  const view = setting({enabled:true}, {
    timeoutMs: 10,
    identity: () => ++calls === at ? delayed.promise : authenticated(),
    onInvalidated: invalidated.resolve,
  });
  assert.equal((await view.read()).outcome, 'warm_up_setting_unavailable');
  delayed.resolve({outcome:'authenticated',userId:other});
  assert.deepEqual(await invalidated.promise,{actorChanged:true});
  assert.equal((await view.read()).outcome,'warm_up_access_denied');
});
