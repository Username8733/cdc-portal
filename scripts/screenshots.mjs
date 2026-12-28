// Run from the repository root. Always use an isolated, newly seeded database.
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const output = "docs/screenshots",
  origin = "https://127.0.0.1:8443";
async function withDemo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdc-gallery-"));
  const env = {
    ...process.env,
    STATE: dir,
    DNS_NAME: "localhost",
    TLS_PROXY: "0",
    BIND: "127.0.0.1",
    PORT: "8443",
  };
  const server = spawn(process.execPath, ["server.js"], {
    stdio: "inherit",
    env,
  });
  try {
    const cert = path.join(dir, "web-localhost.crt");
    for (
      let i = 0;
      i < 150 && !fs.existsSync(cert) && server.exitCode === null;
      i++
    )
      await wait(100);
    await wait(400);
    assert.ok(
      fs.existsSync(cert) && server.exitCode === null,
      "Använd en ledig lokal port 8443",
    );
    env.NODE_EXTRA_CA_CERTS = cert;
    execFileSync(process.execPath, ["demo.mjs"], { env, stdio: "inherit" });
    fs.mkdirSync(output, { recursive: true });
    const worker = spawn(
      process.execPath,
      ["scripts/screenshots.mjs", "--capture", dir],
      { env, stdio: "inherit" },
    );
    assert.equal((await once(worker, "exit"))[0], 0);
  } finally {
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
async function capture() {
  const dir = process.argv[3];
  assert.ok(
    dir === process.env.STATE &&
      path.dirname(dir) === path.resolve(os.tmpdir()) &&
      path.basename(dir).startsWith("cdc-gallery-"),
  );
  const accounts = JSON.parse(fs.readFileSync(path.join(dir, "konton.json")));
  assert.equal(Object.keys(accounts).length, 27);
  const browser = await chromium.launch();
  const cookies = new Map();
  async function send(url, form, cookie = "") {
    const res = await fetch(origin + "/poc" + url, {
      method: "POST",
      headers: { origin, cookie },
      body: form instanceof FormData ? form : new URLSearchParams(form),
      redirect: "manual",
    });
    assert.equal(res.status, 303, url);
    return res.headers.get("set-cookie")?.split(";")[0];
  }
  async function as(user) {
    if (!user) return "";
    if (!cookies.has(user))
      cookies.set(
        user,
        await send("/login", { name: user, password: accounts[user] }),
      );
    return cookies.get(user);
  }
  try {
    const actor = await as("irt");
    await send(
      "/actions/81/shift",
      {
        recipient: "cdc",
        body: "Stäm av tidslinjen med TI och återkoppla till kunden.",
      },
      actor,
    );
    const form = new FormData();
    form.set(
      "file",
      new Blob(["Syntetisk tidslinje för övning Norrsken."]),
      "tidslinje.txt",
    );
    form.set("internal", "yes");
    await send("/cases/81/files", form, actor);
    const page = await browser.newPage({
      locale: "sv-SE",
      timezoneId: "Europe/Stockholm",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(7500);
    let cookie = "";
    // Forward local requests through Node, which trusts only the generated certificate for this demo.
    await page.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (
        (request.method() !== "GET" &&
          !(
            request.method() === "POST" &&
            ["/poc/new/indicators", "/poc/new"].includes(url.pathname)
          )) ||
        url.origin !== origin ||
        !url.pathname.startsWith("/poc/")
      )
        return route.abort();
      let res = await fetch(url, {
        method: request.method(),
        headers: {
          cookie,
          origin,
          "content-type":
            request.headers()["content-type"] ||
            "application/x-www-form-urlencoded",
        },
        body: request.postDataBuffer() || undefined,
        redirect: "manual",
      });
      if (res.status === 303) {
        assert.equal(res.headers.get("location"), "/poc/cases/84");
        res = await fetch(origin + "/poc/cases/84", {
          headers: { cookie },
          redirect: "manual",
        });
      }
      await route.fulfill({
        status: res.status,
        contentType:
          res.headers.get("content-type") || "application/octet-stream",
        body: Buffer.from(await res.arrayBuffer()),
      });
    });
    const gallery = [
      "# Bildguide",
      "",
      "[Till projektet](../README.md) · [Testa själv](GUIDE.md)",
      "",
      "Bilderna kommer från en ny lokal installation med syntetiska data. Övningen följer ärende SK01-0081. Den interna vyn innehåller också en exempelbilaga och en begärd skiftöverlämning.",
      "",
    ];
    gallery.push(
      sections
        .map(
          ([name]) =>
            "[" + name + "](#" + name.toLowerCase().replaceAll(" ", "-") + ")",
        )
        .join(" · "),
      "",
    );
    let count = 0;
    for (const [section, entries] of sections) {
      gallery.push("## " + section, "");
      for (const [id, title, caption, user, url, options = {}] of entries) {
        const mobile = options.mobile;
        await page.setViewportSize(
          mobile
            ? { width: 390, height: 844 }
            : { width: 1440, height: options.height || 990 },
        );
        cookie = await as(user);
        if (options.english && user)
          await send("/account/language", { language: "en" }, cookie);
        const response = await page.goto(origin + "/poc" + url);
        assert.equal(response.status(), 200, id);
        await page.waitForSelector(user ? ".mast" : "#login-form");
        await page.evaluate(() => document.fonts.ready);
        assert.equal(
          await page.locator("html").getAttribute("lang"),
          options.english ? "en" : "sv",
        );
        assert.ok(
          await page.evaluate(() => document.fonts.check("16px Roboto")),
        );
        if (url === "/new" && user?.startsWith("kund")) {
          assert.equal(await page.locator("[name=cid]").count(), 0);
          await page.selectOption("[name=team]", "TI");
          await page.fill(
            "[name=title]",
            "Nya DNS-uppslag från en arbetsstation",
          );
          await page.fill(
            "[name=description]",
            "Klienten anslöt till 192.0.2.44 och dns-test.example. Adressen 192.0.2.90 tillhör vår testmiljö.",
          );
          const row = page
            .locator("#suggestions .line")
            .filter({ hasText: "192.0.2.90" });
          await row.locator("button").click();
          await row.locator("button").click();
          await row.locator("button").click();
          await page.fill("[name=manual]", "2001:db8::8");
          await page.check("[name=copy][value=las01]");
          await page.check("[name=group][value=IRT]");
          await page.fill("[name=external]", "kontakt@example.org");
          await page.selectOption("[name=tlp]", "TLP:AMBER");
          await page.fill("[name=technique]", "T1071.004");
          await page.locator("#intake [type=submit]:enabled").waitFor();
          assert.equal(await page.locator("#suggestions .omitted").count(), 1);
          assert.ok(
            await page.locator("#intake").evaluate((el) => el.reportValidity()),
          );
          await page.locator("[name=technique]").blur();
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
        }
        if (id === "copied")
          assert.match(
            await page.locator("main").innerText(),
            /Kopia av ärende/,
          );
        if (id === "reply")
          assert.equal(await page.locator("select[name=mode]").count(), 0);
        for (const selector of options.open || [])
          await page.locator(selector).first().click();
        if (options.focus)
          await page
            .locator(options.focus)
            .first()
            .evaluate((el) => el.scrollIntoView({ block: "start" }));
        if (options.full || url === "/new" || (!options.focus && !mobile))
          await page.evaluate(() => window.scrollTo(0, 0));
        const visible = await page.locator("body").innerText();
        assert.ok(!Object.values(accounts).some((p) => visible.includes(p)));
        assert.equal(
          await page
            .locator("input[type=password]")
            .evaluateAll((inputs) => inputs.some((el) => el.value)),
          false,
        );
        assert.ok(
          !visible.includes("127.0.0.1") && !visible.includes("localhost"),
        );
        if (user?.startsWith("kund"))
          assert.doesNotMatch(
            visible,
            /Internt underlag för SDM|Intern bedömning från TI|tidslinje.txt/,
          );
        const file = "screenshots/" + id + ".png";
        if (options.panel) {
          const panel = page.locator(options.panel).first();
          const height = await panel.evaluate((el) =>
            Math.ceil(el.getBoundingClientRect().height),
          );
          await page.setViewportSize({
            width: 1440,
            height: Math.max(height + 320, 990),
          });
          await panel.evaluate((el) => el.scrollIntoView({ block: "start" }));
          await panel.screenshot({
            path: "docs/" + file,
            animations: "disabled",
          });
        } else
          await page.screenshot({
            path: "docs/" + file,
            animations: "disabled",
            fullPage: options.full || false,
          });
        if (id === "new") {
          await page.click("#intake [type=submit]");
          await page.waitForSelector("#ioc");
          const indicators = await page.locator("#ioc").innerText();
          assert.match(indicators, /2001:db8::8/);
          assert.match(indicators, /192.0.2.44/);
          assert.doesNotMatch(indicators, /192.0.2.90/);
        }
        gallery.push(
          "### " + title,
          "",
          caption,
          "",
          mobile
            ? '<img src="' + file + '" width="345" alt="' + title + '">'
            : "![" + title + "](" + file + ")",
          "",
        );
        console.log(++count, id);
      }
    }
    fs.writeFileSync("docs/GALLERY.md", gallery.join("\n").trimEnd() + "\n");
  } finally {
    await browser.close();
  }
}
const sections = [
  [
    "Från rapport till incident",
    [
      [
        "login",
        "Logga in",
        "Varje användare har ett lokalt konto. Välj ett av de genererade övningskontona.",
        null,
        "/",
      ],
      [
        "overview",
        "Lägesbild för alla kunder",
        "Följ öppna ärenden, svarstider och närmaste frist. Klicka på ett team eller en prioritet för att se ärendena bakom siffran.",
        "cdc",
        "/",
      ],
      [
        "new",
        "Rapportera en händelse",
        "Kunden väljer TI, lägger till kopior, taggar IRT och tar bort en felträff. Organisationen hämtas från inloggningen.",
        "kund01",
        "/new",
        { full: true },
      ],
      [
        "classified",
        "Klassning på ärendet",
        "TLP och MITRE ATT&CK syns i ärendehuvudet. Godkända indikatorer finns i IoC-listan.",
        "kund01",
        "/cases/84",
        { full: true },
      ],
      [
        "tags",
        "Taggar och kopior",
        "Här kan en handläggare lägga till fler personer och grupper efter registreringen.",
        "irt",
        "/cases/84",
        { open: ["#tags summary"], panel: "#tags" },
      ],
      [
        "copied",
        "Notis till kopiemottagare",
        "Kundens andra konto får en länk i sin egen notislista.",
        "las01",
        "/alerts",
      ],
      [
        "reply",
        "Kundens svar",
        "Kunden skriver sitt svar direkt i dialogen.",
        "kund01",
        "/cases/84",
        { panel: "#dialog" },
      ],
      [
        "cases",
        "Ärendekö",
        "Sortera på prioritet eller status och kombinera med sökning och teamfilter.",
        "cdc",
        "/cases?status=open&sort=priority&dir=asc",
      ],
      [
        "incident",
        "SK01-0081 från insidan",
        "IRT ansvarar för incidenten. Läs analys, uppdateringar och ansvar sida vid sida.",
        "irt",
        "/cases/81",
      ],
      [
        "assignment",
        "Ansvar och delegering",
        "Byt handläggare, funktion, ärendetyp, prioritet eller status. En uppgift kan gå till ett annat team utan att hela ärendet flyttas.",
        "irt",
        "/cases/81",
        { panel: "#assign" },
      ],
      [
        "cooperation",
        "Underärenden och playbooks",
        "Utredningen och motåtgärden hör till samma incident. En playbook skapar teamuppgifter.",
        "irt",
        "/cases/81",
        {
          open: ["#coord summary:text-is('Starta playbook')"],
          panel: "#coord",
          height: 1150,
        },
      ],
      [
        "handover",
        "Skiftöverlämning",
        "Mottagaren får en begäran och tar över först vid kvittens.",
        "cdc",
        "/cases/81",
        { panel: "#coord details:has(summary:text-is('Skiftöverlämning'))" },
      ],
      [
        "evidence",
        "Bilagor",
        "Den interna övningsbilagan finns bara i personalens vy.",
        "irt",
        "/cases/81",
        { panel: "#files" },
      ],
      [
        "mail",
        "Krypterade svar",
        "Båda breven visar avsändare, kanal och verifierad signatur. Klicka på länken i en uppdatering för att hämta brevet.",
        "irt",
        "/cases/81",
        {
          open: [
            "#dialog summary:has-text('S/MIME')",
            "#dialog summary:has-text('OpenPGP')",
          ],
          panel: "#dialog",
        },
      ],
      [
        "contact",
        "Kontakt och referens",
        "Ange en referens som kunden kan använda i sin egen uppföljning.",
        "irt",
        "/cases/81",
        { open: ["#contact summary"], panel: "section:has(> #contact)" },
      ],
      [
        "related",
        "Fördela uppgifter",
        "Följ upp vad IRT och TI behöver göra i incidenten.",
        "irt",
        "/cases/81",
        { panel: "#tasks" },
      ],
      [
        "links",
        "Ärenden med samband",
        "En länk visar hur övningsincidenten hänger ihop med en tidigare rapport från samma kund.",
        "irt",
        "/cases/81",
        { panel: "#links" },
      ],
      [
        "tasks",
        "Teamens uppgifter",
        "SOC, IRT och TI kan följa sitt arbete över flera ärenden.",
        "cdc",
        "/tasks",
      ],
      [
        "alerts",
        "Notiser",
        "Se bevakade ärenden, omnämnanden och överlämningar som väntar på kvittens.",
        "cdc",
        "/alerts",
      ],
    ],
  ],
  [
    "Indikatorer och rapportering",
    [
      [
        "iocs",
        "IOC-arbetsyta",
        "Öppna en indikator för att se i vilka ärenden den förekommer.",
        "ti",
        "/ioc",
        { open: ["main details:not([open]) summary"] },
      ],
      [
        "verdict",
        "Bedöm en IOC",
        "TI kan ändra bedömning och kundsynlighet för en enskild förekomst.",
        "ti",
        "/cases/81",
        { open: ["#ioc summary"], panel: "#ioc" },
      ],
      [
        "intel",
        "Hotbild",
        "Kampanj, hotaktör, teknik och delningsmärkning visas med länkar till berörda ärenden.",
        "ti",
        "/intel",
      ],
      [
        "assessment",
        "Registrera en hotbedömning",
        "Spara en intern bedömning från ärendet. TLP:RED begränsar synligheten till författaren.",
        "ti",
        "/cases/81",
        { open: ["#intel summary"], panel: "#intel" },
      ],
      [
        "report",
        "Månadsrapport",
        "Välj månad och kund. Följ trender, granska underlaget och exportera till CSV.",
        "cdc",
        "/reports",
        { full: true },
      ],
    ],
  ],
  [
    "Kundens portal",
    [
      [
        "customer-home",
        "Kundens översikt",
        "Kundens nyckeltal och prioriteringar gäller den egna organisationen.",
        "kund01",
        "/",
      ],
      [
        "customer-case",
        "Kundens incidentvy",
        "Jämför med personalens vy av SK01-0081. Här syns delade uppgifter och den gemensamma dialogen.",
        "kund01",
        "/cases/81",
        { full: true },
      ],
      [
        "messages",
        "Meddelanden",
        "En samlad inkorg leder direkt till dialogen i respektive ärende.",
        "kund01",
        "/inbox",
      ],
      [
        "services",
        "Tjänstekatalog",
        "Se avtalade tjänster och tillval. Kunden kan be sin kundansvariga om ett möte.",
        "kund02",
        "/services",
        { full: true },
      ],
      [
        "organization",
        "Min organisation",
        "Kundkortet visar organisationens tjänster, kontaktvägar och senaste ärenden.",
        "kund01",
        "/customers/C01",
      ],
      [
        "published",
        "Publicerad mötesanteckning",
        "Kunden ser den delade sammanfattningen från ett IRT-möte.",
        "kund01",
        "/meetings/C01",
      ],
      [
        "profile",
        "Profil och lösenord",
        "Ändra kontaktuppgifter eller byt lösenord. Ett byte loggar ut kontot på alla enheter.",
        "kund01",
        "/account",
      ],
    ],
  ],
  [
    "Kundansvar och tjänster",
    [
      [
        "customers",
        "Kundkort",
        "Sök på namn, prefix, bransch eller kundansvarig. Filtrera på den tjänst du vill följa upp.",
        "admin",
        "/customers",
      ],
      [
        "list",
        "Kundlista",
        "Listan ger en tätare vy med samma sökning och tjänstefilter.",
        "cdc",
        "/customers?layout=list&service=IRT",
      ],
      [
        "customer",
        "Kundprofil och ändringshistorik",
        "Här finns kontaktpersoner, användare, ansvarig, avtal och en intern logg över ändringar.",
        "admin",
        "/customers/C01",
        { full: true },
      ],
      [
        "contracts",
        "Ändra kundansvar och avtal",
        "Administratören kan välja en ny kundansvarig. Intern personal kan ändra kunduppgifter och avtalade tjänster.",
        "admin",
        "/customers/C01",
        {
          open: ["#manager summary", "#edit summary"],
          focus: "#manager",
          height: 1190,
        },
      ],
      [
        "portfolio",
        "Mina kunder",
        "En SDM ser tilldelade kunder och aktuella förfrågningar om möten.",
        "sdm",
        "/portfolio",
      ],
      [
        "request",
        "Hantera en förfrågan",
        "Kund 02 har frågat om Pentest. Ange tid, avsluta förfrågan eller journalför mötet.",
        "sdm",
        "/meetings/C02",
      ],
      [
        "journal",
        "Journal med intern del",
        "Markera uttryckligen när sammanfattningen ska publiceras. Den interna anteckningen stannar hos kundansvarig och administratörer.",
        "sdm",
        "/meetings/C01",
        { full: true },
      ],
    ],
  ],
  [
    "Administration",
    [
      [
        "settings",
        "Portalinställningar",
        "Administratörer styr portalnamn, sidfot, mötesförfrågningar och standardfrister för nya kunder.",
        "admin",
        "/settings",
      ],
      [
        "admin",
        "Konton och grupper",
        "Ändra gruppens rättigheter eller gör personliga undantag på ett konto.",
        "admin",
        "/admin",
        { open: ["main section:first-of-type details summary"] },
      ],
      [
        "roles",
        "Flera roller på samma konto",
        "Kontot cdc kombinerar SOC, IRT, TI och SDM. Administratörsrätt kräver ett separat val.",
        "admin",
        "/admin",
        { open: ["#person-cdc summary"], focus: "#person-cdc" },
      ],
      [
        "onboard",
        "Ny kund",
        "Ange organisation, prefix, kontaktadress, ansvarig och tjänster.",
        "admin",
        "/admin/customer",
        { full: true },
      ],
      [
        "customer-user",
        "Nytt kundkonto",
        "Kund är obligatoriskt. Börja med läsrätt om personen bara ska följa ärenden.",
        "admin",
        "/admin/user?cid=C01",
      ],
      [
        "staff-user",
        "Nytt internt konto",
        "Välj minst en intern roll. Personliga rättigheter kan senare justeras under Personer.",
        "admin",
        "/admin/user?kind=staff",
      ],
      [
        "mailboxes",
        "Funktionsbrevlådor",
        "Demon skapar nycklar för funktionerna vid första brevet. Här finns publika nycklar och status för valfria anslutningar.",
        "admin",
        "/mailboxes",
      ],
    ],
  ],
  [
    "Mobilvy",
    [
      [
        "mobile-new",
        "Skapa ärende på mobil",
        "Formuläret staplas i en kolumn på en smal skärm.",
        "kund01",
        "/new",
        { mobile: true },
      ],
      [
        "mobile-customers",
        "Kundkort på mobil",
        "Kortvyn anpassar sig till en smal skärm.",
        "cdc",
        "/customers",
        { mobile: true },
      ],
      [
        "mobile-services",
        "Tjänster på mobil",
        "Kunden kan öppna tjänstekatalogen och gå vidare till mötesjournalen.",
        "kund01",
        "/services",
        { mobile: true },
      ],
      [
        "mobile-sdm",
        "Mina kunder på mobil",
        "Kundansvarig får en överblick över förfrågningar och möten.",
        "sdm",
        "/portfolio",
        { mobile: true },
      ],
      [
        "mobile-case",
        "Ärende på mobil",
        "Den fasta navigeringen ligger kvar medan du läser ärendet.",
        "kund01",
        "/cases/81",
        { mobile: true },
      ],
    ],
  ],
  [
    "Språk",
    [
      [
        "language-login",
        "Inloggning på engelska",
        "Länken i inloggningsrutan växlar språk tillfälligt. Efter inloggning gäller användarens språkval.",
        null,
        "/?lang=en",
        { english: true },
      ],
      [
        "language-profile",
        "Personligt språkval",
        "Kunden har valt engelska. Use portal default återställer kopplingen till portalens standard.",
        "kund01",
        "/account",
        { english: true },
      ],
      [
        "language-default",
        "Portalens standardspråk",
        "Här använder administratören engelska i sin egen profil medan svenska är förvalt för hela portalen.",
        "admin",
        "/settings",
        { english: true },
      ],
    ],
  ],
];
if (process.argv[2] === "--capture") await capture();
else await withDemo();
