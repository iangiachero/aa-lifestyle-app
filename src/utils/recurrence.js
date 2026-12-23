import { addDays, addWeeks, addMonths, addYears, differenceInCalendarDays, format, isAfter, isBefore, isEqual } from 'date-fns';

function dateFromStr(str) {
  const [year, month, day] = str.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function isExcluded(dateStr, exceptions) {
  if (!exceptions || !Array.isArray(exceptions)) return false;
  return exceptions.includes(dateStr);
}

const STEP = { daily: addDays, weekly: addWeeks, monthly: addMonths, yearly: addYears };

// Still running when its next repeat starts: that End Date was meant as "until".
// Taken as the length of every repeat, they piled up on each other and never
// stopped. The event alone already shows on each day up to its End Date.
function overlapsNextRepeat(event, nextDate) {
  const next = format(nextDate, 'yyyy-MM-dd');
  if (!event.end_date || event.end_date < next) return false;
  // Ending by its own start time (11 PM to 1 AM, daily) it stops just before.
  const start = event.start_time?.slice(0, 5);
  const end = event.end_time?.slice(0, 5);
  return event.end_date > next || !start || !end || end > start;
}

function generateInstances(event, rangeStart, rangeEnd) {
  const instances = [];
  const baseDate = dateFromStr(event.date);
  const step = STEP[event.repeat];
  if (!step || overlapsNextRepeat(event, step(baseDate, 1))) return instances;
  const exceptions = event.recurrence_exceptions || [];
  const endDate = event.recurrence_end_date ? dateFromStr(event.recurrence_end_date) : null;

  // Each repeat lasts as long as the original. With the original's own end date
  // it ended before it began, and expandMultiDayEvents dropped it.
  const span = event.end_date ? Math.max(0, differenceInCalendarDays(dateFromStr(event.end_date), baseDate)) : 0;

  let current = baseDate;
  // Where earlier versions put the same repeat (see the end of the loop): the
  // ones deleted or moved back then are stored in the exceptions by that date.
  let formerly = baseDate;
  let safetyLimit = 0;
  const maxIterations = 1500;

  while (safetyLimit < maxIterations) {
    safetyLimit++;

    const currentStr = format(current, 'yyyy-MM-dd');

    if (endDate && isAfter(current, endDate)) break;
    if (isAfter(current, rangeEnd)) break;

    // By its last day, so one that began before the range and runs into it counts.
    if (!isBefore(addDays(current, span), rangeStart)) {
      if (!isExcluded(currentStr, exceptions) && !isExcluded(format(formerly, 'yyyy-MM-dd'), exceptions)) {
        if (isEqual(current, baseDate)) {
        } else {
          instances.push({
            ...event,
            date: currentStr,
            end_date: span ? format(addDays(current, span), 'yyyy-MM-dd') : null,
            isRecurringInstance: true,
            baseEventId: event.id,
            id: `${event.id}_${currentStr}`,
          });
        }
      }
    }

    // Always counted from the first date: stepping from the previous one, the
    // 31st became the 28th in February and stayed there for good.
    current = step(baseDate, safetyLimit);
    formerly = step(formerly, 1);
  }

  return instances;
}

export function expandRecurringEvents(events, rangeStart, rangeEnd) {
  const result = [];

  for (const event of events) {
    const eventDate = dateFromStr(event.date);
    const exceptions = event.recurrence_exceptions || [];
    const eventDateStr = format(eventDate, 'yyyy-MM-dd');

    const isExcludedOnBase = isExcluded(eventDateStr, exceptions);

    if (!isExcludedOnBase) {
      const lastDate = event.end_date ? dateFromStr(event.end_date) : eventDate;
      const inRange = !isAfter(eventDate, rangeEnd) && !isBefore(lastDate, rangeStart);
      if (inRange) {
        result.push({ ...event, isRecurringInstance: false });
      } else if (event.repeat === 'none' || !event.repeat) {
        result.push({ ...event, isRecurringInstance: false });
      }
    }

    if (event.repeat && event.repeat !== 'none') {
      const instances = generateInstances(event, rangeStart, rangeEnd);
      result.push(...instances);
    }
  }

  return result;
}

export function getRecurrenceRangeForCalendar() {
  const today = new Date();
  const rangeStart = addYears(today, -1);
  const rangeEnd = addYears(today, 2);
  return { rangeStart, rangeEnd };
}

export function expandMultiDayEvents(events) {
  const result = [];
  for (const event of events) {
    const startStr = event.date;
    const endStr = event.end_date && event.end_date !== startStr ? event.end_date : null;
    // 11 PM to midnight is over as the next day begins, so it isn't on that day.
    const endsAtMidnight = endStr && event.end_time?.startsWith('00:00')
      && event.start_time && !event.start_time.startsWith('00:00')
      && endStr === format(addDays(dateFromStr(startStr), 1), 'yyyy-MM-dd');

    if (!endStr || endsAtMidnight) {
      result.push(event);
      continue;
    }

    const start = dateFromStr(startStr);
    const end = dateFromStr(endStr);
    let current = start;

    const endStr2 = format(end, 'yyyy-MM-dd');
    while (!isAfter(current, end)) {
      const displayDate = format(current, 'yyyy-MM-dd');
      const isFirst = displayDate === startStr;
      const isLast = displayDate === endStr2;
      result.push({
        ...event,
        display_date: displayDate,
        is_multi_day: true,
        is_first_day: isFirst,
        is_last_day: isLast,
        is_middle_day: !isFirst && !isLast,
      });
      current = addDays(current, 1);
    }
  }
  return result;
}
