# CDC Portal 2.0

**Version 2.0.1 · Intern demo · Svenska och engelska**

Prova hur en säkerhetsincident går från kundens första rapport till en samordnad insats. Följ samma ärende som kund, analytiker och incidentledare. Se vilka uppgifter rollerna får dela, vem som ansvarar för nästa åtgärd och när kunden behöver ett svar.

[Kom igång](#starta-en-övning) · [Användarguide](docs/PORTAL_2.md) · [Alla bilder](docs/VIEWS_2.md) · [Före och efter](docs/portal2/visual-review/README.md) · [Bygg och installation](docs/BUILD_2.md) · [Tester och behörigheter](docs/ACCEPTANCE_2.md)

![Lägesbild för SOC med ärendekö och tidsfrister](docs/portal2/light/soc-home-1440.png)

## Prova samma incident från tre håll

Använd olika webbläsarprofiler för samtidiga inloggningar. Kontona nedan finns när du startar en ny övning med `CDC_EXERCISE=1`.

1. Logga in som **kund01** och öppna ärende **81**. Se vad som publicerats för kunden. Kvittera den kritiska aviseringen under SLA och lämna ett svar.
2. Byt till **soc**. Öppna samma ärende, kontrollera kundens kontaktvägar, utse ansvarig och skriv en intern anteckning. Kontrollera som kund att anteckningen är dold.
3. Byt till **ti**. Öppna en indikator från ärendet och följ länken till relationsgrafen. Välj en nod, granska underlaget och expandera den. En gemensam observation behöver inte innebära ett angrepp.

| Ärende och ansvar | Indikatorer och relationer |
|---|---|
| [![Ärendedetalj i ljust tema](docs/portal2/light/soc-cases-81-1440.png)](docs/portal2/light/soc-cases-81-1440.png) | [![Relationsgraf i mörkt tema](docs/portal2/dark/ti-graph-1440.png)](docs/portal2/dark/ti-graph-1440.png) |

## Fler roller att prova

| Konto | Uppgift |
|---|---|
| `irt` | Led en större incident och granska beslut och uppdateringar. |
| `sdm` | Följ upp tilldelade kunder och skilj intern mötesjournal från publicerad sammanfattning. |
| `manager`, `planner` | Planera jour, SOC-pass, kompetens och kapacitet. |
| `cdc` | Arbeta med bland annat incidentledning, jakt, mandat och planering. |
| `admin` | Hantera konton, grupper, integrationer och kundkommunikation. |
| `auditor` | Granska läshistorik och bered en begäran om auditunderlag. |
| `las01`, `kund02` | Jämför läsbehörighet med skrivbehörighet och kontrollera gränsen mellan kunder. |

| Veckojour | Kundkommunikation |
|---|---|
| ![Veckojour med tjänstgörande personal](docs/portal2/dark/manager-rota-duty-1440.png) | ![Administration av kundmeddelanden](docs/portal2/light/admin-communications-1440.png) |

## Starta en övning

Använd Node.js 24 eller senare, npm och OpenSSL. Kör följande från projektroten i ett macOS- eller Linux-skal.

```sh
npm ci
export STATE="$(mktemp -d)"
export BIND=127.0.0.1 PORT=8443 DNS_NAME=localhost TLS_PROXY=0
export CDC_EXERCISE=1 CDC_COMM_MAIL=sink CDC_CHAT=sink
npm start
```

Öppna [https://localhost:8443/poc/](https://localhost:8443/poc/). Kontrollera och betro övningens certifikat `$STATE/web-localhost.crt` i testprofilen. Kontona genereras i `$STATE/konton.json`. Skydda katalogen och behåll samma sökväg för omstart. Övningen fyller endast en ny databas. Stoppa med Ctrl+C. Välj en ny, tom katalog för en oberoende övning.

Det finns också en [Docker-guide](docs/BUILD_2.md) och [anvisningar för ett förberett offlinepaket](docs/PACKAGE_2.md). Kör `npm test` för isolerade funktionstester.

## Sökbara val och hjälp

Öppna Skapa ärende och skriv en bokstav under Kopia till. Välj konto med Enter eller tryck på namnet. Öppna frågetecknet bredvid Prioritet. [Se personval, hjälp och testresultat](docs/portal2/usability/README.md).

![Sök efter gruppmedlemmar](docs/portal2/usability/members-light-1440.png)

## Visuell uppdatering i 2.0.1

Öppna **Administration → Användare** och välj ett namn för att arbeta i sidopanelen. Välj **Grupper → SOC · Analys → Behörigheter** i en ny övning. Matrisen visar vilka rättigheter medlemsrollerna redan ger och vilka tillägg administratören kan spara för gruppen.

| Användare och kontodetaljer | Gruppens behörigheter |
|---|---|
| ![Vald användare och markering](docs/portal2/light/admin-admin-selected-1440.png) | ![Öppen gruppmatris](docs/portal2/dark/admin-admin-groups-permissions-1440.png) |

[Årshjul](docs/portal2/light/manager-calendar-1440.png) · [Intern verksamhet](docs/portal2/dark/manager-internal-1440.png) · [Kundportal](docs/portal2/light/kund01-home-1440.png)

## Nytt i 2.0

Portalen har fyra arbetsytor för personalen och en egen startsida för kunden. Nu kan du spara tema, språk och startsida, följa ett ärende från lägesbilden till relationsgrafen och kontrollera vem som faktiskt har jour. Kritiska meddelanden har separata kvittenser och kan följas upp i portalen.


* **CDC-drift** samlar ärenden, SLA, överlämningar, incidentledning, indikatorer och detektionsarbete.
* **Kundleverans** innehåller kundprofil, mandat, möten, rapporter och riktad kommunikation med kvittens.
* **Intern verksamhet** innehåller gemensam jour, bemanning, kompetens, kapacitet, tid och årshjul.
* **Administration** hanterar lokala roller, grupper, åtkomst, audit och integrationsinställningar. TLP:RED kräver namngiven läsrätt även för administratörer.

Använd enbart syntetiska data i en avgränsad testmiljö. Chatt och e-post i startkommandot fångas lokalt. [Funktionspost](MAIL.md) är separat och kräver en egen testserver. Externa SIEM-, EDR-, MISP- och OpenCTI-miljöer ingår inte. [ATT&CK-katalogens licens](enterprise/ATTACK-LICENSE.txt) följer med källkoden.
