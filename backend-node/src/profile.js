// The personal details of an account, checked the same way wherever they come from: registration and profile
// edits in the app, and users added or edited in the admin portal.
const COMMANDS = ['WAC', 'SWAC', 'CAC', 'EAC', 'SAC', 'TC', 'MC'];
const FIELDS = ['name', 'rank', 'serviceNo', 'unit', 'command'];
const text = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '').slice(0, max + 1);

// returns { value, errors }; `partial` (profile edit) only checks the fields that are present
function cleanProfile(body, partial) {
  const errors = [], value = {};
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const field = (k, max, re, msg) => {
    if (partial && b[k] === undefined) return;
    const v = text(b[k], max);
    if (!v) errors.push(`${k} is required`);
    else if (v.length > max) errors.push(`${k} is too long (max ${max})`);
    else if (re && !re.test(v)) errors.push(msg);
    else value[k] = v;
  };
  field('name', 80, /^[\p{L}\p{M} .'-]+$/u, 'name may only contain letters, spaces, . \' and -');
  field('rank', 40, /^[\p{L}\p{M}\p{N} .()/-]+$/u, 'rank contains invalid characters');
  field('serviceNo', 20, /^[A-Za-z0-9/-]+$/, 'serviceNo may only contain letters, digits, / and -');
  field('unit', 80, /^[\p{L}\p{M}\p{N} .,()/&'-]+$/u, 'unit contains invalid characters');
  if (!partial || b.command !== undefined) {
    if (COMMANDS.indexOf(b.command) < 0) errors.push('command must be one of ' + COMMANDS.join(', '));
    else value.command = b.command;
  }
  return { value, errors };
}

module.exports = { COMMANDS, FIELDS, cleanProfile };
