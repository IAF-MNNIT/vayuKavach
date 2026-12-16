// The permission rules of the admin portal (backend-node/src/admin/permissions.js), without server or database:
// what each permission needs, who may give what to whom, and that no group of Sub-Admins can ever gain a
// permission that none of them had. usage: node tests/permissions.test.js [simulations=3000] [seed]
const path = require('path');
const P = require(path.join(__dirname, '..', 'backend-node', 'src', 'admin', 'permissions.js'));
const RUNS = +(process.argv[2] || 3000); let seed = +(process.argv[3] || Date.now() % 1e9); const start = seed;
let pass = 0; const fails = [];
const ok = (c, name, extra) => { if (c) pass++; else { fails.push(name + (extra ? ' :: ' + String(extra).slice(0, 300) : '')); console.log('  FAIL ' + fails[fails.length - 1]); } };
const refused = (fn, code) => { try { fn(); return false; } catch (e) { return !code || e.code === code; } };
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = a => a[Math.floor(rnd() * a.length)];
const close = set => { for (let again = true; again;) { again = false; for (const p of [...set]) for (const n of P.DEFS.get(p).needs || []) if (!set.has(n)) { set.add(n); again = true; } } return P.ALL.filter(p => set.has(p)); };
const randomSet = (from = P.ALL, share = rnd()) => close(new Set(from.filter(() => rnd() < share)));
const sub = (id, permissions) => ({ id, role: P.SUB, permissions });
const SUPREME = { id: 'ADM-supreme', role: P.SUPREME, permissions: [] };

// ---------- the list itself ----------
ok(P.ALL.length === new Set(P.ALL).size && P.GROUPS.flatMap(g => g.permissions).length === P.ALL.length, 'every permission is defined once');
for (const g of P.GROUPS) for (const p of g.permissions) {
  ok(p.label && p.description && /\.$/.test(p.description), p.id + ' has a label and a description');
  ok((p.needs || []).every(n => P.DEFS.has(n) && n !== p.id), p.id + ' needs existing permissions');
  ok(!p.grant || p.grant === 'supreme' || P.DEFS.has(p.grant), p.id + ' has a valid grant rule');
}
// the functions the specification asks for, each with a permission of its own
const WANTED = { 'create sub-admins': 'admins.create', 'remove sub-admins': 'admins.remove', 'change permissions': 'admins.permissions', 'grant managing administrators': 'admins.grant_manage', 'grant changing permissions': 'admins.grant_permissions', 'view statistics': 'stats.view', 'export statistics': 'stats.export', 'view users': 'users.view', 'remove users': 'users.remove', 'activate and deactivate users': 'users.status', 'view the activity log': 'audit.view', 'export the activity log': 'audit.export', 'manage settings': 'settings.manage' };
for (const [what, id] of Object.entries(WANTED)) ok(P.DEFS.has(id), 'a permission to ' + what);
ok(new Set(Object.values(WANTED)).size === 13, 'all of them separate');

// ---------- lists sent by a client ----------
for (const bad of [null, undefined, 'users.view', {}, 5, [5], [null], ['users.view', {}], [['users.view']], ['nonsense'], ['__proto__'], ['constructor'], ['supreme'], ['USERS.VIEW'], ['users.view '], new Array(1000).fill('users.view')]) ok(refused(() => P.parse(bad), 'BAD_PERMISSIONS'), 'refused: ' + String(JSON.stringify(bad)).slice(0, 40));
ok(JSON.stringify(P.parse(['stats.view', 'users.view', 'users.view'])) === '["users.view","stats.view"]', 'sorted, without repeats');
for (const p of P.ALL) { const needs = P.DEFS.get(p).needs || []; if (needs.length) ok(refused(() => P.parse([p]), 'PERMISSION_NEEDS'), p + ' alone is refused'); ok(P.parse(close(new Set([p]))).includes(p), p + ' with what it needs is accepted'); }
ok(P.held(sub('a', ['users.view', 'from.a.newer.version'])).size === 1, 'unknown stored permissions count for nothing');
ok(P.held(Object.assign({}, SUPREME)).size === P.ALL.length, 'the Supreme Admin holds everything');
ok(P.held({ id: 'x', role: 'Supreme', permissions: [] }).size === 0 && P.held({ id: 'x', permissions: undefined }).size === 0, 'any other role holds only what is stored');

// ---------- one step: every pair of a permission and an administrator ----------
for (const p of P.ALL) {
  ok(P.canGrant(SUPREME, p), 'the Supreme Admin can give ' + p);
  ok(!P.canGrant(sub('a', P.ALL.filter(x => x !== p)), p), 'nobody can give ' + p + ' without holding it');
  const g = P.DEFS.get(p).grant, all = sub('a', P.ALL);
  ok(P.canGrant(all, p) === (g !== 'supreme'), `with every permission: ${p} can ${g === 'supreme' ? 'not ' : ''}be given`);
  if (g && g !== 'supreme') ok(!P.canGrant(sub('a', P.ALL.filter(x => x !== g)), p), `${p} cannot be given without ${g}`);
}
ok(refused(() => P.checkTarget(SUPREME, SUPREME), 'NOT_YOURSELF'), 'not even the Supreme Admin can change their own role');
ok(refused(() => P.checkTarget(sub('a', P.ALL), SUPREME), 'SUPREME_PROTECTED'), 'a Sub-Admin with every permission cannot touch the Supreme Admin');
ok(refused(() => P.checkTarget(sub('a', P.ALL), sub('a', P.ALL)), 'NOT_YOURSELF'), 'nobody can change their own account');
ok(refused(() => P.checkTarget(sub('a', ['admins.view', 'admins.permissions']), sub('b', ['stats.view'])), 'HIGHER_ADMIN'), 'nobody can manage an administrator who may do more');
ok(refused(() => P.checkGrant(sub('a', ['users.view']), ['stats.view', 'users.view'], ['users.view']), 'CANNOT_GRANT'), 'taking away needs the same right as giving');
for (let i = 0; i < 2000; i++) {
  const actor = sub('a', randomSet()), before = randomSet(), after = randomSet(), have = P.held(actor);
  let r = null; try { r = P.checkGrant(actor, before, after); } catch (e) { /* refused */ }
  const changed = before.filter(p => !after.includes(p)).concat(after.filter(p => !before.includes(p)));
  if (r ? !changed.every(p => have.has(p) && P.canGrant(actor, p)) : changed.every(p => P.canGrant(actor, p))) { ok(false, 'random change judged wrongly', JSON.stringify({ actor, before, after })); break; }
  pass++;
}
{ const a = sub('a', randomSet(P.ALL, 0.6)), d = P.describe(a).flatMap(g => g.permissions); ok(d.length === P.ALL.length && d.every(p => p.grantable === P.canGrant(a, p.id)), 'the portal is told exactly what can be given'); }

// ---------- many steps: can Sub-Admins working together get more than they had? ----------
// Plays random sequences of changes with the same checks, in the same order, as admins.js.
const NEED = { permissions: 'admins.permissions', create: 'admins.create', remove: 'admins.remove', status: 'admins.status', password: 'admins.password' };
let done = 0;
for (let run = 0; run < RUNS; run++) {
  const team = Array.from({ length: 2 + Math.floor(rnd() * 4) }, (_, i) => sub('s' + i, randomSet()));
  const union = new Set(team.flatMap(a => a.permissions)), only = ['admins.grant_manage', 'admins.grant_permissions'], holders = only.map(p => new Set(team.filter(a => a.permissions.includes(p)).map(a => a.id)));
  let bad = null;
  for (let step = 0; step < 40 && !bad; step++) {
    const actor = pick(team), what = pick(Object.keys(NEED));
    if (!P.held(actor).has(NEED[what])) continue;
    const own = JSON.stringify(actor.permissions), want = rnd() < 0.7 ? randomSet([...P.held(actor)]) : randomSet();
    try {
      if (what === 'create') { const to = P.parse(want); P.checkGrant(actor, [], to); team.push(sub('n' + run + '-' + step, to)); }
      else {
        const target = rnd() < 0.05 ? SUPREME : pick(team);
        P.checkTarget(actor, target);
        if (target === SUPREME || target === actor) { bad = 'changed the Supreme Admin or themselves'; break; }
        if (what === 'permissions') { const to = P.parse(want); P.checkGrant(actor, target.permissions, to); target.permissions = to; }
        else if ([...P.held(target)].some(p => !P.held(actor).has(p))) bad = 'managed an administrator with more permissions';
        else if (what === 'remove' && team.length > 2) team.splice(team.indexOf(target), 1);
      }
      done++;
    } catch (e) { if (!e.code) throw e; }
    if (JSON.stringify(actor.permissions) !== own) bad = 'changed their own permissions';
    const now = team.flatMap(a => a.permissions); const extra = now.find(p => !union.has(p)); if (extra) bad = 'gained ' + extra;
    only.forEach((p, i) => { if (team.some(a => a.permissions.includes(p) && !holders[i].has(a.id))) bad = p + ' was given without the Supreme Admin'; });
    if (SUPREME.permissions.length || SUPREME.role !== P.SUPREME) bad = 'the Supreme Admin was changed';
    for (const a of team) if (refused(() => P.parse(a.permissions))) bad = 'a set of permissions misses something it needs';
  }
  if (bad) { ok(false, `simulation ${run}: ${bad}`, 'seed ' + start); break; }
  pass++;
}
ok(done > RUNS, 'the simulations made real changes', done);
console.log(`\nPermission rules: ${pass} passed, ${fails.length} failed (${RUNS} simulations, ${done} changes, seed ${start})`);
process.exit(fails.length ? 1 : 0);
