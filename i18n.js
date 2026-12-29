import english from "./en.json" with { type: "json" };

// Translate only enumerated values. Record titles and free text stay untouched.
const swedishOptions = new Map(
  Object.entries({
    Critical: "Kritisk",
    High: "Hög",
    Medium: "Medel",
    Low: "Låg",
    Required: "Obligatorisk",
    Optional: "Valfri",
    Chat: "Chatt",
    Email: "E-post",
    Phone: "Telefon",
    Approved: "Godkänd",
    Rejected: "Avslagen",
    Approval: "Kräver godkännande",
    Allowed: "Tillåten",
    Forbidden: "Ej tillåten",
    Incident: "Incident",
    Technical: "Teknisk kontakt",
    Decision: "Beslutsfattare",
    "On-call": "Jour",
    Backup: "Reserv",
    Manager: "Chef",
    "Deputy SDM": "Ersättande SDM",
    Draft: "Utkast",
    Retired: "Avvecklad",
    Closed: "Stängd",
    Open: "Öppen",
    Active: "Aktiv",
    Offline: "Frånkopplad",
    Testing: "Under test",
    Other: "Annat",
    Logs: "Loggar",
    Cloud: "Moln",
    Firewall: "Brandvägg",
    Primary: "Primär",
    Secondary: "Sekundär",
    Absence: "Frånvaro",
    Day: "Dag",
    Evening: "Kväll",
    Night: "Natt",
    Available: "Tillgänglig",
    Unavailable: "Ej tillgänglig",
    Cancelled: "Avbruten",
    Submitted: "Inskickad",
    Yes: "Ja",
    No: "Nej",
    Basic: "Grundläggande",
    Independent: "Självständig",
    Advanced: "Avancerad",
    Expert: "Expert",
    Planned: "Planerad",
    Blocked: "Blockerad",
    Done: "Klar",
    Verified: "Verifierad",
    Published: "Publicerad",
    Monitoring: "Uppföljning",
    Accepted: "Accepterad",
    New: "Ny",
    Review: "Granskning",
    Pending: "Väntar",
    Disabled: "Inaktiverad",
    Enabled: "Aktiverad",
    Fixture: "Simulerat test",
    Live: "Ansluten miljö",
    Manual: "Manuell",
  }),
);
export const languages = Object.freeze({ sv: "Svenska", en: "English" });
export const validLanguage = (code) =>
  typeof code === "string" && Object.hasOwn(languages, code);

// Swedish is the source language. Translate UI labels only, never free text or submitted values.
export function locale(language) {
  const tr = (text) =>
    language === "en" && Object.hasOwn(english, text) ? english[text] : text;
  const counted = (n, singular, plural) =>
    n + " " + tr(n === 1 ? singular : plural);
  const labels = (source) =>
    Object.fromEntries(
      Object.entries(source).map(([key, label]) => [key, tr(label)]),
    );
  const dateFormat = new Intl.DateTimeFormat(
    language === "en" ? "en-GB" : "sv-SE",
    {
      timeZone: "Europe/Stockholm",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    },
  );
  const date = (n) => (n ? dateFormat.format(n) : "–");
  function systemLabel(value) {
    if (language !== "en" || !value) return value;
    return tr(value)
      .replace(
        /^(Kvittera överlämning från|Överlämning kvitterad av|Omnämnd av|Inlägg|Manuell) /,
        (_, key) => tr(key) + " ",
      )
      .replace(
        /^Importerade (\d+) · avvisade (\d+)$/,
        "Imported $1 · rejected $2",
      );
  }
  const optionLabel = (value) =>
    language === "sv" ? (swedishOptions.get(value) ?? value) : value;
  return {
    language,
    languages,
    tr,
    counted,
    labels,
    date,
    systemLabel,
    optionLabel,
  };
}
