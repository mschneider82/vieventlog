        async function showDebugDevices() {
            try {
                const params = new URLSearchParams();
                if (!showAllDevices) params.append('onlyUnknown', 'true');

                const response = await fetch('/api/debug/devices?' + params.toString());
                if (!response.ok) {
                    throw new Error('API Fehler: ' + response.status);
                }

                const data = await response.json();
                currentDebugData = data;
                renderDebugModal(data);

            } catch (error) {
                const message = 'Fehler beim Laden der Debug-Daten: ' + error.message;
                // With the dialog open the page error would sit behind it: show it in the dialog instead
                const openBody = document.querySelector('#debugModal .vc-dialog__body');
                if (openBody) {
                    openBody.querySelector('.hz-diag__error')?.remove();
                    openBody.insertAdjacentHTML('afterbegin',
                        `<div class="vc-alert hz-diag__error" data-tone="error">${uiIcon('alert')}<span>${escapeHtml(message)}</span></div>`);
                } else {
                    showError(message);
                }
            }
        }

        // Builds the content of the diagnosis dialog. While the dialog is open it is only refilled,
        // so that it neither flickers nor loses its scroll position.
        function renderDebugModal(data) {
            let devicesHtml = '';
            for (let i = 0; i < data.devices.length; i++) {
                const device = data.devices[i];
                const deviceKey = `${device.installationId}_${device.gatewaySerial}_${device.deviceId}`;
                const hasFeatures = deviceFeatures[deviceKey];

                let featuresHtml = '';
                if (hasFeatures) {
                    if (hasFeatures.error) {
                        featuresHtml = `
                            <div class="vc-alert" data-tone="error">
                                ${uiIcon('alert')}<div>Fehler beim Laden der Features: ${escapeHtml(hasFeatures.error)}</div>
                            </div>
                        `;
                    } else if (hasFeatures.features && hasFeatures.features.length > 0) {
                        featuresHtml = `
                            <div class="hz-diag__features">
                                <div class="vc-label">Features (${hasFeatures.features.length})</div>
                                <div class="hz-diag__featurelist">
                                    ${hasFeatures.features.map(f => {
                                        const value = f.properties && f.properties.value ? JSON.stringify(f.properties.value) : '';
                                        return `
                                            <div class="hz-diag__feature">
                                                <span class="hz-diag__name">${escapeHtml(f.feature)}</span>
                                                ${value ? `<span class="hz-diag__value">${escapeHtml(value.substring(0, 100))}${value.length > 100 ? ' …' : ''}</span>` : ''}
                                            </div>
                                        `;
                                    }).join('')}
                                </div>
                            </div>
                        `;
                    } else {
                        featuresHtml = `<p class="hz-diag__none">Keine Features gefunden</p>`;
                    }
                }

                devicesHtml += `
                    <div class="hz-diag__device">
                        <div class="hz-diag__head">
                            ${uiChip(escapeHtml(device.deviceType), 'accent')}
                            <span class="hz-diag__model">${escapeHtml(device.modelId)}</span>
                        </div>
                        ${uiKvList(
                            uiKv('Installation', escapeHtml(device.installationDesc || device.installationId)) +
                            uiKv('Geräte-ID', `<span class="vc-mono">${escapeHtml(device.deviceId)}</span>`) +
                            uiKv('Gateway', `<span class="vc-mono">${escapeHtml(device.gatewaySerial)}</span>`) +
                            (device.accountName ? uiKv('Account', escapeHtml(device.accountName)) : '')
                        )}
                        ${featuresHtml}
                        <div class="hz-diag__actions">
                            <button type="button" class="vc-btn vc-btn--sm${hasFeatures ? ' is-done' : ''}" onclick="loadDeviceFeatures('${deviceKey}', ${i}, this)">
                                ${uiIcon(hasFeatures ? 'check' : 'download')}<span>${hasFeatures ? 'Features geladen' : 'Features laden'}</span>
                            </button>
                            <button type="button" class="vc-btn vc-btn--sm" onclick="copyDeviceJson(${i}, this)">
                                ${uiIcon('copy')}<span>JSON kopieren</span>
                            </button>
                            <button type="button" class="vc-btn vc-btn--sm" onclick="downloadDeviceJson(${i}, this)">
                                ${uiIcon('download')}<span>JSON herunterladen</span>
                            </button>
                        </div>
                    </div>
                `;
            }

            const body = `
                <div class="hz-diag__bar">
                    <div class="vc-readouts">
                        ${uiReadout('Angezeigte Geräte', data.totalDevices, '', { size: 'sm' })}
                        ${uiReadout('Unbekannte Geräte', data.unknownDevices, '', { size: 'sm' })}
                    </div>
                    <div class="hz-diag__switches">
                        <button type="button" class="vc-btn vc-btn--sm" onclick="toggleAllDevices()">
                            ${uiIcon('filter')}<span>${showAllDevices ? 'Nur unbekannte Geräte' : 'Alle Geräte anzeigen'}</span>
                        </button>
                        <button type="button" class="vc-btn vc-btn--sm" onclick="toggleJsonView()">
                            ${uiIcon(showJsonView ? 'events' : 'scripts')}<span>${showJsonView ? 'Liste anzeigen' : 'JSON anzeigen'}</span>
                        </button>
                    </div>
                </div>
                <p class="hz-diag__hint">Unter jedem Gerät lassen sich seine Features laden und das Gerät als JSON kopieren oder herunterladen.</p>
                <div id="debugDeviceList" class="hz-diag__list"${showJsonView ? ' hidden' : ''}>
                    ${devicesHtml || '<div class="vc-empty">Keine Geräte gefunden</div>'}
                </div>
                <pre id="debugJsonView" class="vc-code hz-diag__json"${showJsonView ? '' : ' hidden'}>${escapeHtml(JSON.stringify(data, null, 2))}</pre>
            `;

            const open = document.getElementById('debugModal');
            if (open) {
                const bodyElement = open.querySelector('.vc-dialog__body');
                const scrollTop = bodyElement.scrollTop;
                bodyElement.innerHTML = body;
                bodyElement.scrollTop = scrollTop;
                return;
            }

            uiDialog({
                id: 'debugModal',
                size: 'wide',
                title: 'Diagnose',
                sub: 'Geräte der Anlage mit ihren Rohdaten',
                body
            });
        }

        function toggleAllDevices() {
            showAllDevices = !showAllDevices;
            showDebugDevices();
        }

        function toggleJsonView() {
            showJsonView = !showJsonView;
            renderDebugModal(currentDebugData);
        }

        async function loadDeviceFeatures(deviceKey, deviceIndex, btn) {
            const device = currentDebugData.devices[deviceIndex];

            // Show loading indicator
            if (btn) {
                btn.disabled = true;
                btn.querySelector('span').textContent = 'Laden …';
            }

            try {
                const response = await fetch(`/api/features?installationId=${device.installationId}&gatewaySerial=${device.gatewaySerial}&deviceId=${device.deviceId}`);
                if (!response.ok) {
                    throw new Error('API Fehler: ' + response.status);
                }

                const features = await response.json();

                // Store features for this device
                deviceFeatures[deviceKey] = {
                    features: features.rawFeatures || []
                };
            } catch (error) {
                deviceFeatures[deviceKey] = {
                    error: error.message
                };
            }

            // Re-render to show the features
            renderDebugModal(currentDebugData);
        }

        // A device as JSON, with its features if they have been loaded
        function debugDeviceJson(deviceIndex) {
            const device = currentDebugData.devices[deviceIndex];
            const deviceKey = `${device.installationId}_${device.gatewaySerial}_${device.deviceId}`;

            const deviceData = { ...device };
            if (deviceFeatures[deviceKey]) {
                if (deviceFeatures[deviceKey].features) {
                    deviceData.features = deviceFeatures[deviceKey].features;
                }
                if (deviceFeatures[deviceKey].error) {
                    deviceData.featuresError = deviceFeatures[deviceKey].error;
                }
            }

            return JSON.stringify(deviceData, null, 2);
        }

        // Shows for two seconds that a button has done its work
        function flashDebugButton(btn, text) {
            if (!btn) return;
            const label = btn.querySelector('span');
            const originalText = label.textContent;
            label.textContent = text;
            btn.classList.add('is-done');
            setTimeout(() => {
                label.textContent = originalText;
                btn.classList.remove('is-done');
            }, 2000);
        }

        async function copyDeviceJson(deviceIndex, btn) {
            try {
                await navigator.clipboard.writeText(debugDeviceJson(deviceIndex));
                flashDebugButton(btn, 'Kopiert');
            } catch (err) {
                showError('Fehler beim Kopieren: ' + err.message);
            }
        }

        function downloadDeviceJson(deviceIndex, btn) {
            const device = currentDebugData.devices[deviceIndex];
            const blob = new Blob([debugDeviceJson(deviceIndex)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;

            // Create filename from device info
            const filename = `vicare-device-${device.deviceType}-${device.modelId.replace(/[^a-zA-Z0-9]/g, '_')}-${device.deviceId}.json`;
            a.download = filename;

            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            flashDebugButton(btn, 'Heruntergeladen');
        }

        // --- Device Settings Modal ---

        window.deviceSettingsCache = {}; // Cache for device settings

        async function loadDeviceSettings(installationId, deviceId) {
            // Get account from current device
            const accountId = window.currentDeviceInfo?.accountId;
            if (!accountId) {
                console.log('No accountId available for device settings');
                return;
            }

            try {
                const response = await fetch(`/api/device-settings/get?accountId=${encodeURIComponent(accountId)}&installationId=${encodeURIComponent(installationId)}&deviceId=${encodeURIComponent(deviceId)}`);
                const data = await response.json();

                if (data.success) {
                    const deviceKey = `${installationId}_${deviceId}`;
                    window.deviceSettingsCache[deviceKey] = {
                        min: data.compressorRpmMin || 0,
                        max: data.compressorRpmMax || 0,
                        powerCorrectionFactor: data.compressorPowerCorrectionFactor || 1.0,
                        electricityPrice: data.electricityPrice || 0.30,
                        useAirIntakeTemperatureLabel: data.useAirIntakeTemperatureLabel, // null = auto-detect, true/false = override
                        hasHotWaterBuffer: data.hasHotWaterBuffer, // true = secundär , false = Heizkreis
                        cyclesperdaystart: data.cyclesperdaystart,
                        showCyclesPerDay: data.showCyclesPerDay,
                        showRefrigerantVisual: data.showRefrigerantVisual !== undefined ? data.showRefrigerantVisual : true,
                        useOtherRefrigerantPic: data.useOtherRefrigerantPic !== undefined ? data.useOtherRefrigerantPic : false,
                        plantSchema: data.plantSchema || '',
                        showDhwSchedule: data.showDhwSchedule !== undefined ? data.showDhwSchedule : true,
                        showCirculationSchedule: data.showCirculationSchedule !== undefined ? data.showCirculationSchedule : true,
                        showApiConsumption: data.showApiConsumption !== undefined ? data.showApiConsumption : true,
                        speedFactor: data.compressorSpeedFactor || 1.0
                    };
                }
            } catch (error) {
                console.error('Error loading device settings:', error);
            }
        }

        async function openDeviceSettingsModal(installationId, deviceId) {
            // Get account from current device
            const accountId = window.currentDeviceInfo?.accountId;
            if (!accountId) {
                uiToast('Kein Account für dieses Gerät verfügbar', 'error');
                return;
            }

            // Load current settings
            try {
                const response = await fetch(`/api/device-settings/get?accountId=${encodeURIComponent(accountId)}&installationId=${encodeURIComponent(installationId)}&deviceId=${encodeURIComponent(deviceId)}`);
                const data = await response.json();

                if (!data.success) {
                    console.error('Failed to load settings:', data.error);
                }

                showDeviceSettingsModal(installationId, deviceId, data.compressorRpmMin || 0, data.compressorRpmMax || 0, data.compressorPowerCorrectionFactor || 1.0, 
										data.electricityPrice || 0.30, 	data.useAirIntakeTemperatureLabel, data.hasHotWaterBuffer, data.cyclesperdaystart, 
										data.showCyclesPerDay, data.showRefrigerantVisual, data.useOtherRefrigerantPic || false,
										data.showDhwSchedule, data.showCirculationSchedule, data.plantSchema || '', data.showApiConsumption,
										data.compressorSpeedFactor || 1.0);
            } catch (error) {
                console.error('Error loading device settings:', error);
                showDeviceSettingsModal(installationId, deviceId, 0, 0, 1.0, 0.30, null, null, null, false, true, false, true, true, '', true, 1.0);
            }
        }

        function showDeviceSettingsModal(installationId, deviceId, currentMin, currentMax, correctionFactor,
					electricityPrice, useAirIntakeTemperatureLabel, hasHotWaterBuffer, cyclesperdaystart,
					showCyclesPerDay, showRefrigerantVisual, useOtherRefrigerantPic, showDhwSchedule, showCirculationSchedule, plantSchema,
					showApiConsumption, speedFactor = 1.0) {
            // Determine radio button state for temperature label
            let radioState = 'auto'; // default
            if (useAirIntakeTemperatureLabel === true) {
                radioState = 'air';
            } else if (useAirIntakeTemperatureLabel === false) {
                radioState = 'primary';
            }

            // Determine radio button state for spreizung and COP
            const spreizungState = hasHotWaterBuffer === true ? 'ODU' : 'IDU';

            // Format cyclesperdaystart for the date picker
            let cyclestart = "2025-01-01";
            if (cyclesperdaystart != null && !isNaN(cyclesperdaystart)) {
                const date = new Date(cyclesperdaystart * 1000);
                const year = date.getFullYear();
                const month = String(date.getMonth() + 1).padStart(2, '0');
                const day = String(date.getDate()).padStart(2, '0');
                cyclestart = `${year}-${month}-${day}`;
            }

            // Switch states: cycles follow the start date if never set, the others default to on
            const toggleChecked = showCyclesPerDay !== undefined ? showCyclesPerDay : (cyclesperdaystart != null);
            const refrigerantToggleChecked = showRefrigerantVisual !== undefined ? showRefrigerantVisual : true;

            // Plant diagram: the types that fit the device; "Automatisch" names what the data show.
            // The former switch "Sole statt Außenluft" (useOtherRefrigerantPic) appears as the brine type.
            const plantKf = window.currentKeyFeatures || {};
            const plantKind = typeof plantDeviceKind === 'function' ? plantDeviceKind(plantKf) : null;
            const detectedSchema = typeof detectPlantSchema === 'function' ? detectPlantSchema(plantKf, {}) : null;
            const schemaTypes = typeof PLANT_SCHEMAS === 'undefined' ? []
                : plantKind === 'boiler' ? ['gas']
                : plantKind === 'heatpump' ? ['air', 'brine', 'hybrid-air', 'hybrid-brine']
                : Object.keys(PLANT_SCHEMAS);
            let selectedSchema = plantSchema && schemaTypes.includes(plantSchema) ? plantSchema : '';
            if (!selectedSchema && useOtherRefrigerantPic && plantKind !== 'boiler') {
                selectedSchema = detectedSchema && detectedSchema.startsWith('hybrid') ? 'hybrid-brine' : 'brine';
            }
            const schemaOptions = [`<option value=""${selectedSchema === '' ? ' selected' : ''}>Automatisch${detectedSchema ? ': ' + PLANT_SCHEMAS[detectedSchema] : ''}</option>`]
                .concat(schemaTypes.map(type => `<option value="${type}"${selectedSchema === type ? ' selected' : ''}>${PLANT_SCHEMAS[type]}</option>`))
                .join('');
            const dhwScheduleToggleChecked = showDhwSchedule !== undefined ? showDhwSchedule : true;
            const circulationScheduleToggleChecked = showCirculationSchedule !== undefined ? showCirculationSchedule : true;
            const apiConsumptionToggleChecked = showApiConsumption !== undefined ? showApiConsumption : true;

            const radio = (id, name, value, checked, label) =>
                `<label class="vc-check"><input type="radio" id="${id}" name="${name}" value="${value}"${checked ? ' checked' : ''}><span>${label}</span></label>`;
            const group = (title, content) =>
                `<section class="hz-form__group"><h3 class="hz-form__title">${title}</h3>${content}</section>`;

            closeDeviceSettingsModal();
            uiDialog({
                id: 'deviceSettingsModal',
                title: 'Geräteeinstellungen',
                sub: `Gerät ${escapeHtml(deviceId)}`,
                body: `
                    <div class="hz-form">
                        <div class="vc-alert" data-tone="error" id="deviceSettingsError" role="alert" hidden></div>

                        ${group('Kompressor', `
                            <div class="vc-fields">
                                ${uiField('Drehzahl Minimum (U/min)', `<input type="number" class="vc-input" id="rpmMin" value="${currentMin}">`)}
                                ${uiField('Drehzahl Maximum (U/min)', `<input type="number" class="vc-input" id="rpmMax" value="${currentMax}">`)}
                            </div>
                            ${uiField('Drehzahlfaktor',
                                `<input type="number" class="vc-input" id="speedFactor" value="${speedFactor.toFixed(2)}" step="0.01" min="0.10" max="10.00">`,
                                'Für die angezeigte Drehzahl (U/min = gemeldete U/s × 60 × Faktor). 0.50, wenn die Anlage das Doppelte der echten Drehzahl meldet. Minimum und Maximum gelten für die angezeigte Drehzahl. Standard: 1.00')}
                            ${uiField('Leistungskorrekturfaktor',
                                `<input type="number" class="vc-input" id="powerCorrectionFactor" value="${correctionFactor.toFixed(2)}" step="0.01" min="0.01" max="10.00">`,
                                'Korrigiert die Leistungsanzeige und die COP-Berechnung (Leistung × Faktor). Standard: 1.00')}
                        `)}

                        ${group('Kosten', uiField('Strompreis (€/kWh)',
                            `<input type="number" class="vc-input" id="electricityPrice" value="${electricityPrice.toFixed(2)}" step="0.01" min="0.01" max="1.00">`,
                            'Preis je kWh für die Verbrauchskosten in den Statistiken. Standard: 0.30'))}

                        ${group('Temperaturbezeichnung für Primärkreis', `
                            <div class="hz-form__options">
                                ${radio('labelAuto', 'tempLabel', 'auto', radioState === 'auto', 'Automatisch erkennen (Standard)')}
                                ${radio('labelAir', 'tempLabel', 'air', radioState === 'air', 'Lufteintrittstemperatur')}
                                ${radio('labelPrimary', 'tempLabel', 'primary', radioState === 'primary', 'Primärkreisvorlauf')}
                            </div>
                        `)}

                        ${group('Spreizungs- und COP-Berechnung', `
                            <div class="hz-form__options">
                                ${radio('spreizungODU', 'spreizung', 'ODU', spreizungState === 'ODU', 'ODU Sekundärkreis')}
                                ${radio('spreizungIDU', 'spreizung', 'IDU', spreizungState === 'IDU', 'IDU Heizkreis / Wärmeerzeuger')}
                            </div>
                        `)}

                        ${group('Durchschnittliche Takte', `
                            <div class="hz-form__row">
                                ${uiSwitch('Anzeigen', `id="showCyclesPerDayToggle"${toggleChecked ? ' checked' : ''}`)}
                                <label class="hz-form__inline">
                                    <span>Inbetriebnahmedatum</span>
                                    <input type="date" class="vc-input vc-input--sm custom-date-input" id="cyclesperDayCustomDatePicker" value="${cyclestart}">
                                </label>
                            </div>
                        `)}

                        ${group('Anlagenschema', `
                            <div class="hz-form__row">
                                ${uiSwitch('Anzeigen', `id="showRefrigerantVisualToggle"${refrigerantToggleChecked ? ' checked' : ''}`)}
                            </div>
                            ${uiField('Art der Anlage', uiSelect('id="plantSchemaSelect"', schemaOptions),
                                'Automatisch erkennt Außenluft oder Sole und das Gas-Brennwertgerät eines Hybridsystems aus den Daten.')}
                        `)}

                        ${group('Zeitpläne', `
                            <div class="hz-form__row">
                                ${uiSwitch('Warmwasser', `id="showDhwScheduleToggle"${dhwScheduleToggleChecked ? ' checked' : ''}`)}
                                ${uiSwitch('Zirkulationspumpe', `id="showCirculationScheduleToggle"${circulationScheduleToggleChecked ? ' checked' : ''}`)}
                            </div>
                        `)}

                        ${group('Verbrauchswerte der Anlage', `
                            <div class="hz-form__row">
                                ${uiSwitch('Anzeigen', `id="showApiConsumptionToggle"${apiConsumptionToggleChecked ? ' checked' : ''}`)}
                            </div>
                            <p class="vc-hint">Zählerstände und Summen aus der Viessmann-API. Viessmann aktualisiert sie oft nur nach einem Neustart des Kommunikationsmoduls. Der aus der eigenen Aufzeichnung berechnete Verbrauch bleibt immer sichtbar.</p>
                        `)}
                    </div>
                `,
                foot: `
                    <button type="button" class="vc-btn vc-btn--danger" onclick="deleteDeviceSettings('${installationId}', '${deviceId}')">
                        ${uiIcon('trash')}<span>Löschen</span>
                    </button>
                    <button type="button" class="vc-btn is-push" data-dialog-close>Abbrechen</button>
                    <button type="button" class="vc-btn vc-btn--primary" onclick="saveDeviceSettings('${installationId}', '${deviceId}')">
                        ${uiIcon('check')}<span>Speichern</span>
                    </button>
                `
            });
        }

        function closeDeviceSettingsModal() {
            uiCloseDialog('deviceSettingsModal');
        }

        // Error inside the settings dialog; without the dialog as a toast
        function showDeviceSettingsError(message) {
            const box = document.getElementById('deviceSettingsError');
            if (!box) {
                uiToast(message, 'error');
                return;
            }
            box.textContent = message;
            box.hidden = false;
            box.scrollIntoView({ block: 'nearest' });
        }

        async function saveDeviceSettings(installationId, deviceId) {
            const accountId = window.currentDeviceInfo?.accountId;
            if (!accountId) {
                showDeviceSettingsError('Kein Account für dieses Gerät verfügbar');
                return;
            }

            const rpmMin = parseInt(document.getElementById('rpmMin').value) || 0;
            const rpmMax = parseInt(document.getElementById('rpmMax').value) || 0;
            const powerCorrectionFactor = parseFloat(document.getElementById('powerCorrectionFactor').value) || 1.0;
            const electricityPrice = parseFloat(document.getElementById('electricityPrice').value) || 0.30;
            const speedFactor = parseFloat(document.getElementById('speedFactor').value) || 1.0;

            if (rpmMin >= rpmMax && rpmMax !== 0) {
                showDeviceSettingsError('Minimum muss kleiner als Maximum sein');
                return;
            }

            if (powerCorrectionFactor <= 0 || powerCorrectionFactor > 10) {
                showDeviceSettingsError('Korrekturfaktor muss zwischen 0.01 und 10.00 liegen');
                return;
            }

            if (speedFactor < 0.1 || speedFactor > 10) {
                showDeviceSettingsError('Drehzahlfaktor muss zwischen 0.10 und 10.00 liegen');
                return;
            }

            if (electricityPrice <= 0 || electricityPrice > 1) {
                showDeviceSettingsError('Strompreis muss zwischen 0.01 und 1.00 €/kWh liegen');
                return;
            }

            // Get temperature label setting from radio buttons
            const radioValue = document.querySelector('input[name="tempLabel"]:checked').value;
            let useAirIntakeTemperatureLabel = null;
            if (radioValue === 'air') {
                useAirIntakeTemperatureLabel = true;
            } else if (radioValue === 'primary') {
                useAirIntakeTemperatureLabel = false;
            }
            // else 'auto' means null (auto-detect)

            // Get spreizung setting from radio buttons
            const spreizungValue = document.querySelector('input[name="spreizung"]:checked').value;
            let hasHotWaterBuffer = false;
            if (spreizungValue === 'ODU') {
                hasHotWaterBuffer = true;
            }
            // else if (spreizungValue === 'IDU') {hasHotWaterBuffer = false;}
            // else 'auto' means null (auto-detect)

            // Get cycles per day start date
            let cyclesperdaystart = 1735686000; // Default: 2025-01-01
            const datePicker = document.querySelector('#cyclesperDayCustomDatePicker');
            if (datePicker && datePicker.value) {
                const startdate = datePicker.value;
                cyclesperdaystart = Date.parse(startdate) / 1000; // Convert to Unix timestamp in seconds
                if (isNaN(cyclesperdaystart)) {
                    cyclesperdaystart = 1735686000; // Fallback if date parsing fails
                }
            }

            // Get show cycles per day toggle
            const showCyclesPerDayToggle = document.querySelector('#showCyclesPerDayToggle');
            const showCyclesPerDay = showCyclesPerDayToggle ? showCyclesPerDayToggle.checked : false;

            // Get show refrigerant visual toggle
            const showRefrigerantVisualToggle = document.querySelector('#showRefrigerantVisualToggle');
            const showRefrigerantVisual = showRefrigerantVisualToggle ? showRefrigerantVisualToggle.checked : true;

            // Plant diagram type ('' = automatic); brine types also set the former switch for older versions
            const plantSchemaSelect = document.querySelector('#plantSchemaSelect');
            const plantSchema = plantSchemaSelect ? plantSchemaSelect.value : '';
            const useOtherRefrigerantPic = plantSchema === 'brine' || plantSchema === 'hybrid-brine';

            // Get schedule toggles
            const showDhwScheduleToggle = document.querySelector('#showDhwScheduleToggle');
            const showDhwSchedule = showDhwScheduleToggle ? showDhwScheduleToggle.checked : true;
            const showCirculationScheduleToggle = document.querySelector('#showCirculationScheduleToggle');
            const showCirculationSchedule = showCirculationScheduleToggle ? showCirculationScheduleToggle.checked : true;

            // Consumption statistics of the Viessmann API (#305)
            const showApiConsumptionToggle = document.querySelector('#showApiConsumptionToggle');
            const showApiConsumption = showApiConsumptionToggle ? showApiConsumptionToggle.checked : true;

            try {
                const response = await fetch('/api/device-settings/set', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        accountId: accountId,
                        installationId: installationId,
                        deviceId: deviceId,
                        compressorRpmMin: rpmMin,
                        compressorRpmMax: rpmMax,
                        compressorPowerCorrectionFactor: powerCorrectionFactor,
                        electricityPrice: electricityPrice,
                        useAirIntakeTemperatureLabel: useAirIntakeTemperatureLabel,
                        hasHotWaterBuffer: hasHotWaterBuffer,
                        cyclesperdaystart: cyclesperdaystart,
                        showCyclesPerDay: showCyclesPerDay,
                        showRefrigerantVisual: showRefrigerantVisual,
                        useOtherRefrigerantPic: useOtherRefrigerantPic,
                        plantSchema: plantSchema,
                        showDhwSchedule: showDhwSchedule,
                        showCirculationSchedule: showCirculationSchedule,
                        showApiConsumption: showApiConsumption,
                        compressorSpeedFactor: speedFactor
                    })
                });

                const data = await response.json();

                if (data.success) {
                    // Update cache
                    const deviceKey = `${installationId}_${deviceId}`;
                    if (!window.deviceSettingsCache[deviceKey]) {
                        window.deviceSettingsCache[deviceKey] = {};
                    }
                    window.deviceSettingsCache[deviceKey].min = rpmMin;
                    window.deviceSettingsCache[deviceKey].max = rpmMax;
                    window.deviceSettingsCache[deviceKey].powerCorrectionFactor = powerCorrectionFactor;
                    window.deviceSettingsCache[deviceKey].electricityPrice = electricityPrice;
                    window.deviceSettingsCache[deviceKey].useAirIntakeTemperatureLabel = useAirIntakeTemperatureLabel;
                    window.deviceSettingsCache[deviceKey].hasHotWaterBuffer = hasHotWaterBuffer;
                    window.deviceSettingsCache[deviceKey].cyclesperdaystart = cyclesperdaystart;
                    window.deviceSettingsCache[deviceKey].showCyclesPerDay = showCyclesPerDay;
                    window.deviceSettingsCache[deviceKey].showRefrigerantVisual = showRefrigerantVisual;
                    window.deviceSettingsCache[deviceKey].useOtherRefrigerantPic = useOtherRefrigerantPic;
                    window.deviceSettingsCache[deviceKey].plantSchema = plantSchema;
                    window.deviceSettingsCache[deviceKey].showDhwSchedule = showDhwSchedule;
                    window.deviceSettingsCache[deviceKey].showCirculationSchedule = showCirculationSchedule;
                    window.deviceSettingsCache[deviceKey].showApiConsumption = showApiConsumption;
                    window.deviceSettingsCache[deviceKey].speedFactor = speedFactor;

                    uiToast('Einstellungen gespeichert', 'ok');
                    closeDeviceSettingsModal();

                    // Reload dashboard to show updated labels and percentages
                    loadDashboard();
                } else {
                    showDeviceSettingsError('Fehler beim Speichern: ' + data.error);
                }
            } catch (error) {
                showDeviceSettingsError('Fehler beim Speichern: ' + error.message);
            }
        }

        async function deleteDeviceSettings(installationId, deviceId) {
            const confirmed = await uiConfirm('Einstellungen löschen?',
                'Alle Einstellungen dieses Geräts werden entfernt, auch die gespeicherten Werte von Hybrid Pro Control.',
                { ok: 'Löschen', danger: true });
            if (!confirmed) {
                return;
            }

            const accountId = window.currentDeviceInfo?.accountId;
            if (!accountId) {
                showDeviceSettingsError('Kein Account für dieses Gerät verfügbar');
                return;
            }

            try {
                const response = await fetch('/api/device-settings/delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        accountId: accountId,
                        installationId: installationId,
                        deviceId: deviceId
                    })
                });

                const data = await response.json();

                if (data.success) {
                    // Clear cache
                    const deviceKey = `${installationId}_${deviceId}`;
                    delete window.deviceSettingsCache[deviceKey];

                    uiToast('Einstellungen gelöscht', 'ok');
                    closeDeviceSettingsModal();

                    // Reload dashboard
                    loadDashboard();
                } else {
                    showDeviceSettingsError('Fehler beim Löschen: ' + data.error);
                }
            } catch (error) {
                showDeviceSettingsError('Fehler beim Löschen: ' + error.message);
            }
        }

        // DHW Mode Change Function
        async function changeDhwMode(newMode) {
            const select = document.getElementById('dhwModeSelect');
            const originalValue = select.value;

            try {
                // Get current device info
                const currentInstall = installations.find(i => i.installationId === currentInstallationId);
                if (!currentInstall || !currentInstall.devices) {
                    throw new Error('Installation nicht gefunden');
                }

                const currentDevice = currentInstall.devices.find(d =>
                    d.deviceId === currentDeviceId && d.gatewaySerial === currentGatewaySerial
                );

                if (!currentDevice) {
                    throw new Error('Gerät nicht gefunden');
                }

                // Disable select while changing
                select.disabled = true;

                const response = await fetch('/api/dhw/mode/set', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        accountId: currentDevice.accountId,
                        installationId: currentInstallationId,
                        gatewaySerial: currentGatewaySerial,
                        deviceId: currentDeviceId,
                        mode: newMode
                    })
                });

                const data = await response.json();

                if (data.success) {
                    console.log('DHW mode changed to:', newMode);
                    // Wait a bit then reload to show new status
                    setTimeout(() => {
                        loadDashboard(true); // Force refresh
                    }, 2000);
                } else {
                    uiToast('Fehler beim Ändern der Betriebsart: ' + data.error, 'error');
                    select.value = originalValue;
                    select.disabled = false;
                }
            } catch (error) {
                uiToast('Fehler beim Ändern der Betriebsart: ' + error.message, 'error');
                select.value = originalValue;
                select.disabled = false;
            }
        }

        // Make changeDhwMode available globally
        window.changeDhwMode = changeDhwMode;

        // DHW Temperature Change Function
        async function changeDhwTemperature(newTemp) {
            const select = document.getElementById('dhwTargetSelect');
            const originalValue = select.value;

            try {
                // Get current device info
                const currentInstall = installations.find(i => i.installationId === currentInstallationId);
                if (!currentInstall || !currentInstall.devices) {
                    throw new Error('Installation nicht gefunden');
                }

                const currentDevice = currentInstall.devices.find(d =>
                    d.deviceId === currentDeviceId && d.gatewaySerial === currentGatewaySerial
                );

                if (!currentDevice) {
                    throw new Error('Gerät nicht gefunden');
                }

                // Disable select while changing
                select.disabled = true;

                const response = await fetch('/api/dhw/temperature/set', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        accountId: currentDevice.accountId,
                        installationId: currentInstallationId,
                        gatewaySerial: currentGatewaySerial,
                        deviceId: currentDeviceId,
                        temperature: parseFloat(newTemp)
                    })
                });

                const data = await response.json();

                if (data.success) {
                    console.log('DHW temperature changed to:', newTemp);
                    // Wait a bit then reload to show new status
                    setTimeout(() => {
                        loadDashboard(true); // Force refresh
                    }, 2000);
                } else {
                    uiToast('Fehler beim Ändern der Temperatur: ' + data.error, 'error');
                    select.value = originalValue;
                    select.disabled = false;
                }
            } catch (error) {
                uiToast('Fehler beim Ändern der Temperatur: ' + error.message, 'error');
                select.value = originalValue;
                select.disabled = false;
            }
        }

        // DHW Hysteresis Change Function
        async function changeDhwHysteresis(type, newValue) {
            const selectId = type === 'on' ? 'dhwHysteresisOnSelect' : 'dhwHysteresisOffSelect';
            const select = document.getElementById(selectId);
            const originalValue = select.value;

            try {
                // Get current device info
                const currentInstall = installations.find(i => i.installationId === currentInstallationId);
                if (!currentInstall || !currentInstall.devices) {
                    throw new Error('Installation nicht gefunden');
                }

                const currentDevice = currentInstall.devices.find(d =>
                    d.deviceId === currentDeviceId && d.gatewaySerial === currentGatewaySerial
                );

                if (!currentDevice) {
                    throw new Error('Gerät nicht gefunden');
                }

                // Disable select while changing
                select.disabled = true;

                const response = await fetch('/api/dhw/hysteresis/set', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        accountId: currentDevice.accountId,
                        installationId: currentInstallationId,
                        gatewaySerial: currentGatewaySerial,
                        deviceId: currentDeviceId,
                        type: type,
                        value: parseFloat(newValue)
                    })
                });

                const data = await response.json();

                if (data.success) {
                    console.log(`DHW hysteresis ${type} changed to:`, newValue);
                    // Wait a bit then reload to show new status
                    setTimeout(() => {
                        loadDashboard(true); // Force refresh
                    }, 2000);
                } else {
                    uiToast('Fehler beim Ändern der Hysterese: ' + data.error, 'error');
                    select.value = originalValue;
                    select.disabled = false;
                }
            } catch (error) {
                uiToast('Fehler beim Ändern der Hysterese: ' + error.message, 'error');
                select.value = originalValue;
                select.disabled = false;
            }
        }

        // DHW Temperature 2 Change Function
        async function changeDhwTemperature2(newTemp) {
            const select = document.getElementById('dhwTarget2Select');
            const originalValue = select.value;

            try {
                // Get current device info
                const currentInstall = installations.find(i => i.installationId === currentInstallationId);
                if (!currentInstall || !currentInstall.devices) {
                    throw new Error('Installation nicht gefunden');
                }

                const currentDevice = currentInstall.devices.find(d =>
                    d.deviceId === currentDeviceId && d.gatewaySerial === currentGatewaySerial
                );

                if (!currentDevice) {
                    throw new Error('Gerät nicht gefunden');
                }

                // Disable select while changing
                select.disabled = true;

                const response = await fetch('/api/dhw/temperature2/set', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        accountId: currentDevice.accountId,
                        installationId: currentInstallationId,
                        gatewaySerial: currentGatewaySerial,
                        deviceId: currentDeviceId,
                        temperature: parseFloat(newTemp)
                    })
                });

                const data = await response.json();

                if (data.success) {
                    console.log('DHW temperature 2 changed to:', newTemp);
                    // Wait a bit then reload to show new status
                    setTimeout(() => {
                        loadDashboard(true); // Force refresh
                    }, 2000);
                } else {
                    uiToast('Fehler beim Ändern der Temperatur 2: ' + data.error, 'error');
                    select.value = originalValue;
                    select.disabled = false;
                }
            } catch (error) {
                uiToast('Fehler beim Ändern der Temperatur 2: ' + error.message, 'error');
                select.value = originalValue;
                select.disabled = false;
            }
        }

        // Make functions available globally
        window.changeDhwTemperature = changeDhwTemperature;
        window.changeDhwTemperature2 = changeDhwTemperature2;
        window.changeDhwHysteresis = changeDhwHysteresis;

        // DHW One Time Charge Function
        async function startOneTimeCharge() {
            const confirmed = await uiConfirm('Einmalige Warmwassererwärmung starten?',
                'Der Befehl geht sofort an die Heizung.', { ok: 'Starten' });
            if (!confirmed) {
                return;
            }

            try {
                // Get current device info
                const currentInstall = installations.find(i => i.installationId === currentInstallationId);
                if (!currentInstall || !currentInstall.devices) {
                    throw new Error('Installation nicht gefunden');
                }

                const currentDevice = currentInstall.devices.find(d =>
                    d.deviceId === currentDeviceId && d.gatewaySerial === currentGatewaySerial
                );

                if (!currentDevice) {
                    throw new Error('Gerät nicht gefunden');
                }

                const response = await fetch('/api/dhw/oneTimeCharge/activate', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        accountId: currentDevice.accountId,
                        installationId: currentInstallationId,
                        gatewaySerial: currentGatewaySerial,
                        deviceId: currentDeviceId
                    })
                });

                const data = await response.json();

                if (data.success) {
                    uiToast('Einmalige Warmwassererwärmung gestartet', 'ok');
                    // Wait a bit then reload to show new status
                    setTimeout(() => {
                        loadDashboard(true); // Force refresh
                    }, 2000);
                } else {
                    uiToast('Fehler beim Starten: ' + data.error, 'error');
                }
            } catch (error) {
                uiToast('Fehler beim Starten: ' + error.message, 'error');
            }
        }

        // Make function available globally
        window.startOneTimeCharge = startOneTimeCharge;

        // Heating Curve Change Function
        async function changeHeatingCurve(circuitIdOrType, typeOrValue, valueOrNull = null) {
            // Support both old signature changeHeatingCurve(type, value) and new changeHeatingCurve(circuitId, type, value)
            let circuitId, type, newValue;
            if (valueOrNull === null) {
                // Old signature: changeHeatingCurve(type, value)
                circuitId = 0;
                type = circuitIdOrType;
                newValue = typeOrValue;
            } else {
                // New signature: changeHeatingCurve(circuitId, type, value)
                circuitId = circuitIdOrType;
                type = typeOrValue;
                newValue = valueOrNull;
            }

            try {
                // Get current device info
                const currentInstall = installations.find(i => i.installationId === currentInstallationId);
                if (!currentInstall || !currentInstall.devices) {
                    throw new Error('Installation nicht gefunden');
                }

                const currentDevice = currentInstall.devices.find(d =>
                    d.deviceId === currentDeviceId && d.gatewaySerial === currentGatewaySerial
                );

                if (!currentDevice) {
                    throw new Error('Gerät nicht gefunden');
                }

                // Get current values from window.heatingCurveData for this circuit
                let shift = 0;
                let slope = 1.0;
                if (window.heatingCurveData && window.heatingCurveData[circuitId]) {
                    shift = window.heatingCurveData[circuitId].shift || 0;
                    slope = window.heatingCurveData[circuitId].slope || 1.0;
                }

                // Update the changed value
                if (type === 'shift') {
                    shift = parseInt(newValue);
                } else if (type === 'slope') {
                    slope = parseFloat(newValue);
                }

                // Disable both selects while changing (if they exist)
                const shiftSelect = document.getElementById('heatingCurveShiftSelect_' + circuitId);
                const slopeSelect = document.getElementById('heatingCurveSlopeSelect_' + circuitId);
                if (shiftSelect) shiftSelect.disabled = true;
                if (slopeSelect) slopeSelect.disabled = true;

                const response = await fetch('/api/heating/curve/set', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        accountId: currentDevice.accountId,
                        installationId: currentInstallationId,
                        gatewaySerial: currentGatewaySerial,
                        deviceId: currentDeviceId,
                        circuit: circuitId,
                        shift: shift,
                        slope: slope
                    })
                });

                const data = await response.json();

                if (data.success) {
                    console.log(`Heating curve changed for circuit ${circuitId}: shift=${shift}, slope=${slope}`);
                    // Wait a bit then reload to show new status
                    setTimeout(() => {
                        loadDashboard(true); // Force refresh
                    }, 2000);
                } else {
                    uiToast('Fehler beim Ändern der Heizkurve: ' + data.error, 'error');
                    if (shiftSelect) shiftSelect.disabled = false;
                    if (slopeSelect) slopeSelect.disabled = false;
                }
            } catch (error) {
                uiToast('Fehler beim Ändern der Heizkurve: ' + error.message, 'error');
                const shiftSelect = document.getElementById('heatingCurveShiftSelect_' + circuitId);
                const slopeSelect = document.getElementById('heatingCurveSlopeSelect_' + circuitId);
                if (shiftSelect) shiftSelect.disabled = false;
                if (slopeSelect) slopeSelect.disabled = false;
            }
        }

        // Supply Temperature Max Change Function
        async function changeSupplyTempMax(circuitIdOrValue, tempValue = null) {
            // Support both old signature changeSupplyTempMax(value) and new changeSupplyTempMax(circuitId, value)
            let circuitId, newValue;
            if (tempValue === null) {
                // Old signature: changeSupplyTempMax(value)
                circuitId = 0;
                newValue = circuitIdOrValue;
            } else {
                // New signature: changeSupplyTempMax(circuitId, value)
                circuitId = circuitIdOrValue;
                newValue = tempValue;
            }

            const select = document.getElementById('supplyTempMaxSelect_' + circuitId);

            try {
                // Get current device info
                const currentInstall = installations.find(i => i.installationId === currentInstallationId);
                if (!currentInstall || !currentInstall.devices) {
                    throw new Error('Installation nicht gefunden');
                }

                const currentDevice = currentInstall.devices.find(d =>
                    d.deviceId === currentDeviceId && d.gatewaySerial === currentGatewaySerial
                );

                if (!currentDevice) {
                    throw new Error('Gerät nicht gefunden');
                }

                // Disable select while changing (if it exists)
                if (select) {
                    select.disabled = true;
                }

                const response = await fetch('/api/heating/supplyTempMax/set', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        accountId: currentDevice.accountId,
                        installationId: currentInstallationId,
                        gatewaySerial: currentGatewaySerial,
                        deviceId: currentDeviceId,
                        circuit: circuitId,
                        temperature: parseInt(newValue)
                    })
                });

                const data = await response.json();

                if (data.success) {
                    console.log(`Supply temperature max changed to ${newValue} for circuit ${circuitId}`);
                    // Wait a bit then reload to show new status
                    setTimeout(() => {
                        loadDashboard(true); // Force refresh
                    }, 2000);
                } else {
                    uiToast('Fehler beim Ändern der Vorlauftemperaturbegrenzung: ' + data.error, 'error');
                    if (select) {
                        select.disabled = false;
                    }
                }
            } catch (error) {
                uiToast('Fehler beim Ändern der Vorlauftemperaturbegrenzung: ' + error.message, 'error');
                if (select) {
                    select.disabled = false;
                }
            }
        }

        // Room Temperature Change Function
        async function changeRoomTemp(circuitId, program, temperature) {
            try {
                // Get current device info
                const currentInstall = installations.find(i => i.installationId === currentInstallationId);
                if (!currentInstall || !currentInstall.devices) {
                    throw new Error('Installation nicht gefunden');
                }

                const currentDevice = currentInstall.devices.find(d =>
                    d.deviceId === currentDeviceId && d.gatewaySerial === currentGatewaySerial
                );

                if (!currentDevice) {
                    throw new Error('Gerät nicht gefunden');
                }

                const response = await fetch('/api/heating/roomTemp/set', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        accountId: currentDevice.accountId,
                        installationId: currentInstallationId,
                        gatewaySerial: currentGatewaySerial,
                        deviceId: currentDeviceId,
                        circuit: circuitId,
                        program: program,
                        temperature: parseInt(temperature)
                    })
                });

                const data = await response.json();

                if (data.success) {
                    console.log(`Room temperature for program ${program} changed to ${temperature}°C for circuit ${circuitId}`);
                    // Wait a bit then reload to show new status
                    setTimeout(() => {
                        loadDashboard(true); // Force refresh
                    }, 2000);
                } else {
                    uiToast('Fehler beim Ändern der Raumtemperatur: ' + data.error, 'error');
                }
            } catch (error) {
                uiToast('Fehler beim Ändern der Raumtemperatur: ' + error.message, 'error');
            }
        }

        // Make functions available globally
        window.changeHeatingCurve = changeHeatingCurve;
        window.changeSupplyTempMax = changeSupplyTempMax;
        window.changeRoomTemp = changeRoomTemp;

        // Tabs of the meter cards (dashboard-render-consumption.js): a card may have periods
        // (Tag, Woche, Monat, Jahr), each period a row of tabs with one pane each
        function switchStatTab(event, tabId) {
            const tab = event.currentTarget;
            const card = tab.closest('.hz-meter');

            // Hide all panes within this card only, unpress the tabs of this row
            card.querySelectorAll('.hz-meter__pane').forEach(pane => pane.hidden = true);
            tab.parentElement.querySelectorAll('.hz-meter__tab').forEach(other => other.setAttribute('aria-pressed', 'false'));

            document.getElementById(tabId).hidden = false;
            tab.setAttribute('aria-pressed', 'true');
        }
        window.switchStatTab = switchStatTab;

        function switchStatPeriod(event, periodId) {
            const button = event.currentTarget;
            const card = button.closest('.hz-meter');

            // Hide all periods within this card only
            card.querySelectorAll('.hz-meter__period').forEach(period => period.hidden = true);
            button.parentElement.querySelectorAll('.vc-seg__btn').forEach(other => other.setAttribute('aria-pressed', 'false'));

            const periodElement = document.getElementById(periodId);
            periodElement.hidden = false;
            button.setAttribute('aria-pressed', 'true');

            // The new period starts with its first tab
            const panes = periodElement.querySelectorAll('.hz-meter__pane');
            const tabs = periodElement.querySelectorAll('.hz-meter__tab');
            panes.forEach((pane, i) => pane.hidden = i !== 0);
            tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === 0)));
        }
        window.switchStatPeriod = switchStatPeriod;

        // Heating Mode Change Function
        async function changeHeatingMode(circuitIdOrMode, modeValue = null) {
            // Support both old signature changeHeatingMode(mode) and new changeHeatingMode(circuitId, mode)
            let circuitId, newMode;
            if (modeValue === null) {
                // Old signature: changeHeatingMode(mode)
                circuitId = 0;
                newMode = circuitIdOrMode;
            } else {
                // New signature: changeHeatingMode(circuitId, mode)
                circuitId = circuitIdOrMode;
                newMode = modeValue;
            }

            const select = document.getElementById('heatingModeSelect_' + circuitId);

            try {
                // Get current device info
                const currentInstall = installations.find(i => i.installationId === currentInstallationId);
                if (!currentInstall || !currentInstall.devices) {
                    throw new Error('Installation nicht gefunden');
                }

                const currentDevice = currentInstall.devices.find(d =>
                    d.deviceId === currentDeviceId && d.gatewaySerial === currentGatewaySerial
                );

                if (!currentDevice) {
                    throw new Error('Gerät nicht gefunden');
                }

                // Disable select while changing (if it exists)
                if (select) {
                    select.disabled = true;
                }

                const response = await fetch('/api/heating/mode/set', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        accountId: currentDevice.accountId,
                        installationId: currentInstallationId,
                        gatewaySerial: currentGatewaySerial,
                        deviceId: currentDeviceId,
                        circuit: circuitId,
                        mode: newMode
                    })
                });

                const data = await response.json();

                if (data.success) {
                    console.log(`Heating mode changed to ${newMode} for circuit ${circuitId}`);
                    // Wait a bit then reload to show new status
                    setTimeout(() => {
                        loadDashboard(true); // Force refresh
                    }, 2000);
                } else {
                    uiToast('Fehler beim Ändern des Betriebsmodus: ' + data.error, 'error');
                    if (select) {
                        select.disabled = false;
                    }
                }
            } catch (error) {
                uiToast('Fehler beim Ändern des Betriebsmodus: ' + error.message, 'error');
                if (select) {
                    select.disabled = false;
                }
            }
        }

        // Make function available globally
        window.changeHeatingMode = changeHeatingMode;

        // --- Fan Ring Heating Control ---
        async function toggleFanRing(event) {
            event.preventDefault();

            try {
                if (!currentDeviceInfo) {
                    throw new Error('Device-Information nicht verfügbar');
                }

                const button = event.target;
                const currentState = button.dataset.current === 'true';
                const newState = !currentState;

                // Disable button while changing
                button.disabled = true;
                const originalText = button.textContent;
                button.textContent = 'Wird geändert …';

                const response = await fetch('/api/fan-ring/toggle', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        accountId: currentDeviceInfo.accountId,
                        installationId: currentInstallationId,
                        gatewaySerial: currentGatewaySerial,
                        deviceId: currentDeviceId,
                        active: newState
                    })
                });

                const data = await response.json();

                if (data.success) {
                    console.log(`Fan ring heating turned ${newState ? 'on' : 'off'}`);
                    // Wait a bit then reload to show new status
                    setTimeout(() => {
                        loadDashboard(true); // Force refresh
                    }, 2000);
                } else {
                    uiToast('Fehler beim Umschalten der Ventilatorringheizung: ' + data.error, 'error');
                    button.disabled = false;
                    button.textContent = originalText;
                }
            } catch (error) {
                uiToast('Fehler beim Umschalten der Ventilatorringheizung: ' + error.message, 'error');
                button.disabled = false;
                const originalText = event.target.dataset.originalText;
                if (originalText) {
                    event.target.textContent = originalText;
                }
            }
        }

        // Make function available globally
        window.toggleFanRing = toggleFanRing;

        // Hybrid Pro Control Modal Functions
        async function openHybridProControlModal(installationId, deviceId, gatewaySerial) {
            // Get account from current device
            const accountId = window.currentDeviceInfo?.accountId;
            if (!accountId) {
                uiToast('Kein Account für dieses Gerät verfügbar', 'error');
                return;
            }

            showHybridProControlModal(installationId, deviceId, gatewaySerial, accountId);
        }

        function showHybridProControlModal(installationId, deviceId, gatewaySerial, accountId) {
            // Store parameters for later use
            hybridModalParams = {
                installationId: installationId,
                deviceId: deviceId,
                accountId: accountId,
                gatewaySerial: gatewaySerial
            };

            const tab = (name, label, active) =>
                `<button type="button" class="vc-seg__btn hybrid-tab-btn" aria-pressed="${active ? 'true' : 'false'}" onclick="switchHybridTab(event, '${name}')">${label}</button>`;
            const price = (id, label, placeholder, required) => uiField(label, `
                <span class="hz-unitfield">
                    <input type="number" class="vc-input" id="${id}" name="${id}" step="0.001" min="0" placeholder="${placeholder}"${required ? ' required' : ''}>
                    <span class="hz-unitfield__unit">EUR/kWh</span>
                </span>`);
            const factor = (id, label, placeholder, hint) => uiField(label, `
                <span class="hz-unitfield">
                    <input type="number" class="vc-input" id="${id}" name="${id}" step="0.01" min="0" placeholder="${placeholder}" required>
                    <span class="hz-unitfield__unit">ohne Einheit</span>
                </span>`, hint);
            const strategy = (value, title, text) => `
                <label class="vc-choice">
                    <input type="radio" id="strategy-${value}" name="controlStrategy" value="${value}">
                    <span><strong>${title}</strong><small>${text}</small></span>
                </label>`;

            closeHybridProControlModal();
            uiDialog({
                id: 'hybridProControlModal',
                size: 'wide',
                title: 'Hybrid Pro Control',
                sub: 'Einstellungen für Hybrid-Wärmepumpensysteme',
                body: `
                    <div id="hybridProControlContainer" class="hz-form">
                        <div id="hybridTabs" class="vc-seg hz-hybrid__tabs">
                            ${tab('electricity', 'Stromtarife', true)}
                            ${tab('strategy', 'Regelstrategie', false)}
                            ${tab('energyFactors', 'Primärenergiefaktoren', false)}
                            ${tab('fossil', 'Fossile Brennstoffe', false)}
                        </div>

                        <form id="hybridProControlForm" onsubmit="return false">
                            <section id="electricity-tab" class="hz-form__group">
                                <h3 class="hz-form__title">Elektrizitätstarife</h3>
                                <p class="hz-form__note">Einheit: EUR/kWh</p>
                                <div class="vc-fields">
                                    ${price('electricityPriceLow', 'Niedertarif (Low)', 'z.B. 0.15', true)}
                                    ${price('electricityPriceNormal', 'Normaltarif (Normal)', 'z.B. 0.28', true)}
                                </div>
                            </section>

                            <section id="strategy-tab" class="hz-form__group" hidden>
                                <h3 class="hz-form__title">Regelstrategie</h3>
                                <p class="hz-form__note">Auswahl der Betriebsstrategie für das Hybrid-System</p>
                                <div class="hz-form__options">
                                    ${strategy('constant', 'Konstanttemperatur', 'Konstante Rücklauftemperatur unabhängig von Außentemperatur')}
                                    ${strategy('ecological', 'Ökologisch', 'Maximaler Einsatz der Wärmepumpe für geringere CO₂-Emissionen')}
                                    ${strategy('economic', 'Ökonomisch', 'Optimierung der Betriebskosten unter Berücksichtigung der Strompreise')}
                                </div>
                            </section>

                            <section id="energyFactors-tab" class="hz-form__group" hidden>
                                <h3 class="hz-form__title">Primärenergiefaktoren</h3>
                                <p class="hz-form__note">Wertangaben für die Effizienzberechnung</p>
                                <div class="vc-fields">
                                    ${factor('heatPumpEnergyFactor', 'Primärenergiefaktor Wärmepumpe', 'z.B. 2.4', 'Typisch: 2.0 - 3.5 für moderne Wärmepumpen')}
                                    ${factor('fossilEnergyFactor', 'Primärenergiefaktor Fossil (Kessel)', 'z.B. 1.1', 'Typisch: 1.0 - 1.3 für Gasheizungen')}
                                </div>
                            </section>

                            <section id="fossil-tab" class="hz-form__group" hidden>
                                <h3 class="hz-form__title">Energiekosten externer Wärmeerzeuger (Fossil)</h3>
                                <p class="hz-form__note">Einheit: EUR/kWh (für Gas) oder EUR/Liter (für Öl)</p>
                                <div class="vc-alert">
                                    ${uiIcon('info')}<div><strong>Hinweis:</strong> Diese Werte sind optional und werden für erweiterte Kostenberechnungen verwendet.</div>
                                </div>
                                <div class="vc-fields">
                                    ${price('fossilPriceLow', 'Niedertarif (Low)', 'z.B. 0.08', false)}
                                    ${price('fossilPriceNormal', 'Normaltarif (Normal)', 'z.B. 0.10', false)}
                                </div>
                            </section>
                        </form>
                    </div>
                `,
                foot: `
                    <div id="hybridProControlStatus" class="vc-status hz-hybrid__status" role="status"></div>
                    <button type="button" class="vc-btn is-push" onclick="resetHybridProControl()">
                        ${uiIcon('refresh')}<span>Zurücksetzen</span>
                    </button>
                    <button type="button" class="vc-btn vc-btn--primary" onclick="saveHybridProControlFromModal()">
                        ${uiIcon('check')}<span>Einstellungen speichern</span>
                    </button>
                `
            });

            loadHybridProControlSettings(installationId, deviceId, accountId);
        }

        function closeHybridProControlModal() {
            uiCloseDialog('hybridProControlModal');
        }

        // Switch between Hybrid Pro Control tabs
        function switchHybridTab(event, tabName) {
            document.querySelectorAll('#hybridTabs .hybrid-tab-btn').forEach(btn => {
                btn.setAttribute('aria-pressed', btn === event.currentTarget ? 'true' : 'false');
            });

            ['electricity', 'strategy', 'energyFactors', 'fossil'].forEach(tab => {
                const tabEl = document.getElementById(tab + '-tab');
                if (tabEl) tabEl.hidden = tab !== tabName;
            });
        }

        // Load Hybrid Pro Control settings (from both API and saved settings)
        async function loadHybridProControlSettings(installationId, deviceId, accountId) {
            try {
                const params = new URLSearchParams({
                    accountId: accountId,
                    installationId: installationId,
                    deviceId: deviceId
                });

                // First, try to load saved settings from our API
                let savedSettings = null;
                try {
                    const response = await fetch(`/api/hybrid-pro-control/get?${params}`);
                    const data = await response.json();
                    if (data.success && data.settings) {
                        savedSettings = data.settings;
                    }
                } catch (e) {
                    console.log('No saved settings found');
                }

                // The dialog may have been closed in the meantime
                const elLow = document.getElementById('electricityPriceLow');
                if (!elLow) return;

                // Current values of the heating system, as shown on the page
                const kf = window.currentKeyFeatures || {};

                // Helper to format number with up to 4 decimal places (but remove trailing zeros)
                const formatDecimal = (val) => {
                    if (!val) return '';
                    const num = parseFloat(val);
                    return num.toFixed(4).replace(/\.?0+$/, '');
                };

                // Populate form: prefer saved settings, fallback to API values
                const fill = (id, savedKey, featureKey) => {
                    const input = document.getElementById(id);
                    if (savedSettings && savedSettings[savedKey]) {
                        input.value = formatDecimal(savedSettings[savedKey]);
                    } else if (kf[featureKey]?.value) {
                        input.value = formatDecimal(kf[featureKey].value);
                    }
                };

                fill('electricityPriceLow', 'electricityPriceLow', 'hybridElectricityPriceLow');
                fill('electricityPriceNormal', 'electricityPriceNormal', 'hybridElectricityPriceNormal');
                fill('heatPumpEnergyFactor', 'heatPumpEnergyFactor', 'hybridHeatPumpEnergyFactor');
                fill('fossilEnergyFactor', 'fossilEnergyFactor', 'hybridFossilEnergyFactor');
                fill('fossilPriceLow', 'fossilPriceLow', 'hybridFossilPriceLow');
                fill('fossilPriceNormal', 'fossilPriceNormal', 'hybridFossilPriceNormal');

                if (savedSettings && savedSettings.controlStrategy) {
                    const strategyRadio = document.getElementById('strategy-' + savedSettings.controlStrategy);
                    if (strategyRadio) {
                        strategyRadio.checked = true;
                    }
                }
            } catch (error) {
                console.error('Error loading hybrid settings:', error);
            }
        }

        // Save Hybrid Pro Control settings from modal
        function saveHybridProControlFromModal() {
            if (hybridModalParams.installationId && hybridModalParams.deviceId && hybridModalParams.accountId) {
                saveHybridProControl(hybridModalParams.installationId, hybridModalParams.deviceId, hybridModalParams.accountId);
            } else {
                showHybridStatus('Fehler: Keine Geräte-Informationen verfügbar', 'error');
            }
        }

        // Save Hybrid Pro Control settings
        async function saveHybridProControl(installationId, deviceId, accountId) {
            // Get current form values
            const electricityLow = document.getElementById('electricityPriceLow').value;
            const electricityNormal = document.getElementById('electricityPriceNormal').value;
            const strategy = document.querySelector('input[name="controlStrategy"]:checked');
            const heatPumpFactor = document.getElementById('heatPumpEnergyFactor').value;
            const fossilFactor = document.getElementById('fossilEnergyFactor').value;
            const fossilPriceLow = document.getElementById('fossilPriceLow').value;
            const fossilPriceNorm = document.getElementById('fossilPriceNormal').value;

            // Check if at least ONE field has been filled in
            if (!electricityLow && !electricityNormal && !strategy && !heatPumpFactor && !fossilFactor && !fossilPriceLow && !fossilPriceNorm) {
                showHybridStatus('Bitte mindestens ein Feld ausfüllen', 'error');
                return;
            }

            // Load current saved settings to merge with new values
            const params = new URLSearchParams({
                accountId: accountId,
                installationId: installationId,
                deviceId: deviceId
            });

            let currentSettings = null;
            try {
                const response = await fetch(`/api/hybrid-pro-control/get?${params}`);
                const data = await response.json();
                if (data.success && data.settings) {
                    currentSettings = data.settings;
                }
            } catch (e) {
                console.log('No existing settings found');
            }

            // Also get current API values as fallback
            const kf = window.currentKeyFeatures || {};

            // Build settings object: use filled values, keep existing values for empty fields
            const settings = {
                electricityPriceLow: electricityLow ? parseFloat(electricityLow) :
                                   (currentSettings?.electricityPriceLow || kf.hybridElectricityPriceLow?.value || 0),
                electricityPriceNormal: electricityNormal ? parseFloat(electricityNormal) :
                                       (currentSettings?.electricityPriceNormal || kf.hybridElectricityPriceNormal?.value || 0),
                controlStrategy: strategy ? strategy.value :
                               (currentSettings?.controlStrategy || ''),
                heatPumpEnergyFactor: heatPumpFactor ? parseFloat(heatPumpFactor) :
                                     (currentSettings?.heatPumpEnergyFactor || kf.hybridHeatPumpEnergyFactor?.value || 0),
                fossilEnergyFactor: fossilFactor ? parseFloat(fossilFactor) :
                                   (currentSettings?.fossilEnergyFactor || kf.hybridFossilEnergyFactor?.value || 0),
                fossilPriceLow: fossilPriceLow ? parseFloat(fossilPriceLow) :
                               (currentSettings?.fossilPriceLow || kf.hybridFossilPriceLow?.value || 0),
                fossilPriceNormal: fossilPriceNorm ? parseFloat(fossilPriceNorm) :
                                  (currentSettings?.fossilPriceNormal || kf.hybridFossilPriceNormal?.value || 0)
            };

            const request = {
                accountId: accountId,
                installationId: installationId,
                deviceId: deviceId,
                settings: settings
            };

            showHybridStatus('Speichern …', 'loading');

            try {
                const response = await fetch('/api/hybrid-pro-control/set', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(request)
                });

                const data = await response.json();

                if (data.success) {
                    showHybridStatus('Einstellungen gespeichert', 'success');
                } else {
                    showHybridStatus('Fehler: ' + (data.error || 'Unbekannter Fehler'), 'error');
                }
            } catch (error) {
                showHybridStatus('Fehler beim Speichern: ' + error.message, 'error');
            }
        }

        // Reset Hybrid Pro Control form
        function resetHybridProControl() {
            // Get current values from server and reload form
            const form = document.getElementById('hybridProControlForm');
            if (form) {
                form.reset();
                // Use stored parameters
                if (hybridModalParams.installationId && hybridModalParams.deviceId && hybridModalParams.accountId) {
                    loadHybridProControlSettings(hybridModalParams.installationId, hybridModalParams.deviceId, hybridModalParams.accountId);
                }
            }
        }

        // Store parameters for use in hybrid modal
        let hybridModalParams = {
            installationId: null,
            deviceId: null,
            accountId: null,
            gatewaySerial: null
        };

        // Load saved hybrid pro control settings and store globally
        async function loadSavedHybridProControlSettings(accountId, installationId, deviceId) {
            try {
                const params = new URLSearchParams({
                    accountId: accountId,
                    installationId: installationId,
                    deviceId: deviceId
                });

                const response = await fetch(`/api/hybrid-pro-control/get?${params}`);
                const data = await response.json();

                if (data.success && data.settings) {
                    // Store saved settings globally
                    window.savedHybridProControlSettings = data.settings;
                } else {
                    window.savedHybridProControlSettings = null;
                }
            } catch (error) {
                console.error('Error loading saved hybrid settings:', error);
                window.savedHybridProControlSettings = null;
            }
        }

        // Show status message for Hybrid Pro Control
        function showHybridStatus(message, type) {
            const statusDiv = document.getElementById('hybridProControlStatus');
            if (!statusDiv) return;

            statusDiv.textContent = message;
            statusDiv.dataset.tone = type === 'success' ? 'ok' : type === 'error' ? 'error' : 'warn';

            if (type === 'success' || type === 'error') {
                setTimeout(() => {
                    statusDiv.textContent = '';
                }, 4000);
            }
        }


        // Make functions available globally
        window.openHybridProControlModal = openHybridProControlModal;
        window.closeHybridProControlModal = closeHybridProControlModal;
        window.switchHybridTab = switchHybridTab;
        window.saveHybridProControl = saveHybridProControl;
        window.saveHybridProControlFromModal = saveHybridProControlFromModal;
        window.resetHybridProControl = resetHybridProControl;
