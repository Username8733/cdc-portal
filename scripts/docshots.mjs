// Only promote a reviewed subset from the two isolated, successful browser runs.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const definitions = [
  ["Lägesbild", "soc-home"],
  ["Ärendekö", "soc-cases"],
  ["Ärendedetalj", "soc-cases-81"],
  ["Customer 360", "soc-work"],
  ["Hotinformation", "ti-intelligence"],
  ["Indikatordetalj", "ti-indicator"],
  ["Relationsgraf", "ti-graph"],
  ["Detektionsregler", "ti-detection"],
  ["Incidentledning", "irt-operations"],
  ["Mina kunder", "sdm-portfolio"],
  ["Mötesjournal", "sdm-meetings-C01"],
  ["Intern verksamhet", "manager-internal"],
  ["Årshjul", "manager-calendar"],
  ["Kalender", "manager-calendar-month"],
  ["Veckojour", "manager-rota-duty"],
  ["SOC-schema", "manager-rota-soc"],
  ["Dagsvy", "manager-rota-soc-day"],
  ["Kompetensmatris", "manager-registry-skill"],
  ["Kapacitet", "manager-capacity"],
  ["Användare", "admin-admin"],
  ["Vald användare och markering", "admin-admin-selected"],
  ["Gruppens behörigheter", "admin-admin-groups-permissions"],
  ["Gruppmedlemmar", "admin-admin-groups-members"],
  ["Grundroller", "admin-admin-roles"],
  ["Grupper", "admin-admin-groups"],
  ["Integrationer", "admin-integrations"],
  ["Eskalering", "admin-registry-escalation"],
  ["Banner", "admin-communications"],
  ["Flash", "admin-communications-flash"],
  ["Historik", "admin-communications-history"],
  ["Audit", "auditor-audit"],
  ["Kundens startsida", "kund01-home"],
  ["Skapa ärende", "kund01-new"],
  ["Kundens ärende", "kund01-cases-81"],
  ["Kundens notiser", "kund01-alerts"],
  ["Kundens möten", "kund01-calendar"],
  ["Kundens graf", "kund01-graph"],
  ["Kundläsare", "las01-cases"],
];
const root = process.argv[2];
assert(
  root,
  "Expected parent directory containing release2-light and release2-dark",
);
const images = new Map(),
  unique = new Set();
const guide = [
  "# CDC Portal 2.0 i bild",
  "",
  "[Användarguide](PORTAL_2.md) · [Testmatris](ACCEPTANCE_2.md)",
  "",
  "Faktiska vyer från två separata syntetiska övningar. Datorbilderna är 1440 px och telefonbilderna 390 px breda. De engelska exemplen är tagna vid 768 px. Datum, räknare och urval följer respektive övning.",
  "",
  "| Arbetsmoment | Ljust | Mörkt |",
  "|---|---|---|",
];
for (const [title, name] of definitions) {
  let line = "| " + title + " |";
  for (const mode of ["light", "dark"]) {
    const dir = path.join(root, (process.env.QA_PREFIX || "release2-") + mode);
    const { checks, errors } = JSON.parse(
      fs.readFileSync(path.join(dir, "journeys.json")),
    );
    assert.equal(errors.length, 0);
    assert(checks.length >= 195);
    const links = [];
    for (const [w, label] of [
      [1440, "Dator"],
      [390, "Mobil"],
      [768, "EN"],
    ]) {
      let source = name;
      if (name === "ti-indicator") {
        const id = checks
          .find(
            (x) =>
              x.user === "ti" &&
              x.path.startsWith("/indicator/") &&
              x.path.includes("cross=yes"),
          )
          .path.split("/")[2]
          .split("?")[0];
        assert.match(id, /^[a-f0-9-]+$/);
        source += "-" + id;
      }
      const file = path.join(dir, source + "-" + w + ".png");
      if (w === 768 && !fs.existsSync(file)) continue;
      const target = "portal2/" + mode + "/" + name + "-" + w + ".png";
      const b = fs.readFileSync(file);
      assert.equal(b.readUInt32BE(16), w);
      const hash = createHash("sha256").update(b).digest("hex");
      assert(!unique.has(hash), "Duplicate " + target);
      unique.add(hash);
      images.set(target, b);
      links.push("[" + label + "](" + target + ")");
    }
    line += " " + links.join(" · ") + " |";
  }
  guide.push(line);
}
for (const [name, b] of images) {
  fs.mkdirSync(path.dirname("docs/" + name), { recursive: true });
  fs.writeFileSync("docs/" + name, b);
}
fs.writeFileSync("docs/VIEWS_2.md", guide.join("\n") + "\n");
console.log(images.size, "unique screenshots");
