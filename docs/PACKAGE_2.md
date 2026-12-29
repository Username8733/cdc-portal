# Flyttbar testversion 2.0.0

[Starta övningen](../README.md) · [Docker och tillstånd](BUILD_2.md) · [Kontroller](ACCEPTANCE_2.md)

Det finns två sätt att installera beroendena. En Git-klon eller en ZIP direkt från GitHub har källkod, låsfil och bilder. Kör `npm ci` med anslutning till npm för utveckling. Ett särskilt förberett paket kan dessutom ha katalogen `npm-input/_cacache` med 130 produktionsarkiv. Dessa arkiv versionshanteras inte.

## Test utan paketregister

Jämför hela ZIP-filens SHA-256 med leveransens kontrollsumma när du har fått ett förberett paket. Packa upp i en ny, privat katalog. Använd Node.js 24 eller senare med npm och OpenSSL. Kör följande från den uppackade projektroten.

```sh
node scripts/npm-input.mjs --verify
npm ci --offline --cache ./npm-input --omit=dev --ignore-scripts --no-fund --no-audit
npm test
export STATE="$(mktemp -d)"
export PORT=8443 BIND=127.0.0.1 DNS_NAME=localhost TLS_PROXY=0
export CDC_EXERCISE=1 CDC_CHAT=sink CDC_COMM_MAIL=sink
npm start
```

Om verifieringen stoppar, kontrollera att arkiven hör till samma låsfil. [Byggguiden](BUILD_2.md) beskriver hur de förbereds på en nätansluten maskin. Ett Dockerbygge utan nätverk behöver också den låsta basbilden.

Öppna [portalen](https://localhost:8443/poc/) med labbcertifikatet betrott i testprofilen. Testuppgifterna finns i `$STATE/konton.json`. Behåll samma katalog vid omstart. Välj en ny, tom katalog för en oberoende övning. Använd olika webbläsarprofiler vid samtidig inloggning på samma värdnamn eftersom cookies inte skiljs åt av portnumret.

Tillstånd, användarnas nycklar, privata kontofiler och befintliga sessioner ingår inte. Playwright med Chromium, Java, GreenMail och Docker installeras separat för respektive extratest. Den fristående HTML-bildguiden kan öppnas utan server. Den visar skärmbilder och innehåller inga inloggningsfunktioner.
