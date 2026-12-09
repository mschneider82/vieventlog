# ViEventLog

Ein benutzerfreundlicher Web-Viewer zur Visualisierung und Analyse von Betriebszuständen und Events Ihrer Viessmann Heizungsanlage über die Viessmann Developer API.

## Hintergrund

Mit der [Abschaltung von ViGuide](https://community.viessmann.de/t5/Konnektivitaet/Bekanntmachung-Abschaltung-von-ViGuide-fuer-ViCare-Benutzer/td-p/433964) durch Viessmann verlieren Anlageneigentümer die bisherige Möglichkeit, das Event-Log ihrer Heizung einzusehen. ViEventLog bietet hier eine moderne Alternative und macht diese wichtigen Informationen wieder zugänglich.

**Entwicklungshinweis:** Dieses Projekt wurde mit Unterstützung von AI entwickelt und steht als Open-Source-Lösung für die Community zur Verfügung.

**Tipp:** Wenn Sie sich für Verbraucherschutz-Tools interessieren, schauen Sie sich auch mein Projekt [RauchmelderApp.de](https://www.RauchmelderApp.de) an – eine kostenfreie Alternative zu teuren Ablesefirmen für die jährliche Rauchmelderwartung.

## Screenshots

### Event-Ansicht mit Timeline und Filterung
![ViEventLog Events](screenshot_events.png)

### Umfassendes Dashboard mit Live-Daten
![ViEventLog Dashboard](screenshot_dashboard.jpg)

### Multi-Account-Verwaltung mit Event-Archivierung und Temperatur-Logging
![ViEventLog Accounts](screenshot_accounts.png)

### Vitocharge VX3 - PV und Batteriespeicher
![ViEventLog Vitocharge](screenshot_vitocharge.png)

### SmartClimate - Raumsteuerung
![ViEventLog SmartClimate Räume](screenshot_smartclimate1.png)

### SmartClimate - Thermostate
![ViEventLog SmartClimate Thermostate](screenshot_smartclimate2.png)

### Vitovent Lüftung
![ViEventLog Lüftung](screenshot_lueftung.png)

### KI-Assistent - Fragen zu den eigenen Daten
![ViEventLog KI-Assistent](screenshot_assistant_chat.png)

### Skripte - Automatisierung mit Testlauf und KI-Hilfe
![ViEventLog Skripte](screenshot_scripts_editor.png)


## Lizenz

Dieses Projekt ist unter der MIT-Lizenz lizenziert.

## Wichtige Hinweise

**Nur für private, nicht-kommerzielle Nutzung**

Diese Anwendung verwendet die Viessmann Developer API und unterliegt den Nutzungsbedingungen des Viessmann Developer Portal. Die Nutzung ist ausschließlich für private, nicht-kommerzielle Zwecke und zur Steuerung eigener Viessmann-Anlagen gestattet.

**Eigener Developer Portal Account erforderlich**

Jeder Benutzer muss einen eigenen Account im Viessmann Developer Portal erstellen und seine eigenen API-Credentials verwenden. Die Weitergabe von API-Credentials an Dritte ist nicht gestattet.

## Voraussetzungen

### Viessmann Developer Portal Account erstellen

Bevor Sie den Event Viewer nutzen können, müssen Sie einen API-Client im Viessmann Developer Portal erstellen:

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
   - Kopieren Sie diese Client ID - Sie benötigen sie für die Einrichtung des Event Viewers
   - Die Client ID ist eine lange alphanumerische Zeichenfolge (z.B. `ab741319e11245de5f91d15ff4cac2c1`)

### Systemanforderungen

- Go 1.21 oder höher (für die Kompilierung)
- Linux: libsecret / gnome-keyring für sichere Credential-Speicherung
- macOS: Keychain (bereits vorhanden)
- Windows: Credential Manager (bereits vorhanden)

## Installation

### Option 1: Binary herunterladen (empfohlen)

**Schritt 1: Download**

Besuchen Sie die [Release-Seite](https://github.com/mschneider82/vieventlog/releases) und laden Sie die passende Version für Ihr Betriebssystem herunter:

- **Windows (64-bit)**: `vieventlog_X.X.X_Windows_x86_64.zip`
- **Windows (ARM64)**: `vieventlog_X.X.X_Windows_arm64.zip`
- **macOS (Intel)**: `vieventlog_X.X.X_Darwin_x86_64.tar.gz`
- **macOS (Apple Silicon)**: `vieventlog_X.X.X_Darwin_arm64.tar.gz`
- **Linux (64-bit)**: `vieventlog_X.X.X_Linux_x86_64.tar.gz`
- **Linux (ARM64)**: `vieventlog_X.X.X_Linux_arm64.tar.gz`

**Schritt 2: Entpacken**

**Windows:**
```powershell
# Mit Windows Explorer: Rechtsklick auf die .zip Datei → "Alle extrahieren..."
# Oder mit PowerShell:
Expand-Archive vieventlog_X.X.X_Windows_x86_64.zip -DestinationPath vieventlog
cd vieventlog
```

**macOS / Linux:**
```bash
tar -xzf vieventlog_X.X.X_*.tar.gz
cd vieventlog_X.X.X_*
```

**Schritt 3: Starten**

**Windows:**
```powershell
.\vieventlog.exe
```

**macOS / Linux:**
```bash
./vieventlog
```

**macOS Hinweis:** Bei der ersten Ausführung erscheint möglicherweise eine Sicherheitswarnung. Öffnen Sie in diesem Fall die Systemeinstellungen → Sicherheit → "Dennoch öffnen".

**Schritt 4: Browser öffnen**

Nach dem Start öffnen Sie Ihren Browser und navigieren zur angezeigten URL. Der Application zeigt die richtige URL beim Start an:
```
http://localhost:5000
```

**macOS Hinweis zu Port 5000:** macOS belegt standardmäßig Port 5000 mit dem AirPlay Receiver. Falls dieser aktiv ist, versucht ViEventLog automatisch Port 5001. Sie sehen beim Start die korrekte URL (z.B. `http://localhost:5001`). Falls Sie Port 5000 bevorzugen, können Sie AirPlay Receiver in den Systemeinstellungen deaktivieren.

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

Nach erfolgreicher Kompilierung erhalten Sie eine ausführbare Datei `vieventlog`.

**Hinweis:** Die vorkompilierten Binaries von GitHub Releases verwenden **keine Keyring-Integration** (um Cross-Platform-Builds zu ermöglichen). Sie nutzen automatisch Environment Variables oder File-Storage für Credentials. Wenn Sie Keyring-Support benötigen, kompilieren Sie bitte lokal aus dem Quellcode.

### Option 3: APT-Repository (Ubuntu/Debian/Raspberry Pi OS) ⭐ EMPFOHLEN

**Ideal für Produktivserver und Raspberry Pi Installationen**

**Unterstützte Architekturen:**
- **amd64**: Ubuntu/Debian auf Intel/AMD 64-bit
- **arm64**: Raspberry Pi 4/5 (64-bit OS), Ubuntu ARM64

#### Schritt 1: Repository hinzufügen

```bash
# GPG-Signaturschlüssel importieren
curl -fsSL https://mschneider82.github.io/vieventlog/public.key | \
  sudo gpg --dearmor -o /usr/share/keyrings/vieventlog-archive-keyring.gpg

# APT-Repository hinzufügen
echo "deb [signed-by=/usr/share/keyrings/vieventlog-archive-keyring.gpg] https://mschneider82.github.io/vieventlog stable main" | \
  sudo tee /etc/apt/sources.list.d/vieventlog.list

# Paketindex aktualisieren
sudo apt update
```

#### Schritt 2: Paket installieren

```bash
sudo apt install vieventlog
```

#### Schritt 3: Konfiguration

**Einzelner Account (einfach):**

```bash
sudo nano /etc/default/vieventlog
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
sudo nano /var/lib/vieventlog/accounts.json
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
sudo chown vieventlog:vieventlog /var/lib/vieventlog/accounts.json
sudo chmod 600 /var/lib/vieventlog/accounts.json
```

#### Schritt 4: Service starten

```bash
sudo systemctl start vieventlog
sudo systemctl status vieventlog
```

#### Schritt 5: Web-Interface öffnen

Browser öffnen: `http://ihre-server-ip:5000`

#### Service-Verwaltung

```bash
# Logs anzeigen (Live)
sudo journalctl -u vieventlog -f

# Nach Konfigurationsänderungen neu starten
sudo systemctl restart vieventlog

# Service stoppen
sudo systemctl stop vieventlog

# Auto-Start beim Booten aktivieren (bereits aktiviert)
sudo systemctl enable vieventlog

# Status prüfen
sudo systemctl status vieventlog
```

#### Automatische Updates

Das APT-Repository wird bei jedem GitHub-Release automatisch aktualisiert:

```bash
sudo apt update
sudo apt upgrade vieventlog
```

Der Service wird nach einem Upgrade automatisch neu gestartet, falls er bereits lief.

#### Deinstallation

```bash
# Paket entfernen (Konfiguration behalten)
sudo apt remove vieventlog

# Vollständig entfernen (inkl. Konfiguration und Daten!)
sudo apt purge vieventlog
```

⚠️ **Warnung**: `apt purge` löscht alle Daten in `/var/lib/vieventlog` inklusive Event-Archiv und Temperatur-Logs!

#### Migration von Docker zu APT

Falls Sie von Docker zu nativer Installation wechseln möchten:

1. **Config exportieren:**
   ```bash
   docker exec vieventlog cat /config/accounts.json > accounts.json
   ```

2. **APT-Paket installieren** (siehe oben)

3. **Config kopieren:**
   ```bash
   sudo cp accounts.json /var/lib/vieventlog/accounts.json
   sudo chown vieventlog:vieventlog /var/lib/vieventlog/accounts.json
   sudo chmod 600 /var/lib/vieventlog/accounts.json
   ```

4. **Service starten:**
   ```bash
   sudo systemctl start vieventlog
   ```

5. **Docker-Container entfernen:**
   ```bash
   docker stop vieventlog
   docker rm vieventlog
   ```

#### Troubleshooting

**Service startet nicht:**
```bash
# Detaillierte Logs anzeigen
sudo journalctl -u vieventlog -b

# Konfiguration prüfen
sudo cat /etc/default/vieventlog
```

**Port bereits belegt:**
```bash
# Anderen Port verwenden
sudo nano /etc/default/vieventlog
# Ändern: BIND_ADDRESS=0.0.0.0:8080
sudo systemctl restart vieventlog
```

**Berechtigungsprobleme:**
```bash
# Berechtigungen reparieren
sudo chown -R vieventlog:vieventlog /var/lib/vieventlog
sudo chmod 750 /var/lib/vieventlog
```

### Option 4: Docker Container (für Server/NAS)

**Schnellstart mit Docker:**

```bash
docker run -d \
  --name vieventlog \
  -p 5000:5000 \
  -e VICARE_EMAIL=ihre@email.de \
  -e VICARE_PASSWORD=ihr-passwort \
  -e VICARE_CLIENT_ID=ihre-client-id \
  -e BASIC_AUTH_USER=admin \
  -e BASIC_AUTH_PASSWORD=geheim123 \
  ghcr.io/mschneider82/vieventlog:latest
```

**Mit docker-compose (empfohlen):**

```bash
# docker-compose.yml erstellen (siehe Beispiel unten)
docker-compose up -d
```

Siehe [Docker-Deployment](#docker-deployment) für Details.

## Verwendung

### Erste Schritte

1. **ViEventLog starten**
   ```bash
   ./vieventlog
   ```

2. **Browser öffnen**

   Öffnen Sie `http://localhost:5000` in Ihrem Browser

3. **Anmelden**

   Beim ersten Start werden Sie zur Login-Seite weitergeleitet. Geben Sie folgende Daten ein:
   - **E-Mail**: Ihre ViCare App E-Mail-Adresse
   - **Passwort**: Ihr ViCare App Passwort
   - **Client ID**: Die Client ID aus dem Developer Portal (siehe Voraussetzungen)

4. **Zugangsdaten werden gespeichert**

   Nach erfolgreicher Anmeldung werden Ihre Zugangsdaten sicher im System-Keyring gespeichert. Sie müssen sich beim nächsten Start nicht erneut anmelden.

### Port ändern (optional)

Standardmäßig läuft ViEventLog auf Port 5000. Sie können einen anderen Port verwenden:

```bash
PORT=8080 ./vieventlog
```

**macOS und AirPlay Receiver:**

Falls Port 5000 durch den AirPlay Receiver belegt ist:
- **Automatisch:** ViEventLog versucht automatisch Port 5001 als Fallback
- **Manuell:** Mit `PORT=8080 ./vieventlog` einen anderen Port wählen
- **AirPlay deaktivieren:** Systemeinstellungen → Allgemein → AirDrop und Handoff → "AirPlay Receiver" deaktivieren

Die beim Start angezeigte URL ist immer korrekt!

## Docker-Deployment

### Verfügbare Container-Images

Container-Images werden automatisch für `linux/amd64` und `linux/arm64` gebaut und sind verfügbar unter:

```
ghcr.io/mschneider82/vieventlog:latest
ghcr.io/mschneider82/vieventlog:v1.2.3  # Spezifische Version
```

### Deployment-Optionen

#### 1. Einzelner Account mit Environment Variables

**Docker Run:**
```bash
docker run -d \
  --name vieventlog \
  -p 5000:5000 \
  -e VICARE_EMAIL=ihre@email.de \
  -e VICARE_PASSWORD=ihr-passwort \
  -e VICARE_CLIENT_ID=ihre-client-id \
  -e VICARE_ACCOUNT_NAME="Mein Haus" \
  -e BASIC_AUTH_USER=admin \
  -e BASIC_AUTH_PASSWORD=geheim123 \
  --restart unless-stopped \
  ghcr.io/mschneider82/vieventlog:latest
```

**docker-compose.yml:**
```yaml
version: '3.8'

services:
  vieventlog:
    image: ghcr.io/mschneider82/vieventlog:latest
    container_name: vieventlog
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
  vieventlog:
    image: ghcr.io/mschneider82/vieventlog:latest
    container_name: vieventlog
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
  vieventlog:
    image: ghcr.io/mschneider82/vieventlog:latest
    container_name: vieventlog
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
     vieventlog:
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
docker logs vieventlog

# Docker Compose
docker-compose logs -f
```

### Container aktualisieren

```bash
# Neues Image holen
docker pull ghcr.io/mschneider82/vieventlog:latest

# Container neu starten
docker-compose down && docker-compose up -d
```

## Features

### Multi-Account-Unterstützung

Der Event Viewer unterstützt mehrere Viessmann-Accounts gleichzeitig. Dies ist nützlich, wenn Sie mehrere Heizungsanlagen mit unterschiedlichen ViCare-Accounts verwalten.

**Account-Verwaltung aufrufen:**
- Klicken Sie auf das Zahnrad-Symbol oben rechts in der Hauptansicht
- Oder öffnen Sie direkt: `http://localhost:5000/accounts`

**Funktionen:**
- Mehrere Accounts hinzufügen
- Accounts aktivieren/deaktivieren
- Accounts bearbeiten oder löschen
- Events von allen aktiven Accounts werden kombiniert angezeigt
- Jedes Event zeigt den zugehörigen Account und Standort

### Event-Archivierung in SQLite

ViEventLog kann Events dauerhaft in einer SQLite-Datenbank speichern, um eine langfristige Historie zu bewahren:

**Funktionen:**
- Automatische Speicherung aller Events in SQLite-Datenbank
- Konfigurierbare Aufbewahrungsdauer (z.B. 90, 180, 365 Tage)
- Intervall-basierte Synchronisation (z.B. alle 60 Minuten)
- Automatische Bereinigung alter Events nach Ablauf der Aufbewahrungsfrist
- Export-Funktion für archivierte Events
- Vollständige API-Nutzung für Archivierung (keine Viessmann-API-Limits)

**Aktivierung:**
- In der Account-Verwaltung kann die Event-Archivierung pro Account aktiviert werden
- Konfiguration: Datenbankpfad, Aufbewahrungsdauer und Synchronisationsintervall

### Temperatur-Logging und Visualisierung

Das Temperatur-Logging erfasst regelmäßig wichtige Sensordaten für historische Analysen:

**Erfasste Daten:**
- Alle Temperatursensoren (Außen, Vorlauf, Rücklauf, Puffer, etc.)
- Kompressor-Daten (Drehzahl Ist und Soll, Leistung, Ein-/Auslasstemperatur)
- Vorlauf-Solltemperaturen der Heizkreise
- Interne Pumpe: Status und Leistung Soll/Ist in %
- Effizienz-Kennzahlen (SCOP/SPF)
- Weitere Sensoren (Volumenstrom, Druck, etc.)

**Funktionen:**
- Konfigurierbare Abtastrate (z.B. alle 5 Minuten)
- SQLite-basierte Speicherung für minimalen Speicherplatzverbrauch
- Grafische Visualisierung im Dashboard als Zeitreihen-Diagramme
- Export-Funktion für historische Daten
- Automatische Bereinigung alter Daten nach konfigurierbarer Zeit

**Aktivierung:**
- In der Account-Verwaltung kann das Temperatur-Logging aktiviert werden
- Anpassbare Sample-Intervalle und Aufbewahrungsdauer

### Vitocharge VX3 - PV und Batteriespeicher

Vollständige Integration von Viessmann Vitocharge VX3 PV- und Batteriespeichersystemen:

**Funktionen:**
- Live-Anzeige des Energieflusses (PV-Produktion, Netzeinspeisung/-bezug, Batterie-Ladung/-Entladung)
- Energiebilanz mit Visualisierung der Stromflüsse
- Batterie-Status (Ladestand, Leistung)
- Wechselrichter-Informationen
- PV-Produktionsstatistiken
- Eigenverbrauchsoptimierung

**Zugriff:**
- Über das Dashboard oder direkten Button in der Hauptansicht
- Automatische Erkennung bei vorhandenem Vitocharge-System

### SmartClimate - Raumsteuerung

Integration der Viessmann SmartClimate Raumsteuerung mit Thermostaten:

**Funktionen:**
- Übersicht aller verbundenen Räume
- Ist-Temperatur und Luftfeuchtigkeit pro Raum
- Soll-Temperatur für Heizen und Kühlen
- Steuerung der Raumtemperaturen über Thermostate
- Visualisierung von Fußboden-Thermostaten
- Anzeige der Verbindungsqualität (HKI - HomeKit Integration)
- Raumsteuerung und weitere SmartClimate-Geräte

**Zugriff:**
- Über den SmartClimate-Button im Dashboard
- Automatische Erkennung bei vorhandenen SmartClimate-Geräten

### Vitovent Lüftung

Dashboard für Viessmann Vitovent Lüftungsanlagen:

**Anzeige:**
- Betriebsmodus (Auto-Sensor, Konstant, Programm, Sensor+Programm)
- Schnellwahl-Modi (Intensivlüftung, Geräuschreduziert, Temperatur-Abschaltung)
- Temperaturen (Zuluft, Abluft, Fortluft, Außentemperatur, Wärmerückgewinnung)
- Luftfeuchte (Zuluft, Abluft, Fortluft, Außenluft)
- Luftmenge (Zu- und Abluft in m³/h, aktuelles Level)
- Ventilatoren (Zuluft-/Fortluft-Ventilator mit Drehzahl und Laufzeit)
- Filter-Status (Verschmutzungsgrad, verbleibende/Betriebszeit)
- Bypass-Information (Betriebsstunden, Arbeitsweise, Position, Temperaturen)

**Steuerung:**
- Betriebsmodus ändern
- Schnellwahl-Modi aktivieren/deaktivieren

**Zugriff:**
- Über den Vitovent-Button im Dashboard
- Automatische Erkennung bei vorhandener Vitovent-Anlage

### KI-Assistent

Ein Chat unter `/assistant` beantwortet Fragen zu Ihren Daten (Live-Werte, Verbrauchshistorie, Ereignisprotokoll), rechnet Einsparungen aus, zeichnet Diagramme und ändert auf Wunsch Einstellungen (mit Bestätigung). Für Claude Desktop, Claude Code und andere MCP-Clients gibt es einen MCP-Server. Einrichtung und Benutzung: [KI-Assistent einrichten und benutzen](#ki-assistent-einrichten-und-benutzen).

### Skripte (Automatisierung)

Unter `/scripts` laufen eigene Regeln nach Zeitplan im Hintergrund, z.B. „über 18 °C Außentemperatur Warmwasser auf 50 °C“ oder „täglich um 17 Uhr Warmwasser bereiten“. Einrichtung und Benutzung: [Skripte: Automatisierung einrichten und benutzen](#skripte-automatisierung-einrichten-und-benutzen).

### Dashboard-Ansicht

Das Dashboard bietet eine übersichtliche Echtzeitansicht aller wichtigen Parameter Ihrer Heizungsanlage:

#### Anzeige und Überwachung

- Live-Anzeige von Temperaturen: Außentemperatur, Vorlauf, Rücklauf, Puffer, Primär- und Sekundärkreis
- Kompressor-Status bei Wärmepumpen: Drehzahl, Leistung, Ein-/Auslasstemperatur
- Brenner-Status bei Gasheizungen: Modulation, Betriebszustand
- Warmwasser-Informationen: Ist- und Soll-Temperatur, Betriebsmodus, Hysterese
- Heizkreis-Status: Betriebsmodus, Betriebsprogramm, Heizkurve
- Zusätzliche Sensoren: Volumenstrom, Druck, interne Pumpe, Lüfter
- Effizienz-Kennzahlen: SCOP/SPF für Heizung und Warmwasser
- Unterstützung mehrerer Geräte pro Installation (z.B. Wärmepumpe + Gasheizung)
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

Alle Änderungen werden sofort an die Viessmann API übermittelt und das Dashboard aktualisiert sich nach 2 Sekunden automatisch, um die neuen Werte anzuzeigen.

Das Dashboard ist über den entsprechenden Button in der Hauptansicht erreichbar und aktualisiert sich automatisch.

### Timeline-Visualisierung

Die Timeline zeigt grafisch die Betriebszustände Ihrer Heizungsanlage über die Zeit:

- Farbcodierte Zustände: Heizen, Warmwasser, Vorlauf, Nachlauf, Aus
- Anzeige von Dauer und Start-/Ende-Zeiten
- Berücksichtigung von Ventilstellungen (Heizen vs. Warmwasser-Bereitung)

### Event-Liste mit Filterung

- Chronologische Sortierung (neueste zuerst)
- Filterung nach Installation/Gerät
- Filterung nach Event-Typ (Status-Codes/Fehler-Codes/Aktive Events)
- Freitext-Suche über alle Event-Felder
- Zeitraum-Filter: 24 Stunden bis alle Events

### Deutsche Error-Code-Übersetzung

Automatische Übersetzung von Viessmann Status- und Fehler-Codes:

- **S-Codes (Status)**: Betriebszustände wie "Heizen", "Warmwasser-Bereitung", "Abtauung"
- **F-Codes (Fehler)**: Störungen wie Sensorfehler, Druckprobleme
- Automatische Kategorisierung und Schweregrad-Erkennung

### Sichere Credential-Speicherung

Ihre Zugangsdaten werden sicher im System-Keyring gespeichert, nicht auf der Festplatte:

- **Linux**: libsecret / gnome-keyring
- **macOS**: Keychain
- **Windows**: Credential Manager

### Event-Caching und Performance

- Events werden 5 Minuten gecacht für schnellere Ladezeiten
- Thread-safe Implementierung mit Mutex-Synchronisation
- OAuth2 Token werden pro Account gecacht
- Automatisches Token-Refresh

## KI-Assistent einrichten und benutzen

Der KI-Assistent unter `/assistant` (Link „🤖 KI-Assistent“ auf der Startseite und im Dashboard) beantwortet Fragen zu Ihrer Anlage in normaler Sprache, zum Beispiel:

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

- Für Fragen zur Historie: aktiviertes **Temperatur-Logging** und/oder **Event-Archivierung** (siehe Account-Verwaltung). Ohne Historie kann der Assistent nur Live-Werte auswerten.

> **Datenschutz:** Für die Antworten werden Ihre Fragen und die dafür abgerufenen Daten (Messwerte, Ereignisse, Geräte-IDs) an den gewählten KI-Anbieter gesendet. Wer das nicht möchte, nutzt ein lokales Modell (Ollama, LM Studio).

### Einrichtung

1. `/assistant` öffnen. Beim ersten Aufruf öffnen sich die **Einstellungen** automatisch (sonst unten links „⚙️ Einstellungen“).
2. **„+ Anbieter hinzufügen“**: Name, Base-URL und API-Key eintragen und **Speichern**.
3. Mit **„Modelle laden“** die Modelle des Anbieters abrufen und gewünschte Modelle hinzufügen (oder Modell-IDs direkt eintragen, eine pro Zeile, z.B. `anthropic/claude-sonnet-5`).
4. **Standardmodell** wählen, **Speichern**. Im Chat lässt sich das Modell oben rechts jederzeit wechseln.

![Assistent-Einstellungen](screenshot_assistant_settings.png)

Weitere Einstellungen:

| Einstellung | Bedeutung |
|---|---|
| Unterhaltungen speichern | Chats werden in der SQLite-Datenbank gespeichert und erscheinen links in der Liste. Ohne Haken bleiben sie nur bis zum Neuladen der Seite. |
| Einstellungen ändern erlauben | Der Assistent darf Einstellungen ändern (Warmwasser, Heizkurve, Betriebsart, Zeitprogramme, Skripte, …). **Jede Änderung muss im Chat bestätigt werden.** Ohne Haken gibt er nur Empfehlungen. |
| Ohne Bestätigung ausführen („YOLO-Modus“) | Änderungen werden sofort ausgeführt, ohne Rückfrage. Oben rechts erscheint dann ein rotes „⚡ Schreiben ohne Bestätigung“. Nur aktivieren, wenn Sie dem Modell vertrauen. |
| Zusätzliche Hinweise | Wird jeder Unterhaltung mitgegeben, z.B. Strompreis, Hausgröße, Heizungsart. |

API-Keys werden nie an den Browser zurückgegeben; leer gelassen bleibt der gespeicherte Key erhalten.

### Benutzung

- Frage eingeben und mit **Enter** senden (**Shift+Enter** für eine neue Zeile). Die Antwort erscheint live. Mit **Stopp** lässt sie sich abbrechen.
- Auf der Startseite des Chats stehen Beispielfragen zum Anklicken.
- **„🔧 …“-Zeilen** zeigen, welche Werkzeuge der Assistent benutzt hat. Aufklappen zeigt Argumente (z.B. die SQL-Abfrage) und Ergebnis.
- **Einstellungen ändern:** Bittet man den Assistenten um eine Änderung, liest er zuerst den aktuellen Wert und schlägt die Änderung vor. Unter der Nachricht erscheint eine gelbe Karte mit **„Ausführen“** / **„Ablehnen“**. Erst nach „Ausführen“ wird die Änderung an die Viessmann-Cloud gesendet.

![Bestätigung einer Änderung](screenshot_assistant_confirm.png)

### MCP-Server für Claude Desktop, Claude Code & Co.

Wer lieber seinen eigenen KI-Client verwendet, kann dieselben Werkzeuge über das [Model Context Protocol](https://modelcontextprotocol.io) nutzen. Dafür ist kein KI-Anbieter in ViEventLog nötig.

1. In den Assistent-Einstellungen **„MCP-Endpunkt /mcp aktivieren“** anhaken und speichern. Es wird ein Token erzeugt.
2. Optional **„Schreibende Tools auch per MCP anbieten“**. Die Bestätigung übernimmt dann der MCP-Client.
3. Den passenden Befehl aus den Einstellungen kopieren:

   **Claude Code:**
   ```bash
   claude mcp add --transport http vieventlog http://<host>:5000/mcp \
     --header "Authorization: Bearer <token>"
   ```

   **Claude Desktop** (`claude_desktop_config.json`, benötigt Node.js):
   ```json
   {
     "mcpServers": {
       "vieventlog": {
         "command": "npx",
         "args": ["-y", "mcp-remote", "http://<host>:5000/mcp",
                  "--header", "Authorization: Bearer <token>", "--allow-http"]
       }
     }
   }
   ```

Der MCP-Endpunkt ist durch sein eigenes Token geschützt und unabhängig von `BASIC_AUTH_USER`/`BASIC_AUTH_PASSWORD`. Mit „↻“ in den Einstellungen lässt sich das Token neu erzeugen; das alte wird dann ungültig.

## Skripte: Automatisierung einrichten und benutzen

Skripte sind kleine Regeln, die ViEventLog nach einem Zeitplan im Hintergrund ausführt, zum Beispiel:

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

![Skript-Editor mit Testlauf und KI-Hilfe](screenshot_scripts_editor.png)

### Voraussetzungen

- **Temperatur-Logging aktivieren** (Account-Verwaltung). Skripte lesen ihre Werte aus dem Live-Daten-Cache und der Temperatur-Historie statt selbst die Viessmann-API abzufragen. Mit aktivem Logging verursachen Skripte für das Lesen keine zusätzlichen API-Aufrufe, auch wenn sie jede Minute laufen. Ohne Logging holt ein Skript die Werte selbst, höchstens einmal pro Gerät alle 30 Minuten.
- Für `history(...)` (z.B. Mittelwerte) wird die Temperatur-Historie benötigt.

### Ein Skript anlegen

1. `/scripts` öffnen (Link „⚙️ Skripte“ auf der Startseite, im Dashboard oder im Assistenten).
2. Eine **Vorlage** wählen (Warmwasser nach Außentemperatur, Warmwasser um 17 Uhr, Warmwasser bei Sonne, PV-Überschuss aus evcc, Wartungshinweis Filter, Warnung Volumenstrom) oder ein leeres Skript.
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
5. Code anpassen und **„▶ Testlauf (ohne Aktionen)“** klicken. Das Skript läuft mit echten Werten, ändert aber nichts. Das Ergebnis zeigt, welche Aktionen **ausgeführt würden**, die Log-Ausgaben und das Ergebnis.
6. **Aktiv** anhaken und **Speichern**. Ab jetzt läuft das Skript nach Zeitplan.

Mit **„⚡ Jetzt ausführen“** wird die gespeicherte Version sofort ausgeführt, inklusive Aktionen. Im **Protokoll** stehen alle Läufe mit Fehlern oder ausgeführten Änderungen (mit Haken auch alle anderen).

### Wie Aktionen ausgeführt werden

- Eine Aktion wie `setDhwTemperature(50)` prüft zuerst den aktuellen Wert und ruft die Viessmann-API **nur auf, wenn sich etwas ändert**. Ein Skript, das jede Minute läuft, setzt den Wert also nur einmal.
- Eine identische Aktion wird innerhalb von 15 Minuten nicht wiederholt (die Cloud übernimmt neue Werte verzögert). Pro Lauf sind höchstens 10 Aktionen möglich.
- Gegen ständiges Hin- und Herschalten helfen Mittelwerte (`history(...)`) und eine Schaltlücke (siehe Beispiel oben).

### Wetter in Skripten

Skripte können die Wettervorhersage nutzen, z.B. `sunny(3)` („wird es die nächsten 3 Stunden sonnig?“), `sunnyBetween("15:00", "17:00")` („wird es heute zwischen 15 und 17 Uhr sonnig?“, auch schon früh morgens abfragbar), `forecast("temp", 24, "avg")` (Mittel der nächsten 24 Stunden), `rainy(6)` oder `dayForecast(1).max` (Höchstwert morgen). Die Daten kommen von [OpenWeatherMap](https://openweathermap.org/api) (kostenloser Plan).

1. Auf [openweathermap.org](https://openweathermap.org/api) ein kostenloses Konto anlegen und unter „API keys“ den Key kopieren. Neue Keys sind erst nach bis zu 2 Stunden aktiv.
2. Auf der Skript-Seite links unten **„🌤️ Wetter“** öffnen, API-Key, **PLZ oder Ort** und **Land** (z.B. `DE`) eintragen und **„Speichern & abrufen“** klicken. Der Dialog zeigt dann das aktuelle Wetter und die Vorhersage für die nächsten Tage.

ViEventLog ruft das Wetter im Hintergrund ab (Standard stündlich, je Abruf 2 API-Aufrufe, also 48 pro Tag). Skripte und der KI-Assistent (Tool `get_weather`) lesen nur aus diesem Cache und verursachen keine weiteren Aufrufe, auch wenn sie jede Minute laufen.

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

Skripte können eigene Hinweise dauerhaft oberhalb von Event-Log und Dashboard anzeigen, z.B. wenn der Volumenstrom schleichend sinkt, weil sich der Filter der Außeneinheit zusetzt. Die Überwachungslogik steckt im Skript, ViEventLog speichert und zeigt die Hinweise an, auch nach einem Neustart.

- `setWarning(id, message, level)` zeigt einen Hinweis an oder aktualisiert ihn. Mit derselben `id` bleibt es bei einem Hinweis, auch wenn das Skript jede Stunde läuft. `level`: `"info"`, `"maintenance"` (Wartung), `"warning"` (Standard) oder `"error"` (Störung).
- `clearWarning(id)` entfernt den Hinweis wieder, sobald die Werte normal sind.
- Mit **✕** im Banner lässt sich ein Hinweis ausblenden. Er erscheint erst wieder, wenn das Skript ihn entfernt und später erneut setzt.

```
// Wartungshinweis Filter (Zeitplan 0 * * * *, benötigt Temperatur-Logging)
let ref = 1400; // Volumenstrom in l/h bei sauberem Filter
let flow = history("volumetric_flow", 1440, "max");
let drop = flow == nil ? 0 : (1 - flow / ref) * 100;
if drop >= 25 {
  setWarning("filter", "Der Volumenstrom ist gegenüber dem Referenzwert um " + string(round(drop)) +
    " % gesunken. Bitte Filter der Außeneinheit und Hydraulik prüfen.", "maintenance")
} else if drop < 15 {
  clearWarning("filter")
} else {
  false
}
```

Die Vorlage **„🔧 Wartungshinweis Filter“** auf der Skript-Seite enthält dieses Beispiel.

### KI-Hilfe im Editor

Im Bereich **„🤖 KI-Hilfe zu diesem Skript“** (benötigt einen eingerichteten KI-Anbieter, siehe oben):

- **💡 Erklären** – beschreibt in einfachen Worten, was das Skript macht, wann es läuft und was es ändert
- **🔍 Prüfen & testen** – sucht Fehler und Risiken und macht einen Testlauf
- **✨ Verbessern** – schlägt eine robustere Version vor
- eigene Fragen oder Änderungswünsche, z.B. „nur am Wochenende“

Vorgeschlagener Code lässt sich mit **„↳ In Editor übernehmen“** übernehmen. Die KI-Hilfe kann nichts speichern oder ausführen; das bleibt Ihnen überlassen.

Alternativ schreibt der KI-Assistent ganze Skripte: „Erstelle ein Skript, das bei über 18 °C Außentemperatur das Warmwasser auf 50 °C stellt.“ Er liest die Dokumentation, testet das Skript und speichert es nach Ihrer Bestätigung.

### Dokumentation aller Funktionen

Alle Funktionen (Werte, Wetter, Externe Daten, Zeit, Variablen, Hinweise, Aktionen), die Syntax und weitere Beispiele stehen in [docs/SCRIPTS.md](docs/SCRIPTS.md) und im Editor unter **„📖 Dokumentation“**.

![Skript-Dokumentation](screenshot_scripts_docs.png)

## API Endpoints

### Hauptseiten

- `GET /` - Web UI (Event-Viewer)
- `GET /login` - Login-Seite
- `GET /accounts` - Account-Verwaltung
- `GET /dashboard` - Dashboard-Ansicht mit Live-Daten
- `GET /assistant` - KI-Assistent
- `GET /scripts` - Skripte (Automatisierung)

### API

#### Events und Status
- `GET /api/events?days=7` - Events abrufen (Parameter: 1, 7, 14, 30 oder 365 für "Alle")
- `GET /api/status` - Verbindungsstatus und Account-Info
- `GET /api/devices` - Geräteliste gruppiert nach Installation
- `GET /api/features?installationId=XXX&gatewaySerial=YYY&deviceId=0&refresh=true` - Feature-Daten für Dashboard

#### Account-Verwaltung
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
- **Frontend**: Vanilla JavaScript, keine externen Frameworks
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

- Überprüfen Sie, ob mindestens ein Account aktiviert ist (Account-Verwaltung)
- Stellen Sie sicher, dass Ihre Viessmann-Anlage Events generiert hat
- Prüfen Sie den Zeitraum-Filter (Standard: "Alle")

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
- Prüfen Sie die Environment Variables mit `docker inspect vieventlog`
- Stellen Sie sicher, dass mindestens `VICARE_EMAIL`, `VICARE_PASSWORD` und `VICARE_CLIENT_ID` gesetzt sind
- Logs prüfen: `docker logs vieventlog`

**Problem:** "Authentication failed" beim Start

**Lösung:**
- Verifizieren Sie Ihre Credentials in der ViCare App
- Prüfen Sie die Client ID im Developer Portal
- Stellen Sie sicher, dass die Redirect URI korrekt ist: `vicare://oauth-callback/everest`

### Container-Image nicht gefunden

Stellen Sie sicher, dass Sie den korrekten Image-Namen verwenden:
```bash
# Richtig
docker pull ghcr.io/mschneider82/vieventlog:latest

# Falsch (ohne ghcr.io)
docker pull mschneider82/vieventlog:latest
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

## Danksagung

Die Kältekreislauf-Visualisierung im Dashboard verwendet Grafiken aus dem Projekt [iob.vis.vitocal250](https://github.com/MyHomeMyData/iob.vis.vitocal250) von MyHomeMyData. Vielen Dank für die ausgezeichnete Visualisierung des Viessmann Wärmepumpen-Kältekreislaufs!

## Haftungsausschluss

Diese Software wird "wie besehen" ohne jegliche Garantie bereitgestellt. Die Nutzung erfolgt auf eigenes Risiko. Der Autor übernimmt keine Haftung für Schäden, die durch die Nutzung dieser Software entstehen.

Diese Software ist nicht offiziell von Viessmann unterstützt. Sie verwendet die öffentliche Viessmann Developer API gemäß den Nutzungsbedingungen.