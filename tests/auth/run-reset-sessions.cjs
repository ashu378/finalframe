const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the real mutations against isolated in-memory tables. Convex Auth
// itself owns OTP validation and credential hashing; mock only that boundary.
const internal = {
  auth: { store: 'auth:store' },
  authRecovery: { pruneSessions: 'pruneSessions', pruneTokens: 'pruneTokens' },
};
function load(name) {
  const source = fs.readFileSync(path.resolve(__dirname, '../../convex', name + '.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, { module: mod, exports: mod.exports, Date, require(id) {
    if (id === './_generated/server') return { internalMutation: config => config };
    if (id === './_generated/api') return { internal };
    if (id === './authSession') return sessions;
    if (id === '../src/lib/auth/email-policy') return load('../src/lib/auth/email-policy');
    if (id === 'convex/values') return require(id);
    throw Error('Unexpected dependency ' + id);
  } }, { filename: name + '.ts' });
  return mod.exports;
}
const sessions = load('authSession');
const recovery = load('authRecovery');
const reset = { email: 'demo@example.test', code: '012345', newPassword: require('node:crypto').randomUUID() };

function fixture() {
  const now = Date.now(), expirationTime = now + 86_400_000;
  const users = new Map(), authAccounts = new Map(), authSessions = new Map(), authRefreshTokens = new Map();
  const tables = { users, authAccounts, authSessions, authRefreshTokens };
  const calls = [], pending = [];
  for (const id of ['owner', 'other']) users.set(id, { _id: id, _creationTime: now - 86_400_000 });
  const account = { _id: 'account', provider: 'password', providerAccountId: reset.email, userId: 'owner' };
  authAccounts.set(account._id, account);
  function session(id, time, count, userId = 'owner') {
    authSessions.set(id, { _id: id, _creationTime: time, userId, expirationTime });
    for (let i = 0; i < count; i++) {
      const token = id + '/' + i;
      authRefreshTokens.set(token, { _id: token, _creationTime: time + i, sessionId: id, expirationTime });
    }
  }
  session('unrelated', now - 100_000, 1, 'other');
  session('old', now - 80_000, 2);

  let reads = 0;
  const row = id => Object.values(tables).find(t => t.has(id));
  const db = {
    normalizeId: (table, id) => tables[table].has(id) ? id : null,
    get: async (tableOrId, id) => {
      reads++;
      const table = id === undefined ? row(tableOrId) : tables[tableOrId];
      return structuredClone(table?.get(id ?? tableOrId) ?? null);
    },
    patch: async (id, changes) => Object.assign(row(id).get(id), structuredClone(changes)),
    delete: async id => { assert(row(id)?.delete(id), 'delete existing row'); },
    query(table) {
      const filters = [];
      let descending = false;
      const query = {
        withIndex(name, fn) {
          assert({
            authAccounts: ['providerAndAccountId'],
            authSessions: ['userId'],
            authRefreshTokens: ['sessionId','sessionIdAndParentRefreshTokenId'],
          }[table]?.includes(name), 'use an existing auth index');
          const builder = {};
          for (const [op, test] of Object.entries({
            eq: (a,b) => a === b, lt: (a,b) => a < b, lte: (a,b) => a <= b,
            gt: (a,b) => a > b, gte: (a,b) => a >= b,
          })) builder[op] = (key, value) => { filters.push(item => test(item[key],value)); return builder; };
          fn(builder);
          return query;
        },
        order: direction => { descending = direction === 'desc'; return query; },
        async take(count) {
          assert(Number.isSafeInteger(count) && count > 0 && count <= 1000, 'bounded indexed page');
          const rows = [...tables[table].values()].filter(item => filters.every(filter => filter(item)))
            .sort((a,b) => (a._creationTime - b._creationTime) * (descending ? -1 : 1)).slice(0,count);
          reads += rows.length + 1;
          return structuredClone(rows);
        },
        async first() { return (await query.take(1))[0] ?? null; },
        async unique() { const items = await query.take(2); assert(items.length <= 1); return items[0] ?? null; },
        collect() { assert.fail('Unbounded auth table read'); },
      };
      return query;
    },
  };
  const ctx = {
    db, scheduler: { runAfter: async (_, fn, args) => {
      assert.deepEqual(Object.keys(args), [fn === 'pruneSessions' ? 'userId' : 'sessionId'],
        'only identifiers may be scheduled for cleanup');
      pending.push([fn, structuredClone(args)]);
    } },
    async runMutation(ref, { args }) {
      assert.equal(ref, internal.auth.store);
      calls.push(args.type);
      if (args.type === 'verifyCodeAndSignIn') {
        assert.equal(args.provider, 'password-reset');
        assert.equal(args.params.email, reset.email);
        assert.equal(args.allowExtraProviders, true);
        assert.equal(args.generateTokens, false);
        if (args.params.code !== reset.code) return null;
        session('verified', now, 0);
        return { userId: 'owner', sessionId: 'verified', tokens: null };
      }
      assert.equal(args.type, 'modifyAccount');
      assert.equal(args.provider, 'password');
      assert.equal(args.account.id, reset.email);
      assert.equal(args.account.secret, reset.newPassword);
    },
  };
  async function run(name, args) {
    reads = 0;
    const result = await recovery[name].handler(ctx, args);
    assert(reads < 4096, name + ' exceeded read limit');
    return result;
  }
  async function drain() {
    let count = 0;
    while (pending.length) {
      assert(++count < 4000, 'cleanup must terminate');
      await run(...pending.shift());
    }
    return count;
  }
  const active = (id,user = 'owner') => sessions.hasActiveSession({
    db, auth: { getUserIdentity: async () => ({ subject: user + '|' + id }) },
  });
  return { now, users, authSessions, authRefreshTokens, account, calls, pending, session, active, run, drain };
}

(async () => {
  const bad = fixture();
  for (const invalid of [{code: '12345'}, {newPassword: 'short'}, {email: 'unknown@example.test'}]) {
    assert.equal(await bad.run('finishReset', { ...reset, ...invalid }), null);
  }
  assert.deepEqual(bad.calls, []);
  assert.equal(await bad.run('finishReset', { ...reset, code: '999999' }), null);
  assert.deepEqual(bad.calls, ['verifyCodeAndSignIn']);
  assert.equal(bad.pending.length, 0);
  assert.equal(await bad.active('old'), true);
  const mismatch = fixture();
  mismatch.account.userId = 'other';
  await assert.rejects(mismatch.run('finishReset', reset), /account mismatch/);
  assert(!mismatch.calls.includes('modifyAccount'));
  assert.equal(mismatch.pending.length, 0);
  console.log('PASS invalid OTP and mismatched account cannot change a password or trigger cleanup');

  const f = fixture();
  for (let i = 0; i < 1150; i++) f.session('prior-' + i, f.now - 60_000 + i, i === 0 ? 5001 : 3);
  f.session('same-time', f.now, 1);
  assert.equal(await f.active('old'), true);
  const result = await f.run('finishReset', reset);
  assert.equal(result.userId,'owner');
  assert.equal(result.sessionId,'verified');
  assert.deepEqual(f.calls,['verifyCodeAndSignIn','modifyAccount']);
  assert.equal(f.users.get('owner').sessionRevocation.keep, 'verified');
  assert.equal(await f.active('verified'), true);
  assert.equal(await f.active('unrelated','other'), true);
  assert.equal(await f.active('prior-1149'), false);
  assert.equal(await f.active('same-time'), false, 'only the verified session survives at the cutoff');
  assert.equal(await f.active('old'), false);
  assert(f.authSessions.size > 1000, 'revocation must precede bulk cleanup');
  f.session('newer', f.now + 60_000, 1);
  assert.equal(await f.active('newer'), true);
  await f.run('pruneTokens', { sessionId: 'newer' });
  assert(await f.drain() > 2, 'history requires several batches');
  assert.deepEqual([...f.authSessions.keys()].sort(), ['newer','unrelated','verified']);
  assert.deepEqual([...f.authRefreshTokens.keys()].sort(), ['newer/0','unrelated/0']);
  console.log('PASS old sessions denied immediately, cleanup bounded for 1150+ sessions and 5000+ tokens on one session');

  const repair = fixture();
  repair.session('interrupted', repair.now - 30_000, 0);
  repair.session('newer', repair.now - 10_000, 1);
  await assert.rejects(repair.run('repairInterruptedReset',{userId:'other',sessionId:'interrupted'}), /unused session/);
  await assert.rejects(repair.run('repairInterruptedReset',{userId:'owner',sessionId:'newer'}), /unused session/);
  assert.equal(repair.pending.length, 0);
  assert.equal(await repair.active('old'), true);
  await repair.run('repairInterruptedReset',{userId:'owner',sessionId:'interrupted'});
  assert.equal(await repair.active('old'), false);
  assert.equal(await repair.active('interrupted'), false);
  assert.equal(await repair.active('newer'), true);
  assert.equal(await repair.active('unrelated','other'), true);
  await repair.drain();
  await repair.run('repairInterruptedReset',{userId:'owner',sessionId:'interrupted'});
  assert.equal(repair.pending.length, 0, 'retrying after cleanup is harmless');
  assert.deepEqual([...repair.authSessions.keys()].sort(), ['newer','unrelated']);
  assert.deepEqual([...repair.authRefreshTokens.keys()].sort(), ['newer/0','unrelated/0']);
  assert.equal(repair.calls.length,0);
  console.log('PASS interrupted reset repair revokes through orphan only, preserving later sessions and other users');
})().catch(error => { console.error(error); process.exitCode = 1; });
