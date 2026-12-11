// Dashboard Render Engine
// Main orchestration, feature extraction, and circuit detection

        function renderIndoorUnitInfo(deviceInfo, keyFeatures, features) {
            const featureNames = (features.rawFeatures || []).map(feature => feature.feature).filter(Boolean);
            const details = [
                ['Gerätetyp', deviceInfo.deviceType],
                ['Modell', deviceInfo.modelId],
                ['Seriennummer', keyFeatures.deviceSerial?.value],
                ['Variante', keyFeatures.deviceVariant?.value]
            ].filter(([, value]) => value !== null && value !== undefined && value !== '');

            return uiCard(escapeHtml(deviceInfo.displayName || deviceInfo.modelId || 'Inneneinheit'), `
                ${uiKvList(details.map(([label, value]) => uiKv(label, escapeHtml(value))).join('') +
                    uiKv('Verfügbare Features', featureNames.length))}
                ${featureNames.length ? `<pre class="vc-code">${featureNames.map(escapeHtml).join('\n')}</pre>` : ''}
            `, { wide: true });
        }

        // Stores what the heating curve charts need, per heating circuit
        function storeHeatingCurveData(features, keyFeatures, circuits) {
            // Helper function to unwrap nested value objects
            const unwrapValue = (val) => {
                while (val && typeof val === 'object' && val.value !== undefined) {
                    val = val.value;
                }
                return val;
            };
            const categories = [features.circuits, features.operatingModes, features.temperatures, features.other];

            // Room temperature setpoint of the program that is active in a circuit
            const roomSetpointOf = (circuitPrefix, activeProgram) => {
                if (!activeProgram) return 20; // Default fallback
                const programFeatureName = `${circuitPrefix}.operating.programs.${activeProgram}`;
                for (const category of categories) {
                    if (category && category[programFeatureName]) {
                        const programFeature = category[programFeatureName];
                        if (programFeature.value && programFeature.value.temperature) {
                            const tempProp = programFeature.value.temperature;
                            if (tempProp.value !== undefined && tempProp.value !== null) {
                                return tempProp.value;
                            }
                        }
                    }
                }
                return 20;
            };

            window.heatingCurveData = {};

            // Store data for circuit 0 (backward compatibility)
            window.heatingCurveData[0] = {
                slope: keyFeatures.heatingCurveSlope ? keyFeatures.heatingCurveSlope.value : null,
                shift: keyFeatures.heatingCurveShift ? keyFeatures.heatingCurveShift.value : null,
                currentOutside: keyFeatures.outsideTemp ? keyFeatures.outsideTemp.value : null,
                currentSupply: keyFeatures.supplyTemp ? keyFeatures.supplyTemp.value : null,
                maxSupply: keyFeatures.supplyTempMax ? keyFeatures.supplyTempMax.value : null,
                minSupply: keyFeatures.supplyTempMin ? keyFeatures.supplyTempMin.value : null,
                roomTempSetpoint: roomSetpointOf('heating.circuits.0', keyFeatures.operatingProgram && keyFeatures.operatingProgram.value)
            };
            // Keep legacy format for backward compatibility (for chart rendering)
            Object.assign(window.heatingCurveData, window.heatingCurveData[0]);

            // Store data for each circuit
            for (const circuitId of circuits) {
                const circuitPrefix = `heating.circuits.${circuitId}`;
                const find = (exactName) => {
                    for (const category of categories) {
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
                    return null;
                };
                const findNested = (featureName, propertyName) => {
                    for (const category of categories) {
                        if (category && category[featureName]) {
                            const feature = category[featureName];
                            if (feature.type === 'object') {
                                // Support both "value" and "properties" formats
                                const container = feature.value || feature.properties;
                                if (container && typeof container === 'object') {
                                    const nestedValue = container[propertyName];
                                    if (nestedValue && nestedValue.value !== undefined) {
                                        return nestedValue.value;
                                    }
                                }
                            }
                        }
                    }
                    return null;
                };

                const circuitSupplyTemp = find(`${circuitPrefix}.sensors.temperature.supply`);
                const operatingProgram = find(`${circuitPrefix}.operating.programs.active`);

                // Unwrap values that might be nested objects
                const unwrappedOutsideTemp = keyFeatures.outsideTemp ? unwrapValue(keyFeatures.outsideTemp.value) : null;
                const unwrappedSupplyTemp = circuitSupplyTemp ? unwrapValue(circuitSupplyTemp.value) : null;

                window.heatingCurveData[circuitId] = {
                    slope: findNested(`${circuitPrefix}.heating.curve`, 'slope'),
                    shift: findNested(`${circuitPrefix}.heating.curve`, 'shift'),
                    currentOutside: typeof unwrappedOutsideTemp === 'number' ? unwrappedOutsideTemp : null,
                    currentSupply: typeof unwrappedSupplyTemp === 'number' ? unwrappedSupplyTemp : null,
                    maxSupply: findNested(`${circuitPrefix}.temperature.levels`, 'max'),
                    minSupply: findNested(`${circuitPrefix}.temperature.levels`, 'min'),
                    roomTempSetpoint: roomSetpointOf(circuitPrefix, operatingProgram && operatingProgram.value)
                };
            }
        }

        function renderDashboard(features) {
            const contentDiv = document.getElementById('dashboardContent');
            const detailsDiv = document.getElementById('dashboardDetails');

            // Store features globally for debugging
            window.currentFeaturesData = features;

            // Extract key features
            const keyFeatures = extractKeyFeatures(features);

            // Store key features globally for use in Modal
            window.currentKeyFeatures = keyFeatures;

            // Check if this is a SmartClimate / Zigbee device
            const deviceInfo = features.deviceInfo;
            const deviceType = deviceInfo ? deviceInfo.deviceType : null;
            const modelId = deviceInfo ? deviceInfo.modelId : null;
            window.currentDeviceReadOnly = ['systemController', 'indoorUnit', 'outdoorUnit'].includes(deviceType);
            window.heatingCurveData = null;

            // Sections above the chart ({ id, label, title, body }), below it and the meter values of the API
            const sections = [];
            const detailSections = [];
            let meters = '';

            // Render appropriate view based on device type
            if (deviceType === 'zigbee') {
                // SmartClimate / Zigbee device
                let html = '';
                if (modelId && modelId.includes('eTRV')) {
                    // Heizkörper-Thermostat
                    html = renderThermostatView(keyFeatures, deviceInfo);
                } else if (modelId && modelId.includes('cs_generic')) {
                    // Klimasensor
                    html = renderClimateSensorView(keyFeatures, deviceInfo);
                } else if (modelId && modelId.includes('fht')) {
                    // Fußboden-Thermostat
                    html = renderFloorHeatingView(keyFeatures, deviceInfo);
                } else if (modelId && modelId.includes('repeater')) {
                    // Repeater
                    html = renderRepeaterView(keyFeatures, deviceInfo);
                } else {
                    // Unknown zigbee device - show generic info
                    html = renderDeviceHeader(deviceInfo, keyFeatures) + renderZigbeeDeviceInfo(keyFeatures);
                }
                sections.push({ id: 'ueberblick', label: 'Überblick', body: html });
            } else if (deviceType === 'indoorUnit') {
                sections.push({ id: 'ueberblick', label: 'Überblick', body: renderIndoorUnitInfo(deviceInfo, keyFeatures, features) });
            } else {
                // Standard heating device (Vitocal/Vitodens)

                // Detect heating circuits first; the device header needs their heating curve data
                const circuits = detectHeatingCircuits(features);
                storeHeatingCurveData(features, keyFeatures, circuits);

                if (deviceInfo) {
                    sections.push({ id: 'ueberblick', label: 'Überblick', body: renderDeviceHeader(deviceInfo, keyFeatures) });
                }

                // Compressor, burner, refrigerant circuit and hydraulics, then the plant diagram
                const generatorCards = renderCompressorBurnerStatus(keyFeatures, deviceInfo) +
                    renderRefrigerantCircuit(keyFeatures) + renderAdditionalSensors(keyFeatures) + renderBurnerDiagnosis();
                const diagram = deviceInfo ? renderPlantDiagram(deviceInfo, keyFeatures) : '';
                if (generatorCards.trim() || diagram) {
                    sections.push({
                        id: 'erzeuger', label: 'Wärmeerzeuger', title: 'Wärmeerzeuger',
                        body: (generatorCards.trim() ? `<div class="vc-grid hz-generator">${generatorCards}</div>` : '') + diagram
                    });
                }

                // Heating circuits. Without enabled circuits the values of circuit 0 are shown, if the device reports any
                const circuitCards = (circuits.length > 0 ? circuits : [0])
                    .map(circuitId => renderHeatingCircuitCard(features, circuitId, deviceInfo)).join('');
                if (circuitCards.trim()) {
                    const title = circuits.length > 1 ? 'Heizkreise' : 'Heizkreis';
                    sections.push({ id: 'heizkreise', label: title, title: title, body: `<div class="hz-stack">${circuitCards}</div>` });
                }

                // Hot water incl. hot water / circulation pump schedules
                const hotWater = renderHotWater(keyFeatures, renderDhwScheduleSection(features)) || renderDhwSchedules(features);
                if (hotWater.trim()) {
                    sections.push({ id: 'warmwasser', label: 'Warmwasser', title: 'Warmwasser', body: hotWater });
                }

                // Meter values of the device (shown in the consumption section, with or without data recording)
                meters = renderConsumptionStatistics(keyFeatures);

                // Hybrid Pro Control (hybrid systems) and device information
                const deviceCards = renderHybridProControlInfo(keyFeatures) + renderGridAndLocks() + renderDeviceInfo(keyFeatures);
                if (deviceCards.trim()) {
                    detailSections.push({ id: 'geraet', label: 'Gerät', title: 'Gerät', body: `<div class="vc-grid">${deviceCards}</div>` });
                }
            }

            const sectionHtml = (section) => `
                <section class="vc-section" id="${section.id}">
                    ${section.title ? `<div class="vc-section__head"><h2 class="vc-section__title">${section.title}</h2></div>` : ''}
                    ${section.body}
                </section>
            `;
            contentDiv.innerHTML = sections.map(sectionHtml).join('');
            detailsDiv.innerHTML = detailSections.map(sectionHtml).join('');

            // The calculated consumption is rebuilt for every load (renderConsumptionTile below);
            // its place keeps its height meanwhile, so that the page does not jump
            const consumptionMount = document.getElementById('consumptionMount');
            const hadConsumption = Boolean(document.getElementById('consumption-stats-section'));
            consumptionMount.style.minHeight = consumptionMount.offsetHeight + 'px';
            document.getElementById('consumption-stats-section')?.remove();
            setTimeout(() => {
                consumptionMount.style.minHeight = '';
                syncConsumptionSection();
            }, 5000);

            const hasMeters = Boolean(meters && meters.trim());
            document.getElementById('consumptionMeters').innerHTML = hasMeters ? `<div class="vc-grid hz-meters">${meters}</div>` : '';
            document.getElementById('verbrauch').hidden = !(hasMeters || hadConsumption);

            // Jump marks for all sections, including chart and consumption that live outside of the rendered content
            const anchors = [...sections, { id: 'verlauf', label: 'Verlauf' }, { id: 'verbrauch', label: 'Verbrauch' }, ...detailSections];
            const anchorNav = document.getElementById('sectionAnchors');
            anchorNav.innerHTML = anchors.map(anchor =>
                `<a href="#${anchor.id}"${document.getElementById(anchor.id).hidden ? ' hidden' : ''}>${anchor.label}</a>`).join('');
            anchorNav.hidden = sections.length + detailSections.length < 2;
            markCurrentSection();

            // Render D3 charts after DOM is updated (only for heating devices)
            if (deviceType !== 'zigbee' && window.heatingCurveData) {
                // Use a timeout to allow DOM to fully layout (especially important with multiple circuits)
                setTimeout(() => {
                    // Render chart for each circuit that has heating curve data
                    for (const circuitId in window.heatingCurveData) {
                        if (!/^\d+$/.test(circuitId)) continue; // legacy flat copy of circuit 0
                        const data = window.heatingCurveData[circuitId];
                        if (data && (data.slope !== null || data.shift !== null)) {
                            renderHeatingCurveChart(parseInt(circuitId));
                        }
                    }
                }, 300);
            }

            // Load consumption tile after temperature chart (if enabled)
            setTimeout(async () => {
                if (deviceType !== 'indoorUnit' && typeof renderConsumptionTile === 'function') {
                    await renderConsumptionTile(features.deviceInfo, features);
                }
            }, 400);
        }

        // The consumption section is shown as long as it has something to show:
        // meter values of the device or the consumption calculated from the recorded data
        function syncConsumptionSection() {
            const hasContent = document.getElementById('consumptionMeters').children.length > 0 ||
                Boolean(document.getElementById('consumption-stats-section'));
            setDashboardSection('verbrauch', hasContent);
        }

        // Marks the jump mark of the section that is at the top of the window
        function markCurrentSection() {
            const anchors = [...document.querySelectorAll('#sectionAnchors a:not([hidden])')];
            let current = anchors[0];
            anchors.forEach(anchor => {
                const section = document.getElementById(anchor.getAttribute('href').slice(1));
                if (section && section.getBoundingClientRect().top <= 140) current = anchor;
            });
            anchors.forEach(anchor => anchor.setAttribute('aria-current', String(anchor === current)));
        }
        window.addEventListener('scroll', () => requestAnimationFrame(markCurrentSection), { passive: true });

        function extractKeyFeatures(features) {
            // Find features by exact name first, then by pattern
            const find = (exactNames, patterns = []) => {
                if (!Array.isArray(exactNames)) exactNames = [exactNames];
                if (!Array.isArray(patterns)) patterns = patterns ? [patterns] : [];

                // Try exact matches first
                for (const exactName of exactNames) {
                    for (const category of [features.temperatures, features.dhw, features.circuits,
                           features.operatingModes, features.other]) {
                        if (category[exactName]) {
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
                                // This handles cases like heating.compressors.0.statistics
                                return feature;
                            }
                            // For non-object types, check if it has a value
                            if (feature.value !== null && feature.value !== undefined) {
                                return feature;
                            }
                        }
                    }
                }

                // Fall back to pattern matching
                for (const pattern of patterns) {
                    for (const category of [features.temperatures, features.dhw, features.circuits,
                           features.operatingModes, features.other]) {
                        for (const [key, value] of Object.entries(category)) {
            if (key.toLowerCase().includes(pattern.toLowerCase()) &&
                value.value !== null && value.value !== undefined) {
                return value;
            }
                        }
                    }
                }
                return null;
            };

            // Special find for nested properties (e.g., heating.curve has slope and shift as properties)
            const findNested = (featureName, propertyName) => {
                for (const category of [features.temperatures, features.dhw, features.circuits,
                       features.operatingModes, features.other]) {
                    if (category[featureName]) {
                        const feature = category[featureName];
                        // Check if it has nested properties (Go now returns type="object" with nested FeatureValues)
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


            return {
                // Temperatures
                outsideTemp: find(['heating.sensors.temperature.outside'], ['outside']),
                calculatedOutsideTemp: find(['heating.calculated.temperature.outside']),
                supplyTemp: find(['heating.circuits.0.sensors.temperature.supply']),
                returnTemp: find(['heating.sensors.temperature.return']),
                primarySupplyTemp: find(['heating.primaryCircuit.sensors.temperature.supply']),
                primaryReturnTemp: find(['heating.primaryCircuit.sensors.temperature.return']),
                secondarySupplyTemp: find(['heating.secondaryCircuit.sensors.temperature.supply']),
 // not an API Data Point               secondaryReturnTemp: find(['heating.secondaryCircuit.sensors.temperature.return', 'heating.sensors.temperature.return']),
                bufferTemp: find(['heating.buffer.sensors.temperature.main', 'heating.bufferCylinder.sensors.temperature.main']),
                bufferTempTop: find(['heating.buffer.sensors.temperature.top', 'heating.bufferCylinder.sensors.temperature.top']),
                boilerTemp: find(['heating.boiler.sensors.temperature.commonSupply', 'heating.boiler.temperature.current', 'heating.boiler.temperature']),
                roomTemp: find(['heating.circuits.0.sensors.temperature.room']),
                circuitTemp: find(['heating.circuits.0.temperature']),

                // DHW
                dhwTemp: find(['heating.dhw.sensors.temperature.hotWaterStorage', 'heating.dhw.sensors.temperature.dhwCylinder']),
                dhwCylinderMiddleTemp: find(['heating.dhw.sensors.temperature.hotWaterStorage.middle', 'heating.dhw.sensors.temperature.dhwCylinder.middle']),
                dhwTarget: find(['heating.dhw.temperature.main']),
                dhwTarget2: find(['heating.dhw.temperature.temp2']),
                dhwStatus: find(['heating.dhw.operating.modes.active']),
                dhwHysteresis: find(['heating.dhw.temperature.hysteresis']),
                dhwHysteresisSwitchOn: findNested('heating.dhw.temperature.hysteresis', 'switchOnValue'),
                dhwHysteresisSwitchOff: findNested('heating.dhw.temperature.hysteresis', 'switchOffValue'),

                // Heating curve - these need to be fetched from circuits category
                heatingCurveSlope: findNested('heating.circuits.0.heating.curve', 'slope'),
                heatingCurveShift: findNested('heating.circuits.0.heating.curve', 'shift'),
                supplyTempMax: findNested('heating.circuits.0.temperature.levels', 'max'),
                supplyTempMin: findNested('heating.circuits.0.temperature.levels', 'min'),

                // Operating mode
                operatingMode: find(['heating.circuits.0.operating.modes.active']),
                operatingProgram: find(['heating.circuits.0.operating.programs.active']),

                // Compressor (heat pump - Vitocal)
                compressorActive: findNested('heating.compressors.0', 'active'),
                compressorSpeed: find(['heating.compressors.0.speed.current']),
                compressorPower: find(['heating.inverters.0.sensors.power.output']),
                compressorCurrent: find(['heating.inverters.0.sensors.power.current']),
                compressorInletTemp: find(['heating.compressors.0.sensors.temperature.inlet']),
                compressorOutletTemp: find(['heating.compressors.0.sensors.temperature.outlet']),
                compressorOilTemp: find(['heating.compressors.0.sensors.temperature.oil']),
                compressorMotorTemp: find(['heating.compressors.0.sensors.temperature.motorChamber']),
                compressorPressure: find(['heating.compressors.0.sensors.pressure.inlet']),

                // Vitocal 200 A/S  Leistung, aktuelle Leistung in Prozent
                compressorHeatPower: find(['heating.compressors.0.power']),
                compressorHeatPercentPower: find(['heating.compressors.0.sensors.power']),

                // Fallback features for Oplink devices (current consumption/production)
                compressorPowerConsumptionCurrent: find(['heating.compressors.0.power.consumption.current']),
                compressorHeatProductionCurrent: find(['heating.compressors.0.heat.production.current']),

                // Noise reduction (heat pump - Vitocal)
                // Many heat pumps report this feature disabled and without value (#298), find() then returns nothing
                noiseReductionMode: find(['heating.noise.reduction.operating.programs.active']),

                // Burner (gas heating - Vitodens)
                burnerModulation: find(['heating.burners.0.modulation']),
//RS  doesn't fit data structure             gasConsumption: find(['heating.gas.consumption.heating']),

                // Additional sensors
                volumetricFlow: find(['heating.sensors.volumetricFlow.allengra']),
                pressure: find(['heating.sensors.pressure.supply']),
                pumpInternal: find(['heating.boiler.pumps.internal.current']),
                fan0: find(['heating.primaryCircuit.fans.0.current']),
                fan1: find(['heating.primaryCircuit.fans.1.current']),

                // Heating circuits - circulation pumps
                circuitPump0: findNested('heating.circuits.0.circulation.pump', 'status'),
                circuitPump1: findNested('heating.circuits.1.circulation.pump', 'status'),
                circuitPump2: findNested('heating.circuits.2.circulation.pump', 'status'),
                circuitPump3: findNested('heating.circuits.3.circulation.pump', 'status'),

                // Efficiency
                // COP (Coefficient of Performance) features - primary source
                copTotal: find(['heating.cop.total']),
                copHeating: find(['heating.cop.heating']),
                copDhw: find(['heating.cop.dhw']),
                copCooling: find(['heating.cop.cooling']),
                // SCOP/SPF fallback if COP not available
                scop: find(['heating.scop.total', 'heating.spf.total']),
                scopHeating: find(['heating.scop.heating', 'heating.spf.heating']),
                scopDhw: find(['heating.scop.dhw', 'heating.spf.dhw']),
                seerCooling: find(['heating.seer.cooling']),

                // Valves and auxiliary systems
                fourWayValve: find(['heating.valves.fourThreeWay.position']),
                // status (standby/heating) reflects the real operation, state may stay "off" (#291)
                secondaryHeater: find(['heating.secondaryHeatGenerator.status', 'heating.secondaryHeatGenerator.state']),
                secondaryHeaterState: find(['heating.secondaryHeatGenerator.state']),
                secondaryHeaterTemp: find(['heating.secondaryHeatGenerator.temperature.current']),
                secondaryHeatGeneratorStatus: find(['heating.secondaryHeatGenerator.status']),
                fanRing: findNested('heating.heater.fanRing', 'active'),
                condensatePan: findNested('heating.heater.condensatePan', 'active'),
                // Split units (Vitocal 222-S) report the pan heater at the evaporator instead (#304)
                evaporatorBaseHeater: findNested('heating.evaporators.0.heater.base', 'active'),
                expansionValve_0: find(['heating.sensors.valve.0.expansion.target']),
                expansionValve_1: find(['heating.sensors.valve.1.expansion.target']),

                // Hybrid Pro Control features
                hybridElectricityPriceLow: find(['heating.secondaryHeatGenerator.electricity.price.low']),
                hybridElectricityPriceNormal: find(['heating.secondaryHeatGenerator.electricity.price.normal']),
                hybridHeatPumpEnergyFactor: find(['heating.secondaryHeatGenerator.electricity.energyFactor']),
                hybridFossilEnergyFactor: find(['heating.secondaryHeatGenerator.fossil.energyFactor']),
                hybridFossilPriceLow: find(['heating.secondaryHeatGenerator.fossil.price.low']),
                hybridFossilPriceNormal: find(['heating.secondaryHeatGenerator.fossil.price.normal']),
                hybridControlStrategy: find(['heating.secondaryHeatGenerator.control.strategy']),

                // Refrigerant circuit (heat pump specific)
                evaporatorTemp: find(['heating.evaporators.0.sensors.temperature.liquid']),
                evaporatorOverheat: find(['heating.evaporators.0.sensors.temperature.overheat']),
                condensorTemp: find(['heating.condensors.0.sensors.temperature.liquid']),
                economizerTemp: find(['heating.economizers.0.sensors.temperature.liquid']),
                inverterTemp: find(['heating.inverters.0.sensors.temperature.powerModule']),

                // Sole/Brine system specific sensors
                hotGasPressure: find(['heating.sensors.pressure.hotGas']),
                suctionGasPressure: find(['heating.sensors.pressure.suctionGas']),
                hotGasTemp: find(['heating.sensors.temperature.hotGas']),
                suctionGasTemp: find(['heating.sensors.temperature.suctionGas']),
                liquidGasTemp: find(['heating.sensors.temperature.liquidGas']),
                primaryRotation: find(['heating.primaryCircuit.sensors.rotation']),

                // Device information
                deviceSerial: find(['device.serial']),
                deviceType: find(['device.type']),
                deviceVariant: find(['device.variant', 'heating.device.variant']),
                deviceWiFi: find(['tcu.wifi']),

                // Compressor statistics (load classes)
                compressorStats0: find(['heating.compressors.0.statistics']),
                compressorStats1: find(['heating.compressors.1.statistics']),
                compressorStatsLoad0: find(['heating.compressors.0.statistics.load']),
                compressorStatsLoad1: find(['heating.compressors.1.statistics.load']),

                // SmartClimate / Zigbee device features
                // Device generic
                deviceName: find(['device.name']),
                deviceBattery: find(['device.power.battery']),
                zigbeeLqi: find(['device.zigbee.lqi']),
                deviceHumidity: find(['device.sensors.humidity']),
                deviceTemperature: find(['device.sensors.temperature']),

                // Thermostat (TRV) features
                trvTemperature: find(['trv.temperature']),
                trvValvePosition: find(['trv.valve.position']),
                trvChildLock: find(['trv.childLock']),
                trvMountingMode: find(['trv.mountingMode']),

                // Floor heating thermostat (FHT) features
                fhtOperatingMode: find(['fht.operating.modes.active']),
                fhtSupplyTemp: find(['fht.sensors.temperature.supply']),
                fhtHeatingActive: find(['fht.operating.modes.heating']),
                fhtCoolingActive: find(['fht.operating.modes.cooling']),
                fhtStandbyActive: find(['fht.operating.modes.standby']),

                // Consumption/Production Statistics (Arrays with history)
                // With includeDeviceFeatures=true, these features have day/week/month/year arrays
//RS  prepare for new code
                gasConsumptionHeating: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.gas.consumption.heating');
                    return f || null;
                })(),
                gasConsumptionDhw: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.gas.consumption.dhw');
                    return f || null;
                })(),
                // Totals for today, 7 days, month and year (gas boilers)
                gasConsumptionSummaryHeating: features.rawFeatures
                    ? features.rawFeatures.find(f => f.feature === 'heating.gas.consumption.summary.heating' && f.isEnabled !== false) || null : null,
                gasConsumptionSummaryDhw: features.rawFeatures
                    ? features.rawFeatures.find(f => f.feature === 'heating.gas.consumption.summary.dhw' && f.isEnabled !== false) || null : null,

                powerConsumptionDhw: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.power.consumption.dhw');
                    return f || null;
                })(),
                powerConsumptionHeating: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.power.consumption.heating');
                    return f || null;
                })(),
                powerConsumptionTotal: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.power.consumption.total');
                    return f || null;
                })(),
                heatProductionDhw: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.heat.production.dhw');
                    return f || null;
                })(),
                heatProductionHeating: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.heat.production.heating');
                    return f || null;
                })(),
                // Keep summary features as fallback
                powerConsumptionSummaryDhw: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.power.consumption.summary.dhw');
                    return f || null;
                })(),
                powerConsumptionSummaryHeating: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.power.consumption.summary.heating');
                    return f || null;
                })(),
                heatProductionSummaryDhw: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.heat.production.summary.dhw');
                    return f || null;
                })(),
                heatProductionSummaryHeating: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.heat.production.summary.heating');
                    return f || null;
                })(),

                // Compressor-specific energy consumption/production (Vitocal)
                // Only available with includeDeviceFeatures=true
                compressorPowerConsumptionDhw: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.compressors.0.power.consumption.dhw.week');
                    return f || null;
                })(),
                compressorPowerConsumptionHeating: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.compressors.0.power.consumption.heating.week');
                    return f || null;
                })(),
                compressorHeatProductionDhw: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.compressors.0.heat.production.dhw.week');
                    return f || null;
                })(),
                compressorHeatProductionHeating: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.compressors.0.heat.production.heating.week');
                    return f || null;
                })(),
                compressorHeatProductionCooling: (() => {
                    if (!features.rawFeatures) return null;
                    const f = features.rawFeatures.find(f => f.feature === 'heating.compressors.0.heat.production.cooling.week');
                    return f || null;
                })(),

            };
        }

        // Detect available heating circuits
        function detectHeatingCircuits(features) {
            if (features.circuits && features.circuits['heating.circuits']) {
                const heatingCircuits = features.circuits['heating.circuits'];

                if (heatingCircuits.value && heatingCircuits.value.enabled) {
                    let enabled = heatingCircuits.value.enabled;

                    // Handle nested structure: {type: 'array', value: [...]}
                    if (enabled.type === 'array' && enabled.value) {
                        enabled = enabled.value;
                    }

                    // Check if enabled is an array
                    if (Array.isArray(enabled)) {
                        console.log('Found enabled circuits array:', enabled);
                        return enabled.map(c => parseInt(c));
                    }

                    // Handle single value as string or number
                    if (typeof enabled === 'string' || typeof enabled === 'number') {
                        console.log('Found single circuit:', enabled);
                        return [parseInt(enabled)];
                    }
                }
            }

            // Fallback: search for heating.circuits.X features
            console.log('Fallback: searching for circuit features');
            const circuitNumbers = new Set();
            for (const category of [features.circuits, features.operatingModes, features.temperatures, features.dhw, features.other]) {
                if (category) {
                    for (const key of Object.keys(category)) {
                        const match = key.match(/^heating\.circuits\.(\d+)\./);
                        if (match) {
                            circuitNumbers.add(parseInt(match[1]));
                        }
                    }
                }
            }

            if (circuitNumbers.size > 0) {
                const circuits = Array.from(circuitNumbers).sort((a, b) => a - b);
                console.log('Found circuits from features:', circuits);
                return circuits;
            }

            // Ultimate fallback: assume circuit 0 exists
            console.log('No circuits found, defaulting to [0]');
            return [0];
        }
