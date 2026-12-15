// The one definition of what an administrator can be allowed to do, and of who may give which permission to whom.
// The portal draws its permission switches from this list (GET /api/admin/permissions) and every admin route
// names the permission it needs (adminApi.js). No database or Express here: plain functions, tested on their own.
//
// There are no fixed roles. The Supreme Admin holds every permission, always. A Sub-Admin holds exactly the
// permissions stored on the account, in any combination.
//
// Giving and taking permissions, all of it checked on the server:
//  1. Creating administrators and changing their permissions are separate permissions.
//  2. Nobody can give or take a permission they do not hold themselves.
//  3. The permissions to manage administrators (create, deactivate, remove, set passwords) can only be given or
//     taken by someone who also holds "Let others manage administrators"; the permission to change permissions only
//     by someone who also holds "Let others change permissions". Those two can only be given by the Supreme Admin.
//  4. Nobody can change their own permissions, status or role.
//  5. Nobody but the server's own configuration can make or change the Supreme Admin.
//  6. A Sub-Admin can only manage administrators who hold no permission that the Sub-Admin lacks.
const { fail } = require('../http');

const SUPREME = 'supreme', SUB = 'sub';

// needs: permissions that must be held as well; grant: what a Sub-Admin must hold, besides the permission itself,
// to give it to someone else or take it away ('supreme' = only the Supreme Admin can)
const GROUPS = [
  { id: 'users', label: 'Users', permissions: [
    { id: 'users.view', label: 'View users', description: 'See the list of users and their details: name, service number, unit and mobile number.' },
    { id: 'users.create', label: 'Add users', description: 'Register a person by mobile number, for example while self-registration is switched off.', needs: ['users.view'] },
    { id: 'users.edit', label: 'Edit users', description: 'Correct personal details and change or enter a mobile number.', needs: ['users.view'] },
    { id: 'users.status', label: 'Activate and deactivate users', description: 'Block an account from signing in, or allow it again.', needs: ['users.view'] },
    { id: 'users.remove', label: 'Remove users', description: 'Remove an account and free its mobile number.', needs: ['users.view'] },
    { id: 'users.export', label: 'Export users', description: 'Download the user list as a file.', needs: ['users.view'] },
  ] },
  { id: 'stats', label: 'Statistics', permissions: [
    { id: 'stats.view', label: 'View statistics', description: 'See the figures and findings of the statistics engine for all three modules.' },
    { id: 'stats.export', label: 'Export statistics', description: 'Download the statistics as Excel, CSV or JSON.', needs: ['stats.view'] },
  ] },
  { id: 'records', label: 'Surveys and reports', permissions: [
    { id: 'records.view', label: 'View records', description: 'Read road and firing surveys and reports, with photos. Mental-health responses are never shown to anyone.' },
    { id: 'records.export', label: 'Export records', description: 'Download road and firing surveys and reports as a file.', needs: ['records.view'] },
  ] },
  { id: 'admins', label: 'Administrators', permissions: [
    { id: 'admins.view', label: 'View administrators', description: 'See who is an administrator and what each one may do.' },
    { id: 'admins.create', label: 'Create administrators', description: 'Make a registered user an administrator.', needs: ['admins.view'], grant: 'admins.grant_manage' },
    { id: 'admins.status', label: 'Activate and deactivate administrators', description: "Block an administrator's access to the portal, or allow it again.", needs: ['admins.view'], grant: 'admins.grant_manage' },
    { id: 'admins.remove', label: 'Remove administrators', description: 'Take the administrator role away from a person.', needs: ['admins.view'], grant: 'admins.grant_manage' },
    { id: 'admins.password', label: 'Set administrator passwords', description: 'Give an administrator a new password. They must change it at the next sign-in.', needs: ['admins.view'], grant: 'admins.grant_manage' },
    { id: 'admins.permissions', label: 'Change permissions', description: 'Change what other administrators may do, within your own permissions.', needs: ['admins.view'], grant: 'admins.grant_permissions' },
    { id: 'admins.grant_manage', label: 'Let others manage administrators', description: 'Give or take the permissions to create, deactivate and remove administrators and to set their passwords.', needs: ['admins.permissions'], grant: 'supreme' },
    { id: 'admins.grant_permissions', label: 'Let others change permissions', description: 'Give or take the permission to change other administrators\' permissions.', needs: ['admins.permissions'], grant: 'supreme' },
  ] },
  { id: 'audit', label: 'Activity log', permissions: [
    { id: 'audit.view', label: 'View the activity log', description: 'See what administrators did, and check that the log is intact.' },
    { id: 'audit.export', label: 'Export the activity log', description: 'Download the log as a file.', needs: ['audit.view'] },
  ] },
  { id: 'settings', label: 'Settings', permissions: [
    { id: 'settings.manage', label: 'Manage settings', description: 'Change application settings, such as self-registration and how often phones look for new data.' },
  ] },
];
const DEFS = new Map(GROUPS.flatMap(g => g.permissions.map(p => [p.id, p])));
const ALL = [...DEFS.keys()];
const labels = ids => ids.map(id => (DEFS.has(id) ? DEFS.get(id).label : id));

// what an administrator may do right now; unknown names (from a newer version) count for nothing
const held = admin => new Set(admin.role === SUPREME ? ALL : (admin.permissions || []).filter(p => DEFS.has(p)));

// may `actor` give `id` to another administrator, or take it away?
function canGrant(actor, id) {
  if (actor.role === SUPREME) return true;
  const have = held(actor), grant = (DEFS.get(id) || {}).grant;
  return have.has(id) && (!grant || (grant !== 'supreme' && have.has(grant)));
}

// a list of permissions as sent by a client -> the same list in registry order; throws when it makes no sense
function parse(list) {
  if (!Array.isArray(list) || list.length > ALL.length || list.some(p => typeof p !== 'string')) throw fail(400, 'BAD_PERMISSIONS', 'permissions must be a list of permission names');
  const unknown = list.find(p => !DEFS.has(p));
  if (unknown !== undefined) throw fail(400, 'BAD_PERMISSIONS', 'Unknown permission: ' + unknown.slice(0, 40));
  const want = new Set(list);
  for (const p of want) for (const n of DEFS.get(p).needs || []) if (!want.has(n)) throw fail(400, 'PERMISSION_NEEDS', `"${DEFS.get(p).label}" also needs "${DEFS.get(n).label}"`);
  return ALL.filter(p => want.has(p));
}

// throws unless `actor` may change a set of permissions from `before` to `after`; returns what is added and removed
function checkGrant(actor, before, after) {
  const added = after.filter(p => !before.includes(p)), removed = before.filter(p => !after.includes(p) && DEFS.has(p));
  const no = added.concat(removed).filter(p => !canGrant(actor, p));
  if (no.length) throw fail(403, 'CANNOT_GRANT', 'You cannot give or take: ' + labels(no).join(', '), { permissions: no });
  return { added, removed };
}

// throws unless `actor` may manage `target` at all (rules 4 to 6)
function checkTarget(actor, target) {
  if (target.id === actor.id) throw fail(403, 'NOT_YOURSELF', 'You cannot do this to your own administrator account');
  if (target.role === SUPREME) throw fail(403, 'SUPREME_PROTECTED', 'The Supreme Admin can only be changed on the server itself');
  if (actor.role === SUPREME) return;
  const have = held(actor), more = [...held(target)].filter(p => !have.has(p));
  if (more.length) throw fail(403, 'HIGHER_ADMIN', 'This administrator has permissions that you do not have: ' + labels(more).join(', '), { permissions: more });
}

// the registry for the portal, marked with what `actor` may give to others
const describe = actor => GROUPS.map(g => ({ id: g.id, label: g.label, permissions: g.permissions.map(p => ({ id: p.id, label: p.label, description: p.description, needs: p.needs || [], grantable: canGrant(actor, p.id) })) }));

module.exports = { SUPREME, SUB, GROUPS, DEFS, ALL, labels, held, canGrant, parse, checkGrant, checkTarget, describe };
