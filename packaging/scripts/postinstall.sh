#!/bin/bash
set -e

DATA_DIR=/var/lib/vicockpit
CONFIG=/etc/default/vicockpit

# ViCockpit was called ViEventLog up to 0.0.243 (package, user, service and paths "vieventlog").
OLD_DATA_DIR=/var/lib/vieventlog
OLD_CONFIG=/etc/default/vieventlog
OLD_WANTS=/etc/systemd/system/multi-user.target.wants/vieventlog.service

have_systemd() { [ -d /run/systemd/system ]; }

# Settings that are switched on in a defaults file, apart from the config directory
active_settings() {
    grep -E '^[[:space:]]*[A-Za-z_][A-Za-z0-9_]*=' "$1" 2>/dev/null | grep -vE '^[[:space:]]*VICARE_CONFIG_DIR=' || true
}

# System user vicockpit
if ! getent passwd vicockpit >/dev/null; then
    useradd --system --home-dir "$DATA_DIR" --no-create-home \
            --shell /usr/sbin/nologin --comment "ViCockpit" \
            --user-group vicockpit
fi

# Take over an installation of ViEventLog on the first installation of ViCockpit: move its
# data, copy its settings. Only into an empty data directory and an unchanged defaults file,
# so it never overwrites anything.
fresh=
if [ "$1" = "configure" ] && [ -z "$2" ]; then
    fresh=1
fi

migrated=
if [ -n "$fresh" ] && [ -d "$OLD_DATA_DIR" ] && [ ! -L "$OLD_DATA_DIR" ] && [ -z "$(ls -A "$DATA_DIR" 2>/dev/null)" ]; then
    if have_systemd && systemctl is-active --quiet vieventlog.service; then
        systemctl stop vieventlog.service >/dev/null 2>&1 || true
    fi
    if rmdir "$DATA_DIR" 2>/dev/null || [ ! -e "$DATA_DIR" ]; then
        mv "$OLD_DATA_DIR" "$DATA_DIR"
        # The old path keeps working for own scripts and backups
        ln -s "$DATA_DIR" "$OLD_DATA_DIR"
        migrated=1
    fi
fi

if [ -n "$fresh" ] && [ -f "$OLD_CONFIG" ] && [ -n "$(active_settings "$OLD_CONFIG")" ] && [ -z "$(active_settings "$CONFIG")" ]; then
    tmp="$CONFIG.vicockpit-tmp"
    {
        echo "# Übernommen aus $OLD_CONFIG (ViEventLog) bei der Installation von ViCockpit"
        sed -e 's#/var/lib/vieventlog#/var/lib/vicockpit#g' \
            -e 's#systemctl restart vieventlog#systemctl restart vicockpit#g' \
            -e 's#ViEventLog#ViCockpit#g' "$OLD_CONFIG"
    } > "$tmp"
    chmod --reference="$OLD_CONFIG" "$tmp" 2>/dev/null || chmod 640 "$tmp"
    mv "$tmp" "$CONFIG"
    migrated=1
fi

if [ -n "$migrated" ] && have_systemd; then
    systemctl disable vieventlog.service >/dev/null 2>&1 || true
    rm -f "$OLD_WANTS"
fi

# Data directory with the right owner
mkdir -p "$DATA_DIR"
if [ -n "$migrated" ]; then
    chown -R vicockpit:vicockpit "$DATA_DIR"
else
    chown vicockpit:vicockpit "$DATA_DIR"
fi
chmod 750 "$DATA_DIR"

if have_systemd; then
    systemctl daemon-reload >/dev/null 2>&1 || true
fi

if [ "$1" = "configure" ] && [ -z "$2" ]; then
    # New installation
    have_systemd && systemctl enable vicockpit.service >/dev/null 2>&1 || true
    echo ""
    if [ -n "$migrated" ]; then
        state="bitte starten: sudo systemctl start vicockpit"
        if have_systemd; then
            systemctl start vicockpit.service >/dev/null 2>&1 || true
            systemctl is-active --quiet vicockpit.service && state="läuft"
        fi
        echo "ViCockpit hat die Installation von ViEventLog übernommen:"
        echo "  Daten:         $OLD_DATA_DIR -> $DATA_DIR"
        echo "  Einstellungen: $OLD_CONFIG -> $CONFIG"
        echo "  Dienst:        vicockpit ($state)"
    else
        echo "ViCockpit wurde erfolgreich installiert!"
        echo ""
        echo "Nächste Schritte:"
        echo "  1. Konfiguration bearbeiten: sudo nano $CONFIG"
        echo "  2. Service starten: sudo systemctl start vicockpit"
        echo "  3. Status prüfen: sudo systemctl status vicockpit"
        echo "  4. Logs anzeigen: sudo journalctl -u vicockpit -f"
    fi
    echo ""
    echo "Web-Interface: http://localhost:5000"
    echo ""
elif [ "$1" = "configure" ] && [ -n "$2" ]; then
    # Upgrade: restart if running or enabled. Packages up to 0.2.8 stop the service before
    # the upgrade, so "running" alone left it stopped (#309)
    if have_systemd && { systemctl is-active --quiet vicockpit.service || systemctl is-enabled --quiet vicockpit.service; }; then
        systemctl restart vicockpit.service >/dev/null 2>&1 || true
        echo "ViCockpit wurde aktualisiert und neu gestartet."
    fi
fi

exit 0
