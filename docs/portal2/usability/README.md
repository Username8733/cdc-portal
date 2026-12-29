# Sökbara val och kontexthjälp i 2.0.1

Skriv en bokstav i ett personfält. Välj med piltangenter och Enter, klick eller tryck. Sök på konto, visningsnamn eller, för behörig administratör, e-post. En exakt träff kommer före en prefixträff. Använd Nästa för att se fler träffar och × för att ta bort en markering. Escape stänger listan. Ett frågetecken öppnar en förklaring med Läs mer.

| Vy | Tema | Dator | Surfplatta, engelska och kompakt vy | Mobil |
|---|---|---|---|---|
| Gruppmedlemmar | Ljust | [1440 px](members-light-1440.png) | [768 px](members-light-768.png) | [390 px](members-light-390.png) |
| Gruppmedlemmar | Mörkt | [1440 px](members-dark-1440.png) | [768 px](members-dark-768.png) | [390 px](members-dark-390.png) |
| Namngivna läsare | Ljust | [1440 px](named-light-1440.png) | [768 px](named-light-768.png) | [390 px](named-light-390.png) |
| Namngivna läsare | Mörkt | [1440 px](named-dark-1440.png) | [768 px](named-dark-768.png) | [390 px](named-dark-390.png) |
| Fälthjälp | Ljust | [1440 px](help-light-1440.png) | [768 px](help-light-768.png) | [390 px](help-light-390.png) |
| Fälthjälp | Mörkt | [1440 px](help-dark-1440.png) | [768 px](help-dark-768.png) | [390 px](help-dark-390.png) |

[Kundens personval på mobil](customer-390.png)

## Vilket register används?

* Ärenden, kopior, taggar, ansvarig, skiftbyte och RED använder olika urval. RED kräver namngiven läsrätt. Extern e-post ger ingen åtkomst. Konton som förlorat åtkomst kan behöva ersättas innan en ändring kan sparas.
* Gruppmedlemmar söks inom gruppens kontotyp och kund. Befintliga inaktiva medlemmar markeras och kan behållas. Roller, team, tjänster och kundfilter söker lokalt i redan tillåtna alternativ. Gruppens rättighetsmatris och massmarkering behåller kryssrutorna.
* Registerpostens fälttyp styr sökning efter kontakter, tillgångar, ärenden, IoC, uppdrag och personer. Välj ärende före observation. Kalender, schema, kompetens, överlämning, behörigheter och publiceringsmål har egna kontroller. Uppgifter fördelas på team. Den som själv bevakar ett ärende kan inte lägga till andra bevakare genom detta val.
* Kontrollera valet igen om kunden eller uppdraget ändras. Servern verifierar även vid sparande. Samma behörighetsregler gäller i svenskt och engelskt gränssnitt.

## Prov i separat övning

Med en ny lokal övningsdatabas, Playwright, Chromium och betrodd lokal TLS körs `CDC_PICKER_EXERCISE=1 QA_DIR=./resultat node scripts/options-qa.mjs` med samma STATE, PORT och NODE_EXTRA_CA_CERTS som webbläsarproven. Kör enbart mot en tom engångsövning. Skriptet fyller registret med syntetiska konton.

Vid 80 respektive 3 000 interna konton med ytterligare 20 kundkonton genomfördes 24 sökningar per storlek med tio träffar per sida. Medianen var 493 respektive 502 ms och p95 506 respektive 505 ms i den lokala HTTPS-miljön, utöver gränssnittets 140 ms fördröjning. Detta gäller en användare. Mätningen säger inget om kapacitet vid hög samtidighet.

Sökningen på a gav admin och auditor först. Kontrollerna omfattade även å, e-post, nästa sida, borttagning, dubbletter, kundbyte, kontroll av obehöriga objekt, tomt resultat, tangentbord, touch och återställt fokus. Minsta uppmätta kontrast för provade texter i personvalet, markeringarna och hjälpknapparna var 6,39 i ljust tema och 7,15 i mörkt tema. Prov med skärmläsare och fullständig WCAG-revision återstår.
