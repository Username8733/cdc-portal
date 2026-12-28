# Bildguide

[Till projektet](../README.md) · [Testa själv](GUIDE.md)

Bilderna kommer från en ny lokal installation med syntetiska data. Övningen följer ärende SK01-0081. Den interna vyn innehåller också en exempelbilaga och en begärd skiftöverlämning.

[Från rapport till incident](#från-rapport-till-incident) · [Indikatorer och rapportering](#indikatorer-och-rapportering) · [Kundens portal](#kundens-portal) · [Kundansvar och tjänster](#kundansvar-och-tjänster) · [Administration](#administration) · [Mobilvy](#mobilvy) · [Språk](#språk)

## Från rapport till incident

### Logga in

Varje användare har ett lokalt konto. Välj ett av de genererade övningskontona.

![Logga in](screenshots/login.png)

### Lägesbild för alla kunder

Följ öppna ärenden, svarstider och närmaste frist. Klicka på ett team eller en prioritet för att se ärendena bakom siffran.

![Lägesbild för alla kunder](screenshots/overview.png)

### Rapportera en händelse

Kunden väljer TI, lägger till kopior, taggar IRT och tar bort en felträff. Organisationen hämtas från inloggningen.

![Rapportera en händelse](screenshots/new.png)

### Klassning på ärendet

TLP och MITRE ATT&CK syns i ärendehuvudet. Godkända indikatorer finns i IoC-listan.

![Klassning på ärendet](screenshots/classified.png)

### Taggar och kopior

Här kan en handläggare lägga till fler personer och grupper efter registreringen.

![Taggar och kopior](screenshots/tags.png)

### Notis till kopiemottagare

Kundens andra konto får en länk i sin egen notislista.

![Notis till kopiemottagare](screenshots/copied.png)

### Kundens svar

Kunden skriver sitt svar direkt i dialogen.

![Kundens svar](screenshots/reply.png)

### Ärendekö

Sortera på prioritet eller status och kombinera med sökning och teamfilter.

![Ärendekö](screenshots/cases.png)

### SK01-0081 från insidan

IRT ansvarar för incidenten. Läs analys, uppdateringar och ansvar sida vid sida.

![SK01-0081 från insidan](screenshots/incident.png)

### Ansvar och delegering

Byt handläggare, funktion, ärendetyp, prioritet eller status. En uppgift kan gå till ett annat team utan att hela ärendet flyttas.

![Ansvar och delegering](screenshots/assignment.png)

### Underärenden och playbooks

Utredningen och motåtgärden hör till samma incident. En playbook skapar teamuppgifter.

![Underärenden och playbooks](screenshots/cooperation.png)

### Skiftöverlämning

Mottagaren får en begäran och tar över först vid kvittens.

![Skiftöverlämning](screenshots/handover.png)

### Bilagor

Den interna övningsbilagan finns bara i personalens vy.

![Bilagor](screenshots/evidence.png)

### Krypterade svar

Båda breven visar avsändare, kanal och verifierad signatur. Klicka på länken i en uppdatering för att hämta brevet.

![Krypterade svar](screenshots/mail.png)

### Kontakt och referens

Ange en referens som kunden kan använda i sin egen uppföljning.

![Kontakt och referens](screenshots/contact.png)

### Fördela uppgifter

Följ upp vad IRT och TI behöver göra i incidenten.

![Fördela uppgifter](screenshots/related.png)

### Ärenden med samband

En länk visar hur övningsincidenten hänger ihop med en tidigare rapport från samma kund.

![Ärenden med samband](screenshots/links.png)

### Teamens uppgifter

SOC, IRT och TI kan följa sitt arbete över flera ärenden.

![Teamens uppgifter](screenshots/tasks.png)

### Notiser

Se bevakade ärenden, omnämnanden och överlämningar som väntar på kvittens.

![Notiser](screenshots/alerts.png)

## Indikatorer och rapportering

### IOC-arbetsyta

Öppna en indikator för att se i vilka ärenden den förekommer.

![IOC-arbetsyta](screenshots/iocs.png)

### Bedöm en IOC

TI kan ändra bedömning och kundsynlighet för en enskild förekomst.

![Bedöm en IOC](screenshots/verdict.png)

### Hotbild

Kampanj, hotaktör, teknik och delningsmärkning visas med länkar till berörda ärenden.

![Hotbild](screenshots/intel.png)

### Registrera en hotbedömning

Spara en intern bedömning från ärendet. TLP:RED begränsar synligheten till författaren.

![Registrera en hotbedömning](screenshots/assessment.png)

### Månadsrapport

Välj månad och kund. Följ trender, granska underlaget och exportera till CSV.

![Månadsrapport](screenshots/report.png)

## Kundens portal

### Kundens översikt

Kundens nyckeltal och prioriteringar gäller den egna organisationen.

![Kundens översikt](screenshots/customer-home.png)

### Kundens incidentvy

Jämför med personalens vy av SK01-0081. Här syns delade uppgifter och den gemensamma dialogen.

![Kundens incidentvy](screenshots/customer-case.png)

### Meddelanden

En samlad inkorg leder direkt till dialogen i respektive ärende.

![Meddelanden](screenshots/messages.png)

### Tjänstekatalog

Se avtalade tjänster och tillval. Kunden kan be sin kundansvariga om ett möte.

![Tjänstekatalog](screenshots/services.png)

### Min organisation

Kundkortet visar organisationens tjänster, kontaktvägar och senaste ärenden.

![Min organisation](screenshots/organization.png)

### Publicerad mötesanteckning

Kunden ser den delade sammanfattningen från ett IRT-möte.

![Publicerad mötesanteckning](screenshots/published.png)

### Profil och lösenord

Ändra kontaktuppgifter eller byt lösenord. Ett byte loggar ut kontot på alla enheter.

![Profil och lösenord](screenshots/profile.png)

## Kundansvar och tjänster

### Kundkort

Sök på namn, prefix, bransch eller kundansvarig. Filtrera på den tjänst du vill följa upp.

![Kundkort](screenshots/customers.png)

### Kundlista

Listan ger en tätare vy med samma sökning och tjänstefilter.

![Kundlista](screenshots/list.png)

### Kundprofil och ändringshistorik

Här finns kontaktpersoner, användare, ansvarig, avtal och en intern logg över ändringar.

![Kundprofil och ändringshistorik](screenshots/customer.png)

### Ändra kundansvar och avtal

Administratören kan välja en ny kundansvarig. Intern personal kan ändra kunduppgifter och avtalade tjänster.

![Ändra kundansvar och avtal](screenshots/contracts.png)

### Mina kunder

En SDM ser tilldelade kunder och aktuella förfrågningar om möten.

![Mina kunder](screenshots/portfolio.png)

### Hantera en förfrågan

Kund 02 har frågat om Pentest. Ange tid, avsluta förfrågan eller journalför mötet.

![Hantera en förfrågan](screenshots/request.png)

### Journal med intern del

Markera uttryckligen när sammanfattningen ska publiceras. Den interna anteckningen stannar hos kundansvarig och administratörer.

![Journal med intern del](screenshots/journal.png)

## Administration

### Portalinställningar

Administratörer styr portalnamn, sidfot, mötesförfrågningar och standardfrister för nya kunder.

![Portalinställningar](screenshots/settings.png)

### Konton och grupper

Ändra gruppens rättigheter eller gör personliga undantag på ett konto.

![Konton och grupper](screenshots/admin.png)

### Flera roller på samma konto

Kontot cdc kombinerar SOC, IRT, TI och SDM. Administratörsrätt kräver ett separat val.

![Flera roller på samma konto](screenshots/roles.png)

### Ny kund

Ange organisation, prefix, kontaktadress, ansvarig och tjänster.

![Ny kund](screenshots/onboard.png)

### Nytt kundkonto

Kund är obligatoriskt. Börja med läsrätt om personen bara ska följa ärenden.

![Nytt kundkonto](screenshots/customer-user.png)

### Nytt internt konto

Välj minst en intern roll. Personliga rättigheter kan senare justeras under Personer.

![Nytt internt konto](screenshots/staff-user.png)

### Funktionsbrevlådor

Demon skapar nycklar för funktionerna vid första brevet. Här finns publika nycklar och status för valfria anslutningar.

![Funktionsbrevlådor](screenshots/mailboxes.png)

## Mobilvy

### Skapa ärende på mobil

Formuläret staplas i en kolumn på en smal skärm.

<img src="screenshots/mobile-new.png" width="345" alt="Skapa ärende på mobil">

### Kundkort på mobil

Kortvyn anpassar sig till en smal skärm.

<img src="screenshots/mobile-customers.png" width="345" alt="Kundkort på mobil">

### Tjänster på mobil

Kunden kan öppna tjänstekatalogen och gå vidare till mötesjournalen.

<img src="screenshots/mobile-services.png" width="345" alt="Tjänster på mobil">

### Mina kunder på mobil

Kundansvarig får en överblick över förfrågningar och möten.

<img src="screenshots/mobile-sdm.png" width="345" alt="Mina kunder på mobil">

### Ärende på mobil

Den fasta navigeringen ligger kvar medan du läser ärendet.

<img src="screenshots/mobile-case.png" width="345" alt="Ärende på mobil">

## Språk

### Inloggning på engelska

Länken i inloggningsrutan växlar språk tillfälligt. Efter inloggning gäller användarens språkval.

![Inloggning på engelska](screenshots/language-login.png)

### Personligt språkval

Kunden har valt engelska. Use portal default återställer kopplingen till portalens standard.

![Personligt språkval](screenshots/language-profile.png)

### Portalens standardspråk

Här använder administratören engelska i sin egen profil medan svenska är förvalt för hela portalen.

![Portalens standardspråk](screenshots/language-default.png)
