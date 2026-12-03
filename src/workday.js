import { cityDate, dateKey, pad } from './model';

export const WORK_MINUTES = 8 * 60;

// The work session begins when "Start work" is pressed, floored to the whole
// minute so its end lands exactly on the app's minute clock tick.
export function workStartAt(nowMs) {
  return nowMs - nowMs % 60000;
}

export function workEndAt(startedAt) {
  return startedAt + WORK_MINUTES * 60000;
}

export function normalizeWorkState(value) {
  const startedAt = value && typeof value === 'object' && Number.isFinite(value.startedAt) ? workStartAt(value.startedAt) : null;
  return { startedAt };
}

export function workActive(startedAt, nowMs) {
  return startedAt !== null && nowMs >= startedAt && nowMs < workEndAt(startedAt);
}

// A running session always shows its countdown (even past midnight). Otherwise
// the weekend message wins, then "work is over" for a session that started on
// the primary city's current calendar day, else the "Start work" button.
export function workdayState(city, now, startedAt) {
  const nowMs = now.getTime();
  if (workActive(startedAt, nowMs)) {
    // Ignore seconds so a session started at 10:23 still shows 08:00 at 10:23:59.
    const remaining = (workEndAt(startedAt) - workStartAt(nowMs)) / 60000;
    return { type: 'working', hours: Math.floor(remaining / 60), minutes: remaining % 60 };
  }
  const local = cityDate(city, now);
  const weekday = local.getUTCDay();
  if (weekday === 0 || weekday === 6) return { type: 'weekend' };
  if (startedAt !== null && dateKey(cityDate(city, new Date(startedAt))) === dateKey(local)) return { type: 'rest' };
  return { type: 'idle' };
}

// Whole minutes worked so far for the 8-hour bar, clamped to the session. Seconds are
// ignored like in the countdown, so worked + remaining is always exactly 8 hours.
export function workProgress(startedAt, nowMs) {
  const minutes = Math.min(WORK_MINUTES, Math.max(0, (workStartAt(nowMs) - startedAt) / 60000));
  return { minutes, fraction: minutes / WORK_MINUTES };
}

export const workedText = (minutes) => `${Math.floor(minutes / 60)}:${pad(minutes % 60)}`;

// Start time picker (issue #39): the session may start earlier than the click, on a
// 5-minute grid in the primary city's wall-clock time, from today 00:00 (primary city)
// or now − 7h59m, whichever is later, up to now. The 7h59m keeps a picked session running.
export const START_STEP = 5;
const START_LOOKBACK_MS = (WORK_MINUTES - 1) * 60000;

// `midnight` is today 00:00 in the city (epoch ms); `min` / `max` are the earliest and latest
// allowed starts as minutes since that midnight. Taken from the time of day, so a DST change
// earlier today would shift it by an hour: the picker only runs on weekdays, and EU / most
// zones switch on Sundays.
export function startRange(city, nowMs) {
  const local = cityDate(city, new Date(nowMs));
  const sinceMidnight = ((local.getUTCHours() * 60 + local.getUTCMinutes()) * 60 + local.getUTCSeconds()) * 1000 + local.getUTCMilliseconds();
  const midnight = nowMs - sinceMidnight;
  const earliest = Math.max(0, sinceMidnight - START_LOOKBACK_MS) / 60000;
  return { midnight, min: Math.ceil(earliest / START_STEP) * START_STEP, max: Math.floor(sinceMidnight / 60000 / START_STEP) * START_STEP };
}

const clampMinute = (minute, range) => Math.min(range.max, Math.max(range.min, Math.floor(minute / START_STEP) * START_STEP));

// The allowed start nearest to `pickedMs` (snapped down to the grid), checked against the
// range at `nowMs`: the dialog may stay open while the clock moves on.
export function clampStart(city, pickedMs, nowMs) {
  const range = startRange(city, nowMs);
  return range.midnight + clampMinute((pickedMs - range.midnight) / 60000, range) * 60000;
}

// Hours and, for the hour of `selected` (minutes since midnight), the minutes the selects offer.
export function startOptions(range, selected) {
  const value = clampMinute(selected, range);
  const hours = [], minutes = [];
  for (let hour = Math.floor(range.min / 60); hour <= Math.floor(range.max / 60); hour++) hours.push(hour);
  const hourStart = value - value % 60;
  for (let minute = Math.max(range.min, hourStart); minute <= Math.min(range.max, hourStart + 59); minute += START_STEP) minutes.push(minute % 60);
  return { hours, minutes };
}
