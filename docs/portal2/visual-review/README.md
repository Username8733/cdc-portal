# Visuell granskning av CDC Portal 2.0.1

[Kompletterande granskning av sökbara val, fokus, kontraster och hjälp](../usability/README.md)

29 december 2026 · [Användarguide](../../PORTAL_2.md) · [Alla nya bilder](../../VIEWS_2.md) · [Testprotokoll](../../ACCEPTANCE_2.md)

## Metod och resultat

Elva godkända referenser jämfördes sida vid sida med den befintliga och den omarbetade portalen. Referens 09 styr färgerna i det ljusa temat. Referensernas exempelpersoner, mätvärden och varumärkesbilder ingår inte. Bilderna nedan är oförändrade skärmbilder från Chromium med syntetiska data. Klicka på en bild för att granska den i full storlek.

Föreprovet omfattade 195 kontroller per tema. Efterprovet omfattade 204 per tema. Båda proven använde nio konton och bredderna 1440, 768 och 390 px. Desktop mättes vid 1440 × 900. De valda vyerna nedan visar det mest relevanta temat för varje referens. Referenserna 03 och 09 avser samma sida. [Tidigare galleri med 152 bilder](2.0.0/) finns kvar separat.

Under granskningen korrigerades bland annat en äldre minsta kolumnbredd på 225 px, avklippta kunduppgifter i ärendepanelen och en graf som förskjuts vid expansion. Ett andra varv verifierade öppna paneler, flikbyten, valda konton, snabbmenyer och grafens aktiva nod. De automatiska breddkontrollerna gäller hela sidans bredd. Täta tabeller och tidslinjer har lokal rullning.

## Funktion och säkerhet

74 av 74 lokala tester godkända. Tio skrivande eller interaktiva användarflöden i en separat övning, inklusive kunddialog, ärendeöverlämning, återkallad gruppbehörighet, kvittens, auditutlämning, export och nekad åtkomst. Gruppens rättigheter prövas på servern för varje anrop. Ny statusändring har en sessionsbunden bekräftelse, kontroll av hela urvalet, transaktion och loggning. TLP:RED kräver separat namngiven läsrätt. Inga nya externa kopplingar.

## Jämförelser

### 01 · Operativ lägesbild

Målbild `01-operativ-lagesbild.png`

Ärendekön tog nästan hela sidan. Arbetsbelastning och tidsfrister låg långt ned. Fem klickbara mätetal, fem prioriterade ärenden och separata kort för större incidenter, SLA, arbetsbelastning, verktyg och pass.

| Före | Efter |
|---|---|
| [![Före, Operativ lägesbild](before/light/soc-home-1440.png)](before/light/soc-home-1440.png) | [![Efter, Operativ lägesbild](../light/soc-home-1440.png)](../light/soc-home-1440.png) |

Behåller ej tilldelade som femte mätetal. Tjänstehälsa visar registrerad status, utan att förutsätta övervakning.

[Ljust 1440 px](../light/soc-home-1440.png) · [Ljust 768 px](../light/soc-home-768.png) · [Ljust 390 px](../light/soc-home-390.png) · [Mörkt 1440 px](../dark/soc-home-1440.png) · [Mörkt 768 px](../dark/soc-home-768.png) · [Mörkt 390 px](../dark/soc-home-390.png)

### 02 · Incident med Customer 360

Målbild `02-arende-incident.png`

Tre likvärdiga kolumner skilde uppdateringarna från beskrivningen och gömde kunduppgifterna. Samlat flöde, namngivna etiketter för allvar, prioritet, SLA, status och team samt separat TLP. Kundpanel och verktyg intill flödet.

| Före | Efter |
|---|---|
| [![Före, Incident med Customer 360](before/light/soc-cases-81-1440.png)](before/light/soc-cases-81-1440.png) | [![Efter, Incident med Customer 360](../light/soc-cases-81-1440.png)](../light/soc-cases-81-1440.png) |

Fler behörighetsstyrda åtgärder och flikar än i förslaget. Sidopanelen kan rullas.

[Ljust 1440 px](../light/soc-cases-81-1440.png) · [Ljust 768 px](../light/soc-cases-81-768.png) · [Ljust 390 px](../light/soc-cases-81-390.png) · [Mörkt 1440 px](../dark/soc-cases-81-1440.png) · [Mörkt 768 px](../dark/soc-cases-81-768.png) · [Mörkt 390 px](../dark/soc-cases-81-390.png)

### 03 · Customer 360, struktur

Målbild `03-customer-360-layout.png`

Organisation och generiska registerkort kom före den tekniska miljön. Teknisk miljö, kontaktvägar och mandat först. Tillgångar, åtgärder och möten på nästa rad.

| Före | Efter |
|---|---|
| [![Före, Customer 360, struktur](before/light/soc-work-1440.png)](before/light/soc-work-1440.png) | [![Efter, Customer 360, struktur](../light/soc-work-1440.png)](../light/soc-work-1440.png) |

Behåller länkar till alla tillåtna register. Direktlänkar visas enbart när de finns och gäller.

[Ljust 1440 px](../light/soc-work-1440.png) · [Ljust 768 px](../light/soc-work-768.png) · [Ljust 390 px](../light/soc-work-390.png) · [Mörkt 1440 px](../dark/soc-work-1440.png) · [Mörkt 768 px](../dark/soc-work-768.png) · [Mörkt 390 px](../dark/soc-work-390.png)

### 04 · Relationsgraf efter expansion

Målbild `04-ioc-relationsgraf.png`

Små figurer med överlappande text och detaljer nedanför grafen. Typikoner, två rader per nod, typfärger, kantetiketter, dynamisk legend och sidopanel. Den mest anslutna noden ligger centralt.

| Före | Efter |
|---|---|
| [![Före, Relationsgraf efter expansion](before/dark/ti-graph-1440.png)](before/dark/ti-graph-1440.png) | [![Efter, Relationsgraf efter expansion](../dark/ti-graph-1440.png)](../dark/ti-graph-1440.png) |

Breda grafer kräver panorering på telefon. Anpassa visar hela urvalet. Täta samband kan korsa varandra. Fullständiga namn i detaljvyn.

[Ljust 1440 px](../light/ti-graph-1440.png) · [Ljust 768 px](../light/ti-graph-768.png) · [Ljust 390 px](../light/ti-graph-390.png) · [Mörkt 1440 px](../dark/ti-graph-1440.png) · [Mörkt 768 px](../dark/ti-graph-768.png) · [Mörkt 390 px](../dark/ti-graph-390.png)

### 05 · Kundens startsida

Målbild `05-kundportal-banner-flash.png`

Lång meny, flash i fullbredd och utspridda åtgärder. Sekundära funktioner under Mer, varningsbanner, flashkort med läskvitto samt egna kort för tjänster, SDM och rapporter.

| Före | Efter |
|---|---|
| [![Före, Kundens startsida](before/light/kund01-home-1440.png)](before/light/kund01-home-1440.png) | [![Efter, Kundens startsida](../light/kund01-home-1440.png)](../light/kund01-home-1440.png) |

Oläst flash öppnas för läsning före kvittens. Behörig mottagare kan därefter kvittera direkt. Tomma mätvärden fylls inte ut.

[Ljust 1440 px](../light/kund01-home-1440.png) · [Ljust 768 px](../light/kund01-home-768.png) · [Ljust 390 px](../light/kund01-home-390.png) · [Mörkt 1440 px](../dark/kund01-home-1440.png) · [Mörkt 768 px](../dark/kund01-home-768.png) · [Mörkt 390 px](../dark/kund01-home-390.png)

### 06 · Årshjul

Målbild `06-arshjul-moteskalender.png`

Tolv separata månadskort tog upp hela bredden. Cirkulär månadsnavigation med kategoriområden och vald månad intill. Vecko-, månads- och listvyer samt kategoriurval finns kvar.

| Före | Efter |
|---|---|
| [![Före, Årshjul](before/light/manager-calendar-1440.png)](before/light/manager-calendar-1440.png) | [![Efter, Årshjul](../light/manager-calendar-1440.png)](../light/manager-calendar-1440.png) |

Årets övningsaktiviteter ligger vid årsskiftet. Endast månader med faktiska aktiviteter har färgsegment.

[Ljust 1440 px](../light/manager-calendar-1440.png) · [Ljust 768 px](../light/manager-calendar-768.png) · [Ljust 390 px](../light/manager-calendar-390.png) · [Mörkt 1440 px](../dark/manager-calendar-1440.png) · [Mörkt 768 px](../dark/manager-calendar-768.png) · [Mörkt 390 px](../dark/manager-calendar-390.png)

### 07 · Jour och SOC

Målbild `07-jour-soc-schema.png`

Ordinarie jour och undantag var svåra att skilja åt. Veckan visar primär och sekundär jour med färger och text, helgdagar och avvikande pass med ordinarie person. Separat SOC-schema.

| Före | Efter |
|---|---|
| [![Före, Jour och SOC](before/dark/manager-rota-duty-1440.png)](before/dark/manager-rota-duty-1440.png) | [![Efter, Jour och SOC](../dark/manager-rota-duty-1440.png)](../dark/manager-rota-duty-1440.png) |

Jour och SOC har egna flikar för att bevara befintliga dag- och veckofilter.

[Ljust 1440 px](../light/manager-rota-duty-1440.png) · [Ljust 768 px](../light/manager-rota-duty-768.png) · [Ljust 390 px](../light/manager-rota-duty-390.png) · [Mörkt 1440 px](../dark/manager-rota-duty-1440.png) · [Mörkt 768 px](../dark/manager-rota-duty-768.png) · [Mörkt 390 px](../dark/manager-rota-duty-390.png)

### 08 · Gruppens behörigheter

Målbild `08-gruppbehorigheter.png`

Tom tabell följd av grundroller, ingen samtidig överblick över grupp och rättigheter. Gruppregister och fast panel med tre flikar. Interaktiv matris, medlemsroller, källor, uppdrag och TLP:RED-regel. Grundroller på egen sida.

| Före | Efter |
|---|---|
| [![Före, Gruppens behörigheter](before/light/admin-admin-groups-1440.png)](before/light/admin-admin-groups-1440.png) | [![Efter, Gruppens behörigheter](../light/admin-admin-groups-permissions-1440.png)](../light/admin-admin-groups-permissions-1440.png) |

Gruppen tilldelar enskilda rättigheter. Roller hör till konton. Rutor som går att ändra gäller uttryckliga grupptillägg. Ett rollarv kan finnas även när en ruta är tom.

[Ljust 1440 px](../light/admin-admin-groups-permissions-1440.png) · [Ljust 768 px](../light/admin-admin-groups-permissions-768.png) · [Ljust 390 px](../light/admin-admin-groups-permissions-390.png) · [Mörkt 1440 px](../dark/admin-admin-groups-permissions-1440.png) · [Mörkt 768 px](../dark/admin-admin-groups-permissions-768.png) · [Mörkt 390 px](../dark/admin-admin-groups-permissions-390.png)

### 09 · Customer 360, färger

Målbild `09-GODKAND-ljust-tema-combitech.png`

Ojämn vikt mellan kort, länkar och primär navigation. Profilblå länkar och knappar, grön markering, ljusblå ikonbakgrunder samt semantiska statusetiketter.

| Före | Efter |
|---|---|
| [![Före, Customer 360, färger](before/light/soc-work-1440.png)](before/light/soc-work-1440.png) | [![Efter, Customer 360, färger](../light/soc-work-1440.png)](../light/soc-work-1440.png) |

Samma vy som 03. Färgerna i 09 styr samtliga ljusa vyer.

[Ljust 1440 px](../light/soc-work-1440.png) · [Ljust 768 px](../light/soc-work-768.png) · [Ljust 390 px](../light/soc-work-390.png) · [Mörkt 1440 px](../dark/soc-work-1440.png) · [Mörkt 768 px](../dark/soc-work-768.png) · [Mörkt 390 px](../dark/soc-work-390.png)

### 10 · Intern verksamhet

Målbild `10-intern-oversikt-komplettering.png`

Planeringsfilter bröt upp överblicken och belastning saknade diagram. Veckans täckning, jour, passlut och belastning per funktion med länkar till arbetet. Första dagens bemanning redovisas per pass.

| Före | Efter |
|---|---|
| [![Före, Intern verksamhet](before/dark/manager-internal-1440.png)](before/dark/manager-internal-1440.png) | [![Efter, Intern verksamhet](../dark/manager-internal-1440.png)](../dark/manager-internal-1440.png) |

Visar uppgifter i antal och bemanning mot behov. Ingen härledd beläggningsprocent utan tillräckligt underlag.

[Ljust 1440 px](../light/manager-internal-1440.png) · [Ljust 768 px](../light/manager-internal-768.png) · [Ljust 390 px](../light/manager-internal-390.png) · [Mörkt 1440 px](../dark/manager-internal-1440.png) · [Mörkt 768 px](../dark/manager-internal-768.png) · [Mörkt 390 px](../dark/manager-internal-390.png)

### 11 · Användare med markering och panel

Målbild `11-anvandaradministration-komplettering.png`

Filtren låg på fyra rader. Konton saknade markering och redigering låg under listan. Kompakt filtrering, avatarer, roll- och gruppetiketter, senaste lyckade inloggning, radmeny, sidval och granskad massändring av status.

| Före | Efter |
|---|---|
| [![Före, Användare med markering och panel](before/light/admin-admin-selected-1440.png)](before/light/admin-admin-selected-1440.png) | [![Efter, Användare med markering och panel](../light/admin-admin-selected-1440.png)](../light/admin-admin-selected-1440.png) |

Visningsnamn, e-post och telefon kräver registrerad profil. Saknad inloggning visas med streck. Ingen massradering eller massutdelning av privilegier.

[Ljust 1440 px](../light/admin-admin-selected-1440.png) · [Ljust 768 px](../light/admin-admin-selected-768.png) · [Ljust 390 px](../light/admin-admin-selected-390.png) · [Mörkt 1440 px](../dark/admin-admin-selected-1440.png) · [Mörkt 768 px](../dark/admin-admin-selected-768.png) · [Mörkt 390 px](../dark/admin-admin-selected-390.png)
