// Moving an event's start time drags its end time along, the way Google
// Calendar does: the duration the user already had is kept, and an event with
// no usable end yet gets one hour. Ava asked for this so picking 4pm doesn't
// leave a 2pm end behind that has to be fixed by hand.

const DEFAULT_DURATION_MIN = 60;
const DAY_MIN = 24 * 60;

function toMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function toHHMM(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseDate(iso) {
  const [y, mo, d] = iso.split('-').map((n) => parseInt(n, 10));
  return new Date(y, mo - 1, d);
}

function dayDiff(fromIso, toIso) {
  return Math.round((parseDate(toIso) - parseDate(fromIso)) / 86400000);
}

function addDays(iso, days) {
  const dt = parseDate(iso);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

/**
 * Same idea for the start date: a multi-day event keeps its length and a
 * one-day event stays on one day, whichever way the date moves.
 */
export function withStartDate(event, newDate) {
  if (!newDate) return event;
  const days = event.date && event.end_date ? Math.max(0, dayDiff(event.date, event.end_date)) : 0;
  return { ...event, date: newDate, end_date: days ? addDays(newDate, days) : '' };
}

/**
 * End date to store after an edit in a sheet that only shows the start date
 * (Home): it follows the start, as in the Calendar. An event that ran past
 * midnight and now ends after it starts fits in one day again.
 */
export function endDateAfterEdit(original, edited) {
  const moved = withStartDate(original, edited.date).end_date;
  if (!moved) return null;
  const hhmm = (time) => (time || '').slice(0, 5);
  const ranPastMidnight = original.end_time && hhmm(original.end_time) <= hhmm(original.start_time)
    && moved === addDays(edited.date, 1);
  return ranPastMidnight && hhmm(edited.end_time) > hhmm(edited.start_time) ? null : moved;
}

/**
 * Returns the event with `start_time` set to `newStart` and `end_time` moved
 * to keep the previous duration (one hour if there was no usable one).
 *
 * With `supportsEndDate` the duration is measured across `end_date`, so a
 * multi-day event keeps its length and an end that passes midnight rolls onto
 * the next day. Without it (the Home sheet stores a single date) the end is
 * clamped to 23:59 rather than wrapping round to before the start.
 */
export function withStartTime(event, newStart, { supportsEndDate = false } = {}) {
  const next = { ...event, start_time: newStart };
  const start = toMinutes(newStart);
  if (start === null) return next;

  const hasDates = supportsEndDate && event.date;
  const endDayOffset = hasDates && event.end_date ? Math.max(0, dayDiff(event.date, event.end_date)) : 0;

  const oldStart = toMinutes(event.start_time);
  const oldEndRaw = toMinutes(event.end_time);
  const oldEnd = oldEndRaw === null ? null : oldEndRaw + endDayOffset * DAY_MIN;
  const duration = oldStart !== null && oldEnd !== null && oldEnd > oldStart
    ? oldEnd - oldStart
    : DEFAULT_DURATION_MIN;

  let end = start + duration;
  if (hasDates) {
    const days = Math.floor(end / DAY_MIN);
    end -= days * DAY_MIN;
    next.end_date = addDays(event.date, days);
  } else if (end >= DAY_MIN) {
    end = DAY_MIN - 1;
  }
  next.end_time = toHHMM(end);
  return next;
}
