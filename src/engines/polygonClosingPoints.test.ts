import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selfIntersects, compileFloorGeometry } from './floorGeometry.js';
import { polygonArea } from './geometry.js';
import { createManualAnnotationProject } from '../models/floorPlanOverlay.js';

const rectangle = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

test('duplicate API closing vertices pass validation without modifying points, holes or area', () => {
    for (const count of [0, 1, 2, 5]) {
        const ring = [...rectangle, ...Array.from({ length: count }, () => ({ ...rectangle[0] }))];
        const before = structuredClone(ring);
        assert.equal(selfIntersects(ring), false);
        assert.equal(polygonArea(ring), 100);
        const hole = [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 3 }, { x: 2, y: 3 }];
        hole.push({ ...hole[0] }, { ...hole[0] });
        const polygon = Object.assign(ring, { holes: [hole] });
        assert.doesNotThrow(() => compileFloorGeometry({ floors: [{ floorId: '7', boundaries: [polygon] }] }));
        assert.deepEqual([...ring], before);
        assert.equal(hole.length, 6);
    }
});

test('crossings, non-adjacent repeated points, overlapping edges and zero area remain invalid', () => {
    const shapes = [
        [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 }],
        [...rectangle.slice(0, 3), { ...rectangle[0] }, rectangle[3]],
        [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 10 }],
        [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }],
    ];
    for (const shape of shapes) {
        shape.push({ ...shape[0] }, { ...shape[0] });
        assert.throws(() => compileFloorGeometry({ floors: [{ floorId: '7', boundaries: [shape] }] }), /Invalid, self-intersecting or zero-area/);
    }
});

test('floor 7 API import accepts a twice-closed boundary without mutating the response', () => {
    const ring = [[78.36, 17.44], [78.361, 17.44], [78.361, 17.441], [78.36, 17.441], [78.36, 17.44], [78.36, 17.44]];
    const payload = { data: [
        { type: 'Feature', id: 'boundary', properties: { floor: 7, level: 7, type: 'Boundary', name: '7th Floor' }, geometry: { type: 'Polygon', coordinates: [ring] } },
        { type: 'Feature', id: 'room', properties: { floor: 7, level: 7, type: 'Room', name: 'Room 701' }, geometry: { type: 'Polygon', coordinates: [[[78.3601, 17.4401], [78.3602, 17.4401], [78.3602, 17.4402], [78.3601, 17.4402], [78.3601, 17.4401]]] } },
    ] };
    const before = structuredClone(payload);
    const project = createManualAnnotationProject({}, payload, '7');
    assert.equal(project.annotationFloor, '7');
    assert.ok(project.objects.some(object => object.id === 'reference-boundary'));
    assert.deepEqual(payload, before);
});
