import { normalizeMotionLoopDurationMultiplier } from './seamlessLoop.js';
import { getWholeCycleCount } from './backgroundAnimation.js';

export function getReportedSceneLoopPlan(info, motionMode = 'none') {
    const modes = ['none', 'cinematic', 'recordedOrbit'];
    return info?.loopPlans?.[modes.includes(motionMode) ? motionMode : 'circularTilt'] ?? info?.loopPlans?.none;
}

export function getAutoLoopDuration(info, motionMode, motionRate) {
    const plan = getReportedSceneLoopPlan(info, motionMode);
    if (plan) return plan.duration;
    const materialDuration = info?.seamlessLoopDuration ?? 3;
    if (motionMode === 'cinematic') return info?.cinematicAutoDuration ?? materialDuration;
    if (motionMode === 'recordedOrbit') return info?.recordedCameraMotionDuration || materialDuration;

    const cyclicMotion = ['circularTilt', 'circularOrbit', 'circularOrbitReverse', 'tumbleOrbit'].includes(motionMode);
    return cyclicMotion
        ? materialDuration * Math.max(1, normalizeMotionLoopDurationMultiplier(motionRate))
        : materialDuration;
}

export function formatLoopDuration(value) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds <= 0) return 'Off';
    return `${seconds.toFixed(seconds >= 10 ? 1 : 2)}s`;
}

export function getLoopDetails(info, motionMode, plan = getReportedSceneLoopPlan(info, motionMode), encodedDuration = plan?.duration) {
    if (!plan) return info;
    const rateScale = plan.duration / encodedDuration;
    const cycles = [...(info?.cycleDetails ?? [])];
    function addCycle(key, label, repeats, detail, appliedRate) {
        if (repeats < 1) return;
        cycles.push({
            key, label, detail, appliedRate, active: true, duration: encodedDuration / repeats,
            implication: repeats === 1 ? 'Completes once per scene loop.' : `Completes ${repeats} times per scene loop.`,
        });
    }
    const appliedFlowRate = `${(plan.flowSpeed * rateScale).toFixed(2)} tiles/s`;
    addCycle('background-flow', 'Background Flow', plan.flowRepeats,
        `Target ${plan.flowTargetSpeed.toFixed(2)} tiles/s. Applied ${appliedFlowRate} across the full tile sequence.`, appliedFlowRate);
    if (plan.layerRepeats > 0) {
        const targetFps = plan.layerSteps / plan.layerTarget;
        const appliedLayerRate = `${(plan.layerSteps * plan.layerRepeats / encodedDuration).toFixed(2)} fps`;
        addCycle('background-layers', 'Background Layers', plan.layerRepeats,
            `Source ${plan.layerSourceFps} fps. Target ${targetFps.toFixed(2)} fps. Applied ${appliedLayerRate}.`, appliedLayerRate);
    }
    addCycle('background-clip', 'Background Video', plan.clip?.repetitions ?? 0,
        plan.clip?.pendingJoinCheck
            ? `Estimated playback at ${plan.clip.rate.toFixed(3)}× before export checks the clip’s join.`
            : plan.clip ? `Plays at ${plan.clip.rate.toFixed(3)}× using the source clip’s original join.` : '');
    addCycle('background-image', 'Background Image Motion', plan.imageMotion ? 1 : 0,
        plan.imageMotion === 'rotation' ? 'Completes one rotation.' : 'Pans and zooms out and back to the starting view.');
    addCycle('background-water', 'Procedural Water', plan.water ? 1 : 0,
        'The water pattern and its motion return to their starting state.');
    if (plan.cameraRepeats > 0) {
        addCycle('camera', 'Camera Path', plan.cameraRepeats,
            `Authored period ${formatLoopDuration(plan.authoredCameraDuration)}. Playback runs at ${(plan.cameraRate * rateScale).toFixed(3)}×.`);
    }
    if (plan.joinTargetSpeed > 0) {
        const turns = getWholeCycleCount(plan.duration, 360 / plan.joinTargetSpeed);
        addCycle('join-offset', 'Join Offset', turns,
            `Target ${plan.joinTargetSpeed}°/s. Applied ${(turns * 360 / encodedDuration).toFixed(1)}°/s.`);
    }
    return { ...info, sceneLoopDuration: encodedDuration, loopLabel: 'Scene Loop', cycleDetails: cycles };
}

export function describeAutoLoop(info, motionMode, duration, textureOnly = false) {
    const plan = getReportedSceneLoopPlan(info, motionMode);
    if (plan) {
        const sceneDuration = formatLoopDuration(plan.duration);
        const materialDuration = formatLoopDuration(plan.materialDuration);
        if (plan.duration > plan.baseDuration + 1e-9) {
            return `Background timing extends the ${formatLoopDuration(plan.baseDuration)} base loop to ${sceneDuration} to stay closer to the requested rates. Each material cycle repeats on its ${materialDuration} period.`;
        }
        return `Enabled cycles align to the ${sceneDuration} scene loop. The material repeats every ${materialDuration}.`;
    }
    const materialDuration = formatLoopDuration(info?.seamlessLoopDuration ?? 3);
    if (textureOnly) {
        return `The ${materialDuration} seamless texture loop returns tile placement, layer cycling, and conveyor flow to frame zero together.`;
    }

    if (motionMode === 'cinematic') {
        if (info?.hasROIs) {
            return `The authored camera loop is ${formatLoopDuration(info.cinematicDuration)}. It aligns to ${formatLoopDuration(info.cinematicAutoDuration)} so camera and material cycles land together.`;
        }
        return `Without an authored camera loop, the scene uses the ${materialDuration} seamless material loop.`;
    }
    if (motionMode === 'recordedOrbit') {
        return `Recorded camera motion, including its synthesized return path, repeats every ${formatLoopDuration(getAutoLoopDuration(info, motionMode))}.`;
    }

    const motionLabels = {
        circularTilt: 'Elliptical Tilt',
        circularOrbit: 'Circular Orbit (counterclockwise)',
        circularOrbitReverse: 'Circular Orbit (clockwise)',
        tumbleOrbit: 'Tumble Orbit',
    };
    const label = motionLabels[motionMode];
    if (label) {
        return `${label} follows the selected motion rate. Artwork and material cycles return together after ${formatLoopDuration(duration)}.`;
    }
    return `The ${materialDuration} seamless material loop returns enabled cycles to frame zero together.`;
}
