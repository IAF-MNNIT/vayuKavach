// The permission switches. Names, descriptions and dependencies come from the server (GET /permissions), which also says
// what the signed-in administrator may give or take (`grantable`). There is no list of permissions in the portal.
// The server checks every change again, whatever this page allows.
import { useState } from 'react';
import { Badge, Switch } from './ui.jsx';

const defsOf = groups => new Map(groups.flatMap(g => g.permissions.map(p => [p.id, p])));
// everything `id` needs, and everything that needs `id`, however far apart
function needs(defs, id, out = new Set()) { for (const n of defs.get(id).needs) if (!out.has(n)) { out.add(n); needs(defs, n, out); } return out; }
const neededBy = (defs, id) => [...defs.keys()].filter(p => needs(defs, p).has(id));

// what switching `id` would change, or why it cannot be switched
function plan(defs, held, id) {
  const on = held.has(id), also = on ? neededBy(defs, id).filter(p => held.has(p)) : [...needs(defs, id)].filter(p => !held.has(p));
  const no = [id, ...also].find(p => !defs.get(p).grantable);
  const why = !no ? null : no === id ? 'You cannot give or take this permission.'
    : on ? `"${defs.get(no).label}" needs this, and you cannot take that away.` : `This also needs "${defs.get(no).label}", which you cannot give.`;
  return { on, also, why };
}

export default function PermissionPicker({ groups, value, onChange, readOnly }) {
  const [note, setNote] = useState(null);
  const defs = defsOf(groups), held = new Set(value), order = [...defs.keys()];
  const apply = set => onChange(order.filter(p => set.has(p)));
  const toggle = id => {
    const { on, also } = plan(defs, held, id), next = new Set(held);
    [id, ...also].forEach(p => { if (on) next.delete(p); else next.add(p); });
    setNote(also.length ? `${on ? 'Also switched off' : 'Also switched on'}: ${also.map(p => defs.get(p).label).join(', ')}.` : null);
    apply(next);
  };
  // a whole group at once, as far as it is allowed
  const all = (g, on) => {
    let next = new Set(held);
    for (const p of on ? g.permissions : [...g.permissions].reverse()) {
      if (next.has(p.id) === on) continue;
      const c = plan(defs, next, p.id); if (c.why) continue;
      const set = new Set(next); [p.id, ...c.also].forEach(x => { if (on) set.add(x); else set.delete(x); }); next = set;
    }
    setNote(null); apply(next);
  };
  return (
    <div className="permissions">
      {note ? <p className="permission-note" role="status">{note}</p> : null}
      {groups.map(g => {
        const have = g.permissions.filter(p => held.has(p.id)).length;
        return (
          <fieldset key={g.id}>
            <legend>{g.label} <Badge tone={have ? 'info' : 'neutral'}>{have} of {g.permissions.length}</Badge></legend>
            {readOnly ? null : (
              <div className="permission-all">
                <button type="button" onClick={() => all(g, true)}>All<span className="sr-only"> of {g.label}</span></button>
                <button type="button" onClick={() => all(g, false)}>None<span className="sr-only"> of {g.label}</span></button>
              </div>
            )}
            {g.permissions.map(p => {
              const { why } = readOnly ? { why: null } : plan(defs, held, p.id);
              return <Switch key={p.id} label={p.label} hint={why ? `${p.description} ${why}` : p.description} title={why || undefined} checked={held.has(p.id)} disabled={readOnly || !!why} onChange={() => toggle(p.id)} />;
            })}
          </fieldset>
        );
      })}
    </div>
  );
}
