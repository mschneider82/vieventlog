#!/bin/bash
set -e

# Systemd daemon reload
if [ -d /run/systemd/system ]; then
    systemctl daemon-reload >/dev/null 2>&1 || true
fi

# Bei purge: User und Daten entfernen
if [ "$1" = "purge" ]; then
    if getent passwd vicockpit >/dev/null; then
        userdel vicockpit >/dev/null 2>&1 || true
    fi

    if [ -d /var/lib/vicockpit ]; then
        rm -rf /var/lib/vicockpit
    fi

    # Link left at the old ViEventLog path when the data was taken over
    if [ -L /var/lib/vieventlog ] && [ "$(readlink /var/lib/vieventlog)" = /var/lib/vicockpit ]; then
        rm -f /var/lib/vieventlog
    fi

    echo "ViCockpit wurde vollständig entfernt (inkl. Konfiguration und Daten)."
fi

exit 0
