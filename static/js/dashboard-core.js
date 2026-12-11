        let currentInstallationId = null;
        let currentDeviceId = '0';
        let currentGatewaySerial = '';
        let installations = [];
        let autoRefreshInterval = null;

        // Parse URL parameters
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.has('installationId')) {
            currentInstallationId = urlParams.get('installationId');
        }
        if (urlParams.has('deviceId')) {
            currentDeviceId = urlParams.get('deviceId');
        }
        if (urlParams.has('gatewaySerial')) {
            currentGatewaySerial = urlParams.get('gatewaySerial');
        }

        async function init() {
            await loadDevices();
            if (currentInstallationId) {
                await loadDashboard();
                startAutoRefresh();
            } else {
                document.getElementById('dashboardContent').innerHTML = `
                    <div class="vc-card"><div class="vc-empty">
                        ${uiIcon('heating')}
                        <p>Es wurde keine Anlage gefunden.</p>
                        <a class="vc-btn" href="/accounts">Konten prüfen</a>
                    </div></div>
                `;
            }

            // The house is selected in the navigation; the page follows without reloading
            if (window.ViCockpit) {
                ViCockpit.onHouseChange(house => {
                    if (house && installations.some(i => i.installationId === house.installationId)) {
                        selectInstallation(house.installationId);
                    } else if (house) {
                        location.assign('/dashboard?installationId=' + encodeURIComponent(house.installationId));
                    }
                });
            }
        }

        // Devices shown on this page: everything except SmartClimate (zigbee and roomControl)
        function heatingDevicesOf(install) {
            if (!install || !install.devices) return [];
            return install.devices.filter(device => device.deviceType !== 'zigbee' && device.deviceType !== 'roomControl');
        }

        async function loadDevices() {
            try {
                const response = await fetch('/api/devices');
                const devicesByInstall = await response.json();
                installations = devicesByInstall;

                // Without ?installationId= the page shows the house selected in the navigation
                if (!currentInstallationId && window.ViCockpit) {
                    await ViCockpit.ready;
                    const house = ViCockpit.house();
                    if (house && devicesByInstall.some(i => i.installationId === house.installationId)) {
                        currentInstallationId = house.installationId;
                    }
                }

                // Set first installation if none selected
                if (!currentInstallationId && devicesByInstall.length > 0) {
                    currentInstallationId = devicesByInstall[0].installationId;
                }

                // If gatewaySerial not set yet, get it from first heating device (not SmartClimate)
                if (!currentGatewaySerial && currentInstallationId) {
                    const heatingDevices = heatingDevicesOf(devicesByInstall.find(i => i.installationId === currentInstallationId));
                    if (heatingDevices.length > 0) {
                        // Take the first heating device and initialize both deviceId AND gatewaySerial
                        currentDeviceId = heatingDevices[0].deviceId;
                        currentGatewaySerial = heatingDevices[0].gatewaySerial || '';
                    }
                }

                // Device tabs for the selected installation (after initializing currentDeviceId and currentGatewaySerial)
                renderDeviceTabs();
                renderInstallationHead();

            } catch (error) {
                showError('Fehler beim Laden der Geräte: ' + error.message);
            }
        }

        function renderInstallationHead() {
            const install = installations.find(i => i.installationId === currentInstallationId);
            if (!install) return;

            document.getElementById('currentInstallation').textContent = install.description || install.installationId;
            // The location only says something new when the installation has a name of its own
            const location = install.location && install.location !== install.description ? install.location : '';
            document.getElementById('installationLocation').textContent = location;
        }

        // Kind of device, as far as type and model name tell it
        function deviceKindLabel(device) {
            const typeLabels = {
                systemController: 'Systemregler',
                indoorUnit: 'Inneneinheit',
                outdoorUnit: 'Außeneinheit'
            };
            if (typeLabels[device.deviceType]) return typeLabels[device.deviceType];

            const model = (device.modelId || '').toLowerCase();
            if (model.includes('vitocal')) return 'Wärmepumpe';
            if (/vitodens|vitocrossal|vitopend/.test(model)) return 'Gas-Brennwertgerät';
            if (/vitoladens|vitorondens/.test(model)) return 'Öl-Brennwertgerät';
            if (model.includes('vitoligno')) return 'Holzheizkessel';
            if (model.includes('vitovalor')) return 'Brennstoffzelle';
            return 'Wärmeerzeuger';
        }

        // One tab per heating device of the installation
        function renderDeviceTabs() {
            const tabs = document.getElementById('deviceTabs');
            const heatingDevices = heatingDevicesOf(installations.find(i => i.installationId === currentInstallationId));

            // If current device not in list, select first
            const currentKey = `${currentGatewaySerial}_${currentDeviceId}`;
            if (heatingDevices.length > 0 && !heatingDevices.some(d => `${d.gatewaySerial}_${d.deviceId}` === currentKey)) {
                currentDeviceId = heatingDevices[0].deviceId;
                currentGatewaySerial = heatingDevices[0].gatewaySerial || '';
            }
            if (heatingDevices.length === 0) {
                // Fallback to Device 0
                currentDeviceId = '0';
            }

            tabs.innerHTML = heatingDevices.map(device => {
                const kind = deviceKindLabel(device);
                const selected = device.gatewaySerial === currentGatewaySerial && device.deviceId === currentDeviceId;
                // "E3_Vitocal_14" reads better as "Vitocal 14"
                const model = (device.modelId || '').replace(/^E3_/, '').replace(/_/g, ' ');
                const name = device.displayName && device.displayName !== device.modelId ? device.displayName : model;
                const icon = kind === 'Wärmepumpe' ? 'fan' : (kind.includes('kessel') || kind.includes('Brennwert') ? 'heating' : 'gateway');

                return `
                    <button type="button" class="vc-tab" role="tab" aria-selected="${selected}"
                            title="${escapeHtml(device.modelId)} · Gerät ${escapeHtml(device.deviceId)} · Gateway ${escapeHtml(device.gatewaySerial || '')}"
                            data-gateway-serial="${escapeHtml(device.gatewaySerial || '')}" data-device-id="${escapeHtml(device.deviceId)}">
                        ${uiIcon(icon)}
                        <span class="vc-tab__text">
                            <span class="vc-tab__title">${kind}</span>
                            <span class="vc-tab__sub">${escapeHtml(name)}</span>
                        </span>
                    </button>
                `;
            }).join('');
        }

        // Keeps the address in step with the selection, so that reloading shows the same device
        function updateAddress() {
            const params = new URLSearchParams({
                installationId: currentInstallationId,
                gatewaySerial: currentGatewaySerial,
                deviceId: currentDeviceId
            });
            history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
        }

        // Empties the page before another device is shown
        function resetDashboard() {
            const contentDiv = document.getElementById('dashboardContent');
            delete contentDiv.dataset.loaded;
            contentDiv.innerHTML = '';
            document.getElementById('dashboardDetails').innerHTML = '';
            document.getElementById('sectionAnchors').hidden = true;
            // The consumption belongs to the device; the chart stays and loads the data of the new one
            document.getElementById('consumption-stats-section')?.remove();
            document.getElementById('consumptionMeters').innerHTML = '';
            document.getElementById('verbrauch').hidden = true;
        }

        function selectDevice(gatewaySerial, deviceId) {
            currentGatewaySerial = gatewaySerial || '';
            currentDeviceId = deviceId || '0';
            renderDeviceTabs();
            updateAddress();
            resetDashboard();
            loadDashboard(false); // Use cache when switching devices
        }

        function selectInstallation(installationId) {
            currentInstallationId = installationId;
            // The tabs select the first heating device of the new installation
            currentGatewaySerial = '';
            currentDeviceId = '0';
            renderDeviceTabs();
            renderInstallationHead();
            updateAddress();
            resetDashboard();
            loadDashboard(false); // Use cache when switching installations
        }

        // Shows or hides a section of the page together with its jump mark
        function setDashboardSection(id, visible) {
            const section = document.getElementById(id);
            if (section) section.hidden = !visible;
            const anchor = document.querySelector(`#sectionAnchors a[href="#${id}"]`);
            if (anchor) anchor.hidden = !visible;
            if (visible) followHash();
        }

        // Small curves of the last hours below the readouts that name a column of the data recording
        // (uiReadout opts.history); a click shows that series in the history further down
        function attachHistoryCurves(rows) {
            if (!rows.length) return;
            document.querySelectorAll('#dashboardContent [data-history], #dashboardDetails [data-history]').forEach(el => {
                const value = parseFloat(el.dataset.historyValue);
                const column = el.dataset.history;
                const scale = parseFloat(el.dataset.historyScale) || 1;
                const digits = parseInt(el.dataset.historyDigits, 10);
                const curve = window.ViCockpit.spark({
                    points: window.ViCockpit.sparkPoints(rows, column).map(point => ({ t: point.t, v: point.v * scale })),
                    value: isNaN(value) ? null : value,
                    unit: el.dataset.historyUnit,
                    digits: isNaN(digits) ? 1 : digits,
                    label: (el.querySelector('.vc-label')?.textContent || '').trim(),
                    href: '#verlauf',
                    onOpen: typeof focusTemperatureSeries === 'function' ? () => {
                        focusTemperatureSeries(column);
                        document.getElementById('verlauf').scrollIntoView({ block: 'start' });
                    } : null,
                });
                if (curve) el.append(curve);
            });
        }

        // A link like /dashboard#verlauf (from the overview): the browser cannot jump there on its
        // own, because the section only appears once its data has arrived. Only the address the page
        // was opened with counts, so that a later refresh never moves the page, and only once.
        let pendingHash = '';
        try {
            pendingHash = decodeURIComponent(location.hash.slice(1));
        } catch (err) {
            // A broken address is no jump mark of this page
        }
        function followHash() {
            if (!pendingHash) return;
            const target = document.getElementById(pendingHash);
            if (!target || target.hidden || !document.getElementById('dashboardContent').dataset.loaded) return;
            pendingHash = '';
            requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
        }

        async function loadDashboard(forceRefresh = false) {
            const contentDiv = document.getElementById('dashboardContent');
            const refreshBtn = document.getElementById('refreshBtn');

            // The first load shows placeholders; later loads keep the values until the new ones arrive
            if (!contentDiv.dataset.loaded) {
                contentDiv.innerHTML = `
                    <div class="vc-grid hz-instruments" aria-label="Lade Daten">
                        ${'<div class="vc-card"><div class="vc-skeleton vc-skeleton--line"></div><div class="vc-skeleton vc-skeleton--value"></div><div class="vc-skeleton"></div></div>'.repeat(4)}
                    </div>
                `;
            }
            contentDiv.setAttribute('aria-busy', 'true');
            refreshBtn.classList.add('is-busy');

            try {
                // Get current device to extract gateway serial
                const currentInstall = installations.find(i => i.installationId === currentInstallationId);
                if (!currentInstall || !currentInstall.devices) {
                    throw new Error('Installation nicht gefunden');
                }

                // Find device by BOTH gatewaySerial AND deviceId (because multiple devices can have the same deviceId!)
                const currentDevice = currentInstall.devices.find(d =>
                    d.deviceId === currentDeviceId && d.gatewaySerial === currentGatewaySerial
                );

                if (!currentDevice) {
                    console.error('Device not found!', {
                        currentDeviceId,
                        currentGatewaySerial,
                        availableDevices: currentInstall.devices
                    });
                    throw new Error(`Gerät nicht gefunden: ${currentDeviceId} @ ${currentGatewaySerial}`);
                }

                const gatewaySerial = currentDevice.gatewaySerial || '';
                const refreshParam = forceRefresh ? '&refresh=true' : '';

                // Gas boiler of a hybrid: its values for the plant diagram of the heat pump, loaded alongside.
                // Kept while the same device is shown, so a reload does not draw the diagram without them first.
                const partnerKey = [currentInstallationId, gatewaySerial, currentDeviceId].join('|');
                if (!window.plantPartner || window.plantPartner.forKey !== partnerKey) window.plantPartner = null;
                if (currentDevice.deviceType === 'heating') {
                    loadPlantPartner(currentInstall, currentDevice).then((partner) => {
                        if (!partner || [currentInstallationId, currentGatewaySerial, currentDeviceId].join('|') !== partnerKey) return;
                        window.plantPartner = Object.assign(partner, { forKey: partnerKey });
                        if (typeof refreshPlantDiagram === 'function') refreshPlantDiagram();
                    });
                }
                // From the local database, there long before the features: the curves come with the values
                const historyRows = window.ViCockpit.sparkHistory(currentInstallationId, gatewaySerial, currentDeviceId);

                const response = await fetch(`/api/features?installationId=${currentInstallationId}&gatewaySerial=${gatewaySerial}&deviceId=${currentDeviceId}${refreshParam}`);
                if (!response.ok) {
                    throw new Error('API Fehler: ' + response.status);
                }

                const features = await response.json();

                // Add device info to features for display
                features.deviceInfo = currentDevice;

                // Store current device info globally for RPM calculation
                window.currentDeviceInfo = currentDevice;
                window.currentDeviceType = currentDevice.deviceType;

                if (currentDevice.deviceType === 'heating') {
                    await loadDeviceSettings(currentDevice.installationId, currentDevice.deviceId);
                    await loadSavedHybridProControlSettings(currentDevice.accountId, currentDevice.installationId, currentDevice.deviceId);
                }

                // Another device was selected while this one was loading
                if (currentDevice.deviceId !== currentDeviceId || currentDevice.gatewaySerial !== currentGatewaySerial ||
                    currentDevice.installationId !== currentInstallationId) {
                    return;
                }

                renderDashboard(features);
                attachHistoryCurves(await historyRows);
                contentDiv.dataset.loaded = '1';
                updateLastUpdate();
                followHash();

                // Initialize temperature chart if function exists
                if (currentDevice.deviceType !== 'indoorUnit' && typeof initTemperatureChart === 'function') {
                    initTemperatureChart();
                } else {
                    document.getElementById('temperature-chart-section')?.remove();
                    setDashboardSection('verlauf', false);
                }

            } catch (error) {
                showError('Fehler beim Laden der Features: ' + error.message);
                delete contentDiv.dataset.loaded;
                contentDiv.innerHTML = `<div class="vc-alert" data-tone="error">${uiIcon('alert')}<span>Fehler beim Laden der Daten: ${escapeHtml(error.message)}</span></div>`;
                document.getElementById('dashboardDetails').innerHTML = '';
            } finally {
                contentDiv.removeAttribute('aria-busy');
                refreshBtn.classList.remove('is-busy');
            }
        }


        // The gas boiler belonging to a heat pump of the same house (hybrid), for the plant diagram.
        // Boilers themselves need none. As a rule served from the feature cache of the server.
        async function loadPlantPartner(install, device) {
            if (!install || typeof summarizePlantPartner !== 'function' || /vito(dens|crossal|ladens)/i.test(device.modelId || '')) return null;
            const others = heatingDevicesOf(install).filter(d => d.deviceType === 'heating' &&
                !(d.deviceId === device.deviceId && d.gatewaySerial === device.gatewaySerial));
            const gasFirst = (d) => Number(/vitodens|gas/i.test(d.modelId || ''));
            others.sort((a, b) => gasFirst(b) - gasFirst(a));
            for (const other of others.slice(0, 2)) {
                try {
                    const response = await fetch(`/api/features?installationId=${encodeURIComponent(install.installationId)}&gatewaySerial=${encodeURIComponent(other.gatewaySerial || '')}&deviceId=${encodeURIComponent(other.deviceId)}`);
                    if (!response.ok) continue;
                    const partner = summarizePlantPartner(await response.json(), Object.assign({ installationId: install.installationId }, other));
                    if (partner) return partner;
                } catch (error) {
                    // Without the boiler values the diagram shows what the heat pump reports
                }
            }
            return null;
        }

        function translateMode(mode) {
            const modes = {
                'standby': 'Standby',
                'heating': 'Heizen',
                'cooling': 'Kühlen',
                'heatingCooling': 'Heizen/Kühlen',
                'dhw': 'Warmwasser',
                'dhwAndHeating': 'Heizen + Warmwasser',
                'forcedReduced': 'Reduziert',
                'forcedNormal': 'Normal',
                'normal': 'Normal'
            };
            return modes[mode] || mode;
        }

        // Numbers are shown the German way, with a decimal comma
        function formatNum(val, decimals = 1) {
            if (val === null || val === undefined) return '--';
            if (typeof val === 'number') {
                return val.toFixed(decimals).replace('.', ',');
            }
            return val;
        }

        // Check if a feature value contains a valid numeric value (not a status object)
        function isValidNumericValue(featureValue) {
            if (!featureValue || featureValue.value === undefined || featureValue.value === null) {
                return false;
            }
            // If value is an object (e.g., {status: {type: "string", value: "notConnected"}}),
            // it's not a valid numeric value
            if (typeof featureValue.value === 'object') {
                return false;
            }
            // Check if it's a number
            return typeof featureValue.value === 'number';
        }

        // Format units to be more readable
        function formatUnit(unit, value = null) {
            if (!unit) return '';

            const unitMap = {
                'celsius': '°C',
                'ampere': 'A',
                'watt': 'W',
                'kilowatt': 'kW',
                'hour': 'Std.',
                'hours': 'Std.',
                'kilowattHour': 'kWh',
                'percent': '%',
                'bar': 'bar',
                'revolutionsPerSecond': 'U/s',
                'revolutionsPerMinute': 'U/min',
                'cubicMeter': 'm³',
                'cubicMeterPerHour': 'm³/h',
                'litersPerHour': 'l/h',
                'liter/hour': 'l/h',
                'kelvin': 'K'
            };

            // Special case: Convert watt to kilowatt if value is large
            if (unit === 'watt' && value !== null && value >= 1000) {
                return 'kW';
            }

            return unitMap[unit] || unit;
        }

        // Helper function to unwrap nested value objects
        // Handles cases where value contains another {value: X, unit: Y} structure
        function unwrapValue(val) {
            // Recursively unwrap nested objects
            while (val && typeof val === 'object' && val.value !== undefined) {
                val = val.value;
            }
            return val;
        }

        // Zentrale Spreizungs-Berechnung für alle Dashboard-Komponenten
        // Verwendet je nach Einstellung Sekundärkreis (ODU/mit Puffer) oder Heizkreis (IDU/ohne Puffer)
        // Fallback auf BoilerTemp (z.B. 250-A mit Puffer)
        function calculateSpreizung(kf, hasHotWaterBuffer) {
            let spreizung = null;
            let supplyTemp = null;
            let returnTemp = null;
            let usedBoilerFallback = false;
            let label = 'Spreizung';

//  the values as set up in dashboard-render-engine.js 
//      kf.supplyTemp: find(['heating.circuits.0.sensors.temperature.supply']),                  // Vorlauf zum Heizkreis IDU
//      kf.secondarySupplyTemp: find(['heating.secondaryCircuit.sensors.temperature.supply']),   // Vorlauf von ODU zur IDU
//
//      kf.returnTemp: find(['heating.sensors.temperature.return']),                             // Rücklauf IDU  --> = Zulauf Wärmetauscher ODU

            // default to ODU secondary circuit
            if (kf.secondarySupplyTemp && kf.returnTemp) {
                const supplyVal = unwrapValue(kf.secondarySupplyTemp.value);
                const returnVal = unwrapValue(kf.returnTemp.value);
                if (typeof supplyVal === 'number' && typeof returnVal === 'number') {
                    spreizung = supplyVal - returnVal;
                    supplyTemp = supplyVal;
                    returnTemp = returnVal;
                    label = 'Spreizung Sekundärkreis';
                }
            }
            // kf.secondarySupplyTemp not set: use alternativ kf.supplyTemp
            // systems without buffer always use kf.supplyTemp (i.e.circuit0)
            if ((supplyTemp === null ) || (hasHotWaterBuffer == false)){
                if (kf.supplyTemp && kf.returnTemp) {
                    const supplyVal = unwrapValue(kf.supplyTemp.value);
                    const returnVal = unwrapValue(kf.returnTemp.value);
                    if (typeof supplyVal === 'number' && typeof returnVal === 'number') {
                        spreizung = supplyVal - returnVal;
                        supplyTemp = supplyVal;
                        returnTemp = returnVal;
                        label = 'Spreizung Heizkreis';
                    }
                }
            }
            
            // Fallback für 250-A und ähnliche Anlagen:
            // wenn Wärmeerzeuge höher, dann verwende BoilerTemp statt supplyTemp
            if (kf.boilerTemp && supplyTemp !== null && returnTemp !== null) {
                const boilerVal = unwrapValue(kf.boilerTemp.value);
                if (typeof boilerVal === 'number' && boilerVal > supplyTemp) {
                    spreizung = boilerVal - returnTemp;
                    supplyTemp = boilerVal;
                    usedBoilerFallback = true;
                    label = 'Spreizung W.-Erzeuger';
                }
            }

            return {
                spreizung: spreizung,
                supplyTemp: supplyTemp,
                returnTemp: returnTemp,
                usedBoilerFallback: usedBoilerFallback,
                label: label,
                isValid: spreizung !== null && spreizung > 0
            };
        }

        function formatValue(featureValue) {
            if (!featureValue || featureValue.value === undefined) {
                return '--';
            }
            let val = unwrapValue(featureValue.value);
            const unit = featureValue.unit;

            // Handle case where val is still an object (should not happen after unwrap, but be safe)
            if (typeof val === 'object') {
                console.warn('formatValue: Could not unwrap value, got object:', val);
                return '--';
            }

            // Special case: Convert watt to kilowatt
            if (unit === 'watt' && val >= 1000) {
                return formatNum(val / 1000) + ' ' + formatUnit('kilowatt');
            }

            return formatNum(val) + (unit ? ' ' + formatUnit(unit, val) : '');
        }

        function showError(message) {
            const errorDiv = document.getElementById('errorContainer');
            errorDiv.innerHTML = `<div class="vc-alert" data-tone="error">${uiIcon('alert')}<span>${escapeHtml(message)}</span></div>`;
            setTimeout(() => {
                errorDiv.innerHTML = '';
            }, 5000);
        }

        function updateLastUpdate() {
            const now = new Date();
            const stamp = document.getElementById('lastUpdate');
            stamp.textContent = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
            stamp.title = 'Letzte Aktualisierung: ' + now.toLocaleTimeString('de-DE');
        }

        function startAutoRefresh() {
            if (autoRefreshInterval) {
                clearInterval(autoRefreshInterval);
            }
            autoRefreshInterval = setInterval(() => {
                loadDashboard();
            }, 600000); // Every 10 minutes
        }

        // Event Listeners
        document.getElementById('deviceTabs').addEventListener('click', (e) => {
            const tab = e.target.closest('.vc-tab');
            if (!tab || tab.getAttribute('aria-selected') === 'true') return;
            selectDevice(tab.dataset.gatewaySerial, tab.dataset.deviceId);
        });

        document.getElementById('refreshBtn').addEventListener('click', () => {
            console.log('Manual refresh triggered');
            loadDashboard(true); // Force refresh only on manual refresh button
        });

        document.getElementById('debugBtn').addEventListener('click', () => {
            showDebugDevices();
        });

        // Debug functionality
        let showAllDevices = false;
        let showJsonView = false;
        let currentDebugData = null;
        let deviceFeatures = {}; // Store features per device

        // Initialize once all dashboard scripts are loaded
        window.addEventListener('DOMContentLoaded', init);
