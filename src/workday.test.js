import { describe, expect, it } from 'vitest';
import { cityById } from './model';
import { clampStart, normalizeWorkState, startOptions, startRange, workActive, workdayState, workEndAt, workProgress, workStartAt, workedText } from './workday';

const helsinki = cityById('helsinki');
const ms = (iso) => new Date(iso).getTime();
const state = (iso, startedIso, city = helsinki) => workdayState(city, new Date(iso), startedIso ? ms(startedIso) : null);

describe('work session started with the "Start work" button', () => {
  it('floors the start to the minute and ends eight hours later', () => {
    expect(workStartAt(ms('2026-11-06T08:23:41.500Z'))).toBe(ms('2026-11-06T08:23:00Z'));
    expect(workEndAt(ms('2026-11-06T08:23:00Z'))).toBe(ms('2026-11-06T16:23:00Z'));
  });
  it('shows the start button on a weekday until work is started, at any hour', () => {
    expect(state('2026-11-06T05:00Z')).toEqual({ type: 'idle' }); // 07:00, before the old 09:00
    expect(state('2026-11-06T10:30Z')).toEqual({ type: 'idle' });
    expect(state('2026-11-06T18:00Z')).toEqual({ type: 'idle' }); // 20:00, after the old 17:00
  });
  it.each([
    ['2026-11-06T08:23:00Z', { type: 'working', hours: 8, minutes: 0 }],
    ['2026-11-06T08:23:59Z', { type: 'working', hours: 8, minutes: 0 }],
    ['2026-11-06T08:24:00Z', { type: 'working', hours: 7, minutes: 59 }],
    ['2026-11-06T12:53:10Z', { type: 'working', hours: 3, minutes: 30 }],
    ['2026-11-06T16:22:59Z', { type: 'working', hours: 0, minutes: 1 }],
    ['2026-11-06T16:23:00Z', { type: 'rest' }],
    ['2026-11-06T21:59:00Z', { type: 'rest' }], // 23:59 Helsinki, same day
  ])('counts down eight hours from the click at %s', (iso, expected) => {
    expect(state(iso, '2026-11-06T08:23:00Z')).toEqual(expected);
  });
  it('offers the button again on the next weekday', () => {
    expect(state('2026-11-09T06:00Z', '2026-11-06T08:23:00Z')).toEqual({ type: 'idle' });
    expect(state('2026-11-06T22:00Z', '2026-11-05T08:00:00Z')).toEqual({ type: 'weekend' }); // Sat 00:00 Helsinki
  });
  it.each(['2026-11-07T00:00Z', '2026-11-07T12:00Z', '2026-11-08T21:59Z'])('shows the weekend message all weekend at %s', (iso) => {
    expect(state(iso)).toEqual({ type: 'weekend' });
  });
  it('keeps counting down across midnight, even into the weekend', () => {
    expect(state('2026-11-06T23:00Z', '2026-11-06T18:00Z')).toEqual({ type: 'working', hours: 3, minutes: 0 });
  });
  it('judges "today" by the primary city calendar, not UTC or the device', () => {
    // 21:30 UTC Thursday is 23:30 Thursday in Helsinki but Friday 05:30 in Xi’an.
    const startedAt = '2026-11-05T21:30Z';
    expect(state('2026-11-06T08:00Z', startedAt, cityById('xian'))).toEqual({ type: 'rest' });
    expect(state('2026-11-06T08:00Z', startedAt, helsinki)).toEqual({ type: 'idle' }); // started Thursday in Helsinki
  });
  it('is active only between the start and the end', () => {
    const startedAt = ms('2026-11-06T08:00Z');
    expect(workActive(null, startedAt)).toBe(false);
    expect(workActive(startedAt, startedAt - 1)).toBe(false);
    expect(workActive(startedAt, startedAt)).toBe(true);
    expect(workActive(startedAt, workEndAt(startedAt))).toBe(false);
  });
  it('recovers from missing or corrupt saved state', () => {
    expect(normalizeWorkState(null)).toEqual({ startedAt: null });
    expect(normalizeWorkState({ startedAt: 'today' })).toEqual({ startedAt: null });
    expect(normalizeWorkState({ startedAt: ms('2026-11-06T08:00:30Z') })).toEqual({ startedAt: ms('2026-11-06T08:00Z') });
  });
});

describe('eight-hour progress bar', () => {
  const startedAt = ms('2026-11-06T08:23:00Z');
  it.each([
    ['2026-11-06T08:23:00Z', 0, 0],
    ['2026-11-06T08:23:59Z', 0, 0], // seconds ignored, like the countdown
    ['2026-11-06T09:53:30Z', 90, 0.1875],
    ['2026-11-06T12:23:00Z', 240, 0.5],
    ['2026-11-06T16:22:59Z', 479, 479 / 480],
    ['2026-11-06T16:23:00Z', 480, 1], // clamped once the session is over
    ['2026-11-06T23:00:00Z', 480, 1],
    ['2026-11-06T08:00:00Z', 0, 0], // clock before the start (device clock moved back)
  ])('at %s has worked %i minutes', (iso, minutes, fraction) => {
    expect(workProgress(startedAt, ms(iso))).toEqual({ minutes, fraction });
  });
  it('matches the countdown: worked + remaining = 8 hours', () => {
    const now = new Date('2026-11-06T13:01:45Z');
    const { hours, minutes } = workdayState(helsinki, now, startedAt);
    expect(workProgress(startedAt, now.getTime()).minutes + hours * 60 + minutes).toBe(480);
  });
  it('formats worked time as h:mm', () => {
    expect(workedText(0)).toBe('0:00');
    expect(workedText(90)).toBe('1:30');
    expect(workedText(479)).toBe('7:59');
    expect(workedText(480)).toBe('8:00');
  });
});

describe('start time picker (issue #39)', () => {
  // Helsinki is UTC+2 in November: 10:23:40 local.
  const now = ms('2026-11-06T08:23:40Z');
  it('offers 5-minute steps from now − 7h59m up to now, in the primary city time', () => {
    const range = startRange(helsinki, now);
    expect(range.midnight).toBe(ms('2026-11-05T22:00:00Z'));
    expect(range.min).toBe(2 * 60 + 25); // 02:24:40 → first step 02:25
    expect(range.max).toBe(10 * 60 + 20); // 10:23 → 10:20
  });
  it('never goes back before today 00:00 in the primary city', () => {
    const early = startRange(helsinki, ms('2026-11-06T01:12:00Z')); // 03:12 Helsinki
    expect(early.min).toBe(0);
    expect(early.max).toBe(3 * 60 + 10);
    expect(startRange(cityById('xian'), ms('2026-11-06T01:12:00Z'))).toMatchObject({ midnight: ms('2026-11-05T16:00:00Z'), min: 60 + 15, max: 9 * 60 + 10 });
    const justAfterMidnight = startRange(helsinki, ms('2026-11-05T22:03:00Z'));
    expect(justAfterMidnight).toMatchObject({ min: 0, max: 0 });
  });
  it('keeps the window under 8 hours when now − 7h59m falls exactly on a step', () => {
    const range = startRange(helsinki, ms('2026-11-06T08:24:00Z')); // 10:24 → 02:25 allowed
    expect(range.min).toBe(2 * 60 + 25);
    expect(workActive(range.midnight + range.min * 60000, ms('2026-11-06T08:24:00Z'))).toBe(true);
  });
  it('lists only the hours and minutes inside the range', () => {
    const range = startRange(helsinki, now);
    const first = startOptions(range, 2 * 60 + 25);
    expect(first.hours).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(first.minutes).toEqual([25, 30, 35, 40, 45, 50, 55]);
    expect(startOptions(range, 5 * 60).minutes).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
    expect(startOptions(range, 10 * 60 + 20).minutes).toEqual([0, 5, 10, 15, 20]);
  });
  it('clamps a picked time into the range checked at the moment Start is pressed', () => {
    const picked = ms('2026-11-06T00:25:00Z'); // 02:25 Helsinki, in range at 10:23
    expect(clampStart(helsinki, picked, now)).toBe(picked);
    // The dialog stayed open until 10:31: 02:25 is now more than 7h59m ago → 02:35.
    expect(clampStart(helsinki, picked, ms('2026-11-06T08:31:10Z'))).toBe(ms('2026-11-06T00:35:00Z'));
    // A time in the future (or off the grid) comes back to the latest step.
    expect(clampStart(helsinki, ms('2026-11-06T09:00:00Z'), now)).toBe(ms('2026-11-06T08:20:00Z'));
    expect(clampStart(helsinki, ms('2026-11-06T06:07:30Z'), now)).toBe(ms('2026-11-06T06:05:00Z'));
    // Opened before midnight, confirmed after it: today 00:00 is the earliest.
    expect(clampStart(helsinki, ms('2026-11-05T21:55:00Z'), ms('2026-11-05T22:01:00Z'))).toBe(ms('2026-11-05T22:00:00Z'));
    // The default (now) is the latest step.
    expect(clampStart(helsinki, now, now)).toBe(ms('2026-11-06T08:20:00Z'));
  });
});
