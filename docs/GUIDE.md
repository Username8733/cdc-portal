# Installation och användning

Den här guiden gäller CDC Portal 0.6.0. Kör kommandona i projektets rotkatalog. [Tillbaka till projektet](../README.md) · [Bildguide](GALLERY.md)

[Starta](#starta-en-ny-demo) · [Konton](#konton-och-kundregister) · [Tjänster](#sdm-möten-och-tjänster) · [Mätetal](#vad-som-mäts) · [Flytta](#flytta-eller-stoppa)

## Starta en ny demo

Docker med Compose räcker. Bygget hämtar en låst Node-avbildning och npm-paket. Inga anrop till den gamla miljön eller externa API:er behövs under körning. På en intern dator med Node 24 eller senare och OpenSSL 3 eller senare fungerar även `npm ci --ignore-scripts && npm start`.

```sh
docker compose up -d --build
docker compose ps
```

Öppna https://localhost:8443/poc/ när första starten är klar. Standardläget lyssnar på värdens loopback. Kopiera de automatiskt skapade kontona och det offentliga webbcertifikatet till en skyddad katalog på värden. Lösenorden finns bara i den privata filen. Behandla testkontona som hemligheter. Vid lösenordsbyte genom administrationen gäller det nya lösenordet.

```sh
umask 077
mkdir -p state
docker compose exec -T portal cat state/konton.json > state/konton.json
docker compose exec -T portal cat state/web-localhost.crt > state/web-localhost.crt
curl --cacert state/web-localhost.crt https://localhost:8443/poc/ -o /dev/null
```

Använd en separat katalog för körning med Node direkt. Då skriver programmet själv i state. För direkt TLS behöver klienten lita på just webbcertifikatet. För en annan intern värd kan du sätta DNS_NAME och BIND_ADDRESS till internt DNS-namn respektive värdens privata adress i .env. WEB_PORT styr värdporten. Lägg aldrig ut demon publikt. Med egen TLS-proxy används TLS_PROXY=1, bindning 127.0.0.1 och oförändrad sökväg /poc/ och Host inklusive eventuell port. Använd aldrig proxyläget med en öppen HTTP-port.

## Gemensamt lösenord i en sluten demo

En ny installation utan data genererar unika lösenord. Den installerade demon kan använda ett gemensamt lösenord även för administratören. Det ger alla som känner till det möjlighet att byta identitet. Använd aldrig riktiga uppgifter. För att välja samma läge i en ny installation kan du i Bash köra följande. Det byter lösenord på samtliga konton och aktiverar standardlösenord för nyskapade konton när lösenordsfältet lämnas tomt.

```bash
read -rs -p "Demolösenord: " DEMO
docker compose stop portal
printf '%s' "$DEMO" | docker compose run --rm -T --no-deps portal node set-demo.mjs
unset DEMO
docker compose up -d
```

Demolösenordet och den uppdaterade kontolistan finns i volymens skyddade filer demo-pass och konton.json. Kontolistan är en ögonblicksbild vid återställning. Den ändras inte vid senare individuella lösenordsbyten. För att lämna demoläget behöver man avaktivera filen demo-pass, ersätta lösenorden och hantera de lokala kontolistorna som hemligheter.

## Spela upp övningen

En ny volym ger 80 ärenden och tio kunder. Lägg till övningen innan du skapar andra ärenden. Kör i standardläget med lokalt TLS-certifikat. Skriptet använder endast loopback, kontona i volymen och portalens vanliga formulär.

```sh
docker compose exec -T -e NODE_EXTRA_CA_CERTS=/app/state/web-localhost.crt portal node --input-type=module - < demo.mjs
```

1. Logga in som kund01 och öppna SK01-0081. Kunden har rapporterat avvikande DNS-trafik och ser två verifierade brev. las01 har läsbehörighet hos samma kund.
2. Öppna som soc. Under Uppdateringar skiljs interna anteckningar från kunddialog. Under Ansvar och delegering går det att ändra funktion, handläggare, prioritet, ärendetyp och status.
3. Öppna Uppgifter som irt eller ti och filtrera på team. Från ärendet kan du fördela ytterligare arbete utan att flytta huvudansvaret. Kundens svar återöppnar väntande och avslutade ärenden.
4. Klicka på en indikator för att se kopplade ärenden. IP-adresser, domäner, HTTP(S)-URL:er och SHA-256 hittas med enkel texttolkning. Bedöm och dela per förekomst. Importerade indikatorer är kundsynliga. Nya indikatorposter är interna som standard. Text som skrivs i kunddialogen är alltid synlig för kunden.
5. Logga in som kund02. Den första kundens ärende och brevfiler ska nekas. Som admin kan du skapa kunder och konton, ändra grupprättigheter och tillåta eller neka enskilda rättigheter per person. Kontot har minst en roll. Kundkonton måste höra till exakt en kund. Internt konto har alla kunder i sin omfattning. Företagsgränsen gäller även om en person får en extra rättighet. Konton som stängs av tappar sessionerna.

## Svenska och engelska

- **För hela portalen** väljer en administratör **Inställningar → Standardspråk** och sparar. Svenska är förvalt. Ändringen gäller från nästa sidvisning för alla som följer standarden.
- **För ditt konto** öppnar du **SV** eller **EN** i menyraden. Under **Min profil → Språk** väljer du **Svenska**, **English** eller **Följ portalens standardspråk**. Klicka på **Spara språk**. Valet följer kontot på alla enheter.
- **Före inloggning** kan du byta språk på inloggningssidan. När du loggar in används kontots val eller portalens standard.

Språkvalet styr gränssnitt, datumvisning och CSV-rubriker. Ärendetexter, e-post, mötesanteckningar och sparad historik behåller sitt originalspråk.

## Skapa och följa ett ärende

1. Öppna **Skapa ärende**. Kundens organisation hämtas från inloggningen. Personal väljer kund och formuläret laddar om listan med tillgängliga personer. Välj SOC, TI, IRT, SDM eller Pentest som mottagare. SOC är förvalt.
2. Ange rubrik och beskrivning. Granska förslagen under **Indikatorer**. Välj **Ta bort** för att utesluta en felträff eller **Ångra** för att ta med den igen. Lägg till egna värden, ett per rad. Exempel är `192.0.2.44`, `2001:db8::8` och `test.example`. Samma värde sparas bara en gång per ärende. Kundens granskade indikatorer syns hos den egna organisationen. Personalens indikatorer är interna tills de delas.
3. Välj vid behov en märkning enligt [TLP 2.0](https://www.first.org/tlp/) och ange ett eller flera [MITRE ATT&CK-ID:n](https://attack.mitre.org/techniques/enterprise/). Åtta teknikförslag finns lokalt. Andra ID:n kontrolleras mot formatet, utan uppslag i en extern katalog. Märkningen syns i ärendehuvudet och kan sökas i ärendelistan. **TLP styr vidare delning och ändrar inte läsbehörigheten i portalen.** Lägg endast in uppgifter som hela den behöriga kretsen får läsa.
4. Välj konton under **Kopia till**. De får en notis med länk till ärendet. Kunder kan välja den egna organisationens aktiva konton med läsrätt. Personal kan även välja andra interna konton. Externa adresser sparas som referens. Inga mejl skickas till dem och de ger ingen portalåtkomst.
5. Under **Tagga personer och grupper** kan flera behöriga personer och arbetsgrupper aviseras. Du kan även lägga till taggar senare i ärendet. Taggar ändrar varken ansvar eller åtkomst. Öppna klockan för att läsa notiser. Kundens svar går direkt till portaldialogen.
6. Aktivera rollen Pentest för berörd personal under Administration. En obemannad kö aviserar tills vidare administratörer med läsrätt. Val av grupp påverkar inte kundens tjänsteavtal.

## Konton och kundregister

1. Logga in som admin. Välj Kunder och Ny kund. Ett ledigt kund-ID föreslås. Ange namn, bransch, kontaktadress, tjänster och eventuell kundansvarig. Du kan välja eget ärendeprefix. När du sparar öppnas kundkortet.
2. Välj Nytt kundkonto på kundkortet. Organisationen är förvald. Via Administration och Nytt konto måste du själv välja organisation för ett kundkonto. Kundläsare är förvalt med läsrätt. Kund ger även skrivrätt som standard. Kundens organisation kan inte bytas genom att ändra roller.
3. Välj Intern personal i Nytt konto för att kombinera SOC, IRT, TI, SDM och Pentest. På befintliga konton väljer du roller under Administration och Personer. Personliga tillåtelser och nekanden går före rollernas samlade rättigheter. Interna roller och kundroller måste hållas isär. En sparad personändring avslutar personens aktiva sessioner. Kundkontonas ändringar loggas på kundkortet, interna rolländringar under Inställningar.
4. Det nya interna kontot `cdc` skapas en gång med SOC, IRT, TI och SDM utan administratörsrätt. Det får samma lösenord som övriga i gemensamt demoläge. På en ren installation finns det i kontolistan. Befintliga konton och kundansvar bevaras. För att se kunder i Mina kunder måste du först få ett kundansvar. Vid överlämning behålls ärendets team om mottagaren tillhör det.
5. Under Kunder kan du välja Kort eller Lista, söka på namn, kund-ID, prefix, bransch eller SDM och samtidigt filtrera på aktiv tjänst. Klicka på kortet för att öppna kundprofilen. Siffrorna för öppna ärenden och aktiva användare leder till respektive vy.

## SDM, möten och tjänster

- Öppna Mina kunder som `sdm` för C01–C05 eller `sdm2` för C06–C10. Dessa två konton skapas vid första starten eller uppgraderingen. Administratören kan välja en intern användare med läsrätt på kundkortet. Tilldelning styr journalföring och mötesförfrågningar. Intern personal kan fortsatt se samtliga kundkort.
- I övningen har C01 ett journalfört IRT-möte. Jämför vyn som `sdm` och `kund01`. Skriv en ny anteckning och kryssa i Visa sammanfattningen för kunden för att dela sammanfattning, datum och tjänst. Utan markering är hela posten intern. Bara aktuell kundansvarig och administratörer får läsa den interna delen och redigera. Kundens ändringslogg visar åtgärd och delningsstatus utan anteckningstext.
- Tjänster visar aktiva avtal och andra val för SOC, IRT, TI, Pentest och Red Teaming. Kunder med rätt att skapa ärenden kan be om ett möte per tjänst åt gången. I övningen har `kund02` bett om ett möte om Pentest. Öppna Mina kunder eller Notiser som `sdm`, välj Hantera, ange en tid och spara. Kunden ser tiden under Tjänster. Journalför sedan mötet eller avsluta förfrågan. Administratörer ser även förfrågningar utan ansvarig. Allt sker i portalen utan kalenderinbjudan, e-post eller beställning.
- I Kunder kan personal filtrera på aktiv tjänst. Kunder når sin egen organisation via profilen. I Ärenden sorterar kolumnrubrikerna i båda riktningarna med bibehållna filter. Menyraden ligger kvar vid scrollning och kan svepas i sidled på små skärmar.
- Klicka på användaruppgifterna för att ändra visningsnamn, telefon och e-post. Lösenordsbyte kräver nuvarande lösenord och minst 12 tecken i det nya. Alla kontots sessioner avslutas.
- Under Inställningar hanteras portalnamn, sidfot, mötesförfrågningar och standardfrister för nya kunder. Där visas också ändringshistorik. Endast administratörer har åtkomst. Den ordinarie administratören kan ge ett internt konto full administratörsbehörighet under Administration. Det omfattar även interna mötesanteckningar.

## Kundprofil och arbete mellan team

- Kunder visar aktiva tjänster i färg. Klicka på namnet för att se profilen. Intern personal kan ändra kunddata, tjänster, kontaktpersoner, användares kontaktuppgifter och prefix. Administration sköter konton, rättigheter och avstängning. Uppdateringar på profilen är interna. Versionskontroll hindrar formulär från att skriva över nyare profiländringar.
- Utgångsläget SK01–SK10 och tjänsterna SOC, IRT, TI speglar det syntetiska övningsunderlaget. Tjänstefältet beskriver avtalet och begränsar inte interna samarbeten. Svars- och lösningsfrister ändras bara för nya ärenden.
- Prefixet omfattar 2–12 tecken A–Z och 0–9 och börjar med en bokstav. Det gemensamma löpnumret består. Gamla prefix reserveras åt samma kund och fungerar vid sökning, länkning och e-postsvar. Ursprungliga CDC-nummer kan användas för sökning. Historiska texter och signerade brev skrivs aldrig om.
- Ändra typ till Incident för att skapa utredning eller motåtgärd under huvudärendet. Samtliga öppna underärenden måste lösas före stängning. Kör en playbook per scenario och ärende för att skapa tre teamuppgifter. Tre svarsmallar finns vid dialogen. Kontrollera kanal innan du skickar.
- Omnämn en kollega med @namn, bevaka ett ärende eller begär skiftöverlämning. Notiser finns i portalen. Mottagaren tar över ärendet först vid kvittens. Vid passerad svarstid eller lösningstid får ansvarigt team och administratörer notis, prioriteten blir minst Hög. Kontroll varje minut, en gång per frist. Redan passerade frister vid uppgraderingen undantas.
- Hotbild samlar kampanj, hotaktör, TLP och ATT&CK-teknik med ärendelänk. Teknikfältet har ett urval förslag och kontrollerar ID-format, inte hela MITRE-katalogen. Bedömningar är interna. TLP:RED begränsas till författaren. Övriga märkningar visas inom den interna behörighetsgruppen och styr ingen extern delning.

## Vad som mäts

Perioden avser registreringstid. Öppna ärenden utesluter lösta och stängda. Genomsnittlig första svarstid och lösningstid gäller poster med respektive tidpunkt. Kundsynligt personalsvar räknas, intern anteckning räknas inte. Andelen svar i tid räknas på besvarade ärenden plus obesvarade som passerat svarsfristen. SLA använder löpande timmar. Historiska tider kommer från syntetiska källdata. Försenade öppna ärenden har passerat minst en tillämplig frist. Tid visas i svensk tidszon.

Rapporter visar vald registreringsmånad och fem tidigare månader med aktuell status. MTTA är tid till första kvittens eller tidigare kundsynligt personalsvar. För befintliga ärenden används första svar som approximation vid migreringen. MTTR mäter tid till lösning för avslutade ärenden. Saknade utfall ingår inte i snittet. CSV innehåller månadsmått. Webbversionen har utskriftslayout.

## E-post och avgränsningar

Personal kan välja lokal krypterad funktionspost till en kundfunktion. Kunden svarar i portalen. Både S/MIME och OpenPGP/MIME signeras, krypteras, dekrypteras och verifieras. Nycklar skapas per funktion vid första användning. Avsändaren i loggen är den inloggade användaren. Funktionsadressen används i brevet. Mottagare och avsändare hanteras av samma process med en tillfällig SMTP-lyssnare på loopback. Den lokala kanalen behöver ingen extern brevlåda. Se [funktionspost](../MAIL.md) för den valfria SMTP- och IMAP-integrationen, nyckelbyte och begränsningar. Självsignerade S/MIME-certifikat gäller ett år. Privata nycklar, initiala lösenord och läsbar ärendehistorik lagras i volymen. Använd bara syntetiska data. Bilagor upp till 2 MiB sparas i ärendet, inte i breven.

## Flytta eller stoppa

För en ny installation räcker källpaketet. För samma befintliga demo flyttas även den stoppade Compose-volymen cdc-poc_state med en skyddad direktöverföring. Den innehåller databas, bilagor, brev och funktionsnycklar. Starta inte två instanser mot samma volym. Exempel med Bash för två Docker-värdar med SSH och samma CPU-arkitektur, från källvärden. Ange en redan verifierad intern målvärd i TARGET. Placera projektet i cdc-poc i målkontots hemkatalog och kontrollera att målvolymen inte finns. Behåll källvolymen tills flytten verifierats. Ett nytt DNS-namn skapar ett nytt lokalt webbcertifikat. Flytta aldrig en värds proxyinställningar till en oskyddad port.

```sh
set -euo pipefail
: "${TARGET:?Ange intern målvärd}"
docker image save cdc-poc:0.6.0 | ssh "$TARGET" docker image load
ssh "$TARGET" 'cd cdc-poc && ! docker volume inspect cdc-poc_state >/dev/null 2>&1 && docker compose create --no-build'
docker compose stop
docker run --rm --network none -v cdc-poc_state:/data:ro cdc-poc:0.6.0 tar -C /data -cf - . |
  ssh "$TARGET" 'docker run --rm -i --network none -v cdc-poc_state:/data cdc-poc:0.6.0 tar -C /data -xf -'
ssh "$TARGET" 'cd cdc-poc && docker compose up -d --no-build'
```

Kontrollera inloggning, ärendeantal och en ny signerad dialog i båda formaten. Flytt mellan två separata Docker-värdar är inte provad. Vid annan CPU-arkitektur byggs avbildningen på målmaskinen. Stopp med `docker compose down` behåller volymen. Ingen schemalagd backup, övervakning eller produktionshärdning.

## Verifiering och beroenden

Kör `npm test` efter installation eller `docker compose run --rm --no-deps portal npm test`. Testet använder en separat tillfällig databas och lokal HTTPS. Kör `node test/gpg.mjs` i en testmiljö med GnuPG för att kontrollera en signerad OpenPGP-leverans.

Låsta versioner finns i package-lock.json och Dockerfile. Direkta körberoenden enligt paketens manifest 2026-12-27 är Express och Multer (MIT), EJS (Apache-2.0), Nodemailer och smtp-server (MIT-0), ImapFlow och mailparser (MIT), OpenPGP.js (LGPL-3.0+). Typsnittet @fontsource-variable/roboto 6.0.1 är licensierat enligt OFL-1.1 enligt paketmanifestet 2026-12-28. Node och OpenSSL ingår i basavbildningen. Inga SupportPal- eller RTIR-licenser krävs för den självständiga implementationen. Källpaketet innehåller ingen förinstallerad tredjepartskod från npm. Kontrollera licensvillkoren för samtliga komponenter före extern distribution av en byggd avbildning.

## Funktionsreferenser granskade 2026-12-27

- [RTIR Tutorial](https://docs.bestpractical.com/rtir/6.0.1/Tutorial.html) och [Administration](https://docs.bestpractical.com/rtir/6.0.1/AdministrationTutorial.html) om rapport, incident, utredning, motåtgärd, IP och domän. PoC:n använder typfält, handläggare, länkar och arbetsuppgifter. RTIR:s fulla kölivscykler och externa uppslag ingår inte.
- [SupportPal](https://docs.supportpal.com/current/Managing%2BTickets) om ärendehantering och [SLA](https://docs.supportpal.com/current/SLA%2BPlans) om svar och lösning.
- [OpenPGP.js](https://openpgpjs.org/), [PGP/MIME](https://www.rfc-editor.org/rfc/rfc3156.html) och [OpenSSL CMS](https://docs.openssl.org/3.0/man1/openssl-cms/).
