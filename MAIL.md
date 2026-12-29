# Funktionspost i CDC Portal 2.0.1

Endast personal väljer svarskanal. Kundsvar går via portalen. Externa kopieadresser i formuläret används aldrig för utskick.

Portalens lokala meddelanden fungerar direkt. Testlägena för chatt och e-post i övningen använder inga externa brevlådor. SMTP- och IMAP-anslutningar till en separat server är avstängda tills en konfiguration finns på plats. Använd endast en isolerad testserver och syntetiska mottagare i denna PoC. Ingen adress hämtas från fritext, kontaktkort eller internet.

## Konfigurera en separat testbrevlåda

Använd en ny, dedikerad inkorg per funktion. Skapa mailboxes.json med behörighet 0600 i den privata state-volymen, läsbar för appens användare. Exemplet nedan visar fälten med en platshållare för brevlådans separata tjänstelösenord. Ange en post per aktiv funktion och en motpart per kund. Varje motpart måste ha egen avsändaradress och egna publika nycklar.

```json
[
  {
    "team": "SOC",
    "email": "soc@cdc.example",
    "user": "soc",
    "pass": "<tjänstelösenord>",
    "smtp": "mail.demo.example",
    "smtpPort": 465,
    "imap": "mail.demo.example",
    "imapPort": 993,
    "customCA": true,
    "peers": [{"cid": "C01", "email": "c01@customer.example"}]
  }
]
```

Båda protokollen använder TLS vid uppkoppling. Lägg testserverns offentliga CA-certifikat i state/mail-ca.crt när customCA är true. Använd annars systemets betrodda certifikat. Ange aldrig en privat CA-nyckel. Använd inte kontaktadressen eller ett personligt konto som inloggning. Kontrollera även att funktionsadresserna har rätt mottagar- och sändningsbehörighet hos testservern.

## Funktionsnycklar

1. Kontrollera motpartens fingeravtryck separat. Lägg enbart det publika S/MIME-certifikatet i state/peer-C01.crt och den publika OpenPGP-nyckeln i state/peer-C01.asc. E-postidentiteten ska stämma med motpartens konfiguration. Samma kund-ID använder samma motpartsnycklar i alla funktioner.
2. För en ny funktionsidentitet körs `docker compose run --rm --no-deps portal node keys.mjs init SOC`. Detta skapar nycklar i volymen. Dela endast publika box-soc.crt och box-soc.public.asc med den syntetiska motparten. Administratören kan hämta dem via Administration → Funktionsbrevlådor. Privata nycklar lämnar inte volymen.
3. Starta om portalcontainern för att läsa konfigurationen. På ärenden med matchande funktion och kund får behörig personal separata SMTP-val. Intern lokal e-post är kvar. SMTP-kvittot anger att testservern accepterat brevet.
4. Vid planerat byte, töm först kön för den gamla identiteten, stoppa portalcontainern och ersätt init med rotate i kommandot. Den gamla uppsättningen flyttas till en avskild katalog i volymen. Utväxla nya publika nycklar och starta sedan portalen. Enbart nuvarande nycklar används vid inläsning. Hantera eventuella gamla brev innan bytet. Inget automatiskt återkallande eller extern nyckelkatalog ingår.

## Automatisk koppling

IMAP läser olästa brev varje minut och när administratören väljer Hämta inkommande brev. Verifierad kundfunktion och signerat inre ämne med exempelvis [SK01-0081] måste peka på samma kund. Ett brev med det signerade ämnet Incident report skapar ett nytt ärende för den konfigurerade kunden. Signerat Message-ID används per kund för att stoppa dubbletter. Ett avvisat brev lämnas oläst och ger ingen ärendeuppdatering. Kontrollerna gäller även vid manuell hämtning.

Stödet avser den prövade brevprofilen i mail.js med signerade inre MIME-rubriker From, To, Subject och Message-ID samt textinnehåll. S/MIME använder signerad CMS i ett krypterat omslag. OpenPGP/MIME använder signerad och krypterad MIME-text. Brevgränsen är 300 000 byte och textgränsen 10 000 tecken. Inget generellt stöd för osignerad e-post, externt bifogade filer, godtyckliga e-postklienter eller andra MIME-varianter har verifierats.

## Kontroller

test/mailbox.mjs kräver installerade npm-paket, Java och [GreenMail Standalone](https://greenmail-mail-test.github.io/greenmail/). Ange JAVA och GREENMAIL som sökvägar till Java respektive JAR. Kör `node test/mailbox.mjs`. Den separata testservern körs på loopback med en tillfällig TLS-terminering. Testet skapar egna nycklar och konton och kontrollerar leverans, dekryptering, nya ärenden, svar, dubbletter och fel kund. GreenMail 2.1.19 användes i testet. Den ingår inte i ZIP-paketet eller i den körande miljön. Granskade [ImapFlow](https://imapflow.com/docs/api/imapflow-client/) och [GreenMail](https://greenmail-mail-test.github.io/greenmail/) 2026-12-27.
