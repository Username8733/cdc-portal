# CDC Portal

**Incidenthantering och kundsamarbete på svenska och engelska** · Version 0.6.0 · Teknisk prototyp

En kund rapporterar ovanlig DNS-trafik. SOC tar emot ärendet, IRT utreder händelsen och TI bedömer indikatorerna. Alla tre teamen arbetar i samma incident. Kunden kan följa vad som händer, svara och se vilka åtgärder som återstår. Interna anteckningar och hotbedömningar stannar hos personalen.

[Se alla 53 skärmdumpar](docs/GALLERY.md) · [Installera och prova](docs/GUIDE.md) · [Konfigurera funktionspost](MAIL.md) · [Teknik och tester](docs/DEVELOPMENT.md)

![Incident SK01-0081 med analys, uppdateringar och ansvar](docs/screenshots/incident.png)

## Rapportera en händelse

[Öppna formuläret i bildguiden](docs/GALLERY.md#rapportera-en-händelse) · [Följ ett ärende steg för steg](docs/GUIDE.md#skapa-och-följa-ett-ärende)

Kunden väljer mottagande grupp, granskar automatiska IoC-förslag och anger MITRE ATT&CK och TLP direkt i rapporten. Kopiemottagare och taggade personer eller grupper får en notis. Externa adresser sparas utan utskick. Kunden svarar direkt i portalen.

## Välj språk

Under **Inställningar** anger administratören portalens standardspråk. Via **SV** eller **EN** i menyraden kan varje användare välja sitt eget språk eller följa standarden. Valet följer kontot mellan enheter.

[Se språkvalen i bildguiden](docs/GALLERY.md#språk) · [Läs instruktionerna](docs/GUIDE.md#svenska-och-engelska)

## Prova ett ärende från två håll

Demon innehåller **10 syntetiska kunder, 27 lokala konton och 80 grundärenden**. Den medföljande övningen lägger till incidenten SK01-0081, en utredning och en motåtgärd. Jämför samma händelse med olika inloggningar.

| Konto | Prova detta |
|---|---|
| `kund01` | [Läs kundens ärende](docs/GALLERY.md#kundens-incidentvy) och följ de två signerade svaren. |
| `soc` | [Sortera ärendekön](docs/GALLERY.md#ärendekö), prioritera och lämna över ansvaret. |
| `irt` | [Följ underärendena](docs/GALLERY.md#underärenden-och-playbooks) och fördela uppgifter till andra team. |
| `ti` | [Bedöm en indikator](docs/GALLERY.md#bedöm-en-ioc) och välj vad kunden ska kunna se. |
| `sdm` | [Öppna Mina kunder](docs/GALLERY.md#mina-kunder), hantera kund 02:s mötesförfrågan och jämför journalen med kundens vy. |
| `cdc` | [Prova fyra roller samtidigt](docs/GALLERY.md#flera-roller-på-samma-konto). SOC, IRT, TI och SDM ingår. En administratör kan tilldela kundansvar på kundkortet. |
| `admin` | [Skapa en kund](docs/GALLERY.md#ny-kund), välj prefix och tjänster och lägg till det första kundkontot. |

## Överblick och uppföljning

| Personalens lägesbild | Kundens lägesbild |
|---|---|
| [![Alla kunder](docs/screenshots/overview.png)](docs/screenshots/overview.png) | [![En kund](docs/screenshots/customer-home.png)](docs/screenshots/customer-home.png) |

Välj kund och period, följ svarstider och se vilka ärenden som närmar sig sin lösningsfrist. Månadsrapporten visar sex månaders utveckling och går att exportera till CSV. [Så räknas måtten](docs/GUIDE.md#vad-som-mäts).

### Kunder och tjänster

Kundkorten visar avtalade tjänster, ansvarig, öppna ärenden, aktiva konton och tidsfrister. Du kan även växla till lista, söka efter en kund eller filtrera på tjänst.

![Kunder med prefix, avtal och genvägar](docs/screenshots/customers.png)

I tjänstekatalogen kan kunden be om ett möte om SOC, IRT, TI, Pentest eller Red Teaming. Kundansvarig bokar en tid i portalen och väljer vilken sammanfattning som ska publiceras efter mötet. Endast aktuell kundansvarig och administratörer har tillgång till den interna delen.

| Tjänster och mötesförfrågan | Mötesjournal för kundansvarig |
|---|---|
| [![Tjänstekatalog](docs/screenshots/services.png)](docs/screenshots/services.png) | [![Journal](docs/screenshots/journal.png)](docs/screenshots/journal.png) |

## Starta lokalt med Docker Compose

Använd en ny projektkatalog och en ledig lokal port 8443. Kör i projektets rot med ett POSIX-skal. Docker hämtar beroenden vid första bygget.

```sh
docker compose up -d --build
docker compose ps
```

När portalen har startat kan du hämta de genererade inloggningsuppgifterna och det publika webbcertifikatet. Håll kontolistan privat.

```sh
umask 077
mkdir -p state
docker compose exec -T portal cat state/konton.json > state/konton.json
docker compose exec -T portal cat state/web-localhost.crt > state/web-localhost.crt
curl --cacert state/web-localhost.crt https://localhost:8443/poc/ -o /dev/null
```

Kör sedan övningen på den nya volymen innan du skapar egna ärenden.

```sh
docker compose exec -T -e NODE_EXTRA_CA_CERTS=/app/state/web-localhost.crt portal node --input-type=module - < demo.mjs
```

Öppna [den lokala portalen](https://localhost:8443/poc/) med en klient som litar på det genererade certifikatet. Logga in med uppgifterna för valt konto i `state/konton.json`. Stoppa med `docker compose down` för att behålla datavolymen.

[Installationsguiden](docs/GUIDE.md) beskriver direktkörning med Node, eget DNS-namn, flytt till en annan värd och hur ett separat demoläge fungerar.

## Avgränsningar

- Prototypen är avsedd för syntetiska övningar i en sluten miljö. Bindningen är lokal som standard. Använd inga verkliga kunduppgifter.
- Kundkonton knyts till exakt en organisation. Personliga rättigheter har företräde framför de samlade rollrättigheterna. Åtkomst kontrolleras på servern.
- S/MIME och OpenPGP använder funktionsnycklar. I standardläget hanterar samma installation båda ändarna av brevväxlingen. Ärendet lagrar läsbar text. En separat testbrevlåda är [valfri](MAIL.md).
- Mötesförfrågningar hanteras i portalen. Inga kalenderinbjudningar eller beställningar skickas. Pentest och Red Teaming är poster i katalogen.
- Säkerhetskopiering, driftövervakning och produktionshärdning ingår inte. Källkoden innehåller varken en körande databas eller färdiga inloggningsuppgifter.
