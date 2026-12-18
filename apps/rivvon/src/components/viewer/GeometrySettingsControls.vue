<script setup>
    import { computed, getCurrentInstance, ref, watch } from 'vue';
    import Select from 'primevue/select';
    import Slider from 'primevue/slider';
    import ToggleSwitch from 'primevue/toggleswitch';
    import { useViewerStore } from '../../stores/viewerStore';
    import { MIN_GRID_REPEAT_COUNT, MAX_GRID_REPEAT_COUNT, MIN_GRID_REPEAT_SPACING, MAX_GRID_REPEAT_SPACING } from '../../../../../packages/shared-types/src/gridRepeat.js';

    defineProps({
        show2d: { type: Boolean, default: true },
        show3d: { type: Boolean, default: true },
    });

    const app = useViewerStore();
    const instanceUid = getCurrentInstance()?.uid ?? Math.round(Math.random() * 1e9);
    const inputIdPrefix = `geometry-settings-${instanceUid}`;
    const gridRepeatAvailable = computed(() => !app.proceduralPathMode);
    const cuspSplittingAvailable = computed(() => !app.proceduralPathMode);
    const cuspFoldingAvailable = computed(() => cuspSplittingAvailable.value && app.faceOnRibbonEnabled
        && app.surfaceMode === 'ribbon' && !app.helixMode && !app.sphericalProjectionEnabled);
    const cuspTreatmentOptions = computed(() => [
        { label: 'Split', value: 'split' },
        ...(cuspFoldingAvailable.value ? [{ label: 'Fold', value: 'fold' }] : []),
        { label: 'Continuous', value: 'continuous' },
        ...(cuspFoldingAvailable.value ? [{ label: 'Adaptive', value: 'adaptive' }] : []),
    ]);
    const cuspTreatment = computed({
        get: () => {
            if (cuspFoldingAvailable.value && app.cuspAdaptiveEnabled) return 'adaptive';
            if (cuspFoldingAvailable.value && app.cuspFoldEnabled) return 'fold';
            return app.cuspSplittingEnabled ? 'split' : 'continuous';
        },
        set: value => app.$patch({
            cuspSplittingEnabled: value === 'split',
            cuspFoldEnabled: value === 'fold',
            cuspAdaptiveEnabled: value === 'adaptive',
        }),
    });
    const splitCuspControlsAvailable = computed(() => cuspSplittingAvailable.value
        && (cuspTreatment.value === 'split' || cuspTreatment.value === 'adaptive'));
    const cuspSplitAngle = ref(app.cuspSplitAngle);
    const cuspFoldRadius = ref(app.cuspFoldRadius);
    const adaptiveCuspAngles = ref([app.cuspAdaptiveFoldAngle, app.cuspAdaptiveSplitAngle]);
    const adaptiveCuspRangeModel = computed({
        get: () => adaptiveCuspAngles.value,
        set: ([fold, split]) => {
            // Keep the handle roles stable when a drag or keypress reaches
            // the other threshold.
            if (fold > split) {
                if (fold !== adaptiveCuspAngles.value[0]) fold = split;
                else split = fold;
            }
            adaptiveCuspAngles.value = [fold, split];
        },
    });
    function commitAdaptiveCuspAngles() {
        const [cuspAdaptiveFoldAngle, cuspAdaptiveSplitAngle] = adaptiveCuspAngles.value;
        app.$patch({ cuspAdaptiveFoldAngle, cuspAdaptiveSplitAngle });
    }
    const pathSmoothingAmount = ref(app.pathSmoothingAmount);
    const gridColumns = ref(app.gridRepeatColumns);
    const gridRows = ref(app.gridRepeatRows);
    const gridColumnSpacing = ref(app.gridRepeatColumnSpacing);
    const gridRowSpacing = ref(app.gridRepeatRowSpacing);
    watch(() => app.gridRepeatColumns, value => { gridColumns.value = value; });
    watch(() => app.gridRepeatRows, value => { gridRows.value = value; });
    watch(() => app.gridRepeatColumnSpacing, value => { gridColumnSpacing.value = value; });
    watch(() => app.gridRepeatRowSpacing, value => { gridRowSpacing.value = value; });
    watch(() => app.cuspSplitAngle, value => { cuspSplitAngle.value = value; });
    watch(() => app.cuspFoldRadius, value => { cuspFoldRadius.value = value; });
    watch(() => [app.cuspAdaptiveFoldAngle, app.cuspAdaptiveSplitAngle], value => { adaptiveCuspAngles.value = value; });
    watch(() => app.pathSmoothingAmount, value => { pathSmoothingAmount.value = value; });
    const gridRepeatModel = computed({
        get: () => app.gridRepeatEnabled,
        set: value => app.setGridRepeatEnabled(value),
    });
    const checkerboardModel = computed({
        get: () => app.gridRepeatCheckerboard,
        set: value => app.setGridRepeatCheckerboard(value),
    });
    // PrimeVue's change event fires while dragging. Keep a local draft and
    // commit on release, bar click, or keyboard completion instead.
    function commitGridCount(axis) {
        app.setGridRepeatCount(axis, axis === 'gridRepeatColumns' ? gridColumns.value : gridRows.value);
    }

    function commitGridSpacing(axis) {
        app.setGridRepeatSpacing(axis, axis === 'gridRepeatColumnSpacing' ? gridColumnSpacing.value : gridRowSpacing.value);
    }

    const surfaceOptions = [
        { label: 'Ribbon', value: 'ribbon', icon: 'gesture' },
        { label: 'Tube', value: 'tube', icon: 'view_in_ar' }
    ];

    const tubeEndOptions = [
        { label: 'Open', value: 'open' },
        { label: 'Hemisphere', value: 'hemisphere' },
        { label: 'Tapered', value: 'tapered' },
    ];

    const ribbonPathAlignmentOptions = [
        { label: 'Align to Inside', value: 'inside' },
        { label: 'Align to Centre', value: 'center' },
        { label: 'Align to Outside', value: 'outside' }
    ];

    const surfaceModeModel = computed({
        get: () => app.surfaceMode,
        set: (value) => app.setSurfaceMode(value)
    });

    const doubleHelixModel = computed({
        get: () => app.helixEnabled,
        set: (value) => {
            app.setHelixMode(!!value);
        }
    });

    const cornerNarrowingModel = computed({
        get: () => app.cornerNarrowingEnabled,
        set: (value) => {
            app.setCornerNarrowingEnabled(!!value);
        }
    });

    const sphericalProjectionModel = computed({
        get: () => app.sphericalProjectionEnabled,
        set: (value) => {
            app.setSphericalProjectionEnabled(!!value);
        }
    });

    const sphericalProjectionWrapDegreesLabel = computed(() => `${Math.round(app.sphericalProjectionWrapDegrees)}°`);
    const sphericalProjectionLatitudeRangeModel = computed({
        get: () => [
            Math.round(app.sphericalProjectionLowerLatitudeDegrees),
            Math.round(app.sphericalProjectionUpperLatitudeDegrees),
        ],
        set: (value) => {
            if (!Array.isArray(value) || value.length !== 2) return;
            app.setSphericalProjectionLatitudeBounds(value);
        },
    });

    function formatLatitude(value) {
        const rounded = Math.round(value);
        return `${rounded > 0 ? '+' : ''}${rounded}°`;
    }

    const sphericalProjectionLatitudeRangeLabel = computed(() => {
        const range = `${formatLatitude(app.sphericalProjectionLowerLatitudeDegrees)} – ${formatLatitude(app.sphericalProjectionUpperLatitudeDegrees)}`;
        return app.sphericalProjectionVerticalWrapAuto ? `${range} Auto` : range;
    });

    const ribbonPathAlignmentModel = computed({
        get: () => app.ribbonPathAlignmentMode,
        set: (value) => {
            app.setRibbonPathAlignmentMode(value);
        }
    });

    const tubeJoinOffsetDegreesLabel = computed(() => `${Math.round(app.tubeTextureJoinOffsetDegrees)}°`);

    function getInputId(name) {
        return `${inputIdPrefix}-${name}`;
    }
</script>

<template>
    <div class="geometry-settings-controls">
        <div v-show="show2d" class="tools-section">
            <div class="tools-section-label">2D Geometry</div>
            <div class="tools-section-items">
                <div v-if="!app.proceduralPathMode" class="tools-geometry-group">
                    <div class="tools-toggle-row">
                        <label class="tools-toggle-main" :for="getInputId('smooth-svg-nodes')">
                            <span>Smooth through nodes</span>
                        </label>
                        <ToggleSwitch
                            :inputId="getInputId('smooth-svg-nodes')"
                            v-model="app.svgSmoothNodesEnabled"
                            :aria-describedby="getInputId('smooth-svg-nodes-hint')"
                        />
                    </div>
                    <div class="tools-slider-note" :id="getInputId('smooth-svg-nodes-hint')">
                        Round bends within each ribbon section.
                    </div>
                    <div v-if="app.svgSmoothNodesEnabled" class="tools-latitude-range">
                        <div class="tools-latitude-range-head">
                            <label :id="getInputId('path-smoothing-amount-label')">Smoothing Amount</label>
                            <span class="tools-slider-value">{{ Math.round(pathSmoothingAmount * 100) }}%</span>
                        </div>
                        <Slider
                            v-model="pathSmoothingAmount"
                            :min="0" :max="1" :step="0.05"
                            :aria-labelledby="getInputId('path-smoothing-amount-label')"
                            :aria-describedby="getInputId('path-smoothing-amount-hint')"
                            class="tools-range-slider"
                            @slideend="app.pathSmoothingAmount = pathSmoothingAmount"
                            @click="app.pathSmoothingAmount = pathSmoothingAmount"
                            @keyup="app.pathSmoothingAmount = pathSmoothingAmount"
                            @focusout="app.pathSmoothingAmount = pathSmoothingAmount"
                        />
                        <div class="tools-slider-note" :id="getInputId('path-smoothing-amount-hint')">
                            Lower values stay closer to the original outline.
                        </div>
                    </div>
                </div>
                <div v-if="cuspSplittingAvailable" class="tools-geometry-group">
                    <div class="tools-select-block">
                        <label class="tools-select-label" :for="getInputId('cusp-treatment')">Cusp Treatment</label>
                        <div class="tools-select-wrap">
                            <Select
                                :inputId="getInputId('cusp-treatment')"
                                v-model="cuspTreatment"
                                :options="cuspTreatmentOptions"
                                option-label="label"
                                option-value="value"
                                :aria-describedby="getInputId('cusp-treatment-hint')"
                                class="tools-select"
                            />
                        </div>
                    </div>
                    <div class="tools-slider-note" :id="getInputId('cusp-treatment-hint')">
                        {{ cuspTreatment === 'split' ? 'Split sharp corners into separately capped ribbons.'
                            : cuspTreatment === 'fold' ? 'Turn the ribbon over through a rounded diagonal fold at each qualifying corner.'
                            : cuspTreatment === 'adaptive' ? 'Fold the sharpest corners, split intermediate corners and keep gentler bends continuous.'
                            : 'Keep the ribbon continuous through sharp corners.' }}
                    </div>
                    <div v-if="cuspTreatment === 'split' || cuspTreatment === 'fold'" class="tools-latitude-range">
                        <div class="tools-latitude-range-head">
                            <label :id="getInputId('cusp-split-angle-label')">Cusp Threshold</label>
                            <span class="tools-slider-value">{{ Math.round(cuspSplitAngle) }}°</span>
                        </div>
                        <Slider
                            v-model="cuspSplitAngle"
                            :min="0" :max="175" :step="5"
                            :aria-labelledby="getInputId('cusp-split-angle-label')"
                            :aria-describedby="getInputId('cusp-split-angle-hint')"
                            class="tools-range-slider"
                            @slideend="app.cuspSplitAngle = cuspSplitAngle"
                            @click="app.cuspSplitAngle = cuspSplitAngle"
                            @keyup="app.cuspSplitAngle = cuspSplitAngle"
                            @focusout="app.cuspSplitAngle = cuspSplitAngle"
                        />
                    </div>
                    <div v-if="cuspTreatment === 'split' || cuspTreatment === 'fold'" class="tools-slider-note" :id="getInputId('cusp-split-angle-hint')">
                        Treat corners at or below this inside angle. Higher values include gentler bends.
                    </div>
                    <div v-if="cuspTreatment === 'adaptive'" class="tools-latitude-range">
                        <div class="tools-latitude-range-head">
                            <label>Cusp Angle Ranges</label>
                            <span class="tools-slider-value">{{ adaptiveCuspAngles[0] }}°–{{ adaptiveCuspAngles[1] }}°</span>
                        </div>
                        <Slider
                            v-model="adaptiveCuspRangeModel"
                            range
                            :min="0" :max="175" :step="5"
                            :pt="{
                                startHandler: { 'aria-label': 'Maximum fold angle', 'aria-valuemax': adaptiveCuspAngles[1], 'aria-describedby': getInputId('adaptive-cusp-range-hint') },
                                endHandler: { 'aria-label': 'Maximum split angle', 'aria-valuemin': adaptiveCuspAngles[0], 'aria-describedby': getInputId('adaptive-cusp-range-hint') }
                            }"
                            class="tools-range-slider"
                            @slideend="commitAdaptiveCuspAngles"
                            @click="commitAdaptiveCuspAngles"
                            @keyup="commitAdaptiveCuspAngles"
                            @focusout="commitAdaptiveCuspAngles"
                        />
                        <div class="tools-slider-note" :id="getInputId('adaptive-cusp-range-hint')">
                            Fold ≤ {{ adaptiveCuspAngles[0] }}° ·
                            <template v-if="adaptiveCuspAngles[0] < adaptiveCuspAngles[1]">Split &gt; {{ adaptiveCuspAngles[0] }}° up to {{ adaptiveCuspAngles[1] }}° · </template>
                            <template v-else>No split range · </template>
                            Continuous &gt; {{ adaptiveCuspAngles[1] }}°
                        </div>
                    </div>
                    <div v-if="cuspTreatment === 'fold' || cuspTreatment === 'adaptive'" class="tools-latitude-range">
                        <div class="tools-latitude-range-head">
                            <label :id="getInputId('cusp-fold-radius-label')">Fold Radius</label>
                            <span class="tools-slider-value">{{ cuspFoldRadius.toFixed(2) }}x</span>
                        </div>
                        <Slider
                            v-model="cuspFoldRadius"
                            :min="0.05" :max="1.5" :step="0.05"
                            :aria-labelledby="getInputId('cusp-fold-radius-label')"
                            :aria-describedby="getInputId('cusp-fold-radius-hint')"
                            class="tools-range-slider"
                            @slideend="app.cuspFoldRadius = cuspFoldRadius"
                            @click="app.cuspFoldRadius = cuspFoldRadius"
                            @keyup="app.cuspFoldRadius = cuspFoldRadius"
                            @focusout="app.cuspFoldRadius = cuspFoldRadius"
                        />
                        <div class="tools-slider-note" :id="getInputId('cusp-fold-radius-hint')">
                            Radius of the rounded crease, in ribbon widths. Closely spaced folds may use a smaller radius.
                        </div>
                        <div class="tools-slider-note">
                            Folded paths use their own deformation. Corner twist, corner narrowing and weaving apply to other paths.
                        </div>
                    </div>
                </div>
                <div v-if="gridRepeatAvailable" class="tools-geometry-group">
                    <div class="tools-toggle-row">
                        <label class="tools-toggle-main" :for="getInputId('grid-repeat')">Grid Repeat</label>
                        <ToggleSwitch
                            :inputId="getInputId('grid-repeat')"
                            v-model="gridRepeatModel"
                            :aria-describedby="getInputId('grid-repeat-hint')"
                        />
                    </div>
                    <div class="tools-slider-note" :id="getInputId('grid-repeat-hint')">
                        Repeat the artwork before projection. The grid grows around its centre.
                    </div>
                    <div v-if="app.gridRepeatEnabled" class="tools-geometry-details">
                        <div class="tools-latitude-range">
                            <div class="tools-latitude-range-head">
                                <label :id="getInputId('grid-columns-label')">Columns</label>
                                <span class="tools-slider-value">{{ gridColumns }}</span>
                            </div>
                            <Slider
                                v-model="gridColumns"
                                :min="MIN_GRID_REPEAT_COUNT" :max="MAX_GRID_REPEAT_COUNT" :step="1"
                                :aria-labelledby="getInputId('grid-columns-label')"
                                class="tools-range-slider"
                                @slideend="commitGridCount('gridRepeatColumns')"
                                @click="commitGridCount('gridRepeatColumns')"
                                @keyup="commitGridCount('gridRepeatColumns')"
                                @focusout="commitGridCount('gridRepeatColumns')"
                            />
                        </div>
                        <div class="tools-latitude-range">
                            <div class="tools-latitude-range-head">
                                <label :id="getInputId('grid-rows-label')">Rows</label>
                                <span class="tools-slider-value">{{ gridRows }}</span>
                            </div>
                            <Slider
                                v-model="gridRows"
                                :min="MIN_GRID_REPEAT_COUNT" :max="MAX_GRID_REPEAT_COUNT" :step="1"
                                :aria-labelledby="getInputId('grid-rows-label')"
                                class="tools-range-slider"
                                @slideend="commitGridCount('gridRepeatRows')"
                                @click="commitGridCount('gridRepeatRows')"
                                @keyup="commitGridCount('gridRepeatRows')"
                                @focusout="commitGridCount('gridRepeatRows')"
                            />
                        </div>
                        <div class="tools-latitude-range">
                            <div class="tools-latitude-range-head">
                                <label :id="getInputId('grid-column-spacing-label')">Column spacing</label>
                                <span class="tools-slider-value">{{ gridColumnSpacing.toFixed(2) }}×</span>
                            </div>
                            <Slider
                                v-model="gridColumnSpacing"
                                :min="MIN_GRID_REPEAT_SPACING" :max="MAX_GRID_REPEAT_SPACING" :step="0.05"
                                :aria-labelledby="getInputId('grid-column-spacing-label')"
                                :aria-describedby="getInputId('grid-spacing-hint')"
                                class="tools-range-slider"
                                @slideend="commitGridSpacing('gridRepeatColumnSpacing')"
                                @click="commitGridSpacing('gridRepeatColumnSpacing')"
                                @keyup="commitGridSpacing('gridRepeatColumnSpacing')"
                                @focusout="commitGridSpacing('gridRepeatColumnSpacing')"
                            />
                        </div>
                        <div class="tools-latitude-range">
                            <div class="tools-latitude-range-head">
                                <label :id="getInputId('grid-row-spacing-label')">Row spacing</label>
                                <span class="tools-slider-value">{{ gridRowSpacing.toFixed(2) }}×</span>
                            </div>
                            <Slider
                                v-model="gridRowSpacing"
                                :min="MIN_GRID_REPEAT_SPACING" :max="MAX_GRID_REPEAT_SPACING" :step="0.05"
                                :aria-labelledby="getInputId('grid-row-spacing-label')"
                                :aria-describedby="getInputId('grid-spacing-hint')"
                                class="tools-range-slider"
                                @slideend="commitGridSpacing('gridRepeatRowSpacing')"
                                @click="commitGridSpacing('gridRepeatRowSpacing')"
                                @keyup="commitGridSpacing('gridRepeatRowSpacing')"
                                @focusout="commitGridSpacing('gridRepeatRowSpacing')"
                            />
                        </div>
                        <div class="tools-slider-note" :id="getInputId('grid-spacing-hint')">
                            Gap between artwork bounds, in base ribbon widths. Negative values overlap copies; zero removes the extra gap.
                        </div>
                        <div class="tools-toggle-row">
                            <label class="tools-toggle-main" :for="getInputId('grid-checkerboard')">Checkerboard</label>
                            <ToggleSwitch :inputId="getInputId('grid-checkerboard')" v-model="checkerboardModel" />
                        </div>
                        <div class="tools-slider-note">Flip alternating cells horizontally in both rows and columns.</div>
                    </div>
                    <div v-if="app.gridRepeatError" role="alert" class="tools-slider-note">{{ app.gridRepeatError }}</div>
                </div>
            </div>
        </div>

        <div v-show="show3d" class="tools-section">
            <div class="tools-section-label">3D Geometry</div>
            <div v-if="app.proceduralPathMode === 'mobius'" class="tools-slider-note">
                Use the Möbius panel to change radius, width, handedness, and twist phase.
                Caps, tube, helix, grid repeat, projection, and undulation are disabled to keep the band closed.
            </div>
            <div v-else class="tools-section-items">
                <div class="tools-select-block">
                    <label class="tools-select-label">Surface</label>
                    <div class="tools-select-wrap">
                        <Select
                            v-model="surfaceModeModel"
                            :options="surfaceOptions"
                            option-label="label"
                            option-value="value"
                            class="tools-select"
                        />
                    </div>
                </div>

                <div
                    v-if="app.surfaceMode === 'ribbon' && !app.helixEnabled && !app.proceduralPathMode && !app.sphericalProjectionEnabled"
                    class="tools-geometry-group"
                >
                    <div class="tools-toggle-row">
                        <label class="tools-toggle-main" :for="getInputId('face-on-ribbon')">Face-on Ribbon</label>
                        <ToggleSwitch
                            :inputId="getInputId('face-on-ribbon')"
                            v-model="app.faceOnRibbonEnabled"
                            :aria-describedby="getInputId('face-on-ribbon-hint')"
                        />
                    </div>
                    <div class="tools-slider-note" :id="getInputId('face-on-ribbon-hint')">
                        Orient the ribbon surface in the drawing plane.
                    </div>
                    <template v-if="app.faceOnRibbonEnabled">
                        <div class="tools-toggle-row">
                            <label class="tools-toggle-main" :for="getInputId('adaptive-corner-twist')">Adaptive Corner Twist</label>
                            <ToggleSwitch
                                :inputId="getInputId('adaptive-corner-twist')"
                                v-model="app.adaptiveCornerTwistEnabled"
                                :aria-describedby="getInputId('adaptive-corner-twist-hint')"
                            />
                        </div>
                        <div class="tools-slider-note" :id="getInputId('adaptive-corner-twist-hint')">
                            Twist out of the drawing plane at tight bends, based on ribbon width and bend radius.
                        </div>
                        <div v-if="app.adaptiveCornerTwistEnabled" class="tools-geometry-details">
                            <div class="tools-latitude-range">
                                <div class="tools-latitude-range-head">
                                    <label :id="getInputId('corner-twist-strength-label')">Twist Strength</label>
                                    <span class="tools-slider-value">{{ Math.round(app.adaptiveCornerTwistStrength * 100) }}%</span>
                                </div>
                                <Slider
                                    v-model="app.adaptiveCornerTwistStrength"
                                    :min="0" :max="1" :step="0.05"
                                    :aria-labelledby="getInputId('corner-twist-strength-label')"
                                    class="tools-range-slider"
                                />
                            </div>
                            <div class="tools-latitude-range">
                                <div class="tools-latitude-range-head">
                                    <label :id="getInputId('corner-twist-threshold-label')">Curvature Threshold</label>
                                    <span class="tools-slider-value">{{ Math.round(app.adaptiveCornerTwistThreshold * 100) }}%</span>
                                </div>
                                <Slider
                                    v-model="app.adaptiveCornerTwistThreshold"
                                    :min="0" :max="2" :step="0.05"
                                    :aria-labelledby="getInputId('corner-twist-threshold-label')"
                                    :aria-describedby="getInputId('corner-twist-threshold-hint')"
                                    class="tools-range-slider"
                                />
                                <div class="tools-slider-note" :id="getInputId('corner-twist-threshold-hint')">
                                    Inside-edge reach as a percentage of bend radius. Lower values start twisting sooner.
                                </div>
                            </div>
                            <div class="tools-latitude-range">
                                <div class="tools-latitude-range-head">
                                    <label :id="getInputId('corner-twist-transition-label')">Transition Length</label>
                                    <span class="tools-slider-value">{{ app.adaptiveCornerTwistTransitionLength.toFixed(2) }}x</span>
                                </div>
                                <Slider
                                    v-model="app.adaptiveCornerTwistTransitionLength"
                                    :min="0" :max="2" :step="0.05"
                                    :aria-labelledby="getInputId('corner-twist-transition-label')"
                                    :aria-describedby="getInputId('corner-twist-transition-hint')"
                                    class="tools-range-slider"
                                />
                                <div class="tools-slider-note" :id="getInputId('corner-twist-transition-hint')">
                                    Distance to ease into and out of bends, in ribbon widths.
                                </div>
                            </div>
                            <div v-if="splitCuspControlsAvailable" class="tools-toggle-row">
                                <label class="tools-toggle-main" :for="getInputId('corner-twist-at-cusps')">Twist at Split Cusps</label>
                                <ToggleSwitch
                                    :inputId="getInputId('corner-twist-at-cusps')"
                                    v-model="app.adaptiveCornerTwistAtCusps"
                                    :aria-describedby="getInputId('corner-twist-at-cusps-hint')"
                                />
                            </div>
                            <div v-if="splitCuspControlsAvailable" class="tools-slider-note" :id="getInputId('corner-twist-at-cusps-hint')">
                                Turn off to keep the adjoining caps face-on where a cusp splits a path.
                            </div>
                        </div>
                        <div class="tools-toggle-row">
                            <label class="tools-toggle-main" :for="getInputId('ribbon-weaving')">Ribbon Weaving</label>
                            <ToggleSwitch
                                :inputId="getInputId('ribbon-weaving')"
                                v-model="app.ribbonWeavingEnabled"
                                :aria-describedby="getInputId('ribbon-weaving-hint')"
                            />
                        </div>
                        <div class="tools-slider-note" :id="getInputId('ribbon-weaving-hint')">
                            Lift or lower overlapping ribbon surfaces in drawing order, including overlaps where the paths stay apart.
                        </div>
                        <div v-if="app.ribbonWeavingEnabled" class="tools-geometry-details">
                            <div class="tools-latitude-range">
                                <div class="tools-latitude-range-head">
                                    <label :id="getInputId('weaving-height-label')">Crossing Height</label>
                                    <span class="tools-slider-value">{{ app.ribbonWeavingHeight.toFixed(2) }}x</span>
                                </div>
                                <Slider
                                    v-model="app.ribbonWeavingHeight"
                                    :min="0.05" :max="3" :step="0.05"
                                    :aria-labelledby="getInputId('weaving-height-label')"
                                    class="tools-range-slider"
                                />
                            </div>
                            <div class="tools-latitude-range">
                                <div class="tools-latitude-range-head">
                                    <label :id="getInputId('weaving-transition-label')">Transition Length</label>
                                    <span class="tools-slider-value">{{ app.ribbonWeavingTransitionLength.toFixed(2) }}x</span>
                                </div>
                                <Slider
                                    v-model="app.ribbonWeavingTransitionLength"
                                    :min="0.1" :max="3" :step="0.05"
                                    :aria-labelledby="getInputId('weaving-transition-label')"
                                    :aria-describedby="getInputId('weaving-transition-hint')"
                                    class="tools-range-slider"
                                />
                                <div class="tools-slider-note" :id="getInputId('weaving-transition-hint')">
                                    Height and ramp length are measured in ribbon widths.
                                </div>
                            </div>
                            <div v-if="splitCuspControlsAvailable" class="tools-toggle-row">
                                <label class="tools-toggle-main" :for="getInputId('weaving-at-cusps')">Weave at Split Cusps</label>
                                <ToggleSwitch
                                    :inputId="getInputId('weaving-at-cusps')"
                                    v-model="app.ribbonWeavingAtCusps"
                                    :aria-describedby="getInputId('weaving-at-cusps-hint')"
                                />
                            </div>
                            <div v-if="splitCuspControlsAvailable" class="tools-slider-note" :id="getInputId('weaving-at-cusps-hint')">
                                Lift the incoming cap and lower the outgoing cap at split corners.
                            </div>
                            <template v-if="splitCuspControlsAvailable && app.ribbonWeavingAtCusps">
                                <div class="tools-toggle-row">
                                    <label class="tools-toggle-main" :for="getInputId('weaving-meet-at-cusps')">Meet at Split Cusps</label>
                                    <ToggleSwitch
                                        :inputId="getInputId('weaving-meet-at-cusps')"
                                        v-model="app.ribbonWeavingMeetAtCusps"
                                        :aria-describedby="getInputId('weaving-meet-at-cusps-hint')"
                                    />
                                </div>
                                <div class="tools-slider-note" :id="getInputId('weaving-meet-at-cusps-hint')">
                                    Ease the lift and dip back to the drawing plane at the shared cusp point.
                                </div>
                            </template>
                        </div>
                    </template>
                </div>

                <div
                    v-if="app.surfaceMode !== 'tube'"
                    class="tools-geometry-details"
                >
                    <div class="tools-slider">
                        <label>
                            <span class="material-symbols-outlined tools-slider-icon">fit_page_width</span>
                            <span>Ribbon Width</span>
                            <span class="tools-slider-value">{{ app.ribbonWidthScale.toFixed(2) }}x</span>
                        </label>
                        <input
                            type="range"
                            min="0.1"
                            max="2.5"
                            step="0.05"
                            :value="app.ribbonWidthScale"
                            @input="app.setRibbonWidthScale(parseFloat($event.target.value))"
                        />
                    </div>
                </div>

                <div
                    v-if="app.surfaceMode === 'tube'"
                    class="tools-geometry-details"
                >
                    <div class="tools-slider">
                        <label>Tube Radius <span class="tools-slider-value">{{ app.tubeRadiusScale.toFixed(2)
                                }}x</span></label>
                        <input
                            type="range"
                            min="0.1"
                            max="1"
                            step="0.05"
                            :value="app.tubeRadiusScale"
                            @input="app.setTubeRadiusScale(parseFloat($event.target.value))"
                        />
                    </div>
                    <div class="tools-slider">
                        <label>Tube Sides <span class="tools-slider-value">{{ app.tubeRadialSegments }}</span></label>
                        <input
                            type="range"
                            min="4"
                            max="24"
                            step="2"
                            :value="app.tubeRadialSegments"
                            @input="app.setTubeRadialSegments(parseInt($event.target.value, 10))"
                        />
                    </div>
                    <div v-if="!app.isTubeJoinOffsetAnimating" class="tools-slider">
                        <label>Join Offset <span class="tools-slider-value">{{ tubeJoinOffsetDegreesLabel
                                }}</span></label>
                        <input
                            type="range"
                            min="0"
                            max="350"
                            step="10"
                            :value="app.tubeTextureJoinOffsetDegrees"
                            @input="app.setTubeTextureJoinOffsetDegrees(parseInt($event.target.value, 10))"
                        />
                    </div>
                    <div v-if="app.tubeEndsAvailable" class="tools-select-block">
                        <label :for="getInputId('tube-ends')" class="tools-select-label">Tube Ends</label>
                        <div class="tools-select-wrap">
                            <Select
                                :inputId="getInputId('tube-ends')"
                                :model-value="app.tubeEndStyle"
                                :options="tubeEndOptions"
                                option-label="label"
                                option-value="value"
                                class="tools-select"
                                @update:model-value="app.setTubeEndStyle"
                            />
                        </div>
                    </div>
                    <div class="tools-slider-note">Texture wraps twice with mirrored seams.</div>
                </div>

                <div
                    v-if="app.surfaceMode !== 'tube'"
                    class="tools-select-block"
                >
                    <label class="tools-select-label">Path Alignment</label>
                    <div class="tools-select-wrap">
                        <Select
                            v-model="ribbonPathAlignmentModel"
                            :options="ribbonPathAlignmentOptions"
                            option-label="label"
                            option-value="value"
                            class="tools-select"
                        />
                    </div>
                </div>

                <div class="tools-geometry-group">
                    <div class="tools-toggle-row">
                        <label
                            class="tools-toggle-main"
                            :for="getInputId('spherical-projection')"
                        >
                            <span class="material-symbols-outlined">3d_rotation</span>
                            <span>Spherical Projection</span>
                        </label>
                        <div class="tools-toggle-control">
                            <span class="tools-slider-note">{{ sphericalProjectionModel ? 'On' : 'Off'
                                }}</span>
                            <ToggleSwitch
                                :inputId="getInputId('spherical-projection')"
                                v-model="sphericalProjectionModel"
                            />
                        </div>
                    </div>

                    <div
                        v-if="app.sphericalProjectionEnabled"
                        class="tools-geometry-details"
                    >
                        <div class="tools-slider">
                            <label>Horizontal Wrap <span class="tools-slider-value">{{
                                sphericalProjectionWrapDegreesLabel }}</span></label>
                            <input
                                type="range"
                                min="15"
                                max="360"
                                step="5"
                                :value="app.sphericalProjectionWrapDegrees"
                                @input="app.setSphericalProjectionWrapDegrees(parseFloat($event.target.value))"
                            />
                        </div>
                        <div class="tools-latitude-range">
                            <div class="tools-latitude-range-head">
                                <label>Vertical Range</label>
                                <span class="tools-slider-value">{{ sphericalProjectionLatitudeRangeLabel }}</span>
                            </div>
                            <Slider
                                v-model="sphericalProjectionLatitudeRangeModel"
                                range
                                :min="-90"
                                :max="90"
                                :step="5"
                                class="tools-range-slider"
                            />
                            <div class="tools-latitude-range-caption">
                                <span>South Pole</span>
                                <span>North Pole</span>
                            </div>
                        </div>
                    </div>

                    <div class="tools-toggle-row">
                        <label
                            class="tools-toggle-main"
                            :for="getInputId('double-helix')"
                        >
                            <span class="material-symbols-outlined">genetics</span>
                            <span>Double Helix</span>
                        </label>
                        <div class="tools-toggle-control">
                            <span class="tools-slider-note">{{ doubleHelixModel ? 'On' : 'Off' }}</span>
                            <ToggleSwitch
                                :inputId="getInputId('double-helix')"
                                v-model="doubleHelixModel"
                            />
                        </div>
                    </div>

                    <div
                        v-if="app.helixEnabled"
                        class="tools-geometry-details"
                    >
                        <div class="tools-slider">
                            <label>Radius <span class="tools-slider-value">{{ app.helixRadius.toFixed(2)
                            }}</span></label>
                            <input
                                type="range"
                                min="0.1"
                                max="1.5"
                                step="0.05"
                                :value="app.helixRadius"
                                @input="app.setHelixOption('helixRadius', parseFloat($event.target.value))"
                            />
                        </div>

                        <div class="tools-slider">
                            <label>Pitch <span class="tools-slider-value">{{ app.helixPitch.toFixed(1) }}</span></label>
                            <input
                                type="range"
                                min="1"
                                max="12"
                                step="0.5"
                                :value="app.helixPitch"
                                @input="app.setHelixOption('helixPitch', parseFloat($event.target.value))"
                            />
                        </div>

                        <div class="tools-slider">
                            <label>Strand Width <span class="tools-slider-value">{{ app.helixStrandWidth.toFixed(2)
                            }}</span></label>
                            <input
                                type="range"
                                min="0.05"
                                max="0.8"
                                step="0.05"
                                :value="app.helixStrandWidth"
                                @input="app.setHelixOption('helixStrandWidth', parseFloat($event.target.value))"
                            />
                        </div>
                    </div>
                </div>

                <div
                    v-if="app.surfaceMode !== 'tube'"
                    class="tools-toggle-row"
                >
                    <label
                        class="tools-toggle-main"
                        :for="getInputId('corner-narrowing')"
                    >
                        <span class="material-symbols-outlined">line_curve</span>
                        <span>Adaptive Corner Narrowing</span>
                    </label>
                    <div class="tools-toggle-control">
                        <span class="tools-slider-note">{{ app.helixEnabled ? 'Flat only' : 'EXP' }}</span>
                        <ToggleSwitch
                            :inputId="getInputId('corner-narrowing')"
                            v-model="cornerNarrowingModel"
                        />
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
    .geometry-settings-controls {
        display: flex;
        flex-direction: column;
        gap: 1.25rem;
        width: 100%;
    }

    .tools-select-block {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
        padding: 0.5rem;
    }

    .tools-select-label {
        font-size: 0.8rem;
        color: rgba(255, 255, 255, 0.6);
        padding: 0 0.1rem;
    }

    .tools-select-wrap {
        padding: 0;
    }

    .tools-geometry-group {
        display: flex;
        flex-direction: column;
        gap: 0;
    }

    .tools-geometry-details {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        border-left: 2px solid rgba(16, 185, 129, 0.3);
        margin: 0 0.75rem 0.75rem 1.25rem;
    }

    .tools-select {
        width: 100%;
    }

    :deep(.tools-select .p-select-label) {
        font-size: 0.95rem;
    }

    .tools-toggle-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        padding: 0.875rem 1rem;
        color: var(--p-text-color, #fff);
    }

    .tools-toggle-main {
        display: flex;
        align-items: center;
        gap: 0.875rem;
        min-width: 0;
        color: inherit;
        cursor: pointer;
    }

    .tools-toggle-main .material-symbols-outlined {
        font-size: 1.35rem;
        opacity: 0.85;
        flex-shrink: 0;
    }

    .tools-toggle-control {
        display: inline-flex;
        align-items: center;
        gap: 0.65rem;
        flex-shrink: 0;
    }

    div.tools-slider-note {
        margin: 0.25rem 0.75rem 0.75rem;
    }

    .tools-latitude-range {
        display: flex;
        flex-direction: column;
        gap: 0.65rem;
        padding: 0.75rem;
    }

    .tools-latitude-range-head,
    .tools-latitude-range-caption {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
    }

    .tools-latitude-range-head label {
        font-size: 0.85rem;
        color: rgba(255, 255, 255, 0.78);
    }

    .tools-range-slider {
        width: calc(100% - 1rem);
        margin: 0 0.5rem;
    }

    .tools-latitude-range-caption {
        color: rgba(255, 255, 255, 0.56);
        font-size: 0.72rem;
    }

    :deep(.tools-range-slider .p-slider-handle) {
        background: var(--p-primary-color, #10b981) !important;
        border-color: var(--p-primary-color, #10b981) !important;
    }

    :deep(.tools-range-slider .p-slider-handle::before) {
        background: var(--p-primary-color, #10b981) !important;
    }

</style>
