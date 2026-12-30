import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annotationFeatures, annotationFloors, annotationSetup, waypointRoutes } from '../models/annotatedFloor.js';
import { annotationPayloadBatches, receiveAnnotationBatch, ANNOTATION_BATCH_SIZE } from '../models/annotationImportBatches.js';
import { prepareAnnotationImport } from './annotationImportWorker.js';
import { createManualAnnotationProject } from '../models/floorPlanOverlay.js';
import { normalizeProject, defaultLayers } from '../models/drawing.js';

const polygon = (id, floor = 0) => ({
    id: String(id), type: 'Feature', properties: { type: 'Room', floor, name: `Room ${id}` },
    geometry: { type: 'Polygon', coordinates: [[[78, 17], [78.0001, 17], [78.0001, 17.0001], [78, 17.0001], [78, 17]]] },
});

test('large feature arrays and all API wrappers survive bounded batches without truncation or reordering', () => {
    const features = Array.from({ length: 10_501 }, (_, index) => polygon(index));
    for (const payload of [features, { features }, { data: features }, { mappingElements: features }]) {
        const messages = [...annotationPayloadBatches(payload, 'annotations')];
        const received = {};
        for (const message of messages) {
            if (message.features) assert.ok(message.features.length <= ANNOTATION_BATCH_SIZE);
            receiveAnnotationBatch(received, structuredClone(message));
        }
        assert.deepEqual(received.annotations, payload);
        assert.equal(annotationFeatures(received.annotations).length, features.length);
        assert.deepEqual(annotationFloors(received.annotations).floors, ['0']);
    }
});

test('masterGraph nodes and generated routes above the former feature limit retain their order', () => {
    const graph = {};
    for (let index = 0; index < 10_002; index++) {
        const node = `node,0,0,0,${78 + index * 0.000001},17`;
        const next = `node,0,0,0,${78 + (index + 1) * 0.000001},17`;
        graph[node] = index < 10_001 ? [next] : [];
    }
    const payload = { mappingElements: [polygon('room')], masterGraph: graph };
    const received = {};
    for (const message of annotationPayloadBatches(payload, 'annotations')) {
        if (message.entries) assert.ok(message.entries.length <= ANNOTATION_BATCH_SIZE);
        receiveAnnotationBatch(received, structuredClone(message));
    }
    assert.deepEqual(received.annotations, payload);
    assert.equal(waypointRoutes(payload).length, 10_001);
    assert.deepEqual(annotationFeatures(received.annotations), annotationFeatures(payload));
});

test('batched worker preparation matches the existing normalized project and setup exactly', () => {
    const payload = { data: [polygon('one'), polygon('two', 1)] };
    const defaults = { layers: defaultLayers(), gridSize: 20, snapToGrid: false };
    const expected = normalizeProject({ ...defaults, ...createManualAnnotationProject({}, payload, '0') });
    const result = prepareAnnotationImport({ floor: '0', defaults }, payload);
    assert.deepEqual({ ...result.project, annotationData: payload, waypointData: null }, expected);
    assert.deepEqual(result.setup, annotationSetup(payload, '0'));
    assert.equal(Object.hasOwn(result.project, 'annotationData'), false);
    assert.throws(() => annotationFeatures({ data: [] }), /non-empty/);
    assert.throws(() => annotationFeatures({ data: {} }), /non-empty/);
});

test('optional null master graphs and invalid graph validation keep their existing behavior', () => {
    for (const graph of [null, false, 0, undefined]) {
        const payload = { mappingElements: [polygon('room')], masterGraph: graph };
        const received = {};
        for (const message of annotationPayloadBatches(payload, 'annotations')) receiveAnnotationBatch(received, structuredClone(message));
        assert.deepEqual(received.annotations, payload);
        assert.deepEqual(annotationFeatures(received.annotations), annotationFeatures(payload));
    }
    assert.throws(() => annotationFeatures({ mappingElements: [polygon('room')], masterGraph: [] }), /Invalid masterGraph/);
});

test('a selected floor with more than 10,000 polygons is imported completely', () => {
    const features = Array.from({ length: 10_005 }, (_, index) => {
        const feature = polygon(index);
        const x = 78 + index % 101 * 0.000002;
        const y = 17 + Math.floor(index / 101) * 0.000002;
        feature.geometry.coordinates = [[[x, y], [x + 0.000001, y], [x + 0.000001, y + 0.000001], [x, y + 0.000001], [x, y]]];
        return feature;
    });
    const result = prepareAnnotationImport({ floor: '0' }, { features });
    assert.equal(result.project.objects.filter(object => object.metadata?.sourceType === 'Room').length, features.length);
});
