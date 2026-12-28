import english from "./en.json" with { type: "json" };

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
  return { language, languages, tr, counted, labels, date, systemLabel };
}
