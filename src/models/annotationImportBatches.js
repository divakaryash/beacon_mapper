import { rawAnnotationFeatures } from './annotatedFloor.js';

export const ANNOTATION_BATCH_SIZE = 250;

export function* annotationPayloadBatches(payload, slot) {
    if (!payload) return;
    const features = rawAnnotationFeatures(payload);
    const field = Array.isArray(payload) ? null : ['features', 'data', 'mappingElements'].find(key => payload[key] === features);
    const graph = field ? payload.masterGraph : undefined;
    const batchedGraph = graph && typeof graph === 'object' && !Array.isArray(graph);
    const metadata = field ? { ...payload } : null;
    if (metadata) { delete metadata[field]; if (batchedGraph) delete metadata.masterGraph; }
    yield { type: 'payload', slot, field, metadata };
    for (let offset = 0; offset < features.length; offset += ANNOTATION_BATCH_SIZE) {
        yield { type: 'features', slot, features: features.slice(offset, offset + ANNOTATION_BATCH_SIZE) };
    }
    if (batchedGraph) {
        yield { type: 'graph', slot, entries: [] };
        let entries = [];
        for (const key of Object.keys(graph)) {
            entries.push([key, graph[key]]);
            if (entries.length === ANNOTATION_BATCH_SIZE) {
                yield { type: 'graph', slot, entries };
                entries = [];
            }
        }
        if (entries.length) yield { type: 'graph', slot, entries };
    }
}

export function receiveAnnotationBatch(payloads, message) {
    if (message.type === 'payload') {
        payloads[message.slot] = message.field ? { ...message.metadata, [message.field]: [] } : [];
        return;
    }
    const payload = payloads[message.slot];
    if (message.type === 'features') {
        const features = Array.isArray(payload) ? payload : payload.features ?? payload.data ?? payload.mappingElements;
        for (const feature of message.features) features.push(feature);
    } else if (message.type === 'graph') {
        payload.masterGraph ??= {};
        for (const [key, value] of message.entries) {
            Object.defineProperty(payload.masterGraph, key, { value, enumerable: true, configurable: true, writable: true });
        }
    }
}
