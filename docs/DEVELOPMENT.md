# Teknik och tester

[Till projektet](../README.md) · [Installation](GUIDE.md) · [Bildguide](GALLERY.md)

## Så hänger delarna ihop

Portalen består av en Node-process med Express, serverrenderade EJS-mallar och SQLite. Den körs under `/poc/`. Typsnitt och stilmallar levereras lokalt. En ny körning fyller en tom databas med syntetiska data från `seed/`.

| Del | Ansvar |
|---|---|
| [server.js](../server.js) | HTTPS, sessioner, kundgränser, ärenden, bilagor och administration |
| [store.js](../store.js) | Datamodell, uppgraderingar, användare, rollmedlemskap, loggning och frister |
| [features.js](../features.js) | Kundkort, underärenden, överlämning, hotbild och rapporter |
| [sdm.js](../sdm.js) | Kundansvar, tjänstekatalog, mötesförfrågningar och journal |
| [preferences.js](../preferences.js) | Personlig profil, inställningar och sortering |
| [mail.js](../mail.js), [connector.js](../connector.js), [keys.mjs](../keys.mjs) | Lokal leverans, extern testbrevlåda och funktionsnycklar |
| [views](../views) och [public](../public) | Sidmallar, stilmallar och formulär |
| [demo.mjs](../demo.mjs) | Genomför övningen via portalens vanliga formulär |

Datavolymen innehåller SQLite, bilagor, ärendetext, lokala certifikat, funktionsnycklar och den initiala kontolistan. Behandla hela volymen som privat. Ändringar av gruppbehörighet gäller vid nästa behörighetskontroll. Sparade kontoändringar och lösenordsbyten avslutar användarens sessioner.

## Kör testerna

Använd Node 24 eller senare och OpenSSL 3 eller senare. Kör från projektroten.

```sh
npm ci --ignore-scripts
npm test
```

[Testsviten](../test/app.test.js) startar en separat HTTPS-server på loopback och använder tillfällig lagring. Den täcker bland annat följande fall.

- Ett kundkonto kan varken läsa ett annat företags ärende eller hämta dess bilagor och brev.
- Flera roller kan ge rättigheter samtidigt. Ett personligt nekande väger tyngre och en återkallad session ger ingen åtkomst.
- Ett kundkonto kan inte skapas utan kund eller kombineras med en intern roll.
- En tidigare ansvarig förlorar åtkomst till interna mötesanteckningar vid byte. Delade och opublicerade texter kontrolleras var för sig.
- Personalens övningsbrev signeras, krypteras, dekrypteras och verifieras. Kunder svarar via portalen. Separata kompatibilitetsprov beskrivs i [Funktionspost](../MAIL.md).

Testerna kan även köras i en separat container efter bygge med `docker compose run --rm --no-deps portal npm test`.

## Uppdatera bildguiden

Kör på en dator där port 8443 är ledig. Skriptet startar en ny lokal instans, skapar övningen och använder Chromium för att fotografera portalens vyer. En extra syntetisk bilaga och en väntande skiftöverlämning gör de vyerna lättare att granska.

```sh
npm ci --ignore-scripts
npx playwright install chromium
node scripts/screenshots.mjs
```

[Skriptet](../scripts/screenshots.mjs) använder en tillfällig datakatalog och ansluter bara till den lokala övningsinstansen. Det ersätter bilderna i `docs/screenshots/` och bygger om `docs/GALLERY.md`. Kontrollera ändringar i Git före incheckning. Datum, nyckelidentifierare och tidsberoende mätetal kan variera.

## Granska före delning

Kontrollera att Git endast innehåller källkod, syntetiska grunddata, tester och dokumentation. Lägg aldrig med miljöfiler, datavolymer, nycklar eller kontolistor. Paketen är versionslåsta i [package-lock.json](../package-lock.json) och basavbildningen är låst i [Dockerfile](../Dockerfile). Se [beroenden och licensinformation](GUIDE.md#verifiering-och-beroenden) före vidare distribution.

## Dela enbart bilderna

Kör `node scripts/showcase.mjs` i projektroten för att skapa en fristående HTML-fil från bildguiden. Öppna den lokalt i en webbläsare. Bilder och beskrivningar finns i filen och inga nätanrop behövs. Mottagaren får en kopia av bilderna utan att behöva åtkomst till Git eller portalen.

## Språkstöd

Servern väljer språk för varje HTTP-anrop. En rad i `user_language` går före `settings.portal.language`. Saknas båda används svenska. Ett konto som följer standarden saknar egen rad. Befintliga databaser får tabellen vid start. Inloggningssidan tillåter ett tillfälligt språk via `?lang=en` eller `?lang=sv`.

Skriv gränssnittstexter på svenska i `tr(...)` och lägg till engelska motsvarigheter i `en.json`. Översätt endast visningsetiketter. Behåll formulärvärden, lagrade meddelanden och identifierare. `i18n.js` sköter även datumformat. Testerna täcker bland annat behörighetskontroll, felaktiga val, personliga undantag, samtidiga sessioner, återgång till standard och oförändrade ärendetexter.

## Ärendeformuläret

`intake.js` validerar klassning och kopiemottagare samt bygger personlistor och IoC-förslag. `public/intake.js` skickar förhandsgranskningen till den egna servern. Indikatorerna hämtas aldrig från nätet. När ärendet registreras beräknar servern förslagen igen, tar hänsyn till bortval och lägger till manuella indikatorer. Registreringen sker i samma databastransaktion som ärendet och notiserna. Tabellerna `classification` och `recipients` samt gruppen Pentest läggs till automatiskt.

Bildguiden skapar även ett fjärde övningsärende i sin tillfälliga installation. Skriptet kontrollerar att en borttagen IP-adress saknas i IoC-listan, att manuellt angiven IPv6 finns med och att kundens andra konto har fått en notis.
