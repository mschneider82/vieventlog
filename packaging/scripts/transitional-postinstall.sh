#!/bin/sh
set -e

# ViEventLog is now ViCockpit. This empty package only pulls in the package vicockpit,
# which takes over data and settings of an existing installation (see its postinstall).
# It must never touch the data: it may be purged at any time.

if [ -d /run/systemd/system ]; then
    systemctl disable vieventlog.service >/dev/null 2>&1 || true
    rm -f /etc/systemd/system/multi-user.target.wants/vieventlog.service
    systemctl daemon-reload >/dev/null 2>&1 || true
fi

if [ "$1" = "configure" ]; then
    echo ""
    echo "ViEventLog heißt jetzt ViCockpit: Dienst vicockpit, Einstellungen /etc/default/vicockpit,"
    echo "Daten /var/lib/vicockpit. Dieses Übergangspaket kann entfernt werden: sudo apt remove vieventlog"
    echo ""
fi

exit 0
