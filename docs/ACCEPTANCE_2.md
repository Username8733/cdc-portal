# Testprotokoll för CDC Portal 2.0.1

**30 december 2026 · Schema 11 · Syntetisk testmiljö**

Versionen är avsedd för intern utvärdering. Testerna gäller de scenarier som beskrivs här. Den fullständiga övningen startar med 10 kunder, 30 konton, 83 ärenden, 269 registerposter, 18 aktiviteter, 179 observationer och 438 relationer. Antal och tidsfrister kan ändras under användning.

[Övningsguide](PORTAL_2.md) · [Skärmbilder](VIEWS_2.md) · [Bygg och installation](BUILD_2.md)

## Resultat

| Prov | Resultat |
|---|---|
| Node.js 26.7.0 lokalt och 24.24.0 i Docker | 74 av 74 godkända i varje miljö, inga överhoppade |
| Chromium i ljust och mörkt tema | 204 av 204 per tema, nio konton, svenska i 390 och 1440 px, engelska i 768 px |
| Användarflöden i separat övning | 10 av 10 godkända, inklusive mobil kvittens och kontroll av kundläsare |
| Indikatorer och graf i 2.0.0 | 357 behöriga ärendelänkar, 117 detaljläsningar, 357 grafanrop och 357 JSON-exporter. Samtliga 5 367 förväntade avvisningar gav 404 |
| Blandade läsningar och exporter i 2.0.0 | 12 konton, 92 anrop på 1 031 ms i en lokal körning. Median 124 ms, p95 279 ms, max 304 ms. Inloggning ingår inte |
| Kontroller av testinstallationen | 12 roller via intern HTTPS. Se även [visuell granskning](portal2/visual-review/README.md) |
| Tidigare prov av schema 11 i isolering | Tidigare scheman 7, 9 och 10 till 11, upprepade starter och återgång i separata prov. Dessutom 120 HTTPS-kontroller med nio konton mot en tillfälligt uppgraderad övningskopia |
| Funktionspost, tidigare prov i 2.0 | Lokal GreenMail 2.1.19 med Java 21 för S/MIME och OpenPGP, SMTP och IMAP. Signatur och dekryptering med GnuPG 2.2.40 i separat prov |
| Bildguide | 228 unika PNG-filer från två nya övningar |

[Personval, 3 000 interna konton och 19 kompletterande skärmbilder](portal2/usability/README.md)

## Vad har kontrollerats?

| Område | Exempel på godkända prov |
|---|---|
| Konto och åtkomst | Rollkombinationer, gruppmedlemskap, personligt avslag, återkallad åtkomst i öppen session, sparade val och kundgränser på servern |
| TLP:RED och audit | Namngiven läsrätt även för administratör. En återkallad granskare nekades ärende, underärenden, bilaga, API och grafexport i samma session. Även en syntetisk importerad hierarki i flera led provades. Svaren hade no-store. Obundna historiska kanalposter doldes. CSV och PDF byggde på samma filtrerade underlag |
| Kunddialog | Rapport med bortvald indikator, intern anteckning, kundsvar, överlämning SOC till IRT, mötesjournal, godkänt auditutlämnande och nekad nedladdning för annan kund |
| Kritisk incident | Ledarbyte, mandat, kvittens, eskalering, SLA-frister, paus och återöppning. Ett indraget mandat hindrade slutförande av en åtgärd |
| Jour och kö | IRT → TI → IRT återupptog bara okvitterat jobb med fortsatt åtkomst. Tidigare kvittens och åtkomstspärr respekterades. Försenad köstart, två kanaler, olika frister, ändrad kontakt, reserv, utgången kontakt och dubblettskydd provades |
| Planering | ISO-vecka 53, nattpass, helgdag, deldygnsbyte, frånvaro, dagar på 23 och 25 timmar, täckning, tid, kompetens, kapacitet, årshjul och filtrerad ICS-export |
| Kundkommunikation | Förhandsgranskning, målgrupp, behörig avsändare, kvittens, påminnelse, ändrat medlemskap, versionsbyte, återkallning och rensning |
| Analys | Kundspecifika observationer, samobservationer, cykler, dolda grenar, filtrering, stöd för bevakning, jakt och regelversioner. Grafens laddning, tomvy, fel, återhämtning och utloggning ingick |
| Gränssnitt | Gemensam navigation, åtkomststyrda länkar, filter, temabyte mellan sessioner, åtta färgpar, hopplänk och tangentbordsfokus. Bildguiden visar ett urval |

## Behörigheter i övningen

Tabellen visar exempel från startkonfigurationen. Roller, gruppmedlemskap, kundtilldelning och personliga undantag avgör den faktiska behörigheten vid varje anrop.

| Konto eller villkor | Tillåtet exempel | Gräns som har provats |
|---|---|---|
| `kund01` | Svara på eget delat ärende och kvittera som behörig mottagare | Andra kunders ärenden, interna anteckningar och personalplanering döljs |
| `las01` | Läsa delat kundunderlag | Får inte kvittera kritisk avisering |
| `soc`, `irt` | Hantera ärenden och överlämningar inom uppdraget | En kvittens ersätter inte ett responsmandat |
| `ti` | Följa observationer och exportera synlig graf | En gemensam indikator ger ingen åtkomst till dolda ärenden |
| `sdm` | Följa upp tilldelade kunder | Riktad publicering ger ingen generell rätt att nå alla kunder |
| `manager`, `planner` | Planera arbetspass och intern kapacitet | En kundkoppling på arbetstid ger inte kunden åtkomst till bemanningen |
| `admin` | Hantera grupper och konton | Personligt avslag går före gruppens rättighet |
| Granskare med exporträtt | Hämta avgränsad auditrapport | Nekade underlag utesluts även i CSV och PDF |
| TLP:RED | Namngiven läsrätt krävs utöver ordinarie åtkomst | Administratörsroll räcker inte. Återkallning gäller även följande anrop i en öppen session |

## Status per kravområde

| Område | Verifiering i 2.0.1 |
|---|---|
| Navigation, språk, teman, mobil | Delvis. De redovisade Chromium-vyerna och tangentbordsproven är godkända. Fullständig granskning med hjälpmedel och fysiska enheter återstår |
| Intern och extern åtkomst, administration, audit | Godkänt i testade rollkombinationer och kundgränser, inklusive nekade anrop |
| Jour, SOC-schema, kapacitet, årshjul och möten | Godkänt i övningen inklusive tidsomställning, undantag och kalenderurval |
| Banner, flash, kritiska incidenter, kundkort och ärenden | Godkänt med lokala mottagare. Externa kanaler ingår inte i övningen |
| Indikatorer och graf i 2.0.0 | Godkänt med syntetiskt underlag. Externa källor har inte provats i drift |
| Driftsättning | Ny installation, isolerad migrering, omstarter och återgång provade. Löpande säkerhetskopiering och återläsning ingår inte i demon |

## Upprepa proven

Installera Node.js 24 eller senare, npm och OpenSSL. Från projektroten kör du följande.

```sh
npm ci
npm test
node --test --test-name-pattern='Kritisk|RED i flera' test/enterprise.test.js
npx playwright install chromium
```

Webbproven kräver en ny, separat övning enligt [startguiden](../README.md). De ändrar inställningar och vissa skriver testdata. Kör aldrig dessa mot en delad instans. Kör servern i bakgrunden eller i en annan terminal och ange samma STATE och PORT i testskalet. Använd olika tomma kataloger för de två temana och ett tredje, nytt tillstånd för det skrivande provet.

```sh
export NODE_EXTRA_CA_CERTS="$STATE/web-localhost.crt"
export QA_THEME=light
export QA_DIR="../qa/release2-$QA_THEME"
mkdir -p "$QA_DIR"
node scripts/enterprise-qa.mjs
node scripts/indicator-links.mjs
MIXED=1 node scripts/concurrency.mjs
```

Upprepa med QA_THEME satt till dark och motsvarande QA_DIR. För det separata skrivprovet körs `node scripts/journey.mjs` en gång med det nya tillståndet, rätt certifikat och båda testkanalerna satta till sink. Chromium navigerar med Playwright. Node verifierar övningens lokala TLS-certifikat och förmedlar förfrågningarna till samma portal.

Efter två godkända temakörningar kan `node scripts/docshots.mjs ../qa` uppdatera bildguiden. Granska bilderna före publicering. Kör `node scripts/showcase.mjs` för en fristående HTML-guide. [Funktionspost](../MAIL.md) och [Dockerprov](BUILD_2.md) har separata instruktioner.

## Avgränsningar

* Testkanalerna använder lokala mottagare. Prov mot externa kundmiljöer, faktiska SIEM- eller EDR-system samt skarpa MISP- och OpenCTI-anslutningar ingår inte.
* Ingen kapacitetsgaranti för 80 samtidiga användare. Långvarig belastning med stora exporter och samtidiga adapterjobb har inte provats fullt ut.
* Visuella stickprov och Chromium ersätter inte en full tillgänglighetsgranskning med skärmläsare och fysiska enheter. I täta grafer kan etiketter överlappa. Vissa facktermer och statuskoder är engelska även i svensk vy.
* Fler överlappande jourroller och eskaleringskedjor med olika tidsfönster kan behöva ytterligare prov. Redan nedladdade filer kan inte återkallas.
* npm rapporterar utfasade indirekta beroenden via pdfkit 0.17.2, jpeg-exif 1.1.4 och crypto-js 4.2.0. Dessa versioner ingår i den testade låsfilen.
