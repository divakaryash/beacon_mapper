import { annotationFloors, annotationSetup } from '../models/annotatedFloor.js';
import { preferredFloor } from '../models/apiFloorPlans.js';
import { createManualAnnotationProject } from '../models/floorPlanOverlay.js';
import { normalizeProject } from '../models/drawing.js';
import { receiveAnnotationBatch } from '../models/annotationImportBatches.js';

export function prepareAnnotationImport(options, payload, routePayload = null) {
    const floor = options.floor ?? preferredFloor(annotationFloors(payload).floors, options.floorConfigs);
    const setup = annotationSetup(payload, floor);
    if (options.inspectOnly) return { floor, setup };
    const imported = createManualAnnotationProject(options.imported || {}, payload, floor, routePayload);
    const project = normalizeProject({ ...options.defaults, ...imported, ...(options.layers ? { layers: options.layers } : {}) });
    // Keep source payloads on the UI side; do not clone the same large response back again.
    const { annotationData, waypointData, ...drawing } = project;
    return { floor, setup, project: drawing };
}

if (typeof self !== 'undefined') {
    let payloads = {};
    let options;
    self.onmessage = ({ data }) => {
        try {
            if (data.type === 'start') { options = data.options; payloads = {}; }
            else if (data.type === 'finish') {
                const output = prepareAnnotationImport(options, payloads.annotations, payloads.routes);
                payloads = {};
                self.postMessage({ output });
            } else {
                receiveAnnotationBatch(payloads, data);
                self.postMessage({ ready: true });
            }
        } catch (error) {
            payloads = {};
            self.postMessage({ error: error.message });
        }
    };
}
