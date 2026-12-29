# Bygg och verifiera CDC Portal 2.0.1

Kör från projektroten. Använd Docker med samma målarkitektur som installationen. Dockerfilens Node-bas är låst med digest. Bygg på en separat maskin med registeråtkomst eller förbered paketarkiven i förväg. Arbetsmiljön behöver Node 24 eller senare för förberedelsen. Ingen befintlig portalinstallation behövs för bygget.

## Med tillgång till paketregistret

Utgå från en ren arbetskopia och använd `docker compose build --no-cache portal`. Utan förberedda paket hämtar npm beroenden enligt låsfilen. Arkiv från tidigare byggen bör inte blandas med en ny låsfil.

## Förbered på en annan dator

1. Kör `node scripts/npm-input.mjs` från en ren arbetskopia med internetåtkomst. Verktyget läser produktionens beroenden ur låsfilen och hämtar publika tar-arkiv från npm via HTTPS. Det godtar endast arkiv som matchar låsfilens SHA-512. Inga användarprofiler eller lokala npm-inställningar ska följa med.
2. För över den versionerade källkoden och katalogen `npm-input` tillsammans. Underkatalogen `_cacache` ignoreras av Git. Kopiera inga tillståndsvolymer, kontofiler, nycklar eller miljöfiler till byggkontexten. Den låsta Node-basen måste redan vara tillgänglig på en frånkopplad byggvärd.
3. Kör verifieringen i samma källversion. Vid avvikelse stoppar kontrollen. Förbered en ny kopia från låsfilen. Bygg utan nätverk och utan tidigare bygglager.

```sh
node scripts/npm-input.mjs --verify
docker build --network none --no-cache --pull=false -t cdc-poc:2.0.1 .
docker run --rm --network none --read-only --memory=512m --cpus=1 \
  --cap-drop=ALL --security-opt=no-new-privileges \
  --tmpfs /tmp:mode=1777,size=128m --tmpfs /app/state:uid=1000,gid=1000,mode=0700,size=64m \
  cdc-poc:2.0.1 sh -ec 'node test/gpg.mjs && npm test'
```

När paketunderlaget finns kör Dockerfilen `npm ci` i frånkopplat läge i ett separat byggsteg. Endast installerade produktionsberoenden följer med till körmiljön. För flytt mellan kompatibla Docker-värdar kan den färdigtestade bilden överföras med `docker image save` och `docker image load`. Kontrollera bild-ID på båda värdarna. Använd `docker compose up --no-build` med eget projektnamn och tom testvolym. Förfarandet flyttar inte användardata.


## Starta med Docker Compose

Följande exempel använder den lokalt byggda bilden. Välj ett nytt projektnamn för varje självständig övning. Standardporten är 8443 på loopback. Om porten redan är upptagen kan du ange en annan ledig port i WEB_PORT och ändra länken.

```sh
export COMPOSE_PROJECT_NAME=cdc-evaluation-200
export CDC_EXERCISE=1 CDC_COMM_MAIL=sink CDC_CHAT=sink
export BIND_ADDRESS=127.0.0.1 WEB_PORT=8443 DNS_NAME=localhost TLS_PROXY=0
docker compose up -d --no-build portal
docker compose ps
```

Hämta certifikat och kontouppgifter till en privat katalog utanför projektet vid första start. Vänta tills portalen har startat. Visa aldrig kontofilens innehåll i byggloggar eller ärenden.

```sh
export LAB_FILES="$(mktemp -d)"
docker compose cp portal:/app/state/web-localhost.crt "$LAB_FILES/"
docker compose cp portal:/app/state/konton.json "$LAB_FILES/"
chmod 600 "$LAB_FILES/konton.json"
```

Verifiera certifikatet lokalt och betro det endast för testet. Öppna [portalen](https://localhost:8443/poc/). Återanvänd samma projekt och volym vid nästa start. Använd `docker compose stop` för att stoppa övningen. `docker compose down` tar bort containern och projektets nätverk men behåller volymen. Lägg inte till `-v` om data ska sparas.

## Tillstånd och versionsbyte

Tillståndet i `/app/state` innehåller bland annat SQLite, testkonton och lokala nycklar. En ny övning får en egen volym. Funktionen som lägger in extra övningsdata förutsätter en tom installation. Använd inte CDC_EXERCISE för en tidigare databas som saknar övningsmarkering.

Version 2.0.1 använder schema 11. Kontrollera alltid den tidigare versionen, dess volym, aktiva skrivare och köer före ett versionsbyte. Prova först i isolering med ett separat, verifierat underlag. Äldre RED-ärenden måste ha en aktiv namngiven förvaltare. Migreringen stoppas om den saknas. Öppna aldrig schema 11 med äldre kod. Behåll tidigare kod och motsvarande tillstånd tillsammans. Vid återgång stoppas den nya skrivaren innan den tidigare instansen startas. Ändringar i olika volymer synkroniseras inte.

Sessioner ligger i serverprocessen och gäller i högst åtta timmar från inloggning. Omstart kräver ny inloggning. Direktanslutning till portalen använder HTTPS. Aktivera TLS_PROXY endast bakom en betrodd HTTPS-proxy på en avgränsad intern anslutning. Publicera aldrig den interna HTTP-porten på nätet.
