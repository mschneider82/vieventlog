// Dashboard Render - Zigbee Views
// Rendering functions for SmartClimate/Zigbee devices: radiator thermostat, climate sensor,
// floor heating thermostat, repeater. Built from the helpers in dashboard-ui.js.

        // Value of a property of a feature with several properties, e.g. value.position.value
        function zigbeeProperty(feature, property) {
            const data = feature && feature.value;
            return data && data[property] ? data[property] : null;
        }

        // Share with a bar in front; tone: 'ok' | 'warn' | 'error' | ''
        function zigbeeLevel(value, unit, tone) {
            return `<span class="hz-level">${uiMeter(value, tone)}<span>${formatNum(value, 0)} ${formatUnit(unit) || '%'}</span></span>`;
        }

        // Link quality as a line of a key and value list, '' if the device does not report it
        function zigbeeLinkQuality(kf, label) {
            const strength = zigbeeProperty(kf.zigbeeLqi, 'strength');
            if (!strength || typeof strength.value !== 'number') return '';
            const tone = strength.value >= 70 ? 'ok' : strength.value >= 40 ? 'warn' : 'error';
            return uiKv(label, zigbeeLevel(strength.value, strength.unit, tone));
        }

        // Device header and the cards of a view in the card grid
        function zigbeeView(deviceInfo, kf, cards) {
            return renderDeviceHeader(deviceInfo, kf) + `<div class="vc-grid">${cards}</div>`;
        }

        function renderThermostatView(kf, deviceInfo) {
            // Room temperature
            let readouts = '';
            if (kf.deviceTemperature && isValidNumericValue(kf.deviceTemperature)) {
                readouts += uiReadout('Ist-Temperatur', formatNum(kf.deviceTemperature.value), formatUnit(kf.deviceTemperature.unit) || '°C');
            }
            if (kf.trvTemperature && isValidNumericValue(kf.trvTemperature)) {
                readouts += uiReadout('Soll-Temperatur', formatNum(kf.trvTemperature.value), formatUnit(kf.trvTemperature.unit) || '°C', { setpoint: true });
            }

            let valve = '';
            const position = zigbeeProperty(kf.trvValvePosition, 'position');
            if (position && typeof position.value === 'number') {
                valve = uiKvList(
                    uiKv('Ventil', uiState(position.value > 0, 'Offen', 'Geschlossen')) +
                    uiKv('Ventilstellung', zigbeeLevel(position.value, position.unit, 'accent'))
                );
            }

            // Settings & status
            let status = '';
            const lock = zigbeeProperty(kf.trvChildLock, 'status');
            if (lock) {
                status += uiKv('Kindersicherung', uiState(lock.value === 'active'));
            }
            const mounting = zigbeeProperty(kf.trvMountingMode, 'active');
            if (mounting && mounting.value !== undefined) {
                status += uiKv('Montagemodus', uiState(mounting.value, 'Aktiv', 'Inaktiv'));
            }

            return zigbeeView(deviceInfo, kf,
                uiCard('Raumtemperatur', `
                    ${readouts ? `<div class="vc-readouts">${readouts}</div>` : ''}
                    ${valve}
                    ${readouts || valve ? '' : '<p class="hz-nodata">Keine Messwerte</p>'}
                `, { icon: 'thermometer' }) +
                uiCard('Einstellungen & Status', status ? uiKvList(status) : '<p class="hz-nodata">Keine Angaben</p>', { icon: 'settings' }) +
                renderZigbeeDeviceInfo(kf)
            );
        }

        function renderClimateSensorView(kf, deviceInfo) {
            let readouts = '';
            if (kf.deviceTemperature && isValidNumericValue(kf.deviceTemperature)) {
                readouts += uiReadout('Temperatur', formatNum(kf.deviceTemperature.value), formatUnit(kf.deviceTemperature.unit) || '°C');
            }
            if (kf.deviceHumidity && isValidNumericValue(kf.deviceHumidity)) {
                readouts += uiReadout('Luftfeuchtigkeit', formatNum(kf.deviceHumidity.value), formatUnit(kf.deviceHumidity.unit) || '%');
            }

            return zigbeeView(deviceInfo, kf,
                uiCard('Sensordaten',
                    readouts ? `<div class="vc-readouts">${readouts}</div>` : '<p class="hz-nodata">Keine Messwerte</p>',
                    { icon: 'pulse' }) +
                renderZigbeeDeviceInfo(kf)
            );
        }

        function renderFloorHeatingView(kf, deviceInfo) {
            let modeChip = '';
            if (kf.fhtOperatingMode && kf.fhtOperatingMode.value) {
                const mode = kf.fhtOperatingMode.value;
                const modeText = mode === 'heating' ? 'Heizen' :
                                 mode === 'cooling' ? 'Kühlen' :
                                 mode === 'heatingCooling' ? 'Heizen/Kühlen' :
                                 'Standby';
                modeChip = modeText === 'Standby' ? uiChip(modeText) : uiChip(`${uiLamp('on')}${modeText}`, 'ok');
            }

            let rows = '';
            if (kf.fhtSupplyTemp && isValidNumericValue(kf.fhtSupplyTemp)) {
                rows += uiKv('Vorlauftemperatur', `${formatNum(kf.fhtSupplyTemp.value)} ${formatUnit(kf.fhtSupplyTemp.unit) || '°C'}`);
            }
            const heating = zigbeeProperty(kf.fhtHeatingActive, 'active');
            if (heating && heating.value !== undefined) {
                rows += uiKv('Heizen', uiState(heating.value, 'Aktiv', 'Inaktiv'));
            }
            const cooling = zigbeeProperty(kf.fhtCoolingActive, 'active');
            if (cooling && cooling.value !== undefined) {
                rows += uiKv('Kühlen', uiState(cooling.value, 'Aktiv', 'Inaktiv'));
            }

            return zigbeeView(deviceInfo, kf,
                uiCard('Betriebsmodus', rows ? uiKvList(rows) : '<p class="hz-nodata">Keine Angaben</p>', { icon: 'heating', actions: modeChip }) +
                renderZigbeeDeviceInfo(kf)
            );
        }

        function renderRepeaterView(kf, deviceInfo) {
            return zigbeeView(deviceInfo, kf,
                uiCard('Netzwerk-Informationen', uiKvList(
                    zigbeeLinkQuality(kf, 'Link Quality Indicator') +
                    uiKv('Gerätetyp', 'Zigbee Repeater')
                ), { icon: 'wifi' })
            );
        }

        // Battery and link quality. Returns a card for the card grid, '' if the device reports neither
        function renderZigbeeDeviceInfo(kf) {
            if (!kf.deviceBattery && !kf.zigbeeLqi) return '';

            let rows = '';
            const level = zigbeeProperty(kf.deviceBattery, 'level');
            if (level && typeof level.value === 'number') {
                const tone = level.value >= 70 ? 'ok' : level.value >= 30 ? 'warn' : 'error';
                rows += uiKv('Batteriestand', zigbeeLevel(level.value, level.unit, tone));
            }
            rows += zigbeeLinkQuality(kf, 'Link Quality');

            return uiCard('Geräteinformationen', rows ? uiKvList(rows) : '<p class="hz-nodata">Keine Angaben</p>', { icon: 'battery' });
        }
