#!/bin/bash
set -e

# Service stoppen vor Deinstallation. Bei einem Upgrade ("upgrade") läuft er weiter,
# postinstall startet ihn danach neu (#309)
if [ "$1" = "remove" ] || [ "$1" = "deconfigure" ]; then
    if [ -d /run/systemd/system ] && systemctl is-active --quiet vicockpit.service; then
        systemctl stop vicockpit.service >/dev/null 2>&1 || true
    fi
fi

# Der Autostart bleibt beim Entfernen erhalten (wie bei Debian üblich): Nach einer
# Neuinstallation läuft der Dienst wieder. Erst purge entfernt ihn (postremove, #309)

exit 0
