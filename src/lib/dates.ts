const timeZone = "Asia/Colombo";
const localDay = new Intl.DateTimeFormat("en-CA", {
  timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const label = new Intl.DateTimeFormat("en-GB", {
  timeZone,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

// Presentation dates only. The database will assign operational inspection dates.
export function colomboDay(at: Date) {
  const parts = localDay.formatToParts(at);
  return ["year", "month", "day"]
    .map((name) => parts.find((part) => part.type === name)?.value)
    .join("-");
}
export function dayLabel(at: Date) {
  return label.format(at);
}
