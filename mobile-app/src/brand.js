// Brand constants: the single place for the app's display name and tagline.
// (The launcher name comes from app.json "name"; keep the two in sync.)
export const APP_NAME = 'Vayu Kavach';
export const APP_NAME_HI = 'वायु कवच';
export const TAGLINE = 'Safety & wellbeing for air warriors';
export const ORG = 'Indian Air Force';

// Mental-health helpline shown on the Home screen, in the mental-health survey and after submitting it.
// This is the only place its name and numbers are defined: change them here. `tel` is what the dialer gets;
// `dial: false` shows the number without opening the phone app (14416 cannot be called from every phone).
export const HELPLINE = {
  name: 'Mental Health Helpline',
  about: 'free, confidential, 24×7',
  numbers: [
    { label: '14416', tel: '14416', dial: false },
    { label: '1-800-891-4416', tel: '18008914416' },
  ],
};
export const EMERGENCY_NUMBER = '112';
// e.g. "Mental Health Helpline 14416 or 1-800-891-4416 (free, confidential, 24×7)"
export const HELPLINE_TEXT = `${HELPLINE.name} ${HELPLINE.numbers.map(n => n.label).join(' or ')}${HELPLINE.about ? ` (${HELPLINE.about})` : ''}`;
// survey texts (src/data/mentalSchema.json) say {helpline} where the helpline goes
export const withHelpline = s => (typeof s === 'string' ? s.split('{helpline}').join(HELPLINE_TEXT) : s);
