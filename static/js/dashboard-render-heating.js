// Dashboard Render - Heating Views
// Rendering functions for standard heating devices (Vitocal/Vitodens).
// Every function returns the markup of one part of the page, built from the helpers in dashboard-ui.js.

        // Returns true if the compressor is currently running.
        // Prefers the boolean compressorActive field; falls back to compressorSpeed > 0.
        function isCompressorRunning(kf) {
            if (kf.compressorActive) {
                return kf.compressorActive.value;
            }
            return kf.compressorSpeed && kf.compressorSpeed.value > 0;
        }

        // Hot water is being heated when the 4/3-way valve points to the cylinder
        function isDhwCharging(kf) {
            return Boolean(kf.fourWayValve) &&
                (kf.fourWayValve.value === 'domesticHotWater' || kf.fourWayValve.value === 'climateCircuitTwoDefrostDomesticHotWater');
        }

        // Property of a feature that extractKeyFeatures does not cover, read from the raw API data
        function rawFeatureProperty(featureName, propertyName) {
            const rawFeatures = window.currentFeaturesData && window.currentFeaturesData.rawFeatures;
            const feature = rawFeatures ? rawFeatures.find(f => f.feature === featureName) : null;
            if (!feature || feature.isEnabled === false || !feature.properties) return null;
            const property = feature.properties[propertyName];
            return property && property.value !== undefined ? property.value : null;
        }

        // Factor for the shown compressor speed from the device settings (#308: some devices report
        // twice the speed); 1 without one
        function compressorSpeedFactor() {
            const device = window.currentDeviceInfo;
            const settings = device && (window.deviceSettingsCache || {})[`${device.installationId}_${device.deviceId}`];
            return settings && typeof settings.speedFactor === 'number' && settings.speedFactor > 0 ? settings.speedFactor : 1;
        }

        // From the reported compressor speed to U/min: revolutions per second times 60 and the factor
        function compressorSpeedScale(kf) {
            return kf && kf.compressorSpeed && kf.compressorSpeed.unit === 'revolutionsPerSecond' ? 60 * compressorSpeedFactor() : 1;
        }

        // All property values of an enabled feature as { name: value }, or null
        function rawFeatureValues(featureName) {
            const rawFeatures = window.currentFeaturesData && window.currentFeaturesData.rawFeatures;
            const feature = rawFeatures ? rawFeatures.find(f => f.feature === featureName) : null;
            if (!feature || feature.isEnabled === false || !feature.properties || !Object.keys(feature.properties).length) return null;
            return Object.fromEntries(Object.entries(feature.properties).map(([name, property]) => [name, property ? property.value : null]));
        }

        // Grid operator control (§14a EnWG) and locks, as the device reports them; null without any of it.
        // limitation names how the control is connected ("14aOff", "14aEEBUS" …), not whether it limits now (#307).
        // That says statusReport.consumption.status: "unlimitedAutonomous" or "unlimitedControlled" while the
        // power draw is not limited. Its limit is in W; -1, 0 and 1000000 stand for no limit.
        function gridState() {
            const limitation = rawFeatureProperty('device.power.consumption.limitation', 'value');
            const report = rawFeatureValues('device.power.statusReport.consumption');
            const externalLock = [rawFeatureProperty('heating.external.lock', 'active'), rawFeatureProperty('device.lock.external', 'active')]
                .filter(value => value !== null);
            const malfunctionLock = rawFeatureProperty('device.lock.malfunction', 'active');
            if (limitation === null && !report && !externalLock.length && malfunctionLock === null) return null;
            const status = report && typeof report.status === 'string' ? report.status : null;
            const limitationOn = typeof limitation === 'string' && !/off$/i.test(limitation);
            const limited = Boolean(status && /limit/i.test(status) && !/^unlimited/i.test(status));
            const limit = report && typeof report.limit === 'number' && report.limit > 0 && report.limit < 1000000 ? report.limit : null;
            return {
                limitation,
                limitationOn,
                status,
                limit,
                limited,
                externalLock: externalLock.length ? externalLock.some(Boolean) : null,
                malfunctionLock,
            };
        }

        // Normal range of the system pressure from heating.configuration.pressure.total, or null
        function pressureRange() {
            const config = rawFeatureValues('heating.configuration.pressure.total');
            if (!config || typeof config.defaultPressure !== 'number' || typeof config.normalPressureDelta !== 'number') return null;
            return {
                target: config.defaultPressure,
                low: config.defaultPressure - config.normalPressureDelta,
                high: config.defaultPressure + config.normalPressureDelta,
                max: typeof config.maximumPressure === 'number' ? config.maximumPressure : null,
            };
        }

        // A heat pump whose second heat generator is a gas boiler. heating.secondaryHeatGenerator is what
        // ViCare calls the (external) Zusatzheizung, in a hybrid the gas boiler, also with connectionType
        // "internal"; the heating rod is always heating.heatingRod. Hybrid if the device has a burner itself (e.g. Vitocaldens), a boiler
        // of the same house was found (window.plantPartner, dashboard-core.js), or the heat pump has fossil
        // prices or energy factors together with the three-way valve to the boiler.
        function isGasHybrid(kf) {
            if (!kf || !(kf.compressorSpeed || kf.compressorActive || kf.compressorHours || kf.compressorInletTemp)) return false;
            if (kf.burnerModulation) return true;
            if (window.plantPartner && window.plantPartner.burner) return true;
            const fossil = kf.hybridFossilEnergyFactor || kf.hybridFossilPriceNormal || kf.hybridFossilPriceLow;
            return Boolean(fossil && rawFeatureProperty('heating.secondaryHeatGenerator.valves.threeWay', 'current') !== null);
        }

        // Whether the heating rod heats right now: true, false, or null when the device does not say.
        // heating.heatingRod {active} is not that: like heating.secondaryHeatGenerator {active}, which stays
        // true while that generator is off, it says the rod is there or released (#306). Running is
        // heating.heatingRod.status, overall or one of its levels (older models such as Vitocal 333-G), or a
        // current power draw or heat output above zero. Newer E3 heat pumps report none of these.
        function heatingRodRunning() {
            const states = ['overall', 'level1', 'level2', 'level3']
                .map(level => rawFeatureProperty('heating.heatingRod.status', level))
                .filter(value => value !== null);
            const outputs = ['heating.heatingRod.power.consumption.current', 'heating.heatingRod.heat.production.current']
                .map(feature => rawFeatureProperty(feature, 'value'))
                .filter(value => typeof value === 'number');
            if (!states.length && !outputs.length) return null;
            return states.some(value => value === true || value === 'on' || value === 'active') || outputs.some(value => value > 0);
        }

        // What the device reports about its heating rod; each field null when not reported
        function heatingRodInfo() {
            const number = (feature, property) => {
                const value = rawFeatureProperty(feature, property);
                return typeof value === 'number' ? value : null;
            };
            const energy = (period) => {
                const heating = number('heating.heatingRod.power.consumption.summary.heating', period);
                const dhw = number('heating.heatingRod.power.consumption.summary.dhw', period);
                return heating === null && dhw === null ? null : (heating || 0) + (dhw || 0);
            };
            const present = rawFeatureProperty('heating.heatingRod', 'active');
            const running = heatingRodRunning();
            const approvedHeating = rawFeatureProperty('heating.configuration.heatingRod.heating', 'useApproved');
            const approvedDhw = rawFeatureProperty('heating.configuration.heatingRod.dhw', 'useApproved');
            return {
                known: present !== null || running !== null || approvedHeating !== null || approvedDhw !== null,
                running,
                approvedHeating,
                approvedDhw,
                starts: number('heating.heatingRod.statistics', 'starts'),
                hours: number('heating.heatingRod.statistics', 'hours'),
                levelOneSeconds: number('heating.heatingRod.runtime', 'levelOne'),
                levelTwoSeconds: number('heating.heatingRod.runtime', 'levelTwo'),
                energyToday: energy('currentDay'),
                energyYear: energy('currentYear'),
            };
        }

        // What the heating rod is approved for in the device configuration (useApproved), or null
        function heatingRodApproval(rod) {
            const { approvedHeating: heating, approvedDhw: dhw } = rod;
            if (heating === null && dhw === null) return null;
            if (heating && dhw) return 'Heizen und Warmwasser';
            if (heating) return 'Heizen';
            if (dhw) return 'Warmwasser';
            return 'nein';
        }

        // Name of the second heat generator: the gas boiler in a hybrid, otherwise neutral
        function secondaryHeaterName(kf) {
            return isGasHybrid(kf) ? 'Gas-Brennwertgerät' : 'Zusatzheizung';
        }

        // State of the secondary heat generator (heating rod or boiler of a hybrid system)
        function secondaryHeaterState(kf) {
            const heaterStatus = kf.secondaryHeater.value;
            const heaterState = kf.secondaryHeaterState?.value;
            const isInactive = (v) => !v || v === 'off' || v === 'standby';
            // Active if either status or state reports activity
            const isActive = !isInactive(heaterStatus) || !isInactive(heaterState);
            const heaterLabels = {
                'heating': 'Heizen',
                'standby': 'Standby',
                'on': 'Ein',
                'off': 'Aus'
            };
            const heaterValue = isInactive(heaterStatus) && isActive ? heaterState : heaterStatus;
            return { isActive, label: heaterLabels[heaterValue] || heaterValue };
        }

        // The operating state at a glance: one lamp per part of the system
        function renderStatusLamps(kf) {
            const lamps = [];
            const lamp = (label, value, state = '') => lamps.push(`
                <div class="vc-lampbox" data-state="${state || 'off'}">
                    ${uiLamp(state)}
                    <span class="vc-label">${label}</span>
                    <span class="vc-lampbox__value">${String(value).replace(/(\d) (?=\S)/g, '$1&nbsp;')}</span>
                </div>
            `);

            if (kf.operatingMode && kf.operatingMode.value) {
                lamp('Betrieb', translateMode(kf.operatingMode.value), kf.operatingMode.value === 'standby' ? '' : 'on');
            }

            if (kf.compressorActive || kf.compressorSpeed) {
                const running = isCompressorRunning(kf);
                // In U/min like the compressor card and the schema
                const speed = !(kf.compressorSpeed && isValidNumericValue(kf.compressorSpeed)) ? 'Läuft'
                    : kf.compressorSpeed.unit === 'revolutionsPerSecond' ? `${formatNum(kf.compressorSpeed.value * compressorSpeedScale(kf), 0)} U/min`
                    : formatValue(kf.compressorSpeed);
                lamp('Verdichter', running ? speed : 'Aus', running ? 'on' : '');
            }

            if (kf.burnerModulation) {
                const modulation = kf.burnerModulation.value;
                lamp('Brenner', modulation > 0 ? `Modulation ${formatNum(modulation, 0)} %` : 'Aus', modulation > 0 ? 'on' : '');
            }

            if (kf.dhwTemp) {
                const charging = isDhwCharging(kf);
                lamp('Warmwasser', charging ? 'Wird erwärmt' : formatValue(kf.dhwTemp), charging ? 'on' : '');
            }

            if (kf.secondaryHeater?.value) {
                const heater = secondaryHeaterState(kf);
                lamp(secondaryHeaterName(kf), heater.label, heater.isActive ? 'on' : '');
            }

            // The heating rod is a part of its own; only shown while it heats
            if (heatingRodRunning() === true) {
                lamp('Heizstab', 'An', 'on');
            }

            // Only shown while it happens
            if (rawFeatureProperty('heating.outdoor.defrosting', 'active') === true) {
                lamp('Abtauung', 'Aktiv', 'warn');
            }

            // Grid operator limits the power draw (§14a), or the device is locked; only while it happens
            const grid = gridState();
            if (grid && grid.limited) {
                lamp('§14a', grid.limit !== null ? `Begrenzt auf ${formatNum(grid.limit / 1000)} kW` : 'Begrenzt', 'warn');
            }
            if (grid && grid.externalLock) lamp('Sperre', 'Extern gesperrt', 'warn');
            if (grid && grid.malfunctionLock) lamp('Sperre', 'Störung', 'alarm');

            return lamps.length ? `<div class="vc-lamps" role="status" aria-label="Betriebszustand">${lamps.join('')}</div>` : '';
        }

        // Top of the page: name of the device, its lamps and the instruments with the most important values
        function renderDeviceHeader(deviceInfo, kf) {
            // Prefer device.name feature over modelId/displayName
            let deviceTitle = deviceInfo.modelId || deviceInfo.displayName;
            const typeLabels = {
                systemController: 'Systemregler',
                indoorUnit: 'Inneneinheit',
                outdoorUnit: 'Außeneinheit'
            };
            if (window.currentDeviceReadOnly && typeLabels[deviceInfo.deviceType]) {
                deviceTitle = `${typeLabels[deviceInfo.deviceType]} (${deviceInfo.modelId})`;
            }
            if (kf.deviceName && kf.deviceName.value) {
                deviceTitle = kf.deviceName.value;
            }

            // Get deviceSettings only once - used throughout this function
            const deviceKey = `${deviceInfo.installationId}_${deviceInfo.deviceId}`;
            const deviceSettings = window.deviceSettingsCache[deviceKey];

            let hasHotWaterBuffer = true; // default
            if (deviceSettings && deviceSettings.hasHotWaterBuffer !== null && deviceSettings.hasHotWaterBuffer !== undefined) {
                hasHotWaterBuffer = deviceSettings.hasHotWaterBuffer;
            }

            const correctionFactor = deviceSettings?.powerCorrectionFactor || 1.0;

            // Show settings button for heat pumps (devices with compressor)
            const hasCompressor = kf.compressorSpeed || kf.compressorActive || kf.compressorHours;
            const settingsButton = hasCompressor && !window.currentDeviceReadOnly ? `
                <button type="button" class="vc-btn vc-btn--sm" onclick="openDeviceSettingsModal('${deviceInfo.installationId}', '${deviceInfo.deviceId}')">
                    ${uiIcon('settings')}<span>Geräteeinstellungen</span>
                </button>
            ` : '';

            // Check if this is a hybrid system and show Hybrid Pro Control button
            // Only consider it a hybrid if the status feature has an actual value (not null/undefined)
            const isHybrid = kf.secondaryHeatGeneratorStatus != null && typeof kf.secondaryHeatGeneratorStatus?.value === 'string';
            const hybridProControlButton = isHybrid && !window.currentDeviceReadOnly ? `
                <button type="button" class="vc-btn vc-btn--sm" onclick="openHybridProControlModal('${deviceInfo.installationId}', '${deviceInfo.deviceId}', '${deviceInfo.gatewaySerial}')">
                    ${uiIcon('edit')}<span>Hybrid Pro Control</span>
                </button>
            ` : '';

            // Readouts are collected per instrument. Each entry renders itself in the size it is given:
            // the first one of an instrument becomes its leading value, the others follow smaller.
            const outside = [];
            const water = [];
            const storage = [];
            const power = [];
            const feature = (label, value, opts = {}) => (size) => uiFeatureReadout(label, value, { ...opts, size });
            const number = (label, value, unit, opts = {}) => (size) => uiReadout(label, value, unit, { ...opts, size });

            // --- Außen & Quelle ---
            if (kf.outsideTemp) {
                outside.push(feature('Außentemperatur', kf.outsideTemp, { history: 'outside_temp' }));
            }
            if (kf.calculatedOutsideTemp) {
                outside.push(feature('Außen gedämpft', kf.calculatedOutsideTemp, { title: 'Gedämpfte Außentemperatur', history: 'calculated_outside_temp' }));
            }
            if (kf.primarySupplyTemp) {
                // Determine label: check device settings first, then fall back to auto-detection
                let label = 'Primärkreis-Vorlauf'; // Default

                if (deviceSettings && deviceSettings.useAirIntakeTemperatureLabel !== null && deviceSettings.useAirIntakeTemperatureLabel !== undefined) {
                    // Use the explicit setting from device settings
                    label = deviceSettings.useAirIntakeTemperatureLabel ? 'Lufteintritt' : 'Primärkreis-Vorlauf';
                } else {
                    // Fall back to auto-detection based on compressor sensors
                    const isVitocal = kf.compressorActive || kf.compressorSpeed || kf.compressorInletTemp ||
                                     kf.compressorOutletTemp || kf.compressorOilTemp || kf.compressorMotorTemp ||
                                     kf.compressorPressure;
                    if (isVitocal) {
                        label = 'Lufteintritt';
                    }
                }
                outside.push(feature(label, kf.primarySupplyTemp, { history: 'hp_primary_circuit_supply_temp' }));
            }
            if (kf.primaryReturnTemp != null && (typeof kf.primaryReturnTemp?.value === 'number')) {
                outside.push(feature('Primärkreis-Rücklauf', kf.primaryReturnTemp, { history: 'primary_return_temp' }));
            }
            if (kf.primarySupplyTemp && kf.primaryReturnTemp) {
                const supplyValue = kf.primarySupplyTemp.value;
                const returnValue = kf.primaryReturnTemp.value;
                if (typeof returnValue === 'number' && typeof supplyValue === 'number') {
                    outside.push(number('Spreizung Primärkreis', formatNum(supplyValue - returnValue), 'K'));
                }
            }

            // --- Heizwasser ---
            if (kf.secondarySupplyTemp) {
                water.push(feature('Vorlauf Sekundärkreis', kf.secondarySupplyTemp, { history: 'hp_secondary_circuit_supply_temp' }));
            }
            if (kf.boilerTemp && typeof kf.boilerTemp.value === 'number') {
                // The lamp shows that the compressor is running
                const running = isCompressorRunning(kf);
                water.push(feature('Vorlauf Wärmeerzeuger', kf.boilerTemp,
                    { history: 'boiler_temp', ...(running ? { lamp: 'on', title: 'Verdichter läuft' } : {}) }));
            }
            // Gemeinsame Vorlauftemperatur (only show when NO hot water buffer)
            if (!hasHotWaterBuffer && kf.supplyTemp) {
                water.push(feature('Gemeinsamer Vorlauf', kf.supplyTemp, { history: 'heating_circuit_0_supply_temp' }));
            }
            if (kf.returnTemp) {
                water.push(feature('Rücklauf', kf.returnTemp, { history: 'return_temp' }));
            }
            // Only show spreizung when compressor is active or volumetric flow
            const volumetricFlowValue = kf.volumetricFlow ? unwrapValue(kf.volumetricFlow.value) : null;
            if ((typeof volumetricFlowValue === 'number' && volumetricFlowValue > 50.0) || isCompressorRunning(kf)) {
                // Spreizung Sekundärkreis/Heizkreis - use central calculation
                const spreizungResult = calculateSpreizung(kf, hasHotWaterBuffer);
                if (spreizungResult.spreizung !== null) {
                    water.push(number(spreizungResult.label, formatNum(spreizungResult.spreizung), 'K',
                        { history: 'heating_circuit_0_delta_t', historyValue: spreizungResult.spreizung }));
                }
            }
            // Solltemperatur (Heizkurve)
            if (kf.outsideTemp && kf.heatingCurveSlope && kf.heatingCurveShift) {
                const outsideTemp = kf.outsideTemp.value;
                const slope = kf.heatingCurveSlope.value;
                const shift = kf.heatingCurveShift.value;

                // Get room setpoint temperature (default: 20°C)
                let roomSetpoint = 20;
                if (window.heatingCurveData && window.heatingCurveData.roomTempSetpoint) {
                    roomSetpoint = window.heatingCurveData.roomTempSetpoint;
                }

                // Calculate target supply temperature using official Viessmann formula:
                // VT = RTSoll + Niveau - Neigung * DAR * (1.4347 + 0.021 * DAR + 247.9 * 10^-6 * DAR^2)
                // with DAR = AT - RTSoll
                const DAR = outsideTemp - roomSetpoint;
                let targetTemp = roomSetpoint + shift - slope * DAR * (1.4347 + 0.021 * DAR + 247.9 * 1e-6 * DAR * DAR);

                // Cap at max supply temperature if available
                const maxSupply = window.heatingCurveData && window.heatingCurveData.maxSupply;
                if (maxSupply !== null && maxSupply !== undefined && targetTemp > maxSupply) {
                    targetTemp = maxSupply;
                }

                water.push(number('Soll nach Heizkurve', formatNum(targetTemp), '°C',
                    { setpoint: true, title: 'Solltemperatur des Vorlaufs nach der Heizkurve' }));
            }

            // --- Speicher ---
            if (kf.dhwTemp) {
                // The lamp shows that hot water is being heated (4-way valve in domesticHotWater position)
                storage.push(feature('Warmwasser', kf.dhwTemp,
                    { history: 'dhw_temp', ...(isDhwCharging(kf) ? { lamp: 'on', title: 'Warmwasser wird erwärmt' } : {}) }));
            }
            if (kf.bufferTemp && typeof kf.bufferTemp.value === 'number') {
                storage.push(feature('Puffer', kf.bufferTemp, { history: 'buffer_temp' }));
            }
            if (kf.bufferTempTop && typeof kf.bufferTempTop.value === 'number') {
                storage.push(feature('Puffer oben', kf.bufferTempTop, { history: 'buffer_temp_top' }));
            }

            // --- Leistung (Energiecockpit) ---
            // Try to calculate thermal power and COP (either from flow or from direct features)
            let electricalPowerW = null;
            let thermalPowerW = null;

            // Try flow-based calculation first (primary method)
            if (kf.volumetricFlow) { // thermal power doesn't need compressor power
                // Use central spreizung calculation
                const spreizungResult = calculateSpreizung(kf, hasHotWaterBuffer);

                if (spreizungResult.isValid && typeof volumetricFlowValue === 'number') {
                    // Calculate water density based on supply temperature
                    const waterDensity = getWaterDensity(spreizungResult.supplyTemp); // kg/m³
                    const specificHeatCapacity = 4180; // J/(kg·K)

                    // Convert volumetric flow from l/h to m³/s
                    const volumetricFlowM3s = volumetricFlowValue / 3600000;

                    // Calculate mass flow: ṁ = ρ × V̇
                    const massFlow = waterDensity * volumetricFlowM3s; // kg/s

                    // Calculate thermal power: Q = ṁ × c × ΔT
                    thermalPowerW = massFlow * specificHeatCapacity * spreizungResult.spreizung; // W

                    // Get electrical power with correction factor
                    if (kf.compressorPower && kf.compressorPower.value !== undefined) {
                        electricalPowerW = unwrapValue(kf.compressorPower.value) * correctionFactor; // W (corrected)
                    }
                }
            }

            // Fallback for Oplink devices: use direct current features if flow-based calculation failed
            if (thermalPowerW === null && kf.compressorHeatProductionCurrent) {
                const heatProductionValue = unwrapValue(kf.compressorHeatProductionCurrent.value);
                if (typeof heatProductionValue === 'number') {
                    thermalPowerW = heatProductionValue; // Already in Watt
                }
            }

            if (electricalPowerW === null && kf.compressorPowerConsumptionCurrent) {
                const powerConsumptionValue = unwrapValue(kf.compressorPowerConsumptionCurrent.value);
                if (typeof powerConsumptionValue === 'number') {
                    electricalPowerW = powerConsumptionValue * 1000 * correctionFactor; // kW to W (with correction)
                }
            }

            // Display the power instrument if we have values (from either method)
            if (electricalPowerW !== null && electricalPowerW > 0) {
                if (thermalPowerW !== null) {
                    power.push(number('Thermische Leistung', formatNum(thermalPowerW / 1000, 2), 'kW',
                        { sub: 'berechnet', history: 'thermal_power', historyValue: thermalPowerW / 1000, historyDigits: 2 }));
                }

                // Electrical power consumption (in W or kW)
                // The recording keeps the uncorrected power in W; its curve gets the same factor and unit
                const corrected = correctionFactor != 1.0 ? { sub: 'korrigiert' } : {};
                if (electricalPowerW < 1000.0) {
                    power.push(number('Elektrische Leistung', formatNum(electricalPowerW, 0), 'W',
                        { ...corrected, history: 'compressor_power', historyValue: electricalPowerW, historyScale: correctionFactor, historyDigits: 0 }));
                } else {
                    power.push(number('Elektrische Leistung', formatNum(electricalPowerW / 1000, 2), 'kW',
                        { ...corrected, history: 'compressor_power', historyValue: electricalPowerW / 1000, historyScale: correctionFactor / 1000, historyDigits: 2 }));
                }

                if (thermalPowerW !== null) {
                    // Momentary coefficient of performance
                    power.push(number('Arbeitszahl momentan', formatNum(thermalPowerW / electricalPowerW, 2), '',
                        { sub: 'berechnet', history: 'cop', historyValue: thermalPowerW / electricalPowerW, historyScale: 1 / correctionFactor, historyDigits: 2 }));
                }
            }

            const instrument = (title, icon, readouts) => readouts.length === 0 ? '' : uiCard(title, `
                ${readouts[0]('')}
                ${readouts.length > 1 ? `<div class="vc-readouts hz-instrument__more">${readouts.slice(1).map(readout => readout('sm')).join('')}</div>` : ''}
            `, { icon, className: 'hz-instrument' });

            const instruments =
                instrument(kf.primarySupplyTemp ? 'Außen & Quelle' : 'Außen', 'thermometer', outside) +
                instrument('Heizwasser', 'heating', water) +
                instrument('Speicher', 'water', storage) +
                instrument('Leistung', 'energy', power);

            return `
                <div class="hz-devicebar">
                    <div class="hz-devicebar__name">
                        <span class="hz-devicebar__title">${escapeHtml(deviceTitle)}</span>
                        ${uiChip('Gerät ' + escapeHtml(deviceInfo.deviceId))}
                    </div>
                    <div class="hz-devicebar__actions">
                        ${settingsButton}
                        ${hybridProControlButton}
                    </div>
                </div>
                ${renderStatusLamps(kf)}
                ${instruments.trim() ? `<div class="vc-grid vc-grid--stretch hz-instruments">${instruments}</div>` : ''}
            `;
        }

        // Diagram of the refrigerant circuit with the current values (heat pumps, can be switched off in the device settings)
        // Plant diagram of a heat pump (air, brine, hybrid with gas) or a gas boiler. The type is set in the
        // device settings or detected (plantSchemaFor, dashboard-refrigerant-visual.js)
        function renderPlantDiagram(deviceInfo, kf) {
            if (typeof plantSchemaFor !== 'function' || !plantDeviceKind(kf)) return '';

            // Shown unless switched off in the device settings
            const deviceSettings = window.deviceSettingsCache[`${deviceInfo.installationId}_${deviceInfo.deviceId}`] || {};
            if (deviceSettings.showRefrigerantVisual === false) return '';

            const { schema, auto } = plantSchemaFor(kf, deviceSettings);
            if (!schema) return '';
            const diagram = schema === 'gas' ? renderGasBoilerVisual(kf) : renderRefrigerantCircuitVisual(kf, schema);
            const type = `<span class="vc-hint" title="${auto ? 'Automatisch erkannt; in den Geräteeinstellungen änderbar' : 'In den Geräteeinstellungen gewählt'}">${PLANT_SCHEMAS[schema]}${auto ? '' : ' (gewählt)'}</span>`;
            return diagram && diagram.trim()
                ? uiCard('Anlagenschema', diagram, { className: 'hz-diagramcard', actions: type })
                : '';
        }

        // Compressor and burner, each with its state and details
        function renderCompressorBurnerStatus(kf, deviceInfo) {
            const hasCompressor = kf.compressorSpeed || kf.compressorPower ||
                                  kf.compressorCurrent || kf.compressorPressure ||
                                  kf.compressorOilTemp || kf.compressorMotorTemp ||
                                  kf.compressorInletTemp || kf.compressorOutletTemp ||
                                  kf.compressorStats;
            const hasBurner = kf.burnerModulation;

            let cards = '';
            const stateChip = (isRunning) => isRunning ? uiChip(`${uiLamp('on')}Läuft`, 'ok') : uiChip('Aus');

            if (hasCompressor) {
                const isRunning = isCompressorRunning(kf);

                // Convert speed to RPM if unit is revolutionsPerSecond
                let speedValue = kf.compressorSpeed && kf.compressorSpeed.value !== undefined ? kf.compressorSpeed.value : 0;
                let speedUnit = kf.compressorSpeed && kf.compressorSpeed.value !== undefined ? kf.compressorSpeed.unit : '';

                if (speedUnit === 'revolutionsPerSecond') {
                    speedValue = speedValue * compressorSpeedScale(kf);
                    speedUnit = 'U/min';
                } else {
                    speedUnit = formatUnit(speedUnit);
                }

                // Extract compressor statistics (use compressorStats0 since it now holds the primary compressor data)
                let compressorHours = 0;
                let compressorStarts = 0;
                let avgRuntime = 0;

                // Try compressorStats0 first (new naming), then fall back to legacy compressorStats
                const statsObj = kf.compressorStats0 || kf.compressorStats;
                if (statsObj && statsObj.value) {
                    const stats = statsObj.value;
                    if (stats.hours && stats.hours.value !== undefined) {
                        compressorHours = stats.hours.value;
                    }
                    if (stats.starts && stats.starts.value !== undefined) {
                        compressorStarts = stats.starts.value;
                    }
                    if (compressorHours > 0 && compressorStarts > 0) {
                        avgRuntime = compressorHours / compressorStarts;
                    }
                }

                // Get device settings from cache for RPM percentage calculation
                const currentDevice = window.currentDeviceInfo;
                let rpmPercentage = null;
                let cyclesPerDay = null;
                if (currentDevice && window.deviceSettingsCache) {
                    const deviceKey = `${currentDevice.installationId}_${currentDevice.deviceId}`;
                    const settings = window.deviceSettingsCache[deviceKey];
                    if (settings && settings.max > settings.min && speedValue > 0) {
                        rpmPercentage = Math.round(((speedValue - settings.min) / (settings.max - settings.min)) * 100);
                        rpmPercentage = Math.max(0, Math.min(100, rpmPercentage));
                    }
                    // Calculate cycles per day (only if enabled in settings)
                    if (settings && settings.showCyclesPerDay && settings.cyclesperdaystart && compressorStarts > 0) {
                        const now = Math.floor(Date.now() / 1000); // Current timestamp in seconds
                        const daysSinceStart = (now - settings.cyclesperdaystart) / (60 * 60 * 24);
                        if (daysSinceStart > 0) {
                            cyclesPerDay = compressorStarts / daysSinceStart;
                        }
                    }
                }

                // Vitocal 200 A/S Thermische Leistung
                let compressorHeatingPower = kf.compressorHeatPower && kf.compressorHeatPower.value !== undefined ? kf.compressorHeatPower.value : -1;
                let compressorHeatingNow = kf.compressorHeatPercentPower && kf.compressorHeatPercentPower.value !== undefined ? kf.compressorHeatPercentPower.value : -1;
                if ((compressorHeatingPower != -1) && (compressorHeatingNow != -1)) {
                    compressorHeatingNow = compressorHeatingPower * (compressorHeatingNow / 100);
                }

                const sensor = (label, value) => value ? uiKv(label, isValidNumericValue(value) ? formatValue(value) : '--') : '';
                const powerOf = (value, unit) => {
                    if (!isValidNumericValue(value)) return '--';
                    if (!value.value) return '--';
                    return formatNum(unwrapValue(value.value), 0) + ' ' + unit;
                };

                let rows = '';
                rows += kf.compressorPower ? uiKv('Leistung', powerOf(kf.compressorPower, 'W')) : '';
                rows += kf.compressorHeatPower ? uiKv('Thermische Leistung', powerOf(kf.compressorHeatPower, 'kW')) : '';
                rows += kf.compressorHeatPercentPower
                    ? uiKv('Aktuelle thermische Leistung', compressorHeatingNow == -1 ? '--' : formatNum(compressorHeatingNow, 1) + ' kW')
                    : '';
                rows += sensor('Stromaufnahme', kf.compressorCurrent);
                rows += sensor('Einlassdruck', kf.compressorPressure);
                rows += sensor('Öltemperatur', kf.compressorOilTemp);
                rows += sensor('Motorraumtemperatur', kf.compressorMotorTemp);
                rows += sensor('Einlasstemperatur', kf.compressorInletTemp);
                rows += sensor('Auslasstemperatur', kf.compressorOutletTemp);

                let runtime = '';
                runtime += compressorHours > 0 ? uiKv('Betriebsstunden', `${formatNum(compressorHours, 0)} Std.`) : '';
                runtime += compressorStarts > 0 ? uiKv('Verdichterstarts', compressorStarts) : '';
                runtime += avgRuntime > 0 ? uiKv('Mittlere Laufzeit', `${formatNum(avgRuntime)} Std.`, 'Betriebsstunden je Start') : '';
                runtime += cyclesPerDay !== null ? uiKv('Takte im Mittel', `${formatNum(cyclesPerDay, 1)} je Tag`) : '';

                let heaters = '';
                heaters += kf.fanRing ? uiKv('Ventilatorringheizung', uiState(kf.fanRing.value)) : '';
                // Split units report the pan heater at the evaporator instead
                heaters += kf.condensatePan
                    ? uiKv('Wannenheizung', uiState(kf.condensatePan.value))
                    : (kf.evaporatorBaseHeater ? uiKv('Wannenheizung', uiState(kf.evaporatorBaseHeater.value), 'heating.evaporators.0.heater.base') : '');

                const speed = kf.compressorSpeed ? `
                    <div class="hz-lead">
                        ${uiReadout('Drehzahl', speedValue !== 0 ? formatNum(speedValue, 0) : '--', speedValue !== 0 ? speedUnit : '', {
                            ...(rpmPercentage !== null ? { sub: `${rpmPercentage} % des Drehzahlbereichs` } : {}),
                            history: 'compressor_speed', historyValue: speedValue, historyDigits: 0,
                            historyScale: compressorSpeedScale(kf) })}
                        ${rpmPercentage !== null ? uiMeter(rpmPercentage, 'ok') : ''}
                    </div>
                ` : '';

                cards += uiCard('Verdichter', `
                    ${speed}
                    ${uiKvList(rows +
                        (runtime ? uiKvGroup('Laufzeit') + runtime : '') +
                        (heaters ? uiKvGroup('Begleitheizungen') + heaters : ''))}
                `, { icon: 'fan', actions: stateChip(isRunning) });
            }

            if (hasBurner) {
                const modulation = kf.burnerModulation ? kf.burnerModulation.value : 0;
                const isRunning = modulation > 0;
                const hours = rawFeatureProperty('heating.burners.0.statistics', 'hours');
                const starts = rawFeatureProperty('heating.burners.0.statistics', 'starts');

                let runtime = '';
                runtime += typeof hours === 'number' && hours > 0 ? uiKv('Betriebsstunden', `${formatNum(hours, 0)} Std.`) : '';
                runtime += typeof starts === 'number' && starts > 0 ? uiKv('Brennerstarts', starts) : '';
                runtime += hours > 0 && starts > 0 ? uiKv('Mittlere Laufzeit', `${formatNum(hours / starts)} Std.`, 'Betriebsstunden je Start') : '';

                cards += uiCard('Brenner', `
                    <div class="hz-lead">
                        ${uiFeatureReadout('Modulation', kf.burnerModulation, { history: 'burner_modulation', historyDigits: 0 })}
                        ${typeof modulation === 'number' ? uiMeter(modulation, 'ok') : ''}
                    </div>
                    ${runtime ? uiKvList(uiKvGroup('Laufzeit') + runtime) : ''}
                `, { icon: 'heating', actions: stateChip(isRunning) });
            }

            return cards;
        }

        // Render heating circuit card for a specific circuit
        function renderHeatingCircuitCard(features, circuitId, deviceInfo) {
            const circuitPrefix = `heating.circuits.${circuitId}`;
            const readOnlyAttr = window.currentDeviceReadOnly ? 'disabled' : '';

            // Extract circuit-specific features
            const find = (exactNames) => {
                if (!Array.isArray(exactNames)) exactNames = [exactNames];
                for (const exactName of exactNames) {
                    for (const category of [features.temperatures, features.circuits, features.operatingModes, features.dhw, features.other]) {
                        if (category && category[exactName]) {
                            const feature = category[exactName];
                            // Handle both simple values and Objects with properties/value
                            if (feature.type === 'object') {
                                // For objects, try to extract the actual value from properties or value
                                const container = feature.value || feature.properties;
                                if (container && typeof container === 'object') {
                                    // Look for a "value" property that has an actual numeric value
                                    if (container.value && container.value.value !== undefined) {
                                        return container.value; // Return the value object
                                    }
                                    // Or return the container itself if it has a direct value
                                    if (container.value !== undefined && typeof container.value === 'number') {
                                        return { value: container.value, type: feature.type, unit: feature.unit };
                                    }
                                }
                                // For object types without specific numeric values, return the whole feature
                                return feature;
                            }
                            // For non-object types, check if it has a value
                            if (feature.value !== null && feature.value !== undefined) {
                                return feature;
                            }
                        }
                    }
                }
                return null;
            };

            const findNested = (featureName, propertyName) => {
                for (const category of [features.circuits, features.operatingModes, features.temperatures, features.dhw, features.other]) {
                    if (category && category[featureName]) {
                        const feature = category[featureName];
                        if (feature.type === 'object') {
                            // Support both "value" and "properties" formats
                            const container = feature.value || feature.properties;
                            if (container && typeof container === 'object') {
                                const nestedValue = container[propertyName];
                                if (nestedValue && nestedValue.value !== undefined) {
                                    return {
                                        type: nestedValue.type || 'number',
                                        value: nestedValue.value,
                                        unit: nestedValue.unit || ''
                                    };
                                }
                            }
                        }
                    }
                }
                return null;
            };

            // Find feature in rawFeatures with isEnabled check
            const findRawFeature = (featureName) => {
                if (!features.rawFeatures) return null;
                const rawFeature = features.rawFeatures.find(f => f.feature === featureName);
                if (!rawFeature) return null;

                // Check if feature is enabled (from API response)
                // The raw feature has isEnabled at the top level
                const featureData = rawFeature.properties || rawFeature;
                if (rawFeature.isEnabled === false) return null;

                // Extract value from properties.value
                if (featureData.value && featureData.value.value !== undefined) {
                    return {
                        type: featureData.value.type || 'number',
                        value: featureData.value.value,
                        unit: featureData.value.unit || ''
                    };
                }
                return null;
            };

            const circuitName = find([`${circuitPrefix}.name`]);
            const operatingMode = find([`${circuitPrefix}.operating.modes.active`]);
            const operatingProgram = find([`${circuitPrefix}.operating.programs.active`]);
            const circuitTemp = find([`${circuitPrefix}.sensors.temperature.supply`]);
            const roomTemp = find([`${circuitPrefix}.sensors.temperature.room`]);
            const circuitPump = findNested(`${circuitPrefix}.circulation.pump`, 'status');
            const heatingCurveSlope = findNested(`${circuitPrefix}.heating.curve`, 'slope');
            const heatingCurveShift = findNested(`${circuitPrefix}.heating.curve`, 'shift');
            const supplyTempMax = findNested(`${circuitPrefix}.temperature.levels`, 'max');
            const supplyTempMin = findNested(`${circuitPrefix}.temperature.levels`, 'min');

            // Get burner demand temperature (only for circuit 0 = Heizkreis 1)
            // Only show if isEnabled is true
            const burnerDemandTemp = (circuitId === 0) ? findRawFeature('heating.burners.0.demand.temperature') : null;

            // Get program temperatures (normal, comfort, reduced) - these are nested properties
            const normalTemp = findNested(`${circuitPrefix}.operating.programs.normal`, 'temperature');
            const normalHeatingTemp = findNested(`${circuitPrefix}.operating.programs.normalHeating`, 'temperature');
            const comfortTemp = findNested(`${circuitPrefix}.operating.programs.comfort`, 'temperature');
            const comfortHeatingTemp = findNested(`${circuitPrefix}.operating.programs.comfortHeating`, 'temperature');
            const reducedTemp = findNested(`${circuitPrefix}.operating.programs.reduced`, 'temperature');
            const reducedHeatingTemp = findNested(`${circuitPrefix}.operating.programs.reducedHeating`, 'temperature');

            // Check if circuit has any relevant data
            if (!operatingMode && !operatingProgram && !circuitTemp && !heatingCurveSlope && !supplyTempMax) {
                return '';
            }

            // Get circuit name (handle nested structure)
            // Display circuit number starting from 1 (circuitId 0 = Heizkreis 1)
            let displayName = `Heizkreis ${circuitId + 1}`;
            if (circuitName && circuitName.value) {
                let nameValue = circuitName.value;
                if (nameValue.name && typeof nameValue.name === 'object') {
                    if (nameValue.name.value) {
                        nameValue = nameValue.name.value;
                    }
                }
                if (typeof nameValue === 'string') {
                    displayName = nameValue;
                }
            }

            // Program name translations
            const programNames = {
                'normal': 'Normal',
                'normalHeating': 'Normal (Heizen)',
                'normalCooling': 'Normal (Kühlen)',
                'normalEnergySaving': 'Normal (Energiesparen)',
                'normalCoolingEnergySaving': 'Normal (Kühlen, Energiesparen)',
                'comfort': 'Komfort',
                'comfortHeating': 'Komfort (Heizen)',
                'comfortCooling': 'Komfort (Kühlen)',
                'comfortEnergySaving': 'Komfort (Energiesparen)',
                'comfortCoolingEnergySaving': 'Komfort (Kühlen, Energiesparen)',
                'reduced': 'Reduziert',
                'reducedHeating': 'Reduziert (Heizen)',
                'reducedCooling': 'Reduziert (Kühlen)',
                'reducedEnergySaving': 'Reduziert (Energiesparen)',
                'reducedCoolingEnergySaving': 'Reduziert (Kühlen, Energiesparen)',
                'eco': 'Eco',
                'fixed': 'Fest',
                'standby': 'Standby',
                'frostprotection': 'Frostschutz',
                'forcedLastFromSchedule': 'Zeitprogramm',
            };

            // Mode translations
            const modeNames = {
                'heating': 'Heizen',
                'standby': 'Standby',
                'cooling': 'Kühlen',
                'heatingCooling': 'Heizen/Kühlen',
                'dhw': 'Warmwasser',
                'dhwAndHeating': 'Warmwasser und Heizen',
                'forcedReduced': 'Reduziert (Erzwungen)',
                'forcedNormal': 'Normal (Erzwungen)',
            };

            const currentMode = operatingMode ? operatingMode.value : '';
            const currentProgram = operatingProgram ? operatingProgram.value : '';
            const programDisplay = programNames[currentProgram] || currentProgram;

            // --- Measured values ---
            let readouts = '';
            if (circuitTemp) {
                // The recording has the supply of circuits 0 to 3
                readouts += uiFeatureReadout('Vorlauf', circuitTemp,
                    /^[0-3]$/.test(String(circuitId)) ? { history: `heating_circuit_${circuitId}_supply_temp` } : {});
            }
            // Burner demand temperature (Solltemperatur) - only for circuit 0
            if (burnerDemandTemp) {
                readouts += uiFeatureReadout('Solltemperatur', burnerDemandTemp, { setpoint: true });
            }
            // Room temperature sensor
            if (roomTemp) {
                readouts += uiFeatureReadout('Raumtemperatur', roomTemp);
            }
            // Active program
            if (operatingProgram) {
                readouts += uiReadout('Aktives Programm', escapeHtml(programDisplay), '', { text: true });
            }
            // Circulation pump status (only show if feature has status property)
            if (circuitPump) {
                const pumpStatus = circuitPump.value;
                const pumpText = pumpStatus === 'on' ? 'Ein' : (pumpStatus === 'off' ? 'Aus' : escapeHtml(pumpStatus));
                readouts += uiReadout('Umwälzpumpe', pumpText, '', { text: true, lamp: pumpStatus === 'on' ? 'on' : undefined });
            }

            // Humidity dewpoint sensor (for cooling systems)
            const humidityDewpoint = find([`${circuitPrefix}.sensors.humidity.dewpoint`]);
            if (humidityDewpoint) {
                let statusText = '';
                let lamp;

                // Check if it's a nested object with properties
                if (typeof humidityDewpoint.value === 'object' && humidityDewpoint.value !== null) {
                    const statusProp = humidityDewpoint.value.status;
                    const valueProp = humidityDewpoint.value.value;

                    // Three states as before: connected (green), not connected (grey), switched on (warning)
                    if (statusProp && statusProp.value) {
                        statusText = statusProp.value === 'connected' ? 'Verbunden' : 'Nicht verbunden';
                        lamp = statusProp.value === 'connected' ? 'on' : undefined;
                    }

                    if (valueProp && valueProp.value) {
                        statusText += ` (${valueProp.value === 'on' ? 'EIN' : 'AUS'})`;
                        if (valueProp.value === 'on') {
                            lamp = 'warn';
                        }
                    }
                } else if (humidityDewpoint.value !== null && humidityDewpoint.value !== undefined) {
                    // Direct value (e.g., "on" or "off")
                    statusText = humidityDewpoint.value === 'on' ? 'EIN' : 'AUS';
                    lamp = humidityDewpoint.value === 'on' ? 'warn' : undefined;
                }

                if (statusText) {
                    readouts += uiReadout('Feuchteanbauschalter', statusText, '', { text: true, lamp });
                }
            }

            // --- Controls ---
            const numberOptions = (from, to, selectedValue, suffix) => {
                let options = '';
                for (let value = from; value <= to; value++) {
                    options += `<option value="${value}" ${selectedValue === value ? 'selected' : ''}>${value}${suffix}</option>`;
                }
                return options;
            };

            let operation = '';

            // Operating mode with dropdown
            if (operatingMode) {
                // Dynamically detect available modes by checking which features exist
                const availableModes = ['heating', 'standby'];
                if (find([`${circuitPrefix}.operating.modes.dhwAndHeating`])) {
                    availableModes.push('dhwAndHeating');
                }
                if (find([`${circuitPrefix}.operating.modes.cooling`])) {
                    availableModes.push('cooling');
                }
                if (find([`${circuitPrefix}.operating.modes.heatingCooling`])) {
                    availableModes.push('heatingCooling');
                }

                operation += uiField('Betriebsart', uiSelect(
                    `${readOnlyAttr} id="heatingModeSelect_${circuitId}" onchange="changeHeatingMode(${circuitId}, this.value)"`,
                    availableModes.map(mode => `<option value="${mode}" ${mode === currentMode ? 'selected' : ''}>${modeNames[mode] || mode}</option>`).join('')));
            }

            // Room temperature setpoints - simplified to 3 main programs
            // Priority: Use heating variant if both exist
            const programs = [
                ['Raum reduziert', reducedHeatingTemp || reducedTemp, reducedHeatingTemp ? 'reducedHeating' : 'reduced'],
                ['Raum normal', normalHeatingTemp || normalTemp, normalHeatingTemp ? 'normalHeating' : 'normal'],
                ['Raum Komfort', comfortHeatingTemp || comfortTemp, comfortHeatingTemp ? 'comfortHeating' : 'comfort']
            ];
            for (const [label, program, apiName] of programs) {
                if (!program) continue;
                operation += uiField(label, uiSelect(
                    `${readOnlyAttr} id="roomTempSelect_${circuitId}_${apiName}" onchange="changeRoomTemp(${circuitId}, '${apiName}', this.value)"`,
                    numberOptions(3, 37, Math.round(program.value), ' °C')));
            }

            let curve = '';

            // Heating curve with editable dropdowns
            if (heatingCurveSlope) {
                // Generate slope options from 0.2 to 3.5 in 0.1 steps
                let slopeOptions = '';
                for (let i = 2; i <= 35; i++) {
                    const val = i / 10;
                    const selected = Math.abs(heatingCurveSlope.value - val) < 0.01 ? 'selected' : '';
                    slopeOptions += `<option value="${val}" ${selected}>${formatNum(val)}</option>`;
                }
                curve += uiField('Neigung', uiSelect(
                    `${readOnlyAttr} id="heatingCurveSlopeSelect_${circuitId}" onchange="changeHeatingCurve(${circuitId}, 'slope', this.value)"`, slopeOptions));
            }

            if (heatingCurveShift) {
                // Shift options from -13 to 40 in 1 step
                curve += uiField('Niveau', uiSelect(
                    `${readOnlyAttr} id="heatingCurveShiftSelect_${circuitId}" onchange="changeHeatingCurve(${circuitId}, 'shift', this.value)"`,
                    numberOptions(-13, 40, heatingCurveShift.value, '')));
            }

            // Supply temperature limit
            if (supplyTempMax) {
                curve += uiField('Vorlauf maximal', uiSelect(
                    `${readOnlyAttr} id="supplyTempMaxSelect_${circuitId}" onchange="changeSupplyTempMax(${circuitId}, this.value)"`,
                    numberOptions(10, 90, Math.round(supplyTempMax.value), ' °C')));
            }
            // Lower limit: shown only, there is no command for it here
            if (supplyTempMin && typeof supplyTempMin.value === 'number') {
                curve += uiField('Vorlauf minimal',
                    `<input type="text" class="vc-input" value="${escapeHtml(formatNum(supplyTempMin.value, 0))} °C" disabled>`);
            }

            const hasChart = heatingCurveSlope || heatingCurveShift;
            const modeChip = operatingMode
                ? (currentMode === 'standby'
                    ? uiChip(modeNames[currentMode])
                    : uiChip(`${uiLamp('on')}${escapeHtml(modeNames[currentMode] || currentMode)}`, 'ok'))
                : '';

            return uiCard(escapeHtml(displayName), `
                ${readouts ? `<div class="vc-readouts">${readouts}</div>` : ''}
                <div class="hz-circuit${hasChart ? ' has-chart' : ''}">
                    <div class="hz-circuit__controls">
                        ${operation ? `
                            <div>
                                <div class="vc-label hz-grouplabel">Betrieb</div>
                                <div class="vc-fields">${operation}</div>
                            </div>
                        ` : ''}
                        ${curve ? `
                            <div>
                                <div class="vc-label hz-grouplabel">Heizkurve</div>
                                <div class="vc-fields">${curve}</div>
                            </div>
                        ` : ''}
                    </div>
                    ${hasChart ? `
                        <div class="hz-curvebox">
                            <div class="hz-curve" id="heatingCurveChart_${circuitId}"></div>
                            <p class="hz-curve__formula" id="heatingCurveFormula_${circuitId}"></p>
                        </div>
                    ` : ''}
                </div>
            `, { icon: 'rooms', actions: modeChip });
        }

        function renderHotWater(kf, scheduleHtml = '') {
            const readOnlyAttr = window.currentDeviceReadOnly ? 'disabled' : '';
            if (!kf.dhwTemp && !kf.dhwTarget && !kf.dhwStatus) return '';

            const currentApiMode = kf.dhwStatus ? kf.dhwStatus.value : '';
            const temperatureOptions = (selectedValue) => Array.from({length: 51}, (_, i) => i + 10).map(temp =>
                `<option value="${temp}" ${Math.round(selectedValue) === temp ? 'selected' : ''}>${temp} °C</option>`).join('');

            // --- Measured value with its setpoints on a scale of 30 to 70 °C (as on the overview) ---
            const position = (value) => Math.max(0, Math.min(100, ((value - 30) / 40) * 100)) + '%';
            const actual = kf.dhwTemp && typeof kf.dhwTemp.value === 'number' ? kf.dhwTemp.value : null;
            const target = kf.dhwTarget && typeof kf.dhwTarget.value === 'number' ? kf.dhwTarget.value : null;
            // Heating starts switchOnValue below the setpoint and stops switchOffValue above it
            // (older devices only know one value, the start); the band on the scale shows that range
            const numeric = (entry) => entry && typeof entry.value === 'number' ? entry.value : null;
            const switchOn = numeric(kf.dhwHysteresisSwitchOn) ?? numeric(kf.dhwHysteresis);
            const band = target !== null && switchOn !== null
                ? { on: target - switchOn, off: target + (numeric(kf.dhwHysteresisSwitchOff) ?? 0) } : null;
            const bandText = band ? `Erwärmung beginnt bei ${formatNum(band.on)} °C und endet bei ${formatNum(band.off)} °C` : '';

            const status = `
                <div class="hz-dhw__status">
                    ${kf.dhwTemp ? uiFeatureReadout('Speichertemperatur', kf.dhwTemp, { size: 'xl', history: 'dhw_temp' }) : ''}
                    ${actual !== null || target !== null ? `
                        <div>
                            <div class="vc-tape"${band ? ` title="${bandText}"` : ''}>
                                ${band ? `<span class="vc-tape__band" style="--from: ${position(band.on)}; --to: ${position(band.off)}"></span>` : ''}
                                ${target !== null ? `<span class="vc-tape__target" style="--target: ${position(target)}"></span>` : ''}
                                ${actual !== null ? `<span class="vc-tape__thumb" style="--actual: ${position(actual)}"></span>` : ''}
                            </div>
                            <div class="vc-tape__scale"><span>30</span><span>50</span><span>70 °C</span></div>
                            ${band ? `<div class="vc-tape__range">Ein ${formatNum(band.on)} · Aus ${formatNum(band.off)} °C</div>` : ''}
                        </div>
                    ` : ''}
                    ${kf.dhwCylinderMiddleTemp ? `<div class="vc-readouts">${uiFeatureReadout('Speicher Mitte', kf.dhwCylinderMiddleTemp, { size: 'sm', title: 'Mittlere Speichertemperatur', history: 'dhw_cylinder_middle_temp' })}</div>` : ''}
                </div>
            `;

            // --- Controls ---
            let fields = '';
            if (kf.dhwStatus) {
                fields += uiField('Betriebsart', uiSelect(`${readOnlyAttr} id="dhwModeSelect" onchange="changeDhwMode(this.value)"`, `
                    <option value="efficient" ${currentApiMode === 'efficient' ? 'selected' : ''}>Eco</option>
                    <option value="efficientWithMinComfort" ${currentApiMode === 'efficientWithMinComfort' ? 'selected' : ''}>Komfort</option>
                    <option value="balanced" ${currentApiMode === 'balanced' ? 'selected' : ''}>Balanced</option>
                    <option value="off" ${currentApiMode === 'off' ? 'selected' : ''}>Aus</option>
                `));
            }
            if (kf.dhwTarget) {
                fields += uiField('Solltemperatur', uiSelect(
                    `${readOnlyAttr} id="dhwTargetSelect" onchange="changeDhwTemperature(this.value)"`, temperatureOptions(kf.dhwTarget.value)));
            }
            if (kf.dhwTarget2) {
                fields += uiField('Solltemperatur 2', uiSelect(
                    `${readOnlyAttr} id="dhwTarget2Select" onchange="changeDhwTemperature2(this.value)"`, temperatureOptions(kf.dhwTarget2.value)));
            }
            if (kf.dhwHysteresisSwitchOn) {
                fields += uiField('Hysterese Ein', uiSelect(
                    `${readOnlyAttr} id="dhwHysteresisOnSelect" onchange="changeDhwHysteresis('on', this.value)"`,
                    Array.from({length: 19}, (_, i) => 1 + (i * 0.5)).map(val =>
                        `<option value="${val}" ${kf.dhwHysteresisSwitchOn.value === val ? 'selected' : ''}>${formatNum(val)} K</option>`).join('')),
                    'Erwärmung beginnt so weit unter Soll');
            }
            if (kf.dhwHysteresisSwitchOff) {
                fields += uiField('Hysterese Aus', uiSelect(
                    `${readOnlyAttr} id="dhwHysteresisOffSelect" onchange="changeDhwHysteresis('off', this.value)"`,
                    [0, 0.5, 1, 1.5, 2, 2.5].map(val =>
                        `<option value="${val}" ${kf.dhwHysteresisSwitchOff.value === val ? 'selected' : ''}>${formatNum(val)} K</option>`).join('')),
                    'Erwärmung endet so weit über Soll');
            }

            const chips = (isDhwCharging(kf) ? uiChip(`${uiLamp('on')}Wird erwärmt`, 'ok') : '') +
                (rawFeatureProperty('heating.dhw.oneTimeCharge', 'active') === true ? uiChip('Einmalige Erwärmung läuft', 'accent') : '');

            return uiCard('Warmwasser', `
                <div class="hz-dhw">
                    ${status}
                    <div class="hz-dhw__controls">
                        ${fields ? `<div class="vc-fields">${fields}</div>` : ''}
                        <div>
                            <button type="button" class="vc-btn" ${readOnlyAttr} onclick="startOneTimeCharge()">
                                ${uiIcon('heating')}<span>Einmalige Erwärmung starten</span>
                            </button>
                        </div>
                    </div>
                </div>
                ${scheduleHtml}
            `, { icon: 'water', actions: chips });
        }

        // Shared tooltip of the heating curve charts
        function heatingCurveTooltip() {
            let tooltip = document.getElementById('heatingCurveTooltip');
            if (!tooltip) {
                tooltip = document.createElement('div');
                tooltip.id = 'heatingCurveTooltip';
                tooltip.className = 'hz-tooltip';
                tooltip.hidden = true;
                document.body.appendChild(tooltip);
            }
            return tooltip;
        }

        // Draws the heating curve of a circuit. Colours come from the design tokens (set as styles, so that
        // the chart follows a change of the theme without being redrawn).
        function renderHeatingCurveChart(circuitId) {
            // Helper function to unwrap nested value objects
            const unwrapValue = (val) => {
                while (val && typeof val === 'object' && val.value !== undefined) {
                    val = val.value;
                }
                return val;
            };

            const chartId = 'heatingCurveChart_' + circuitId;
            const chartElement = document.getElementById(chartId);

            if (!chartElement) {
                console.error('Chart element not found:', chartId);
                return;
            }

            // Check if D3 is loaded
            if (typeof d3 === 'undefined') {
                console.error('D3.js is not loaded');
                chartElement.innerHTML = '<div class="vc-card__note is-error">D3.js konnte nicht geladen werden.</div>';
                return;
            }

            const data = window.heatingCurveData && window.heatingCurveData[circuitId];
            if (!data) {
                console.error('No heating curve data available for circuit', circuitId);
                return;
            }

            let {slope, shift, currentOutside, currentSupply, maxSupply, minSupply, roomTempSetpoint} = data;

            // Ensure numeric values (unwrap if still objects)
            if (typeof currentSupply === 'object' && currentSupply !== null) {
                currentSupply = unwrapValue(currentSupply);
            }
            if (typeof currentOutside === 'object' && currentOutside !== null) {
                currentOutside = unwrapValue(currentOutside);
            }

            // Clear any existing content
            chartElement.innerHTML = '';

            // Calculate heating curve using official Viessmann formula:
            // VT = RTSoll + Niveau - Neigung * DAR * (1.4347 + 0.021 * DAR + 247.9 * 10^-6 * DAR^2)
            // with DAR = AT - RTSoll
            function calculateSupplyTemp(outsideTemp) {
                const RTSoll = roomTempSetpoint || 20;  // Use room temp from active program, fallback to 20
                const DAR = outsideTemp - RTSoll;
                let VT = RTSoll + shift - slope * DAR * (1.4347 + 0.021 * DAR + 247.9 * 1e-6 * DAR * DAR);

                // Cap at max supply temperature (Viessmann behavior)
                if (maxSupply !== null && VT > maxSupply) {
                    VT = maxSupply;
                }

                // Floor at min supply temperature (Viessmann behavior)
                if (minSupply !== null && VT < minSupply) {
                    VT = minSupply;
                }

                return VT;
            }

            // Setup dimensions
            const margin = {top: 16, right: 16, bottom: 44, left: 48};
            const width = chartElement.clientWidth - margin.left - margin.right;
            const height = chartElement.clientHeight - margin.top - margin.bottom;
            if (width <= 0 || height <= 0) return;

            // Create SVG
            const svg = d3.select('#' + chartId)
                .append('svg')
                .attr('width', width + margin.left + margin.right)
                .attr('height', height + margin.top + margin.bottom)
                .append('g')
                .attr('transform', 'translate(' + margin.left + ',' + margin.top + ')');

            // The current point must lie inside the chart, even on a warm or a very cold day
            const hasNow = typeof currentOutside === 'number' && typeof currentSupply === 'number';

            // Scales (X-axis reversed: 20°C left, -30°C right, wider if the current point needs it)
            const xHigh = hasNow ? Math.max(20, Math.ceil(currentOutside / 5) * 5) : 20;
            const xLow = hasNow ? Math.min(-30, Math.floor(currentOutside / 5) * 5) : -30;
            const xScale = d3.scaleLinear()
                .domain([xHigh, xLow])
                .range([0, width]);

            // Dynamic Y-axis based on min/max supply temperature
            // Add 5°C padding for better visibility
            let yMin = minSupply !== null ? Math.max(0, minSupply - 5) : 20;
            let yMax = maxSupply !== null ? maxSupply + 5 : 70;
            if (hasNow) {
                yMin = Math.min(yMin, Math.floor(currentSupply / 5) * 5 - 5);
                yMax = Math.max(yMax, Math.ceil(currentSupply / 5) * 5 + 5);
            }

            const yScale = d3.scaleLinear()
                .domain([yMin, yMax])
                .range([height, 0]);

            // Grid lines
            svg.append('g')
                .attr('class', 'hz-curve__grid')
                .call(d3.axisLeft(yScale)
                    .ticks(6)
                    .tickSize(-width)
                    .tickFormat(''));

            svg.append('g')
                .attr('class', 'hz-curve__grid')
                .attr('transform', 'translate(0,' + height + ')')
                .call(d3.axisBottom(xScale)
                    .ticks(10)
                    .tickSize(-height)
                    .tickFormat(''));

            // Generate curve data
            const curveData = [];
            for (let temp = xLow; temp <= xHigh; temp += 0.5) {
                curveData.push({
                    outside: temp,
                    supply: calculateSupplyTemp(temp)
                });
            }

            // Line generator
            const line = d3.line()
                .x(d => xScale(d.outside))
                .y(d => yScale(d.supply))
                .curve(d3.curveMonotoneX);

            // Draw max supply temp reference line
            if (maxSupply !== null) {
                svg.append('line')
                    .attr('class', 'hz-curve__limit hz-curve__limit--max')
                    .attr('x1', 0)
                    .attr('x2', width)
                    .attr('y1', yScale(maxSupply))
                    .attr('y2', yScale(maxSupply));

                svg.append('text')
                    .attr('class', 'hz-curve__limitlabel hz-curve__limitlabel--max')
                    .attr('x', width - 4)
                    .attr('y', yScale(maxSupply) - 5)
                    .attr('text-anchor', 'end')
                    .text('Max. ' + maxSupply + ' °C');
            }

            // Draw min supply temp reference line
            if (minSupply !== null) {
                svg.append('line')
                    .attr('class', 'hz-curve__limit hz-curve__limit--min')
                    .attr('x1', 0)
                    .attr('x2', width)
                    .attr('y1', yScale(minSupply))
                    .attr('y2', yScale(minSupply));

                svg.append('text')
                    .attr('class', 'hz-curve__limitlabel hz-curve__limitlabel--min')
                    .attr('x', width - 4)
                    .attr('y', yScale(minSupply) + 14)
                    .attr('text-anchor', 'end')
                    .text('Min. ' + minSupply + ' °C');
            }

            // Draw the curve: a setpoint, therefore in the setpoint colour
            svg.append('path')
                .datum(curveData)
                .attr('class', 'hz-curve__line')
                .attr('d', line);

            // X-Axis
            svg.append('g')
                .attr('class', 'hz-curve__axis')
                .attr('transform', 'translate(0,' + height + ')')
                .call(d3.axisBottom(xScale).ticks(10));

            svg.append('text')
                .attr('class', 'hz-curve__axislabel')
                .attr('x', width / 2)
                .attr('y', height + 36)
                .attr('text-anchor', 'middle')
                .text('Außentemperatur (°C)');

            // Y-Axis
            svg.append('g')
                .attr('class', 'hz-curve__axis')
                .call(d3.axisLeft(yScale).ticks(6));

            svg.append('text')
                .attr('class', 'hz-curve__axislabel')
                .attr('transform', 'rotate(-90)')
                .attr('x', -height / 2)
                .attr('y', -34)
                .attr('text-anchor', 'middle')
                .text('Vorlauftemperatur (°C)');

            // Formula text - Viessmann official formula (simplified display), below the chart
            const RTSoll = roomTempSetpoint || 20;
            const shiftText = shift >= 0 ? '+ ' + shift : '− ' + Math.abs(shift);
            const formulaElement = document.getElementById('heatingCurveFormula_' + circuitId);
            if (formulaElement) {
                formulaElement.textContent = 'VL = ' + RTSoll + ' ' + shiftText + ' − ' + formatNum(slope) +
                    ' × DAR × (1,4347 + 0,021 × DAR + 247,9 × 10⁻⁶ × DAR²), mit DAR = AT − ' + RTSoll;
            }

            // Draw current point if available: a measured value, therefore in the colour of measured values
            if (hasNow) {
                const x = xScale(currentOutside);
                const y = yScale(currentSupply);

                svg.append('circle')
                    .attr('class', 'hz-curve__now')
                    .attr('cx', x)
                    .attr('cy', y)
                    .attr('r', 6);

                const label = svg.append('text')
                    .attr('class', 'hz-curve__nowlabel')
                    .attr('text-anchor', 'start')
                    .text('Aktuell ' + formatNum(currentOutside) + ' °C / ' + formatNum(currentSupply) + ' °C');
                // Right of the point if it fits, else left of it, else centred above it; always inside
                // the plot, so on a narrow screen it does not run over the y-axis labels
                const labelWidth = label.node().getComputedTextLength();
                let labelX = x + 10;
                if (labelX + labelWidth > width) labelX = x - 10 - labelWidth;
                if (labelX < 0) labelX = Math.max(0, Math.min(width - labelWidth, x - labelWidth / 2));
                label.attr('x', labelX).attr('y', y - 10 < 12 ? y + 22 : y - 10);
            }

            // Add hover functionality
            const tooltip = heatingCurveTooltip();

            // Create hover line and circle
            const hoverLine = svg.append('line')
                .attr('class', 'hz-curve__hoverline')
                .style('opacity', 0);

            const hoverCircle = svg.append('circle')
                .attr('class', 'hz-curve__hoverdot')
                .attr('r', 5)
                .style('opacity', 0);

            // Invisible overlay to capture mouse events
            svg.append('rect')
                .attr('width', width)
                .attr('height', height)
                .style('fill', 'none')
                .style('pointer-events', 'all')
                .on('mousemove', function(event) {
                    const [mouseX] = d3.pointer(event);
                    const outsideTemp = xScale.invert(mouseX);
                    const supplyTemp = calculateSupplyTemp(outsideTemp);

                    // Update hover elements
                    hoverLine
                        .attr('x1', mouseX)
                        .attr('x2', mouseX)
                        .attr('y1', 0)
                        .attr('y2', height)
                        .style('opacity', 1);

                    hoverCircle
                        .attr('cx', xScale(outsideTemp))
                        .attr('cy', yScale(supplyTemp))
                        .style('opacity', 1);

                    // Update tooltip
                    tooltip.hidden = false;
                    tooltip.innerHTML = `Außen <strong>${formatNum(outsideTemp)} °C</strong><br>Vorlauf <strong>${formatNum(supplyTemp)} °C</strong>`;
                    tooltip.style.left = (event.pageX + 15) + 'px';
                    tooltip.style.top = (event.pageY - 15) + 'px';
                })
                .on('mouseout', function() {
                    hoverLine.style('opacity', 0);
                    hoverCircle.style('opacity', 0);
                    tooltip.hidden = true;
                });
        }

        // The charts are drawn for the width of their card: draw them again when it changes
        let heatingCurveResizeTimer = null;
        window.addEventListener('resize', () => {
            clearTimeout(heatingCurveResizeTimer);
            heatingCurveResizeTimer = setTimeout(() => {
                document.querySelectorAll('[id^="heatingCurveChart_"]').forEach(element => {
                    renderHeatingCurveChart(parseInt(element.id.split('_')[1]));
                });
            }, 200);
        });

        // Hydraulics and the smaller components of the device
        function renderAdditionalSensors(kf) {
            let sensors = '';

            if (kf.volumetricFlow) {
                sensors += uiKv('Volumenstrom', `${formatNum(kf.volumetricFlow.value, 0)} ${formatUnit(kf.volumetricFlow.unit) || 'l/h'}`);
            }

            if (kf.pressure) {
                // Placed in the normal range the device is configured for, if it reports one
                const value = `${formatNum(kf.pressure.value)} ${formatUnit(kf.pressure.unit) || 'bar'}`;
                const range = pressureRange();
                const pressure = kf.pressure.value;
                if (range && typeof pressure === 'number') {
                    const state = range.max !== null && pressure >= range.max ? 'alarm'
                        : pressure < range.low || pressure > range.high ? 'warn' : '';
                    const hint = `Normal ${formatNum(range.low)}–${formatNum(range.high)}`;
                    sensors += uiKv('Anlagendruck', `<span class="vc-state">${state ? uiLamp(state) : ''}${value} <small>${hint}</small></span>`,
                        `Normalbereich laut Anlage ${formatNum(range.low)} bis ${formatNum(range.high)} bar (Solldruck ${formatNum(range.target)} bar)` +
                        (range.max !== null ? `, höchstens ${formatNum(range.max)} bar` : ''));
                } else {
                    sensors += uiKv('Anlagendruck', value);
                }
            }

            if (kf.pumpInternal) {
                sensors += uiKv('Interne Pumpe', `${formatNum(kf.pumpInternal.value, 0)} ${formatUnit(kf.pumpInternal.unit) || '%'}`);
            }

            // Brine heat pumps; so far only in the schema
            if (kf.primaryRotation && isValidNumericValue(kf.primaryRotation)) {
                sensors += uiKv('Primärkreispumpe', `${formatNum(kf.primaryRotation.value, 0)} ${formatUnit(kf.primaryRotation.unit) || '%'}`);
            }

            if (kf.fan0) {
                sensors += uiKv('Lüfter 1', `${formatNum(kf.fan0.value, 0)} ${formatUnit(kf.fan0.unit) || '%'}`);
            }

            if (kf.fan1) {
                sensors += uiKv('Lüfter 2', `${formatNum(kf.fan1.value, 0)} ${formatUnit(kf.fan1.unit) || '%'}`);
            }

            // 4/3-Way Valve Position
            if (kf.fourWayValve) {
                const valveLabels = {
                    'climateCircuitTwoDefrostDomesticHotWater': 'Warmwasser',
                    'domesticHotWater': 'Warmwasser',
                    'heating': 'Heizen',
                    'cooling': 'Kühlen',
                    'defrost': 'Abtauen',
                    'standby': 'Standby',
                    'off': 'Aus',
                    'climateCircuitOne': 'Heiz-/Kühlkreis 1',
                    'climatCircuitTwoDefrost': 'Integrierter Pufferspeicher'
                };
                const valveValue = kf.fourWayValve.value;
                sensors += uiKv('4/3-Wege-Ventil', escapeHtml(valveLabels[valveValue] || valveValue));
            }

            // Secondary Heater (only show if it has an actual value)
            if (kf.secondaryHeater?.value) {
                const heater = secondaryHeaterState(kf);
                sensors += uiKv(secondaryHeaterName(kf), `<span class="vc-state">${uiLamp(heater.isActive ? 'on' : '')}${escapeHtml(heater.label)}</span>`);
            }

            if (typeof kf.secondaryHeaterTemp?.value === 'number') {
                sensors += uiKv(secondaryHeaterName(kf) + ' Temperatur', `${formatNum(kf.secondaryHeaterTemp.value)} °C`);
            }

            // Heating rod: running state only where reported (#306), its approval, counters and energy
            const rod = heatingRodInfo();
            const rodApproval = heatingRodApproval(rod);
            let rodRows = '';
            if (rod.running !== null) {
                rodRows += uiKv('Zustand', `<span class="vc-state">${uiLamp(rod.running ? 'on' : '')}${rod.running ? 'An' : 'Aus'}</span>`);
            }
            if (rodApproval) {
                rodRows += uiKv('Freigegeben', rodApproval, 'Freigabe in der Anlagenkonfiguration' +
                    (rod.running === null ? '. Ob der Heizstab gerade heizt, meldet diese Anlage nicht' : ''));
            }
            if (rod.starts !== null || rod.hours !== null) {
                rodRows += uiKv('Betrieb', [rod.starts !== null ? `${formatNum(rod.starts, 0)} Starts` : null,
                    rod.hours !== null ? `${formatNum(rod.hours, 0)} h` : null].filter(Boolean).join(' · '));
            }
            if (rod.levelOneSeconds !== null || rod.levelTwoSeconds !== null) {
                const hours = (seconds) => `${formatNum(Math.round((seconds || 0) / 3600), 0)} h`;
                rodRows += uiKv('Laufzeit', `Stufe 1 ${hours(rod.levelOneSeconds)} · Stufe 2 ${hours(rod.levelTwoSeconds)}`);
            }
            if ((rod.energyToday !== null || rod.energyYear !== null) && (typeof apiConsumptionShown !== 'function' || apiConsumptionShown())) {
                rodRows += uiKv('Strom', [rod.energyToday !== null ? `heute ${formatNum(rod.energyToday)} kWh` : null,
                    rod.energyYear !== null ? `Jahr ${formatNum(rod.energyYear)} kWh` : null].filter(Boolean).join(' · '),
                'Stromverbrauch des Heizstabs für Heizen und Warmwasser');
            }

            // Noise Reduction (heat pump) - Read-only display
            if (kf.noiseReductionMode) {
                const modeLabels = {
                    'notReduced': 'Aus',
                    'slightlyReduced': 'Leicht reduziert',
                    'maxReduced': 'Maximal reduziert'
                };
                const currentApiMode = kf.noiseReductionMode.value;
                sensors += uiKv('Geräuschreduzierung', escapeHtml(modeLabels[currentApiMode] || currentApiMode));
            }

            // Last, as everything after a group heading belongs to it
            if (rodRows) sensors += uiKvGroup('Heizstab') + rodRows;

            if (!sensors) return '';

            return uiCard('Hydraulik & Komponenten', uiKvList(sensors), { icon: 'settings' });
        }

        // Grid operator control (§14a EnWG) and locks of the device
        function renderGridAndLocks() {
            const grid = gridState();
            if (!grid) return '';
            const statusLabels = { unlimitedAutonomous: 'Unbegrenzt', unlimitedControlled: 'Unbegrenzt', unlimited: 'Unbegrenzt', init: 'Startet' };
            // How the control is connected: "14aEEBUS" -> "EEBUS"
            const connection = typeof grid.limitation === 'string' ? grid.limitation.replace(/^14a/, '') || grid.limitation : '';
            let rows = '';
            if (grid.limitation !== null) {
                rows += uiKv('§14a-Steuerung', uiState(grid.limitationOn, `Über ${escapeHtml(connection)}`, 'Aus'),
                    `Wie der Netzbetreiber nach §14a EnWG steuern kann (Gerät meldet „${grid.limitation}“). Ob gerade begrenzt wird, steht unter Strombezug.`);
            }
            if (grid.status !== null) {
                const label = statusLabels[grid.status] || (grid.limited ? 'Begrenzt' : grid.status);
                rows += uiKv('Strombezug', `<span class="vc-state">${uiLamp(grid.limited ? 'warn' : '')}${escapeHtml(label)}</span>`,
                    `Meldung des Geräts: ${grid.status}`);
            }
            if (grid.limit !== null) {
                rows += uiKv('Leistungsgrenze', `${formatNum(grid.limit / 1000, 2)} kW`,
                    grid.limited ? 'Höchster Strombezug, solange begrenzt wird' : 'Grenze, die das Gerät für eine Begrenzung meldet');
            }
            if (grid.externalLock !== null) rows += uiKv('Externe Sperre', uiState(grid.externalLock, 'Gesperrt', 'Aus'));
            if (grid.malfunctionLock !== null) rows += uiKv('Störungssperre', uiState(grid.malfunctionLock, 'Gesperrt', 'Aus'));
            return rows ? uiCard('Netz und Sperren', uiKvList(rows), { icon: 'energy' }) : '';
        }

        // Diagnosis counters of a gas boiler (device.timeseries.*): burner stops by cause, ignition times,
        // flame monitoring and pressure peaks. The meaning of the classes is not documented: shown as reported.
        function renderBurnerDiagnosis() {
            const heating = rawFeatureValues('device.timeseries.burner.stops');
            const dhw = rawFeatureValues('device.timeseries.dhw.burner.stops');
            const ignition = rawFeatureValues('device.timeseries.ignitionTimeSteps');
            const ionization = rawFeatureValues('device.timeseries.monitoringIonization');
            const peaks = rawFeatureValues('device.timeseries.water.pressure.peaks');
            if (!heating && !dhw && !ignition && !ionization && !peaks) return '';

            const causes = {
                flameLossDuringOperation: 'Flammenverlust im Betrieb',
                noGasAtStart: 'Kein Gas beim Start',
                noIgnitionAtStart: 'Keine Zündung beim Start',
                noIonizationAtStart: 'Kein Flammensignal beim Start',
                ionizationAlignment: 'Ionisationsabgleich',
                flueGasTemperatureSensor: 'Abgastemperaturfühler',
                temperatureMonitor: 'Temperaturwächter',
                temperatureMonitorIonizationComparison: 'Temperaturwächter, Flammenvergleich',
                safetyTime: 'Sicherheitszeit',
                safetyShutdown: 'Sicherheitsabschaltung',
                safetyShutdownErrorShutdown: 'Störabschaltung',
                stabilisationProcess: 'Stabilisierung',
                undervoltage: 'Unterspannung',
            };
            const count = (values, key) => values && typeof values[key] === 'number' ? values[key] : 0;
            const both = (key) => count(heating, key) + count(dhw, key);

            let rows = '';
            if (heating || dhw) {
                const faults = Object.keys(causes).filter(cause => both(cause + 'AllStops') > 0);
                const total = faults.reduce((sum, cause) => sum + both(cause + 'AllStops'), 0);
                rows += uiKv('Störabschaltungen', total ? `<span class="vc-state">${uiLamp('warn')}${formatNum(total, 0)}</span>` : 'Keine',
                    'Abschaltungen des Brenners aus einem anderen Grund als dem normalen Ende, Heizen und Warmwasser');
                faults.forEach(cause => {
                    rows += uiKv(causes[cause], `${formatNum(both(cause + 'AllStops'), 0)} <small>zuletzt ${formatNum(both(cause + 'LastStops'), 0)}</small>`,
                        '„zuletzt“: jüngster Zählabschnitt des Geräts');
                });
                rows += uiKv('Normale Abschaltungen', `${formatNum(both('normalStopAllStops'), 0)} <small>zuletzt ${formatNum(both('normalStopLastStops'), 0)}</small>`,
                    'Heizen und Warmwasser. „zuletzt“: jüngster Zählabschnitt des Geräts');
            }

            // Counts per class (One, Two, …) with the time of the latest entry
            const numbers = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
            const classes = (label, values, title) => {
                if (!values) return;
                const used = numbers.map((name, i) => [i + 1, count(values, 'count' + name), values['timestamp' + name]])
                    .filter(([, n]) => n > 0);
                const latest = used.map(([, , time]) => time).filter(time => time && !time.startsWith('1970')).sort().pop();
                const text = used.length ? used.map(([klass, n]) => `${klass}: ${formatNum(n, 0)}`).join(' · ') : 'Keine';
                const when = latest ? new Date(latest).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
                rows += uiKv(label, `${text}${when ? `<small class="hz-burnerdiag__when">zuletzt ${when}</small>` : ''}`, title);
            };
            classes('Zündzeit-Klassen', ignition, 'Zündungen je Zündzeit-Klasse, wie das Gerät sie zählt (Klasse: Anzahl)');
            classes('Ionisations-Klassen', ionization, 'Meldungen der Flammenüberwachung (Ionisation) je Klasse (Klasse: Anzahl)');
            classes('Druckspitzen-Klassen', peaks, 'Druckspitzen im Heizwasser je Klasse (Klasse: Anzahl)');

            return rows ? uiCard('Brenner-Diagnose', uiKvList(rows), { icon: 'pulse', className: 'hz-burnerdiag' }) : '';
        }

        function renderHybridProControlInfo(kf) {
            // Get saved settings if available
            const saved = window.savedHybridProControlSettings || {};

            // Simple number formatter for hybrid values (not feature objects)
            const formatNumber = (num) => {
                if (num === null || num === undefined || num === '' || isNaN(num)) {
                    return null;
                }
                const n = parseFloat(num);
                // For prices and energy factors, show up to 4 decimal places but remove trailing zeros
                return n.toFixed(4).replace(/\.?0+$/, '').replace('.', ',');
            };

            // Prefer saved settings, fallback to API values
            const getDisplayValue = (savedVal, apiVal) => {
                // If saved value exists and is not 0, use it
                if (savedVal !== undefined && savedVal !== null && savedVal !== 0) {
                    return formatNumber(savedVal);
                }
                // Otherwise use API value
                else if (apiVal) {
                    // apiVal can be an object with a 'value' property or just a number
                    const numVal = (typeof apiVal === 'object' && apiVal.value !== undefined) ? apiVal.value : apiVal;
                    return formatNumber(numVal);
                }
                return null;
            };

            // Helper to check if a value is valid
            const hasValidValue = (val) => {
                if (val === null || val === undefined || val === '') return false;
                if (typeof val === 'object' && val.value !== undefined) {
                    return val.value !== null && val.value !== undefined && val.value !== '' && !isNaN(val.value);
                }
                return !isNaN(val);
            };

            // Only show if hybrid system with at least one hybrid value (saved or API)
            const hasAnyValue = (saved.electricityPriceLow !== undefined && saved.electricityPriceLow !== 0) ||
                               (saved.electricityPriceNormal !== undefined && saved.electricityPriceNormal !== 0) ||
                               (saved.heatPumpEnergyFactor !== undefined && saved.heatPumpEnergyFactor !== 0) ||
                               (saved.fossilEnergyFactor !== undefined && saved.fossilEnergyFactor !== 0) ||
                               (saved.fossilPriceLow !== undefined && saved.fossilPriceLow !== 0) ||
                               (saved.fossilPriceNormal !== undefined && saved.fossilPriceNormal !== 0) ||
                               hasValidValue(kf.hybridElectricityPriceLow) ||
                               hasValidValue(kf.hybridElectricityPriceNormal) ||
                               hasValidValue(kf.hybridHeatPumpEnergyFactor) ||
                               hasValidValue(kf.hybridFossilEnergyFactor) ||
                               hasValidValue(kf.hybridFossilPriceLow) ||
                               hasValidValue(kf.hybridFossilPriceNormal);

            if (!hasAnyValue) {
                return '';
            }

            const row = (label, value, unit = '') => value ? uiKv(label, `${value}${unit ? ` <small>${unit}</small>` : ''}`) : '';

            let hybrid = '';
            hybrid += row('Stromtarif niedrig', getDisplayValue(saved.electricityPriceLow, kf.hybridElectricityPriceLow), 'EUR/kWh');
            hybrid += row('Stromtarif normal', getDisplayValue(saved.electricityPriceNormal, kf.hybridElectricityPriceNormal), 'EUR/kWh');
            hybrid += row('Primärenergiefaktor Wärmepumpe', getDisplayValue(saved.heatPumpEnergyFactor, kf.hybridHeatPumpEnergyFactor));
            hybrid += row('Primärenergiefaktor fossil', getDisplayValue(saved.fossilEnergyFactor, kf.hybridFossilEnergyFactor));
            hybrid += row('Fossiler Tarif niedrig', getDisplayValue(saved.fossilPriceLow, kf.hybridFossilPriceLow), 'EUR/kWh');
            hybrid += row('Fossiler Tarif normal', getDisplayValue(saved.fossilPriceNormal, kf.hybridFossilPriceNormal), 'EUR/kWh');

            // Regelstrategie (nur aus gespeicherten Einstellungen, nicht aus API)
            const strategyMap = {
                'constant': 'Konstanttemperatur',
                'ecological': 'Ökologisch',
                'economic': 'Ökonomisch'
            };

            if (saved.controlStrategy) {
                hybrid += uiKv('Regelstrategie', escapeHtml(strategyMap[saved.controlStrategy] || saved.controlStrategy));
            }

            if (!hybrid) return '';

            const device = window.currentDeviceInfo;
            const editButton = device && !window.currentDeviceReadOnly ? `
                <button type="button" class="vc-btn vc-btn--sm" onclick="openHybridProControlModal('${device.installationId}', '${device.deviceId}', '${device.gatewaySerial}')">
                    ${uiIcon('edit')}<span>Bearbeiten</span>
                </button>
            ` : '';

            return uiCard('Hybrid Pro Control', uiKvList(hybrid), { actions: editButton });
        }

        function renderRefrigerantCircuit(kf) {
            // Only for heat pumps
            if (!kf.evaporatorTemp && !kf.condensorTemp && !kf.inverterTemp) return '';

            const sensor = (label, value) => value && isValidNumericValue(value) ? uiKv(label, formatValue(value)) : '';

            let circuit = '';
            circuit += sensor('Verdampfer', kf.evaporatorTemp);
            circuit += sensor('Verdampfer Überhitzung', kf.evaporatorOverheat);
            circuit += sensor('Verflüssiger', kf.condensorTemp);
            circuit += sensor('Economizer', kf.economizerTemp);
            circuit += sensor('Wechselrichter', kf.inverterTemp);
            // Brine/water heat pumps and expansion valves
            circuit += sensor('Heißgas', kf.hotGasTemp);
            circuit += sensor('Heißgasdruck', kf.hotGasPressure);
            circuit += sensor('Sauggas', kf.suctionGasTemp);
            circuit += sensor('Sauggasdruck', kf.suctionGasPressure);
            circuit += sensor('Flüssiggas', kf.liquidGasTemp);
            circuit += sensor('Expansionsventil 1', kf.expansionValve_0);
            circuit += sensor('Expansionsventil 2', kf.expansionValve_1);

            if (!circuit) return '';

            return uiCard('Kältekreis', uiKvList(circuit), { icon: 'refresh' });
        }

        // Device information, annual performance factors and load classes of the compressors
        function renderDeviceInfo(kf) {
            let cards = '';

            // Basic device info
            let info = '';
            let devVariant = '';

            if (kf.deviceVariant) {
                devVariant = kf.deviceVariant.value;
                info += uiKv('Modell', escapeHtml(devVariant));
            }

            if (kf.deviceType) {
                info += uiKv('Typ', escapeHtml(kf.deviceType.value));
            }

            if (kf.deviceSerial) {
                info += uiKv('Seriennummer', `<span class="vc-mono">${escapeHtml(kf.deviceSerial.value)}</span>`);
            }

            const wifi = kf.deviceWiFi?.value?.strength?.value;
            if (typeof wifi === 'number') {
                // Only apply -20 dBm offset for Vitocal devices
                const wifiStrength = devVariant && String(devVariant).toLowerCase().includes('vitocal') ? wifi - 20.0 : wifi;
                // Filter out invalid values (< -115 dBm is unrealistic for WiFi)
                if (wifiStrength > -115) {
                    info += uiKv('WLAN-Pegel', `${wifiStrength} dBm`);
                }
            }

            if (info) {
                cards += uiCard('Geräteinformationen', uiKvList(info), { icon: 'info' });
            }

            // JAZ / COP / SCOP / SPF values (Coefficient of Performance)
            if (kf.copTotal || kf.copHeating || kf.copDhw || kf.copCooling || kf.scop || kf.scopHeating || kf.scopDhw || kf.seerCooling) {
                // COP, or SCOP/SEER as fallback
                const factors = [
                    ['Gesamt', kf.copTotal || kf.scop],
                    ['Heizen', kf.copHeating || kf.scopHeating],
                    ['Warmwasser', kf.copDhw || kf.scopDhw],
                    ['Kühlen', kf.copCooling || kf.seerCooling]
                ].filter(([, value]) => value);

                cards += uiCard('Jahresarbeitszahl', `
                    <div class="vc-readouts">
                        ${factors.map(([label, value], index) => uiReadout(label, formatNum(value.value), '', index === 0 ? {} : { size: 'sm' })).join('')}
                    </div>
                    <p class="vc-card__note">Vom Gerät selbst ermittelt.</p>
                `, { icon: 'chart' });
            }

            // Compressor statistics (Lastklassen / Load classes)
            function renderCompressorStats(statsObj, compressorIndex) {
                const stats = statsObj.value;
                if (!stats || typeof stats !== 'object') return '';

                // Check if this has the nested structure (hours/starts from heating.compressors.X.statistics)
                // These are shown in the compressor card, so skip them here
                if (stats.hours && stats.hours.value !== undefined) return '';

                // Try different property name patterns for load classes
                const loadClassPatterns = [
                    ['hoursLoadClassOne', 'hoursLoadClassTwo', 'hoursLoadClassThree', 'hoursLoadClassFour', 'hoursLoadClassFive'],
                    ['loadClassOne', 'loadClassTwo', 'loadClassThree', 'loadClassFour', 'loadClassFive'],
                    ['hoursLoadClass1', 'hoursLoadClass2', 'hoursLoadClass3', 'hoursLoadClass4', 'hoursLoadClass5'],
                    ['class1', 'class2', 'class3', 'class4', 'class5'],
                    ['one', 'two', 'three', 'four', 'five']
                ];
                const foundPattern = loadClassPatterns.find(pattern => stats[pattern[0]] !== undefined);

                const classes = [];
                (foundPattern || []).forEach((key, index) => {
                    // Handle both direct values and nested structure
                    let value = null;
                    if (stats[key] !== undefined) {
                        value = typeof stats[key] === 'object' && stats[key] !== null && stats[key].value !== undefined ? stats[key].value : stats[key];
                    }
                    if (value !== null) classes.push({ number: index + 1, hours: value });
                });

                const maxHours = Math.max(1, ...classes.map(entry => typeof entry.hours === 'number' ? entry.hours : 0));
                const title = 'Lastklassen' + (compressorIndex > 0 ? ' Verdichter ' + (compressorIndex + 1) : '');

                return uiCard(title, `
                    <div class="hz-bars">
                        ${classes.map(entry => `
                            <div class="hz-bars__row" title="Stunden Lastklasse ${entry.number}">
                                <span class="hz-bars__label">Klasse ${entry.number}</span>
                                ${uiMeter(typeof entry.hours === 'number' ? entry.hours / maxHours * 100 : 0)}
                                <span class="hz-bars__value">${escapeHtml(entry.hours)} h</span>
                            </div>
                        `).join('')}
                    </div>
                    <p class="vc-card__note">Betriebsstunden des Verdichters je Lastklasse.</p>
                `, { icon: 'chart' });
            }

            // Render all available compressor statistics
            // Prefer load statistics (heating.compressors.X.statistics.load) which contain the load classes
            // Fall back to regular statistics (heating.compressors.X.statistics) if load stats not available
            if (kf.compressorStatsLoad0) {
                cards += renderCompressorStats(kf.compressorStatsLoad0, 0);
            } else if (kf.compressorStats0) {
                cards += renderCompressorStats(kf.compressorStats0, 0);
            }
            if (kf.compressorStatsLoad1) {
                cards += renderCompressorStats(kf.compressorStatsLoad1, 1);
            } else if (kf.compressorStats1) {
                cards += renderCompressorStats(kf.compressorStats1, 1);
            }

            return cards;
        }
