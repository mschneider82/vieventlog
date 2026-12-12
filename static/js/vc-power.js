// ViCockpit: power of a heat pump, computed the same way on the heating page and the overview (#314).
// Thermal power from flow and spread, electrical power from the inverter (with the correction factor
// of the device settings) and the momentary coefficient of performance. Loaded after vc-shell.js.
(function () {
    'use strict';

    // Features the computation reads; dashboard-render-engine.js builds its key features from the same lists
    const POWER_FEATURES = {
        supplyTemp: ['heating.circuits.0.sensors.temperature.supply'],                    // Vorlauf zum Heizkreis (IDU)
        secondarySupplyTemp: ['heating.secondaryCircuit.sensors.temperature.supply'],     // Vorlauf von der ODU zur IDU
        returnTemp: ['heating.sensors.temperature.return'],                               // Rücklauf IDU = Zulauf Wärmetauscher ODU
        boilerTemp: ['heating.boiler.sensors.temperature.commonSupply', 'heating.boiler.temperature.current', 'heating.boiler.temperature'],
        compressorPower: ['heating.inverters.0.sensors.power.output'],
        compressorPowerConsumptionCurrent: ['heating.compressors.0.power.consumption.current'],
        compressorHeatProductionCurrent: ['heating.compressors.0.heat.production.current'],
        volumetricFlow: ['heating.sensors.volumetricFlow.allengra'],
    };

    // Innermost value of nested { value, unit } objects
    function unwrap(val) {
        while (val && typeof val === 'object' && val.value !== undefined) val = val.value;
        return val;
    }

    // Density of water in kg/m³ at the given temperature (approximation)
    function waterDensity(tempC) {
        return 1000 - 0.3 * tempC;
    }

    // Spread for all parts of the heating page and the overview: secondary circuit (ODU, with buffer)
    // or heating circuit (IDU, without buffer), the common supply if it is warmer (e.g. 250-A with buffer)
    function spread(kf, hasHotWaterBuffer) {
        let spreizung = null;
        let supplyTemp = null;
        let returnTemp = null;
        let usedBoilerFallback = false;
        let label = 'Spreizung';

        // default to ODU secondary circuit
        if (kf.secondarySupplyTemp && kf.returnTemp) {
            const supplyVal = unwrap(kf.secondarySupplyTemp.value);
            const returnVal = unwrap(kf.returnTemp.value);
            if (typeof supplyVal === 'number' && typeof returnVal === 'number') {
                spreizung = supplyVal - returnVal;
                supplyTemp = supplyVal;
                returnTemp = returnVal;
                label = 'Spreizung Sekundärkreis';
            }
        }
        // No secondary supply, or a system without buffer: the heating circuit (circuit 0)
        if ((supplyTemp === null) || (hasHotWaterBuffer == false)) {
            if (kf.supplyTemp && kf.returnTemp) {
                const supplyVal = unwrap(kf.supplyTemp.value);
                const returnVal = unwrap(kf.returnTemp.value);
                if (typeof supplyVal === 'number' && typeof returnVal === 'number') {
                    spreizung = supplyVal - returnVal;
                    supplyTemp = supplyVal;
                    returnTemp = returnVal;
                    label = 'Spreizung Heizkreis';
                }
            }
        }

        // 250-A and similar: the heat generator's supply if it is warmer than the supply used so far
        if (kf.boilerTemp && supplyTemp !== null && returnTemp !== null) {
            const boilerVal = unwrap(kf.boilerTemp.value);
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

    // Key features for the computation from raw features: a list of { feature, properties } as
    // /api/features delivers it, or a Map feature name -> properties
    function powerKeyFeatures(rawFeatures) {
        const props = rawFeatures instanceof Map ? (name) => rawFeatures.get(name)
            : (name) => {
                const found = (rawFeatures || []).find((f) => f.feature === name && f.isEnabled !== false);
                return found ? found.properties : null;
            };
        const kf = {};
        Object.keys(POWER_FEATURES).forEach((key) => {
            for (const name of POWER_FEATURES[key]) {
                const value = (props(name) || {}).value;
                if (value && value.value !== null && value.value !== undefined) {
                    kf[key] = value;
                    break;
                }
            }
        });
        return kf;
    }

    // Power of a heat pump: { thermalW, electricalW, cop, correctionFactor, shown }; shown only while
    // the electrical power is above zero, as the heating page always did. Flow and spread first
    // (the inverter's electrical power belongs to that), then the direct values of Oplink devices.
    function heatPumpPower(kf, settings) {
        let hasHotWaterBuffer = true;
        if (settings && settings.hasHotWaterBuffer !== null && settings.hasHotWaterBuffer !== undefined) {
            hasHotWaterBuffer = settings.hasHotWaterBuffer;
        }
        const correctionFactor = (settings && settings.powerCorrectionFactor) || 1.0;
        let electricalW = null;
        let thermalW = null;

        const flow = kf.volumetricFlow ? unwrap(kf.volumetricFlow.value) : null;
        if (kf.volumetricFlow) {
            const result = spread(kf, hasHotWaterBuffer);
            if (result.isValid && typeof flow === 'number') {
                // Q = ṁ × c × ΔT with ṁ = ρ × V̇ (l/h → m³/s) and c = 4180 J/(kg·K)
                const massFlow = waterDensity(result.supplyTemp) * (flow / 3600000);
                thermalW = massFlow * 4180 * result.spreizung;
                if (kf.compressorPower && kf.compressorPower.value !== undefined) {
                    electricalW = unwrap(kf.compressorPower.value) * correctionFactor;
                }
            }
        }

        if (thermalW === null && kf.compressorHeatProductionCurrent) {
            const heat = unwrap(kf.compressorHeatProductionCurrent.value);
            if (typeof heat === 'number') thermalW = heat; // already in watt
        }
        if (electricalW === null && kf.compressorPowerConsumptionCurrent) {
            const consumption = unwrap(kf.compressorPowerConsumptionCurrent.value);
            if (typeof consumption === 'number') electricalW = consumption * 1000 * correctionFactor; // kW → W
        }

        const shown = electricalW !== null && electricalW > 0;
        return {
            thermalW,
            electricalW,
            cop: shown && thermalW !== null ? thermalW / electricalW : null,
            correctionFactor,
            shown,
        };
    }

    window.ViCockpit = Object.assign(window.ViCockpit || {}, {
        POWER_FEATURES,
        powerKeyFeatures,
        heatPumpPower,
        spread,
        waterDensity,
    });
})();
