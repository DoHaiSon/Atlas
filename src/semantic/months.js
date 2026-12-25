/**
 * Months on the timeline as one number: a time value t counts years, and a
 * whole number Y is December of Y (the end of that year, as the year view
 * always was). January of Y is Y - 11/12. Old year links keep working.
 */

const ROUND = 1e6;

/** One month as a time value step. */
export const MONTH = 1 / 12;

/**
 * Time value of one month.
 *
 * Parameters
 * ----------
 * year
 *     Calendar year.
 * month
 *     Month 0 (January) to 11 (December).
 *
 * Returns
 * -------
 * t
 *     Time value.
 */
export function monthTime(year, month) {
  return Math.round((year * 12 + month - 11) / 12 * ROUND) / ROUND;
}

/**
 * Year and month of a time value, snapped to the nearest month.
 *
 * Parameters
 * ----------
 * t
 *     Time value.
 *
 * Returns
 * -------
 * ym
 *     { year, month } with month 0..11.
 */
export function monthOf(t) {
  const k = Math.round(Number(t) * 12) + 11;
  return { year: Math.floor(k / 12), month: ((k % 12) + 12) % 12 };
}

/**
 * Snap a time value to its month.
 *
 * Parameters
 * ----------
 * t
 *     Time value.
 *
 * Returns
 * -------
 * t
 *     Time value of the nearest month.
 */
export function snapMonth(t) {
  const { year, month } = monthOf(t);
  return monthTime(year, month);
}

/**
 * Time value of a moment (the month it falls in).
 *
 * Parameters
 * ----------
 * ms
 *     Milliseconds since the epoch.
 *
 * Returns
 * -------
 * t
 *     Time value.
 */
export function timeOfMs(ms) {
  const d = new Date(ms);
  return monthTime(d.getUTCFullYear(), d.getUTCMonth());
}

/**
 * Last millisecond of the month a time value shows.
 *
 * Parameters
 * ----------
 * t
 *     Time value (a whole year means the end of December).
 *
 * Returns
 * -------
 * ms
 *     Milliseconds since the epoch.
 */
export function endOfMonthMs(t) {
  const { year, month } = monthOf(t);
  return Date.UTC(year, month + 1, 1) - 1;
}

/**
 * "YYYY-MM" key of a time value, as used in links (m=2021-03).
 *
 * Parameters
 * ----------
 * t
 *     Time value.
 *
 * Returns
 * -------
 * key
 *     Month key.
 */
export function monthKey(t) {
  const { year, month } = monthOf(t);
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

/**
 * Read a "YYYY-MM" key.
 *
 * Parameters
 * ----------
 * key
 *     Month key.
 *
 * Returns
 * -------
 * t
 *     Time value, or null when the key is not a month.
 */
export function parseMonthKey(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key ?? "").trim());
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return monthTime(Number(m[1]), month - 1);
}

/**
 * Every month from the first to the last time value, inclusive.
 *
 * Parameters
 * ----------
 * from, to
 *     Time values.
 *
 * Returns
 * -------
 * months
 *     Ascending time values.
 */
export function monthRange(from, to) {
  const a = Math.round(Number(from) * 12);
  const b = Math.round(Number(to) * 12);
  const out = [];
  for (let k = a; k <= b; k += 1) out.push(Math.round((k / 12) * ROUND) / ROUND);
  return out;
}

/**
 * Short label of a month in the page language, such as "Mar 2021".
 *
 * Parameters
 * ----------
 * t
 *     Time value.
 * lang
 *     BCP 47 language code; defaults to English.
 *
 * Returns
 * -------
 * label
 *     Month label.
 */
export function monthLabel(t, lang = "en") {
  const { year, month } = monthOf(t);
  try {
    return new Intl.DateTimeFormat(lang, { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month, 15)));
  } catch {
    return monthKey(t);
  }
}
