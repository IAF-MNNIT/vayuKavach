import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { C, F, S, R } from '../theme';
import { Icon, PressableScale, Sheet, Button, tap } from './ui';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = n => String(n).padStart(2, '0');
const dayStart = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const fmtDate = d => d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
export const fmtTime = d => pad(d.getHours()) + ':' + pad(d.getMinutes()); // always 24-hour
export const fmtDateTime = d => fmtDate(d) + ' · ' + fmtTime(d);

// ---------------- calendar (month grid) ----------------
function CalendarGrid({ value, min, max, onPick }) {
  const [view, setView] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const y = view.getFullYear(), m = view.getMonth();
  const lo = min ? dayStart(min) : null, hi = max ? dayStart(max) : null;
  const canPrev = !lo || new Date(y, m, 0) >= lo; // last day of the previous month is still allowed
  const canNext = !hi || new Date(y, m + 1, 1) <= hi; // first day of the next month is still allowed
  const lead = new Date(y, m, 1).getDay(); const days = new Date(y, m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(new Date(y, m, d));
  while (cells.length % 7) cells.push(null);
  const today = new Date();
  const allowed = d => (!lo || d >= lo) && (!hi || d <= hi);
  const nav = (step, ok) => { if (!ok) { tap('error'); return; } tap('select'); setView(new Date(y, m + step, 1)); };
  return (
    <View style={{ gap: S.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <PressableScale onPress={() => nav(-1, canPrev)} style={navBtn(canPrev)} accessibilityLabel="Previous month"><Icon name="chevron-left" color={canPrev ? C.primary : C.outlineVariant} /></PressableScale>
        <Text style={F.titleLg}>{MONTHS[m]} {y}</Text>
        <PressableScale onPress={() => nav(1, canNext)} style={navBtn(canNext)} accessibilityLabel="Next month"><Icon name="chevron-right" color={canNext ? C.primary : C.outlineVariant} /></PressableScale>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEK.map(w => <Text key={w} style={[F.labelSm, { width: `${100 / 7}%`, textAlign: 'center' }]}>{w}</Text>)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map((d, i) => {
          if (!d) return <View key={'e' + i} style={{ width: `${100 / 7}%`, height: 44 }} />;
          const ok = allowed(d); const on = sameDay(d, value); const isToday = sameDay(d, today);
          return (
            <View key={d.getDate()} style={{ width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <PressableScale disabled={!ok} haptic="select" scaleTo={0.88} onPress={() => onPick(d)} accessibilityLabel={fmtDate(d)}
                style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.primary : 'transparent', borderWidth: isToday && !on ? 1 : 0, borderColor: C.primary }}>
                <Text style={[F.labelLg, { color: on ? C.white : ok ? C.text : C.outlineVariant }]}>{d.getDate()}</Text>
              </PressableScale>
            </View>
          );
        })}
      </View>
      {allowed(dayStart(today)) ? (
        <PressableScale onPress={() => onPick(dayStart(today))} style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: S.md, paddingVertical: S.sm, borderRadius: R.full, backgroundColor: C.primaryContainer }}>
          <Icon name="today" size={18} color={C.primary} /><Text style={[F.labelLg, { color: C.primary }]}>Today</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}
const navBtn = ok => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: ok ? C.card : 'transparent' });

// ---------------- clock (24-hour dial) ----------------
const DIAL = 264, MID = DIAL / 2, CELL = 36;
const OUTER = MID - CELL / 2 - 4, INNER = OUTER - 42;
// hours: outer ring 00-11, inner ring 12-23 · minutes: one ring, 5-minute marks (fine-tune with -1 / +1)
function dialPos(i, r) { const a = (i % 12) * Math.PI / 6; return { left: MID + r * Math.sin(a) - CELL / 2, top: MID - r * Math.cos(a) - CELL / 2 }; }

function ClockDial({ mode, hour, minute, onHour, onMinute, hourOk, minuteOk }) {
  const sel = mode === 'hour' ? hour : minute;
  const handR = mode === 'hour' ? (hour >= 12 ? INNER : OUTER) : OUTER;
  const handAngle = mode === 'hour' ? (hour % 12) * 30 : minute * 6;
  const marks = mode === 'hour'
    ? Array.from({ length: 24 }, (_, h) => ({ v: h, r: h < 12 ? OUTER : INNER, slot: h % 12, ok: hourOk(h), small: h >= 12 }))
    : Array.from({ length: 12 }, (_, k) => ({ v: k * 5, r: OUTER, slot: k, ok: minuteOk(k * 5), small: false }));
  return (
    <View style={{ width: DIAL, height: DIAL, borderRadius: MID, backgroundColor: C.card, alignSelf: 'center' }}>
      {/* hand: a bar twice the radius, centred on the dial and rotated; only its upper half is painted */}
      <View pointerEvents="none" style={{ position: 'absolute', left: MID - 1, top: MID - handR, width: 2, height: handR * 2, transform: [{ rotate: handAngle + 'deg' }] }}>
        <View style={{ height: handR, backgroundColor: C.primary }} />
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', left: MID - 4, top: MID - 4, width: 8, height: 8, borderRadius: 4, backgroundColor: C.primary }} />
      {marks.map(mk => {
        const on = mk.v === sel; // a minute between 5-minute marks has no highlighted label; the hand still points at it
        const p = dialPos(mk.slot, mk.r);
        return (
          <PressableScale key={mk.v} disabled={!mk.ok} haptic="select" scaleTo={0.85} accessibilityLabel={(mode === 'hour' ? 'Hour ' : 'Minute ') + pad(mk.v)}
            onPress={() => mode === 'hour' ? onHour(mk.v) : onMinute(mk.v)}
            style={[p, { position: 'absolute', width: CELL, height: CELL, borderRadius: CELL / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.primary : 'transparent' }]}>
            <Text style={[mk.small ? F.label : F.labelLg, { color: on ? C.white : mk.ok ? C.text : C.outlineVariant }]}>{pad(mk.v)}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

// ---------------- date & time field ----------------
// Shows the selected date and time. Tap it: a calendar opens; picking a day opens the 24-hour clock
// (hour first, then minute). Nothing changes until "Set" is pressed. Times outside [min, max] are disabled.
export function DateTimeField({ value, onChange, min, max, label = 'Date & time' }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState('date'); // date -> hour -> minute
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (open) { setDraft(value); setStep('date'); } }, [open]);

  const lim = { lo: min ? min.getTime() : -Infinity, hi: max ? max.getTime() : Infinity };
  const at = (h, mi) => { const d = new Date(draft); d.setHours(h, mi, 0, 0); return d.getTime(); };
  // an hour is selectable when any minute in it is in range; a minute when that exact time is
  const hourOk = h => at(h, 59) >= lim.lo && at(h, 0) <= lim.hi;
  const minuteOk = mi => at(draft.getHours(), mi) >= lim.lo && at(draft.getHours(), mi) <= lim.hi;
  const clamp = d => { const t = Math.min(lim.hi, Math.max(lim.lo, d.getTime())); const x = new Date(t); x.setSeconds(0, 0); return x; };

  const pickDay = day => { const d = new Date(day); d.setHours(draft.getHours(), draft.getMinutes(), 0, 0); setDraft(clamp(d)); setStep('hour'); };
  const pickHour = h => { const d = new Date(draft); d.setHours(h); setDraft(clamp(d)); setStep('minute'); };
  const pickMinute = mi => { const d = new Date(draft); d.setMinutes(mi); setDraft(clamp(d)); };
  const nudge = k => { const d = new Date(draft); d.setMinutes(d.getMinutes() + k); if (d.getHours() !== draft.getHours() || d.getTime() < lim.lo || d.getTime() > lim.hi) { tap('error'); return; } tap('select'); setDraft(d); };
  const confirm = () => { setOpen(false); onChange(clamp(draft)); };

  const seg = (txt, on, onPress, a11y) => (
    <PressableScale onPress={onPress} accessibilityLabel={a11y} style={{ paddingHorizontal: S.md, paddingVertical: 4, borderRadius: R.md, backgroundColor: on ? C.primaryContainer : C.card }}>
      <Text style={{ fontSize: 44, lineHeight: 52, fontWeight: '700', color: on ? C.primary : C.textMuted, fontVariant: ['tabular-nums'] }}>{txt}</Text>
    </PressableScale>
  );

  return (
    <>
      <PressableScale onPress={() => setOpen(true)} scaleTo={0.98} accessibilityLabel={'Change ' + label.toLowerCase() + ', currently ' + fmtDateTime(value)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderRadius: R.md, borderWidth: 1, borderColor: C.primary, backgroundColor: C.primaryContainer }}>
        <Icon name="event" size={26} color={C.primary} />
        <View style={{ flex: 1 }}>
          <Text style={[F.titleLg, { color: C.primary }]}>{fmtDate(value)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="schedule" size={16} color={C.primary} />
            <Text style={[F.titleLg, { color: C.primary, fontVariant: ['tabular-nums'] }]}>{fmtTime(value)} hrs</Text>
          </View>
        </View>
        <Icon name="edit" color={C.primary} />
      </PressableScale>

      <Sheet visible={open} onClose={() => setOpen(false)}
        title={step === 'date' ? 'Select date' : step === 'hour' ? 'Select hour' : 'Select minute'}
        subtitle={fmtDate(draft) + ' · ' + fmtTime(draft) + ' hrs (24-hour)'}>
        {step === 'date' ? (
          <CalendarGrid value={draft} min={min} max={max} onPick={pickDay} />
        ) : (
          <View style={{ gap: S.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
              {seg(pad(draft.getHours()), step === 'hour', () => setStep('hour'), 'Edit hour')}
              <Text style={{ fontSize: 44, fontWeight: '700', color: C.textMuted }}>:</Text>
              {seg(pad(draft.getMinutes()), step === 'minute', () => setStep('minute'), 'Edit minute')}
            </View>
            <ClockDial mode={step} hour={draft.getHours()} minute={draft.getMinutes()} onHour={pickHour} onMinute={pickMinute} hourOk={hourOk} minuteOk={minuteOk} />
            {step === 'minute' ? (
              <View style={{ flexDirection: 'row', justifyContent: 'center', gap: S.md }}>
                <PressableScale onPress={() => nudge(-1)} style={fine} accessibilityLabel="One minute earlier"><Icon name="remove" color={C.primary} /><Text style={[F.labelLg, { color: C.primary }]}>1 min</Text></PressableScale>
                <PressableScale onPress={() => nudge(1)} style={fine} accessibilityLabel="One minute later"><Icon name="add" color={C.primary} /><Text style={[F.labelLg, { color: C.primary }]}>1 min</Text></PressableScale>
              </View>
            ) : <Text style={[F.labelSm, { textAlign: 'center' }]}>Outer ring 00–11 · inner ring 12–23</Text>}
            <View style={{ flexDirection: 'row', gap: S.md }}>
              <Button title="Date" icon="event" variant="secondary" onPress={() => setStep('date')} style={{ flex: 1 }} />
              <Button title="Set" icon="check" onPress={confirm} style={{ flex: 1 }} />
            </View>
          </View>
        )}
      </Sheet>
    </>
  );
}
const fine = { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: S.md, paddingVertical: S.sm, borderRadius: R.full, backgroundColor: C.primaryContainer };
