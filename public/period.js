// The shift starting at 06:00 includes the early hours of the following day.
const dayFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function shiftDate(now = Date.now()) {
  return dayFormat.format(new Date(now - 6 * 3600000));
}
export function addDays(date, offset) {
  return new Date(Date.parse(date + "T00:00:00Z") + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}
