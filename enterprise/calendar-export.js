import { local } from "./rota.js";
// RFC 5545 TEXT escaping and line folding are applied before writing CRLFs.
const text = (value) =>
  String(value ?? "")
    .replaceAll("\\", "\\\\")
    .replace(/\r\n?|\n/g, "\\n")
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .replace(/[,;]/g, "\\$&");
const utc = (t) =>
  new Date(t)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
function fold(line) {
  let bytes = 0,
    result = "";
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    result += ch;
    bytes += n;
  }
  return result;
}
export function calendarFile(items, now = Date.now()) {
  const out = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CDC Portal//Calendar 2.0//EN",
    "CALSCALE:GREGORIAN",
  ];
  for (const item of items) {
    const date = (t) =>
      item.allDay
        ? ";VALUE=DATE:" + local(t, item.zone).slice(0, 10).replaceAll("-", "")
        : ":" + utc(t);
    out.push(
      "BEGIN:VEVENT",
      "UID:cdc-" + item.id + "@calendar.invalid",
      "DTSTAMP:" + utc(now),
      "DTSTART" + date(item.start),
      "DTEND" + date(item.end),
      "SUMMARY:" + text(item.title),
    );
    if (item.location) out.push("LOCATION:" + text(item.location));
    if (item.publicNote) out.push("DESCRIPTION:" + text(item.publicNote));
    if (item.url) out.push("URL:" + new URL(item.url).href);
    out.push(
      "STATUS:" +
        (item.status === "Cancelled"
          ? "CANCELLED"
          : item.status === "Planned"
            ? "TENTATIVE"
            : "CONFIRMED"),
      "CLASS:PRIVATE",
      "END:VEVENT",
    );
  }
  out.push("END:VCALENDAR");
  return out.map(fold).join("\r\n") + "\r\n";
}
