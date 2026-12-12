# ViCockpit

**Früher ViEventLog.** Ein Web-Cockpit für Viessmann-Heizungsanlagen über die Viessmann Developer API: Ereignisprotokoll, Live-Werte und Steuerung der Heizung, Verlauf und Verbrauch, Räume, Lüftung, PV und Batterie, Automatisierung mit Skripten und ein KI-Assistent. Hell und dunkel, am Rechner und am Telefon.

> ViCockpit ist ein inoffizielles Community-Projekt und steht in keiner Verbindung zu Viessmann. ViCare und ViGuide sind Marken von Viessmann.

## Hintergrund

Mit der [Abschaltung von ViGuide](https://community.viessmann.de/t5/Konnektivitaet/Bekanntmachung-Abschaltung-von-ViGuide-fuer-ViCare-Benutzer/td-p/433964) durch Viessmann verlieren Anlageneigentümer die bisherige Möglichkeit, das Event-Log ihrer Heizung einzusehen. ViCockpit macht diese Informationen wieder zugänglich und zeigt dazu den Zustand der ganzen Anlage.

**Entwicklungshinweis:** Dieses Projekt wurde mit Unterstützung von AI entwickelt und steht als Open-Source-Lösung für die Community zur Verfügung.

**Tipp:** Wenn Sie sich für Verbraucherschutz-Tools interessieren, schauen Sie sich auch mein Projekt [RauchmelderApp.de](https://www.RauchmelderApp.de) an – eine kostenfreie Alternative zu teuren Ablesefirmen für die jährliche Rauchmelderwartung.

## Neuer Name: aus ViEventLog wird ViCockpit

**Warum?** ViEventLog begann als Ersatz für das Ereignisprotokoll von ViGuide. Inzwischen zeigt und steuert das Projekt die ganze Anlage: Heizkreise, Warmwasser und Zeitpläne, Verlauf und Verbrauch, Räume und Thermostate, Lüftung, PV, Batterie und Wallbox, eigene Skripte und einen KI-Assistenten. Der alte Name beschrieb davon nur noch einen kleinen Teil. Ein Cockpit zeigt alles Wichtige auf einen Blick und lässt eingreifen; genau das soll die neue Oberfläche leisten.

**Was neu ist:** Die Oberfläche ist von Grund auf neu gebaut.

- eine Navigation für alle Seiten, gegliedert nach Haus und Bereichen (Heizung, Räume, Lüftung, Energie)
- eine Hauswahl, die jede Seite übernimmt und die sich ViCockpit merkt
- eine **Übersicht** als Startseite mit dem Zustand des Hauses und den letzten Meldungen
- die Heizung als eine Seite mit Abschnitten und Sprungmarken, Geräte eines Hybridsystems als Reiter
- Hell, Dunkel oder Automatisch nach Systemeinstellung, auf jeder Seite gleich
- eine eigene Ansicht für das Telefon
- Hinweise aus Skripten auf jeder Seite
- Bestätigungen und Fehler direkt auf der Seite statt in Browser-Dialogen

**Was sich ab Version 0.1.0 ändert:** Programm, Paket, Dienst, Docker-Image und Pfade heißen jetzt `vicockpit`. Daten, Konten, Einstellungen, Umgebungsvariablen und die Datenbank `viessmann_events.db` bleiben, wie sie sind; die neue Version startet ohne Umbau mit den vorhandenen Daten. Alle Adressen (`/dashboard`, `/accounts`, `/scripts`, `/assistant`, alle `/api/…`-Endpunkte, `/mcp`) funktionieren wie bisher. Einzige Ausnahme: `/` zeigt jetzt die Übersicht, die Ereignisse liegen unter `/events`.

### Umstieg von ViEventLog

| Bisher | Ab 0.1.0 |
|---|---|
| `github.com/mschneider82/vieventlog` | `github.com/mschneider82/vicockpit` (die alte Adresse leitet weiter) |
| Image `ghcr.io/mschneider82/vieventlog` | `ghcr.io/mschneider82/vicockpit` |
| APT-Quelle `https://mschneider82.github.io/vieventlog` | `https://mschneider82.github.io/vicockpit` |
| Paket, Dienst, Programm und Benutzer `vieventlog` | `vicockpit` |
| `/etc/default/vieventlog` | `/etc/default/vicockpit` |
| `/var/lib/vieventlog` | `/var/lib/vicockpit` |

**APT (Debian, Ubuntu, Raspberry Pi OS):** Die alte Paketquelle gibt es seit der Umbenennung des Repositorys nicht mehr. Einmal die Quelle umstellen und ViCockpit installieren:

```bash
curl -fsSL https://mschneider82.github.io/vicockpit/public.key | \
  sudo gpg --dearmor -o /usr/share/keyrings/vicockpit-archive-keyring.gpg
echo "deb [signed-by=/usr/share/keyrings/vicockpit-archive-keyring.gpg] https://mschneider82.github.io/vicockpit stable main" | \
  sudo tee /etc/apt/sources.list.d/vicockpit.list
sudo rm -f /etc/apt/sources.list.d/vieventlog.list
sudo apt update
sudo apt install vicockpit
```

Bleibt die alte Quelle stehen, bricht `apt update` mit „does not have a Release file“ ab und `apt install` greift auf einen veralteten Paketindex zurück.

Das Paket `vicockpit` übernimmt dabei die bisherige Installation: Es hält den Dienst `vieventlog` an, verschiebt `/var/lib/vieventlog` nach `/var/lib/vicockpit` (der alte Pfad bleibt als Verweis), übernimmt die Einstellungen aus `/etc/default/vieventlog` nach `/etc/default/vicockpit` und startet den Dienst `vicockpit`. Aus dem Paket `vieventlog` wird ein leeres Übergangspaket; danach kann es weg: `sudo apt remove vieventlog`.

**Docker:** Das Image auf `ghcr.io/mschneider82/vicockpit` umstellen, sonst nichts. Volume (`/config`) und Benutzer (UID 1000) bleiben gleich. Unter dem alten Namen erscheinen keine neuen Versionen mehr; die letzte ist v0.0.243.

**Kubernetes:** Die Manifeste liegen unter [`charts/vicockpit`](charts/vicockpit/README.md), dort steht auch der Umzug der Daten.

**Programmdatei (Windows, macOS, Linux):** Die Datei heißt jetzt `vicockpit` (`vicockpit.exe`). Aus demselben Verzeichnis gestartet, findet sie Datenbank und Konten wie bisher; im Schlüsselbund gespeicherte Zugangsdaten gelten weiter.

## Screenshots

Die Bilder zeigen erfundene Häuser und Adressen. Räume, Lüftung, Energie, Skripte und Assistent zeigen Beispieldaten.

### Übersicht
![ViCockpit Übersicht](screenshot_overview.png)

### Heizung mit Live-Werten
![ViCockpit Heizung](screenshot_dashboard.jpg)

### Anlagenschema der Wärmepumpe
![ViCockpit Anlagenschema](screenshot_dashboard_plant.png)

### Verlauf aus der Datenaufzeichnung
![ViCockpit Verlauf](screenshot_dashboard_chart.png)

### Ereignisse mit Zeitverlauf und Filtern
![ViCockpit Ereignisse](screenshot_events.png)

### Räume
![ViCockpit Räume](screenshot_smartclimate1.png)

### Räume: Thermostate
![ViCockpit Thermostate](screenshot_smartclimate2.png)

### Lüftung
![ViCockpit Lüftung](screenshot_lueftung.png)

### Energie: PV, Batterie und Wallbox
![ViCockpit Energie](screenshot_vitocharge.png)

### Automatisierung mit Skripten
![ViCockpit Automatisierung](screenshot_scripts_editor.png)

### Assistent: Fragen zu den eigenen Daten
![ViCockpit Assistent](screenshot_assistant_chat.png)

### Konten & Daten: Konten, Ereignisarchiv und Datenaufzeichnung
![ViCockpit Konten & Daten](screenshot_accounts.png)

### Hell
![ViCockpit im hellen Design](screenshot_light.png)

### Am Telefon
![ViCockpit am Telefon](screenshot_phone.png)


## Lizenz

Dieses Projekt ist unter der MIT-Lizenz lizenziert.

## Wichtige Hinweise

**Nur für private, nicht-kommerzielle Nutzung**

Diese Anwendung verwendet die Viessmann Developer API und unterliegt den Nutzungsbedingungen des Viessmann Developer Portal. Die Nutzung ist ausschließlich für private, nicht-kommerzielle Zwecke und zur Steuerung eigener Viessmann-Anlagen gestattet.

**Eigener Developer Portal Account erforderlich**

Jeder Benutzer muss einen eigenen Account im Viessmann Developer Portal erstellen und seine eigenen API-Credentials verwenden. Die Weitergabe von API-Credentials an Dritte ist nicht gestattet.

## Voraussetzungen

### Viessmann Developer Portal Account erstellen

Bevor Sie ViCockpit nutzen können, müssen Sie einen API-Client im Viessmann Developer Portal erstellen:

1. **Anmelden beim Developer Portal**
   - Öffnen Sie https://app.developer.viessmann-climatesolutions.com
   - Melden Sie sich mit Ihren ViCare App Zugangsdaten an (die gleichen
     Credentials, die Sie in der ViCare App verwenden), Sofern schon eine
     HomeAssitant integration verwendet wird, kann auch die ClientID von
     HomeAssitant verwendet werden.

2. **API Client erstellen**
   - Klicken Sie auf "API-Client erstellen" oder "Create API Client"
   - Geben Sie folgende Daten ein:
     - **Name**: EventViewer (oder ein beliebiger Name für Ihre Anwendung)
     - **Google reCAPTCHA**: Deaktiviert (disabled)
     - **Redirect URIs**: `vicare://oauth-callback/everest`
   - Bestätigen Sie die Erstellung

3. **Client ID notieren**
   - Nach der Erstellung wird Ihnen eine **Client ID** angezeigt
   - Kopieren Sie diese Client ID - Sie benötigen sie für die Einrichtung von ViCockpit
   - Die Client ID ist eine lange alphanumerische Zeichenfolge (z.B. `ab741319e11245de5f91d15ff4cac2c1`)

### Systemanforderungen

- Go 1.21 oder höher (für die Kompilierung)
- Linux: libsecret / gnome-keyring für sichere Credential-Speicherung
- macOS: Keychain (bereits vorhanden)
- Windows: Credential Manager (bereits vorhanden)

## Installation

### Option 1: Binary herunterladen (empfohlen)

**Schritt 1: Download**

Besuchen Sie die [Release-Seite](https://github.com/mschneider82/vicockpit/releases) und laden Sie die passende Version für Ihr Betriebssystem herunter:

- **Windows (64-bit)**: `vicockpit_X.X.X_Windows_x86_64.zip`
- **Windows (ARM64)**: `vicockpit_X.X.X_Windows_arm64.zip`
- **macOS (Intel)**: `vicockpit_X.X.X_Darwin_x86_64.tar.gz`
- **macOS (Apple Silicon)**: `vicockpit_X.X.X_Darwin_arm64.tar.gz`
- **Linux (64-bit)**: `vicockpit_X.X.X_Linux_x86_64.tar.gz`
- **Linux (ARM64)**: `vicockpit_X.X.X_Linux_arm64.tar.gz`

Diese Dateien sind für den Desktop und speichern die Zugangsdaten im Schlüsselbund. Für Server und Raspberry Pi gibt es `vicockpit-container_X.X.X_Linux_*.tar.gz` ohne Schlüsselbund (Konten in `accounts.json`, siehe Option 2).

**Schritt 2: Entpacken**

**Windows:**
```powershell
# Mit Windows Explorer: Rechtsklick auf die .zip Datei → "Alle extrahieren..."
# Oder mit PowerShell:
Expand-Archive vicockpit_X.X.X_Windows_x86_64.zip -DestinationPath vicockpit
cd vicockpit
```

**macOS / Linux:**
```bash
tar -xzf vicockpit_X.X.X_*.tar.gz
cd vicockpit_X.X.X_*
```

**Schritt 3: Starten**

**Windows:**
```powershell
.\vicockpit.exe
```

**macOS / Linux:**
```bash
./vicockpit
```

**macOS Hinweis:** Bei der ersten Ausführung erscheint möglicherweise eine Sicherheitswarnung. Öffnen Sie in diesem Fall die Systemeinstellungen → Sicherheit → "Dennoch öffnen".

**Schritt 4: Browser öffnen**

Nach dem Start öffnen Sie Ihren Browser und navigieren zur angezeigten URL. Der Application zeigt die richtige URL beim Start an:
```
http://localhost:5000
```

**macOS Hinweis zu Port 5000:** macOS belegt standardmäßig Port 5000 mit dem AirPlay Receiver. Falls dieser aktiv ist, versucht ViCockpit automatisch Port 5001. Sie sehen beim Start die korrekte URL (z.B. `http://localhost:5001`). Falls Sie Port 5000 bevorzugen, können Sie AirPlay Receiver in den Systemeinstellungen deaktivieren.

### Option 2: Aus Quellcode kompilieren

**Mit Keyring-Support (empfohlen für Desktop):**
```bash
go mod download
go build  # Baut mit Keyring-Support
```

**Ohne Keyring (für Server/Container):**
```bash
go mod download
go build -tags nokeyring  # Baut ohne Keyring, nutzt ENV/File-Storage
```

Nach erfolgreicher Kompilierung erhalten Sie eine ausführbare Datei `vicockpit`.

**Hinweis:** Von den vorkompilierten Programmen auf der [Release-Seite](https://github.com/mschneider82/vicockpit/releases) nutzen nur `vicockpit_X.X.X_*` den Schlüsselbund. `vicockpit-container_X.X.X_*`, das Docker-Image und das APT-Paket kommen ohne aus und lesen die Konten aus `accounts.json` im Konfigurationsverzeichnis oder aus Umgebungsvariablen. Eine Installation aus dem APT-Paket wird mit `sudo apt update && sudo apt upgrade` aktualisiert. Wer `/usr/bin/vicockpit` von Hand ersetzt, braucht `vicockpit-container_X.X.X_Linux_*` (umbenannt in `vicockpit`). Mit `vicockpit_X.X.X_Linux_*` findet der Dienst seine Konten nicht mehr.

### Option 3: APT-Repository (Ubuntu/Debian/Raspberry Pi OS) ⭐ EMPFOHLEN

**Ideal für Produktivserver und Raspberry Pi Installationen**

**Unterstützte Architekturen:**
- **amd64**: Ubuntu/Debian auf Intel/AMD 64-bit
- **arm64**: Raspberry Pi 4/5 (64-bit OS), Ubuntu ARM64

#### Schritt 1: Repository hinzufügen

```bash
# GPG-Signaturschlüssel importieren
curl -fsSL https://mschneider82.github.io/vicockpit/public.key | \
  sudo gpg --dearmor -o /usr/share/keyrings/vicockpit-archive-keyring.gpg

# APT-Repository hinzufügen
echo "deb [signed-by=/usr/share/keyrings/vicockpit-archive-keyring.gpg] https://mschneider82.github.io/vicockpit stable main" | \
  sudo tee /etc/apt/sources.list.d/vicockpit.list

# Paketindex aktualisieren
sudo apt update
```

#### Schritt 2: Paket installieren

```bash
sudo apt install vicockpit
```

#### Schritt 3: Konfiguration

**Einzelner Account (einfach):**

```bash
sudo nano /etc/default/vicockpit
```

Fügen Sie Ihre Zugangsdaten hinzu:
```bash
VICARE_EMAIL=ihre@email.com
VICARE_PASSWORD=ihr-passwort
VICARE_CLIENT_ID=ihre-client-id-vom-developer-portal

# Optional: Basic Auth für Web-Interface
BASIC_AUTH_USER=admin
BASIC_AUTH_PASSWORD=ihr-sicheres-passwort
```

**Mehrere Accounts:**

```bash
sudo nano /var/lib/vicockpit/accounts.json
```

```json
{
  "accounts": {
    "user1@example.com": {
      "id": "user1@example.com",
      "name": "Haupthaus",
      "email": "user1@example.com",
      "password": "passwort1",
      "clientId": "client-id-1",
      "clientSecret": "8ad97aceb92c5892e102b093c7c083fa",
      "active": true
    },
    "user2@example.com": {
      "id": "user2@example.com",
      "name": "Ferienhaus",
      "email": "user2@example.com",
      "password": "passwort2",
      "clientId": "client-id-2",
      "clientSecret": "8ad97aceb92c5892e102b093c7c083fa",
      "active": true
    }
  }
}
```

Berechtigungen setzen:
```bash
sudo chown vicockpit:vicockpit /var/lib/vicockpit/accounts.json
sudo chmod 600 /var/lib/vicockpit/accounts.json
```

#### Schritt 4: Service starten

```bash
sudo systemctl start vicockpit
sudo systemctl status vicockpit
```

#### Schritt 5: Web-Interface öffnen

Browser öffnen: `http://ihre-server-ip:5000`

#### Service-Verwaltung

```bash
# Logs anzeigen (Live)
sudo journalctl -u vicockpit -f

# Nach Konfigurationsänderungen neu starten
sudo systemctl restart vicockpit

# Service stoppen
sudo systemctl stop vicockpit

# Auto-Start beim Booten aktivieren (bereits aktiviert)
sudo systemctl enable vicockpit

# Status prüfen
sudo systemctl status vicockpit
```

#### Automatische Updates

Das APT-Repository wird bei jedem GitHub-Release automatisch aktualisiert:

```bash
sudo apt update
sudo apt upgrade vicockpit
```

Der Service wird nach einem Upgrade automatisch neu gestartet, falls er bereits lief.

#### Deinstallation

```bash
# Paket entfernen (Konfiguration behalten)
sudo apt remove vicockpit

# Vollständig entfernen (inkl. Konfiguration und Daten!)
sudo apt purge vicockpit
```

⚠️ **Warnung**: `apt purge` löscht alle Daten in `/var/lib/vicockpit` inklusive Event-Archiv und Temperatur-Logs!

#### Migration von Docker zu APT

Falls Sie von Docker zu nativer Installation wechseln möchten:

1. **Config exportieren:**
   ```bash
   docker exec vicockpit cat /config/accounts.json > accounts.json
   ```

2. **APT-Paket installieren** (siehe oben)

3. **Config kopieren:**
   ```bash
   sudo cp accounts.json /var/lib/vicockpit/accounts.json
   sudo chown vicockpit:vicockpit /var/lib/vicockpit/accounts.json
   sudo chmod 600 /var/lib/vicockpit/accounts.json
   ```

4. **Service starten:**
   ```bash
   sudo systemctl start vicockpit
   ```

5. **Docker-Container entfernen:**
   ```bash
   docker stop vicockpit
   docker rm vicockpit
   ```

#### Troubleshooting

**Service startet nicht:**
```bash
# Detaillierte Logs anzeigen
sudo journalctl -u vicockpit -b

# Konfiguration prüfen
sudo cat /etc/default/vicockpit
```

**Port bereits belegt:**
```bash
# Anderen Port verwenden
sudo nano /etc/default/vicockpit
# Ändern: BIND_ADDRESS=0.0.0.0:8080
sudo systemctl restart vicockpit
```

**Berechtigungsprobleme:**
```bash
# Berechtigungen reparieren
sudo chown -R vicockpit:vicockpit /var/lib/vicockpit
sudo chmod 750 /var/lib/vicockpit
```

### Option 4: Docker Container (für Server/NAS)

**Schnellstart mit Docker:**

```bash
docker run -d \
  --name vicockpit \
  -p 5000:5000 \
  -e VICARE_EMAIL=ihre@email.de \
  -e VICARE_PASSWORD=ihr-passwort \
  -e VICARE_CLIENT_ID=ihre-client-id \
  -e BASIC_AUTH_USER=admin \
  -e BASIC_AUTH_PASSWORD=geheim123 \
  ghcr.io/mschneider82/vicockpit:latest
```

**Mit docker-compose (empfohlen):**

```bash
# docker-compose.yml erstellen (siehe Beispiel unten)
docker-compose up -d
```

Siehe [Docker-Deployment](#docker-deployment) für Details.

## Verwendung

### Erste Schritte

1. **ViCockpit starten**
   ```bash
   ./vicockpit
   ```

2. **Browser öffnen**

   Öffnen Sie `http://localhost:5000` in Ihrem Browser

3. **Anmelden**

   Beim ersten Start werden Sie zur Login-Seite weitergeleitet. Geben Sie folgende Daten ein:
   - **E-Mail**: Ihre ViCare App E-Mail-Adresse
   - **Passwort**: Ihr ViCare App Passwort
   - **Client ID**: Die Client ID aus dem Developer Portal (siehe Voraussetzungen)

4. **Zugangsdaten werden gespeichert**

   Nach erfolgreicher Anmeldung werden Ihre Zugangsdaten sicher im System-Keyring gespeichert. Sie müssen sich beim nächsten Start nicht erneut anmelden. Fassungen ohne Keyring (Docker-Image und APT-Paket) speichern die Anmeldung nicht: Dort gilt die Anmeldung bis zum Neustart; dauerhaft geht es über die Umgebungsvariablen `VICARE_EMAIL`, `VICARE_PASSWORD` und `VICARE_CLIENT_ID` oder über **Konten & Daten**. Die Anmeldeseite sagt, welche Fassung läuft.

5. **Loslegen**

   Danach öffnet sich die **Übersicht**. Links steht die Navigation (am Telefon über das Menü oben), darüber die Hauswahl. Weitere Konten fügen Sie unter **Konten & Daten** hinzu.

### Port ändern (optional)

Standardmäßig läuft ViCockpit auf Port 5000. Sie können einen anderen Port verwenden:

```bash
PORT=8080 ./vicockpit
```

**macOS und AirPlay Receiver:**

Falls Port 5000 durch den AirPlay Receiver belegt ist:
- **Automatisch:** ViCockpit versucht automatisch Port 5001 als Fallback
- **Manuell:** Mit `PORT=8080 ./vicockpit` einen anderen Port wählen
- **AirPlay deaktivieren:** Systemeinstellungen → Allgemein → AirDrop und Handoff → "AirPlay Receiver" deaktivieren

Die beim Start angezeigte URL ist immer korrekt!

## Docker-Deployment

### Verfügbare Container-Images

Container-Images werden automatisch für `linux/amd64` und `linux/arm64` gebaut und sind verfügbar unter:

```
ghcr.io/mschneider82/vicockpit:latest
ghcr.io/mschneider82/vicockpit:0.1.0   # feste Version
```

### Deployment-Optionen

#### 1. Einzelner Account mit Environment Variables

**Docker Run:**
```bash
docker run -d \
  --name vicockpit \
  -p 5000:5000 \
  -e VICARE_EMAIL=ihre@email.de \
  -e VICARE_PASSWORD=ihr-passwort \
  -e VICARE_CLIENT_ID=ihre-client-id \
  -e VICARE_ACCOUNT_NAME="Mein Haus" \
  -e BASIC_AUTH_USER=admin \
  -e BASIC_AUTH_PASSWORD=geheim123 \
  --restart unless-stopped \
  ghcr.io/mschneider82/vicockpit:latest
```

**docker-compose.yml:**
```yaml
version: '3.8'

services:
  vicockpit:
    image: ghcr.io/mschneider82/vicockpit:latest
    container_name: vicockpit
    ports:
      - "5000:5000"
    environment:
      - VICARE_EMAIL=ihre@email.de
      - VICARE_PASSWORD=ihr-passwort
      - VICARE_CLIENT_ID=ihre-client-id
      - VICARE_ACCOUNT_NAME=Mein Haus
      - BASIC_AUTH_USER=admin
      - BASIC_AUTH_PASSWORD=geheim123
    restart: unless-stopped
```

#### 2. Multi-Account mit Config-File

**docker-compose.yml:**
```yaml
version: '3.8'

services:
  vicockpit:
    image: ghcr.io/mschneider82/vicockpit:latest
    container_name: vicockpit
    ports:
      - "5000:5000"
    volumes:
      - ./config:/config
    environment:
      - VICARE_CONFIG_DIR=/config
      - BASIC_AUTH_USER=admin
      - BASIC_AUTH_PASSWORD=geheim123
    restart: unless-stopped
```

**Config-File erstellen (`./config/accounts.json`):**
```json
{
  "accounts": {
    "user1@example.com": {
      "id": "user1@example.com",
      "name": "Haupthaus",
      "email": "user1@example.com",
      "password": "passwort1",
      "clientId": "client-id-1",
      "clientSecret": "8ad97aceb92c5892e102b093c7c083fa",
      "active": true
    },
    "user2@example.com": {
      "id": "user2@example.com",
      "name": "Ferienhaus",
      "email": "user2@example.com",
      "password": "passwort2",
      "clientId": "client-id-2",
      "clientSecret": "8ad97aceb92c5892e102b093c7c083fa",
      "active": true
    }
  }
}
```

**Wichtig:** Schützen Sie die `accounts.json` Datei:
```bash
chmod 600 ./config/accounts.json
```

#### 3. Hinter Reverse Proxy (z.B. Nginx, Traefik)

Wenn Sie bereits einen Reverse Proxy mit Authentifizierung verwenden:

```yaml
version: '3.8'

services:
  vicockpit:
    image: ghcr.io/mschneider82/vicockpit:latest
    container_name: vicockpit
    ports:
      - "127.0.0.1:5000:5000"  # Nur localhost
    environment:
      - VICARE_EMAIL=ihre@email.de
      - VICARE_PASSWORD=ihr-passwort
      - VICARE_CLIENT_ID=ihre-client-id
      # Kein BASIC_AUTH nötig - Reverse Proxy übernimmt
    restart: unless-stopped
```

### Environment Variables (Container)

| Variable | Beschreibung | Beispiel | Standard |
|----------|--------------|----------|----------|
| `BIND_ADDRESS` | Bind-Adresse und Port | `0.0.0.0:5000` | `0.0.0.0:5000` |
| `VICARE_EMAIL` | ViCare Account E-Mail | `user@example.com` | - |
| `VICARE_PASSWORD` | ViCare Account Passwort | `geheim123` | - |
| `VICARE_CLIENT_ID` | Developer Portal Client ID | `ab741319...` | - |
| `VICARE_ACCOUNT_NAME` | Anzeigename für Account | `Mein Haus` | E-Mail |
| `VICARE_CONFIG_DIR` | Config-Verzeichnis für accounts.json | `/config` | `/config` |
| `VICARE_ACCOUNTS` | Multi-Account als JSON | `{"accounts":{...}}` | - |
| `SCRIPT_FILES_DIR` | Verzeichnis, aus dem Skripte mit `readFile()` lesen dürfen | `/data/sensoren` | `/config/script-files` |
| `BASIC_AUTH_USER` | Basic Auth Benutzername | `admin` | - |
| `BASIC_AUTH_PASSWORD` | Basic Auth Passwort | `geheim123` | - |

**Hinweis:** Im Container wird **kein** System-Keyring verwendet. Credentials müssen über ENV-Vars oder Config-File bereitgestellt werden.

### Sicherheitshinweise für Container

1. **Basic Auth aktivieren:** Wenn der Container aus dem Internet erreichbar ist:
   ```yaml
   environment:
     - BASIC_AUTH_USER=admin
     - BASIC_AUTH_PASSWORD=ein-sicheres-passwort
   ```

2. **Secrets Management:** Verwenden Sie Docker Secrets oder externe Secret-Manager:
   ```yaml
   services:
     vicockpit:
       secrets:
         - vicare_password
       environment:
         - VICARE_PASSWORD_FILE=/run/secrets/vicare_password
   ```

3. **Config-File Permissions:**
   ```bash
   chmod 600 config/accounts.json
   chown 1000:1000 config/accounts.json
   ```

4. **Reverse Proxy verwenden:** Für zusätzliche Sicherheit (TLS, Rate-Limiting, etc.)

### Logs anzeigen

```bash
# Docker
docker logs vicockpit

# Docker Compose
docker-compose logs -f
```

### Container aktualisieren

```bash
# Neues Image holen
docker pull ghcr.io/mschneider82/vicockpit:latest

# Container neu starten
docker-compose down && docker-compose up -d
```

## Features

Die Navigation ist nach dem Haus gegliedert: **Übersicht**, **Heizung**, **Räume**, **Lüftung**, **Energie** und **Ereignisse**, dazu die Werkzeuge **Automatisierung** und **Assistent** und die Einstellungen **Konten & Daten** und **API-Test**. Räume, Lüftung und Energie erscheinen nur, wenn das Haus solche Geräte hat; über ihre Adresse sind sie immer erreichbar.

### Übersicht

Die Startseite zeigt den Zustand des gewählten Hauses auf einen Blick:

- Lampen für Verdichter, Brenner und Störungen
- Heizung mit Außen-, Vorlauf-, Rücklauf- und Puffertemperatur, Betriebsart und den Geräten des Hauses
- Warmwasser mit Ist- und Sollwert
- die letzten Meldungen, Räume und Kommunikation (Gateways mit Firmware)
- Hinweise aus Skripten

### Hauswahl, Hell und Dunkel, Telefon

- Die **Hauswahl** oben links gilt für alle Seiten und wird gemerkt. Adressen mit `?installationId=` haben Vorrang.
- **Hell**, **Dunkel** oder **Auto** (folgt dem System) unten links, auf jeder Seite gleich. Auch die Diagramme wechseln mit.
- Am **Telefon** wird die Navigation zum Menü oben; Kacheln, Tabellen und Diagramme ordnen sich untereinander.
- Die Navigation lässt sich zu einer schmalen Leiste **einklappen**.

### Multi-Account-Unterstützung

ViCockpit unterstützt mehrere Viessmann-Accounts gleichzeitig. Dies ist nützlich, wenn Sie mehrere Heizungsanlagen mit unterschiedlichen ViCare-Accounts verwalten.

**Konten verwalten:** **Konten & Daten** in der Navigation oder direkt `http://localhost:5000/accounts`

**Funktionen:**
- Mehrere Accounts hinzufügen
- Accounts aktivieren/deaktivieren
- Accounts löschen
- Events von allen aktiven Accounts werden kombiniert angezeigt
- Jedes Event zeigt den zugehörigen Account und Standort
- Verbrauch des Viessmann-API-Kontingents unter **API-Kontingent**

### Event-Archivierung in SQLite

ViCockpit kann Events dauerhaft in einer SQLite-Datenbank speichern, um eine langfristige Historie zu bewahren:

**Funktionen:**
- Automatische Speicherung aller Events in SQLite-Datenbank
- Konfigurierbare Aufbewahrungsdauer (z.B. 90, 180, 365 Tage)
- Intervall-basierte Synchronisation (z.B. alle 60 Minuten)
- Automatische Bereinigung alter Events nach Ablauf der Aufbewahrungsfrist
- Vollständige Synchronisation auf Knopfdruck
- Geschätzte API-Nutzung je Tag und Monat vor dem Speichern

**Aktivierung:** **Konten & Daten** → **Ereignisarchiv**: Datenbankpfad, Aufbewahrungsdauer und Abrufintervall

### Datenaufzeichnung (Temperatur-Logging) und Verlauf

Die Datenaufzeichnung erfasst regelmäßig wichtige Sensordaten für historische Analysen:

**Erfasste Daten:**
- Alle Temperatursensoren (Außen, Vorlauf, Rücklauf, Puffer, etc.)
- Kompressor-Daten (Drehzahl Ist und Soll, Leistung, Ein-/Auslasstemperatur)
- Vorlauf-Solltemperaturen der Heizkreise
- Interne Pumpe: Status und Leistung Soll/Ist in %
- Effizienz-Kennzahlen (SCOP/SPF)
- Weitere Sensoren (Volumenstrom, Druck, Lüfter, etc.)

**Funktionen:**
- Konfigurierbare Abtastrate (z.B. alle 5 Minuten)
- SQLite-basierte Speicherung für minimalen Speicherplatzverbrauch
- **Verlauf** auf der Seite Heizung: bis zu 58 Messreihen mit fester Farbe und Strichart, Zeiträume von 1 Stunde bis 90 Tage oder ein bestimmter Tag, Zoom, Blättern, Glättung; die gewählten Reihen werden gespeichert
- **Verbrauch** auf der Seite Heizung: Strom, Wärme und Arbeitszahl je Tag, Woche, Monat oder Jahr mit Diagrammen und Tabelle
- **Mini-Kurven** der letzten 24 Stunden unter den Werten auf Übersicht und Heizung; Zeigen zeigt Zeit und Wert, ein Klick öffnet den Verlauf mit genau dieser Reihe
- Automatische Bereinigung alter Daten nach konfigurierbarer Zeit

**Aktivierung:** **Konten & Daten** → **Datenaufzeichnung**: Intervall und Aufbewahrungsdauer

### Heizung

Die Seite **Heizung** zeigt alle Werte eines Geräts mit Live-Daten. Hat ein Haus mehrere Geräte (z.B. Wärmepumpe und Gas-Brennwertgerät als Hybrid), stehen sie als Reiter oben. Sprungmarken führen zu den Abschnitten **Überblick**, **Wärmeerzeuger**, **Heizkreis**, **Warmwasser**, **Verlauf**, **Verbrauch** und **Gerät**.

#### Anzeige und Überwachung

- Lampenfeld mit Betrieb, Verdichter, Warmwasser und Zusatzheizung
- Live-Anzeige von Temperaturen: Außentemperatur, Vorlauf, Rücklauf, Puffer, Primär- und Sekundärkreis
- Kompressor-Status bei Wärmepumpen: Drehzahl, Leistung, Ein-/Auslasstemperatur
- Anlagenschema je nach Anlage: Luft- oder Sole-Wärmepumpe (Wärmequelle, Kältekreis mit Verdichter, Ventilen und Wärmetauschern, Wasserseite mit Puffer und Warmwasser), Hybrid mit Gas-Brennwertgerät (über das Umschaltventil im Vorlauf, mit Brenner und Kesseltemperatur des Gasgeräts) und Gas-Brennwertgerät allein (Brenner, Wärmetauscher, Pumpe, hydraulische Weiche). Die Art wird erkannt und lässt sich in den Geräteeinstellungen festlegen. Leitungen nach Temperatur gefärbt, Abtauen sichtbar, ein Klick auf einen Wert öffnet seinen Verlauf
- Bei Hybridsystemen heißt der zweite Wärmeerzeuger der Wärmepumpe „Gas-Brennwertgerät“; ein Heizstab wird getrennt davon angezeigt
- Heizstab mit Freigabe (Heizen, Warmwasser), Starts, Stunden und Stromverbrauch; „an“ nur, wenn die Anlage das meldet
- Netz und Sperren: §14a-Steuerung des Netzbetreibers mit Leistungsgrenze, externe Sperre und Störungssperre; eine Lampe, solange begrenzt oder gesperrt wird
- Brenner-Diagnose von Gasgeräten: Störabschaltungen nach Ursache, Zündzeiten, Flammenüberwachung und Druckspitzen
- Gasverbrauch-Summen (heute, 7 Tage, Monat, Vormonat, Jahr, Vorjahr), Anlagendruck mit dem Normalbereich der Anlage, Puffergröße im Anlagenschema
- Aufzeichnung mit Verlauf: §14a-Begrenzung und Leistungsgrenze, externe Sperre, Störungssperre, Heizstab (läuft, Starts, Stunden), Störabschaltungen des Brenners und Druckspitzen
- Verbrauchswerte aus der Viessmann-API je Gerät abschaltbar (Geräteeinstellungen); die Zählerkarten zeigen, wann Viessmann sie zuletzt aktualisiert hat
- Brenner-Status bei Gasheizungen: Modulation, Betriebszustand
- Warmwasser-Informationen: Ist- und Soll-Temperatur, Betriebsmodus, Hysterese (als Band auf der Skala: wo die Erwärmung beginnt und endet)
- Heizkreis-Status: Betriebsmodus, Betriebsprogramm, Heizkurve als Diagramm, Zeitpläne als Wochenansicht
- Zusätzliche Sensoren: Volumenstrom, Druck, interne Pumpe, Lüfter
- Effizienz-Kennzahlen: Jahresarbeitszahl für Heizung und Warmwasser, berechnete Leistung und Arbeitszahl
- Diagnose mit allen Rohdaten des Geräts
- Automatische Anpassung der Anzeige je nach Gerätetyp (Vitocal, Vitodens, etc.)

#### Interaktive Steuerung (nur Wärmepumpen)

**Warmwasser-Steuerung:**
- Betriebsart ändern: Eco, Komfort oder Aus
- Soll-Temperatur einstellen: 10-60°C in 1°C Schritten
- Hysterese Ein: 1-10K in 0,5K Schritten
- Hysterese Aus: 0-2,5K in 0,5K Schritten
- Einmalige Warmwassererwärmung starten: Einmaliges Aufheizen per Knopfdruck

**Heizkreis-Steuerung:**
- Betriebsart ändern: Heizen, Standby, Kühlen oder Heizen/Kühlen (Kühlen nur bei Anlagen mit Kühlfunktion)
- Heizkurve anpassen:
  - Steigung: 0,2-3,5 in 0,1er Schritten
  - Niveau: -13 bis +40 in 1er Schritten
- Vorlauftemperaturbegrenzung: 10-70°C in 1°C Schritten
- Zeitpläne bearbeiten, mit Vorlagen und Kopieren auf andere Tage

**Weitere Einstellungen:** Geräteeinstellungen (z.B. Strompreis für die Verbrauchsrechnung) und Hybrid Pro Control.

Alle Änderungen werden sofort an die Viessmann API übermittelt; die Seite lädt danach die neuen Werte.

### Räume (SmartClimate)

Integration der Viessmann SmartClimate Raumsteuerung mit Thermostaten:

**Funktionen:**
- Übersicht aller verbundenen Räume
- Ist-Temperatur und Luftfeuchtigkeit pro Raum, CO₂ bei Klimasensoren
- Soll-Temperatur für Heizen und Kühlen
- Steuerung der Raumtemperaturen über Thermostate
- Heizkörper- und Fußboden-Thermostate, Klimasensoren, Zentrale und Funknetz
- Lampen für offene Fenster, Kondensationsgefahr, schwache Batterien und schwachen Funk
- Räume und Geräte umbenennen

**Zugriff:** **Räume** in der Navigation (`/smartclimate`)

### Lüftung (Vitovent, VitoAir)

**Anzeige:**
- Betriebsmodus (Auto-Sensor, Konstant, Programm, Sensor+Programm)
- Schnellwahl-Modi (Intensivlüftung, Geräuschreduziert, Temperatur-Abschaltung)
- Luftführung mit Temperaturen und Luftfeuchte (Zuluft, Abluft, Fortluft, Außenluft) und Wärmerückgewinnung
- Luftmenge (Zu- und Abluft in m³/h, aktuelles Level)
- Ventilatoren (Zuluft-/Fortluft-Ventilator mit Drehzahl und Laufzeit)
- Filter-Status (Verschmutzungsgrad, verbleibende/Betriebszeit)
- Bypass-Information (Betriebsstunden, Arbeitsweise, Position, Temperaturen)

**Steuerung:**
- Betriebsmodus ändern
- Schnellwahl-Modi aktivieren/deaktivieren

**Zugriff:** **Lüftung** in der Navigation (`/vitovent`)

### Energie (Vitocharge VX3, PV, Batterie, Wallbox)

Vollständige Integration von Viessmann Vitocharge VX3 PV- und Batteriespeichersystemen:

**Funktionen:**
- Live-Anzeige des Energieflusses (PV-Produktion, Netzeinspeisung/-bezug, Batterie-Ladung/-Entladung, Hausverbrauch, Wallbox)
- Batterie-Status (Ladestand, Leistung, Kapazität, Notstromreserve)
- Wechselrichter-Informationen
- PV-Produktionsstatistiken je String
- Wallbox mit Ladeleistung und Ladevorgang

**Zugriff:** **Energie** in der Navigation (`/vitocharge`)

### Ereignisse

Die Seite **Ereignisse** (`/events`) zeigt das Ereignisprotokoll aller Anlagen.

#### Zeitverlauf

- Betriebszustände je Gerät als farbige Balken, gruppiert nach Haus: Heizen, Warmwasser-Bereitung, Kühlen, Abtauen, Frostschutz, Vorlauf, Nachlauf, Aus, Ventilposition und mehr; jede Art lässt sich einzeln ausblenden
- Anzeige von Dauer und Start-/Ende-Zeiten
- Berücksichtigung von Ventilstellungen (Heizen vs. Warmwasser-Bereitung)
- Ein Ausschnitt im Diagramm gilt auch für die Liste; das Diagramm lässt sich als Bild speichern

#### Liste mit Filterung

- Chronologische Sortierung (neueste zuerst)
- Filterung nach Haus oder Gerät
- Filterung nach Art (Status, Störungen, aktive Meldungen)
- Freitext-Suche über Code, Text und Rohdaten
- Zeitraum-Filter: 6 Stunden bis 1 Jahr
- Automatisches Aktualisieren
- Export der gefilterten Ereignisse mit Rohdaten als JSON-Datei
- Filter als Link teilbar: `/events?days=7&type=fault&q=F.454` (dazu `device=` und `installationId=`)

### Deutsche Error-Code-Übersetzung

Automatische Übersetzung von Viessmann Status- und Fehler-Codes:

- **S-Codes (Status)**: Betriebszustände wie "Heizen", "Warmwasser-Bereitung", "Abtauung"
- **F-Codes (Fehler)**: Störungen wie Sensorfehler, Druckprobleme
- Automatische Kategorisierung und Schweregrad-Erkennung

### Automatisierung (Skripte)

Unter **Automatisierung** (`/scripts`) laufen eigene Regeln nach Zeitplan im Hintergrund, z.B. „über 18 °C Außentemperatur Warmwasser auf 50 °C“ oder „täglich um 17 Uhr Warmwasser bereiten“. Einrichtung und Benutzung: [Skripte: Automatisierung einrichten und benutzen](#skripte-automatisierung-einrichten-und-benutzen).

### Assistent (KI)

Ein Chat unter **Assistent** (`/assistant`) beantwortet Fragen zu Ihren Daten (Live-Werte, Verbrauchshistorie, Ereignisprotokoll), rechnet Einsparungen aus, zeichnet Diagramme und ändert auf Wunsch Einstellungen (mit Bestätigung). Für Claude Desktop, Claude Code und andere MCP-Clients gibt es einen MCP-Server. Einrichtung und Benutzung: [KI-Assistent einrichten und benutzen](#ki-assistent-einrichten-und-benutzen).

### API-Test

Unter **API-Test** (`/apitest`) lassen sich beliebige Anfragen an die Viessmann-API mit einem gespeicherten Konto oder eigenen Zugangsdaten senden und die Antwort ansehen, z.B. um neue Features eines Geräts zu finden.

### Sichere Credential-Speicherung

Ihre Zugangsdaten werden sicher im System-Keyring gespeichert, nicht auf der Festplatte:

- **Linux**: libsecret / gnome-keyring
- **macOS**: Keychain
- **Windows**: Credential Manager

Docker-Image und APT-Paket kommen ohne Keyring aus; dort stehen die Zugangsdaten in Umgebungsvariablen oder in der Kontenliste.

### Event-Caching und Performance

- Events werden 5 Minuten gecacht für schnellere Ladezeiten
- Thread-safe Implementierung mit Mutex-Synchronisation
- OAuth2 Token werden pro Account gecacht
- Automatisches Token-Refresh

## KI-Assistent einrichten und benutzen

Der KI-Assistent (**Assistent** in der Navigation, `/assistant`) beantwortet Fragen zu Ihrer Anlage in normaler Sprache, zum Beispiel:

- „Wie oft hat meine Wärmepumpe in den letzten 14 Tagen pro Tag getaktet, und welche Einstellungen könnten wir ändern, um weniger Takte zu haben?“
- „Wie viel Energie würde ich voraussichtlich sparen, wenn ich das Warmwasser 1 °C kühler einstelle?“
- „Zeig mir Stromverbrauch, Wärme und COP der letzten 30 Tage pro Tag als Diagramm.“
- „Welche Fehlermeldungen gab es im letzten Monat und was bedeuten sie?“

Dafür hat der Assistent Werkzeuge: Er liest die Geräteliste und Live-Werte aus der Viessmann-Cloud, fragt die SQLite-Datenbank (Ereignisprotokoll, Temperatur- und Verbrauchshistorie) **nur lesend** ab, rechnet mit JavaScript statt im Kopf und zeichnet Diagramme. Jeder Werkzeugaufruf ist im Chat aufklappbar, inkl. SQL-Abfrage bzw. Berechnung und Ergebnis.

![KI-Assistent mit Tabelle und Diagramm](screenshot_assistant_chat.png)

### Voraussetzungen

- Ein API-Zugang zu einem Sprachmodell mit **OpenAI-kompatibler API** und **Tool-Calling**, z.B.:

  | Anbieter | Base-URL | Hinweis |
  |---|---|---|
  | [OpenRouter](https://openrouter.ai) | `https://openrouter.ai/api/v1` | Ein Key für viele Modelle (Claude, GPT, Gemini, …), empfohlen |
  | OpenAI | `https://api.openai.com/v1` | |
  | Ollama (lokal) | `http://localhost:11434/v1` | Kein API-Key nötig; kleine Modelle rufen Werkzeuge oft unzuverlässig auf |
  | LM Studio (lokal) | `http://localhost:1234/v1` | |

- Für Fragen zur Historie: aktivierte **Datenaufzeichnung** und/oder aktiviertes **Ereignisarchiv** (unter **Konten & Daten**). Ohne Historie kann der Assistent nur Live-Werte auswerten.

> **Datenschutz:** Für die Antworten werden Ihre Fragen und die dafür abgerufenen Daten (Messwerte, Ereignisse, Geräte-IDs) an den gewählten KI-Anbieter gesendet. Wer das nicht möchte, nutzt ein lokales Modell (Ollama, LM Studio).

### Einrichtung

1. **Assistent** öffnen. Beim ersten Aufruf öffnen sich die **Einstellungen** automatisch (sonst oben rechts „Einstellungen“).
2. **„Anbieter hinzufügen“**: Name, Base-URL und API-Key eintragen und **Speichern**.
3. Mit **„Modelle laden“** die Modelle des Anbieters abrufen und gewünschte Modelle hinzufügen (oder Modell-IDs direkt eintragen, eine pro Zeile, z.B. `anthropic/claude-sonnet-5`).
4. **Standardmodell** wählen, **Speichern**. Im Chat lässt sich das Modell oben rechts jederzeit wechseln.

![Assistent-Einstellungen](screenshot_assistant_settings.png)

Weitere Einstellungen:

| Einstellung | Bedeutung |
|---|---|
| Unterhaltungen speichern | Chats werden in der SQLite-Datenbank gespeichert und erscheinen links in der Liste. Ohne Haken bleiben sie nur bis zum Neuladen der Seite. |
| Einstellungen ändern erlauben | Der Assistent darf Einstellungen ändern (Warmwasser, Heizkurve, Betriebsart, Zeitprogramme, Skripte, …). **Jede Änderung muss im Chat bestätigt werden.** Ohne Haken gibt er nur Empfehlungen. |
| Ohne Bestätigung ausführen („YOLO-Modus“) | Änderungen werden sofort ausgeführt, ohne Rückfrage. Über dem Chat erscheint dann ein rotes „Schreiben ohne Bestätigung“. Nur aktivieren, wenn Sie dem Modell vertrauen. |
| Zusätzliche Hinweise | Wird jeder Unterhaltung mitgegeben, z.B. Strompreis, Hausgröße, Heizungsart. |

API-Keys werden nie an den Browser zurückgegeben; leer gelassen bleibt der gespeicherte Key erhalten.

### Benutzung

- Frage eingeben und mit **Enter** senden (**Umschalt+Enter** für eine neue Zeile). Die Antwort erscheint live. Mit **Stopp** lässt sie sich abbrechen.
- In einem neuen Chat stehen Beispielfragen zum Anklicken. **„Neuer Chat“** beginnt eine neue Unterhaltung; gespeicherte Unterhaltungen stehen links.
- **Werkzeugzeilen** im Chat zeigen, welche Werkzeuge der Assistent benutzt hat. Aufklappen zeigt Argumente (z.B. die SQL-Abfrage) und Ergebnis.
- **Einstellungen ändern:** Bittet man den Assistenten um eine Änderung, liest er zuerst den aktuellen Wert und schlägt die Änderung vor. Unter der Nachricht erscheint eine Karte mit **„Ausführen“** / **„Ablehnen“**. Erst nach „Ausführen“ wird die Änderung an die Viessmann-Cloud gesendet.

![Bestätigung einer Änderung](screenshot_assistant_confirm.png)

### MCP-Server für Claude Desktop, Claude Code & Co.

Wer lieber seinen eigenen KI-Client verwendet, kann dieselben Werkzeuge über das [Model Context Protocol](https://modelcontextprotocol.io) nutzen. Dafür ist kein KI-Anbieter in ViCockpit nötig.

1. In den Assistent-Einstellungen **„MCP-Endpunkt /mcp aktivieren“** anhaken und speichern. Es wird ein Token erzeugt.
2. Optional **„Schreibende Tools auch per MCP anbieten“**. Die Bestätigung übernimmt dann der MCP-Client.
3. Den passenden Befehl aus den Einstellungen kopieren:

   **Claude Code:**
   ```bash
   claude mcp add --transport http vicockpit http://<host>:5000/mcp \
     --header "Authorization: Bearer <token>"
   ```

   **Claude Desktop** (`claude_desktop_config.json`, benötigt Node.js):
   ```json
   {
     "mcpServers": {
       "vicockpit": {
         "command": "npx",
         "args": ["-y", "mcp-remote", "http://<host>:5000/mcp",
                  "--header", "Authorization: Bearer <token>", "--allow-http"]
       }
     }
   }
   ```

Der MCP-Endpunkt ist durch sein eigenes Token geschützt und unabhängig von `BASIC_AUTH_USER`/`BASIC_AUTH_PASSWORD`. Mit „Neues Token“ in den Einstellungen lässt sich das Token neu erzeugen; das alte wird dann ungültig.

## Skripte: Automatisierung einrichten und benutzen

Skripte sind kleine Regeln, die ViCockpit nach einem Zeitplan im Hintergrund ausführt, zum Beispiel:

- über 18 °C Außentemperatur Warmwasser auf 50 °C, darunter auf 53 °C
- täglich um 17 Uhr eine Warmwasserbereitung starten
- nachts die Geräuschreduzierung der Wärmepumpe einschalten
- mittags bei sonniger Wettervorhersage Warmwasser mit PV-Strom bereiten
- bei PV-Überschuss (z.B. aus evcc oder Home Assistant) Warmwasser bereiten

Die Skripte sind in der einfachen Ausdruckssprache [expr](https://expr-lang.org) geschrieben:

```
let t = history("outside_temp", 120, "avg") ?? outsideTemp();
if t > 18.5 {
  setDhwTemperature(50)
} else if t < 17.5 {
  setDhwTemperature(53)
} else {
  false // Schaltlücke: nichts ändern
}
```

![Skript-Editor mit Testlauf](screenshot_scripts_editor.png)

### Voraussetzungen

- **Datenaufzeichnung aktivieren** (**Konten & Daten** → **Datenaufzeichnung**). Skripte lesen ihre Werte aus dem Live-Daten-Cache und der Temperatur-Historie statt selbst die Viessmann-API abzufragen. Mit aktiver Datenaufzeichnung verursachen Skripte für das Lesen keine zusätzlichen API-Aufrufe, auch wenn sie jede Minute laufen. Ohne Datenaufzeichnung holt ein Skript die Werte selbst, höchstens einmal pro Gerät alle 30 Minuten.
- Für `history(...)` (z.B. Mittelwerte) wird die Temperatur-Historie benötigt.

### Ein Skript anlegen

1. **Automatisierung** in der Navigation öffnen (`/scripts`).
2. **„Neues Skript“** und eine **Vorlage** wählen (Warmwasser nach Außentemperatur, Täglich 17 Uhr Warmwasser bereiten, Warmwasser bei Sonne, PV-Überschuss → Warmwasser (evcc), Wartungshinweis Filter, Warnung Volumenstrom) oder **„Leeres Skript“**.
3. **Gerät** auswählen. Alle Funktionen im Skript beziehen sich auf dieses Gerät.
4. **Zeitplan** im Cron-Format eintragen oder aus „Vorlage …“ wählen:

   | Zeitplan | Bedeutung |
   |---|---|
   | `* * * * *` | jede Minute |
   | `*/5 * * * *` | alle 5 Minuten |
   | `0 17 * * *` | täglich um 17:00 |
   | `0 6 * * 1-5` | werktags um 6:00 |
   | `@every 10m` | alle 10 Minuten |

   Unter dem Feld stehen die nächsten Ausführungszeiten.
5. Code anpassen und **„Testlauf (ohne Aktionen)“** klicken. Das Skript läuft mit echten Werten, ändert aber nichts. Das Ergebnis zeigt, welche Aktionen **ausgeführt würden**, die Log-Ausgaben und das Ergebnis.
6. **Aktiv** einschalten und **Speichern**. Ab jetzt läuft das Skript nach Zeitplan.

Mit **„Jetzt ausführen“** wird die gespeicherte Version sofort ausgeführt, inklusive Aktionen. Im **Protokoll** stehen alle Läufe mit Fehlern oder ausgeführten Änderungen (mit „auch Läufe ohne Änderung“ auch alle anderen).

### Wie Aktionen ausgeführt werden

- Eine Aktion wie `setDhwTemperature(50)` prüft zuerst den aktuellen Wert und ruft die Viessmann-API **nur auf, wenn sich etwas ändert**. Ein Skript, das jede Minute läuft, setzt den Wert also nur einmal.
- Eine identische Aktion wird innerhalb von 15 Minuten nicht wiederholt (die Cloud übernimmt neue Werte verzögert). Pro Lauf sind höchstens 10 Aktionen möglich.
- Gegen ständiges Hin- und Herschalten helfen Mittelwerte (`history(...)`) und eine Schaltlücke (siehe Beispiel oben).

### Wetter in Skripten

Skripte können die Wettervorhersage nutzen, z.B. `sunny(3)` („wird es die nächsten 3 Stunden sonnig?“), `sunnyBetween("15:00", "17:00")` („wird es heute zwischen 15 und 17 Uhr sonnig?“, auch schon früh morgens abfragbar), `forecast("temp", 24, "avg")` (Mittel der nächsten 24 Stunden), `rainy(6)` oder `dayForecast(1).max` (Höchstwert morgen). Die Daten kommen von [OpenWeatherMap](https://openweathermap.org/api) (kostenloser Plan).

1. Auf [openweathermap.org](https://openweathermap.org/api) ein kostenloses Konto anlegen und unter „API keys“ den Key kopieren. Neue Keys sind erst nach bis zu 2 Stunden aktiv.
2. Auf der Seite **Automatisierung** oben **„Wetter“** öffnen, API-Key, **PLZ oder Ort** und **Land** (z.B. `DE`) eintragen und **„Speichern & abrufen“** klicken. Der Dialog zeigt dann das aktuelle Wetter und die Vorhersage für die nächsten Tage.

ViCockpit ruft das Wetter im Hintergrund ab (Standard stündlich, je Abruf 2 API-Aufrufe, also 48 pro Tag). Skripte und der KI-Assistent (Tool `get_weather`) lesen nur aus diesem Cache und verursachen keine weiteren Aufrufe, auch wenn sie jede Minute laufen.

```
// Mittags bei Sonne einmal täglich Warmwasser bereiten (Zeitplan 0 11-14 * * *)
let today = now().Format("2006-01-02");
if sunny(3) && get("sunCharge") != today {
  startDhwOneTimeCharge(); set("sunCharge", today)
} else {
  false
}
```

### Externe Werte in Skripten (evcc, Home Assistant, Dateien)

Skripte können Werte aus anderen Systemen im Heimnetz lesen, z.B. die Einspeiseleistung aus [evcc](https://evcc.io), einen Raumsensor aus Home Assistant oder eine JSON-Datei, die ein anderes Programm schreibt. So lässt sich z.B. PV-Überschuss in Warmwasser umsetzen, auch ohne SG-Ready.

- `httpGet(url, path)` ruft eine URL ab und zieht mit dem **Pfad** einen Wert aus der JSON-Antwort: `httpGet("http://192.168.1.10:7070/api/state", "grid.power")`. Pfade wie `grid.power`, `loadpoints[0].vehicleSoc` oder `$.grid.power` (jq/JSONPath-Schreibweise). Ohne Pfad kommt die ganze Antwort als Map/Liste zurück.
- `readFile(name, path, maxAge)` liest eine Datei aus dem Verzeichnis für Skript-Dateien (`SCRIPT_FILES_DIR`, Standard `script-files` im Config-Verzeichnis, im Container `/config/script-files`). Mit `maxAge` (Minuten) ist der Wert `nil`, wenn die Datei nicht mehr aktualisiert wird.
- `toNumber()` macht aus Text wie `"21.5"` (Home Assistant) eine Zahl, `regexFind()` sucht Werte in Antworten, die kein JSON sind.
- Ist eine Quelle nicht erreichbar, ist der Wert `nil` und der Grund steht im Log. Mit `??` einen Ersatzwert angeben.

```
// PV-Überschuss aus evcc (Zeitplan */5 * * * *): nach 30 Minuten mit mehr als 2 kW Einspeisung Warmwasser bereiten
let grid = httpGet("http://192.168.1.10:7070/api/state", "grid.power");   // negativ = Einspeisung
let since = grid != nil && grid < -2000 ? get("surplusSince", now().Unix()) : nil;
set("surplusSince", since);
let minutes = since == nil ? 0 : (now().Unix() - since) / 60;
if minutes >= 30 && (dhwTemp() ?? 99) < 45 {
  startDhwOneTimeCharge()
} else {
  false
}
```

Für Home Assistant den Token als Header mitgeben: `toNumber(httpGet("http://homeassistant:8123/api/states/sensor.wohnzimmer", "state", {"Authorization": "Bearer TOKEN"}))`. Weitere Beispiele und die Pfad-Syntax stehen in [docs/SCRIPTS.md](docs/SCRIPTS.md#pfade-werte-aus-externen-daten-herausziehen).

Docker: Dateien für `readFile` z.B. per Volume einbinden: `./sensoren:/config/script-files:ro`.

### Eigene Warn- und Wartungshinweise

Skripte können eigene Hinweise dauerhaft oben auf jeder Seite anzeigen, z.B. wenn der Volumenstrom schleichend sinkt, weil sich der Filter der Außeneinheit zusetzt. Die Überwachungslogik steckt im Skript, ViCockpit speichert und zeigt die Hinweise an, auch nach einem Neustart.

- `setWarning(id, message, level)` zeigt einen Hinweis an oder aktualisiert ihn. Mit derselben `id` bleibt es bei einem Hinweis, auch wenn das Skript jede Stunde läuft. `level`: `"info"`, `"maintenance"` (Wartung), `"warning"` (Standard) oder `"error"` (Störung).
- `clearWarning(id)` entfernt den Hinweis wieder, sobald die Werte normal sind.
- Mit **✕** im Banner lässt sich ein Hinweis ausblenden. Er erscheint erst wieder, wenn das Skript ihn entfernt und später erneut setzt.

```
// Wartungshinweis Filter (Zeitplan */15 * * * *, benötigt Datenaufzeichnung)
let ref = 1400; // Volumenstrom in l/h im Heizbetrieb bei sauberem Filter, z.B. aus dem Verlauf auf der Heizungsseite
// Nur auswerten, wenn der Verdichter die letzten 30 Minuten durchlief (beim Takten ist der Volumenstrom zeitweise 0)
// und, falls die Anlage die Stellung des 4/3-Wege-Ventils meldet, das Ventil die ganze Zeit auf Heizen stand
let running = history("compressor_active", 30, "min") == 1;
let valve = history("four_way_valve", 30, "max");
let heating = valve == nil || (valve == "climateCircuitOne" && history("four_way_valve", 30, "min") == valve);
// Median statt Mittelwert: einzelne Spitzen und kurze Warmwasser-Phasen verschieben ihn nicht
let flow = history("volumetric_flow", 30, "median");
let drop = running && heating && flow != nil ? (1 - flow / ref) * 100 : nil;
log("Volumenstrom (Median):", flow, "l/h, Abfall:", drop == nil ? "–" : round(drop), "%, Verdichter lief:", running, ", Ventil:", valve ?? "nicht aufgezeichnet");
if drop != nil && drop >= 25 {
  setWarning("filter", "Der Volumenstrom ist im Heizbetrieb gegenüber dem Referenzwert um " + string(round(drop)) +
    " % gesunken. Bitte Filter der Außeneinheit und Hydraulik prüfen.", "maintenance")
} else if drop != nil && drop < 15 {
  clearWarning("filter")
} else {
  false // Verdichter aus, Warmwasser, Abtauen oder Übergangsbereich: Hinweis unverändert lassen
}
```

Die Vorlage **„Wartungshinweis Filter (Volumenstrom)“** enthält dieses Beispiel.

### KI-Hilfe im Editor

Im Bereich **„KI-Hilfe zu diesem Skript“** unter dem Editor (benötigt einen eingerichteten KI-Anbieter, siehe oben):

- **Erklären** – beschreibt in einfachen Worten, was das Skript macht, wann es läuft und was es ändert
- **Prüfen & testen** – sucht Fehler und Risiken und macht einen Testlauf
- **Verbessern** – schlägt eine robustere Version vor
- eigene Fragen oder Änderungswünsche, z.B. „nur am Wochenende“

Vorgeschlagener Code lässt sich mit **„In Editor übernehmen“** übernehmen. Die KI-Hilfe kann nichts speichern oder ausführen; das bleibt Ihnen überlassen.

Alternativ schreibt der KI-Assistent ganze Skripte (Knopf **„Mit KI erstellen“** oben auf der Seite): „Erstelle ein Skript, das bei über 18 °C Außentemperatur das Warmwasser auf 50 °C stellt.“ Er liest die Dokumentation, testet das Skript und speichert es nach Ihrer Bestätigung.

### Dokumentation aller Funktionen

Alle Funktionen (Werte, Wetter, Externe Daten, Zeit, Variablen, Hinweise, Aktionen), die Syntax und weitere Beispiele stehen in [docs/SCRIPTS.md](docs/SCRIPTS.md) und auf der Seite **Automatisierung** unter **„Dokumentation“**.

![Skript-Dokumentation](screenshot_scripts_docs.png)

## API Endpoints

### Hauptseiten

- `GET /` - Übersicht (Startseite; bis zur Umbenennung lag hier das Ereignisprotokoll)
- `GET /overview` - Übersicht
- `GET /events` - Ereignisse
- `GET /dashboard` - Heizung mit Live-Daten
- `GET /smartclimate` - Räume
- `GET /vitovent` - Lüftung
- `GET /vitocharge` - Energie
- `GET /scripts` - Automatisierung (Skripte)
- `GET /assistant` - Assistent (KI)
- `GET /accounts` - Konten & Daten
- `GET /apitest` - API-Test
- `GET /login` - Anmeldung

### API

#### Events und Status
- `GET /api/events?days=7` - Events abrufen (Parameter: 1, 7, 14, 30 oder 365 für "Alle")
- `GET /api/status` - Verbindungsstatus und Account-Info
- `GET /api/devices` - Geräteliste gruppiert nach Installation
- `GET /api/structure` - Häuser mit Bereichen (Heizung, Räume, Lüftung, Energie) und Geräten, für Navigation und Übersicht
- `GET /api/features?installationId=XXX&gatewaySerial=YYY&deviceId=0&refresh=true` - Feature-Daten für Heizung und Übersicht

#### Konten (Account-Verwaltung)
- `GET /api/accounts` - Liste aller gespeicherten Accounts
- `POST /api/accounts/add` - Account hinzufügen
  ```json
  {
    "name": "Haupthaus",
    "email": "ihre@email.de",
    "password": "ihr-passwort",
    "clientId": "ihre-client-id",
    "active": true
  }
  ```
- `POST /api/accounts/toggle` - Account aktivieren/deaktivieren
  ```json
  {
    "id": "account-id",
    "active": true
  }
  ```
- `POST /api/accounts/delete` - Account löschen
  ```json
  {
    "id": "account-id"
  }
  ```

#### Login
- `POST /api/login` - Anmeldung mit Viessmann-Credentials
  ```json
  {
    "email": "ihre@email.de",
    "password": "ihr-passwort",
    "clientId": "ihre-client-id"
  }
  ```
  Antwort: `{"success": true, "stored": true}`; `stored` fehlt, wenn die Zugangsdaten nicht dauerhaft gespeichert wurden (Fassung ohne Keyring).
- `GET /api/credentials/check` - Prüft, ob gespeicherte Credentials vorhanden sind

#### Gerätesteuerung

**Warmwasser (DHW) Steuerung:**
- `POST /api/dhw/mode/set` - Betriebsart ändern
  ```json
  {
    "accountId": "account-id",
    "installationId": "installation-id",
    "gatewaySerial": "gateway-serial",
    "deviceId": "0",
    "mode": "efficient"
  }
  ```
  Gültige Modi: `efficient` (Eco), `efficientWithMinComfort` (Komfort), `balanced` (Balanced), `off` (Aus)

- `POST /api/dhw/temperature/set` - Soll-Temperatur setzen
  ```json
  {
    "accountId": "account-id",
    "installationId": "installation-id",
    "gatewaySerial": "gateway-serial",
    "deviceId": "0",
    "temperature": 50
  }
  ```

- `POST /api/dhw/hysteresis/set` - Hysterese Ein/Aus setzen
  ```json
  {
    "accountId": "account-id",
    "installationId": "installation-id",
    "gatewaySerial": "gateway-serial",
    "deviceId": "0",
    "type": "switchOn",
    "value": 5.0
  }
  ```
  Typ: `switchOn` (Ein) oder `switchOff` (Aus)

- `POST /api/dhw/oneTimeCharge/activate` - Einmalige Warmwassererwärmung starten
  ```json
  {
    "accountId": "account-id",
    "installationId": "installation-id",
    "gatewaySerial": "gateway-serial",
    "deviceId": "0"
  }
  ```

**Heizkreis-Steuerung:**
- `POST /api/heating/mode/set` - Betriebsart ändern
  ```json
  {
    "accountId": "account-id",
    "installationId": "installation-id",
    "gatewaySerial": "gateway-serial",
    "deviceId": "0",
    "circuit": 0,
    "mode": "heating"
  }
  ```
  Gültige Modi: `heating` (Heizen), `standby` (Standby), `cooling` (Kühlen), `heatingCooling` (Heizen/Kühlen)
  `cooling` und `heatingCooling` nur bei Anlagen mit Kühlfunktion (z.B. Vitocal 222-S)

- `POST /api/heating/curve/set` - Heizkurve anpassen
  ```json
  {
    "accountId": "account-id",
    "installationId": "installation-id",
    "gatewaySerial": "gateway-serial",
    "deviceId": "0",
    "circuit": 0,
    "slope": 1.2,
    "shift": 5
  }
  ```

- `POST /api/heating/supplyTempMax/set` - Vorlauftemperaturbegrenzung setzen
  ```json
  {
    "accountId": "account-id",
    "installationId": "installation-id",
    "gatewaySerial": "gateway-serial",
    "deviceId": "0",
    "circuit": 0,
    "temperature": 55
  }
  ```

Alle Steuerungs-Endpoints invalidieren automatisch den Feature-Cache und geben bei Erfolg `{"success": true}` zurück.

#### KI-Assistent
- `GET /api/ai/settings` / `POST /api/ai/settings/set` - Einstellungen (API-Keys werden nicht zurückgegeben)
- `GET /api/ai/models?providerId=...` - Modelle eines Anbieters abrufen
- `POST /api/ai/chat` - Chat (Server-Sent Events: `delta`, `message`, `confirm`, `error`, `done`)
- `GET /api/ai/conversations`, `GET /api/ai/conversations/get?id=...`, `POST /api/ai/conversations/delete` - Gespeicherte Unterhaltungen
- `POST /mcp` - MCP-Server (Streamable HTTP, `Authorization: Bearer <token>`)

#### Skripte
- `GET /api/scripts` - Alle Skripte inkl. nächster Ausführungszeiten
- `POST /api/scripts/save` - Skript anlegen/ändern (Syntax und Zeitplan werden geprüft)
- `POST /api/scripts/delete` - Skript löschen (`{"id": "..."}`)
- `POST /api/scripts/test` - Testlauf ohne Aktionen (`code`, `accountId`, `installationId`, `gatewaySerial`, `deviceId`)
- `POST /api/scripts/run` - Gespeichertes Skript sofort ausführen (`{"id": "..."}`)
- `GET /api/scripts/runs?id=...&all=1` - Ausführungsprotokoll
- `GET /api/scripts/docs` - Dokumentation (Markdown)
- `GET /api/scripts/devices` - Geräte, an die Skripte gebunden werden können
- `GET /api/script-warnings?all=1` - Von Skripten gesetzte Hinweise (`setWarning`), ohne `all` nur nicht ausgeblendete
- `POST /api/script-warnings/dismiss` - Hinweis im Banner ausblenden (`{"scriptId": "...", "id": "..."}`)
- `GET /api/weather` - Wetter-Einstellungen (ohne API-Key) und Wetter aus dem Cache
- `POST /api/weather/settings/set` - Wetter-Einstellungen speichern und Wetter abrufen (`apiKey`, `location`, `country`, `refreshMinutes`; leerer `apiKey` behält den gespeicherten, `{"remove": true}` entfernt die Einstellungen)

## Technische Details

### Architektur

- **Backend**: Go mit integriertem HTTP-Server
- **Frontend**: Vanilla JavaScript ohne Framework und ohne Build-Schritt; gemeinsames CSS mit hellem und dunklem Design; Diagramme mit ECharts und D3
- **Templates**: Embedded HTML-Templates (keine externen Dateien erforderlich)
- **Storage**: System-Keyring für Credentials, Memory-Cache für Events und Tokens

### Dependencies

- Go Standard Library
- System-Keyring Libraries (plattformabhängig)

### Build-Eigenschaften

- Standalone Binary ohne externe Abhängigkeiten zur Laufzeit
- Alle Templates sind im Binary eingebettet
- Geringer Memory-Footprint
- Schnelle Startzeit

## Troubleshooting

### Login schlägt fehl

- Überprüfen Sie Ihre ViCare App Zugangsdaten
- Stellen Sie sicher, dass die Client ID korrekt aus dem Developer Portal kopiert wurde
- Prüfen Sie, ob die Redirect URI im Developer Portal korrekt konfiguriert ist: `vicare://oauth-callback/everest`

### Events werden nicht angezeigt

- Überprüfen Sie, ob mindestens ein Account aktiviert ist (**Konten & Daten**)
- Stellen Sie sicher, dass Ihre Viessmann-Anlage Events generiert hat
- Prüfen Sie den Zeitraum-Filter auf der Seite **Ereignisse** (Standard: 24 Stunden)

### Keyring-Fehler unter Linux

Falls der Keyring nicht verfügbar ist, installieren Sie:
```bash
# Debian/Ubuntu
sudo apt-get install gnome-keyring libsecret-1-0

# Fedora/RHEL
sudo dnf install gnome-keyring libsecret
```

### Container startet nicht / keine Credentials

**Problem:** Container läuft, aber zeigt "no credentials configured"

**Lösung:**
- Prüfen Sie die Environment Variables mit `docker inspect vicockpit`
- Stellen Sie sicher, dass mindestens `VICARE_EMAIL`, `VICARE_PASSWORD` und `VICARE_CLIENT_ID` gesetzt sind
- Logs prüfen: `docker logs vicockpit`

**Problem:** "Authentication failed" beim Start

**Lösung:**
- Verifizieren Sie Ihre Credentials in der ViCare App
- Prüfen Sie die Client ID im Developer Portal
- Stellen Sie sicher, dass die Redirect URI korrekt ist: `vicare://oauth-callback/everest`

### Container-Image nicht gefunden

Stellen Sie sicher, dass Sie den korrekten Image-Namen verwenden:
```bash
# Richtig
docker pull ghcr.io/mschneider82/vicockpit:latest

# Falsch (ohne ghcr.io)
docker pull mschneider82/vicockpit:latest
```

## Entwicklung

### Tests ausführen

```bash
go test -v ./...
```

### Code formatieren

```bash
go fmt ./...
go vet ./...
```

### Dependencies aktualisieren

```bash
go mod tidy
```

## Beiträge

Contributions sind willkommen! Bitte beachten Sie:
- Code sollte den Go-Konventionen folgen (`go fmt`, `go vet`)
- Neue Features sollten dokumentiert werden
- Bug-Reports mit reproduzierbaren Schritten sind hilfreich

## Support

**Hinweis:** Diese Software wurde größtenteils mit AI-Unterstützung entwickelt.

Bei Fragen, Problemen oder Anregungen öffnen Sie bitte ein Issue auf GitHub. Wir freuen uns über Bug-Reports und Feature-Vorschläge!

## Haftungsausschluss

Diese Software wird "wie besehen" ohne jegliche Garantie bereitgestellt. Die Nutzung erfolgt auf eigenes Risiko. Der Autor übernimmt keine Haftung für Schäden, die durch die Nutzung dieser Software entstehen.

Diese Software ist nicht offiziell von Viessmann unterstützt. Sie verwendet die öffentliche Viessmann Developer API gemäß den Nutzungsbedingungen.