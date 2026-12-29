import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retainMapDetails } from './progressiveRendering.js';
import { mapLayerReady } from './progressiveRendering.js';
import { beaconDisplayKey, displayedBeaconLayers } from './progressiveRendering.js';

test('beacon display loading waits for the active layers and distinguishes stale toggle results', () => {
    const project = { annotationFloor: '0', layers: { beacons: { visible: true } }, beaconView: 'model' };
    const annotated = { ...project, annotatedBeaconsOnly: true };
    const both = { ...project, beaconView: 'both' };
    assert.deepEqual(displayedBeaconLayers(project), ['model']);
    assert.deepEqual(displayedBeaconLayers(annotated), ['annotated']);
    assert.deepEqual(displayedBeaconLayers(both), ['model', 'annotated']);
    assert.deepEqual(displayedBeaconLayers({ ...project, layers: { beacons: { visible: false } } }), []);
    assert.notEqual(beaconDisplayKey(project), beaconDisplayKey(annotated));
    assert.notEqual(beaconDisplayKey(both), beaconDisplayKey({ ...both, beaconLabelsVisible: true }));
    assert.notEqual(beaconDisplayKey(both), beaconDisplayKey({ ...both, annotationFloor: '1' }));
});

test('floor loading waits for the new floor instead of accepting an old overview', () => {
    const records = [{ item: { id: 'new-floor' } }];
    const oldOverview = { records: [{ item: { id: 'old-floor' } }] };
    assert.equal(mapLayerReady(records, oldOverview, {}, { overview: true }, []), false);
    assert.equal(mapLayerReady(records, null, null, { overview: false }, []), false);
    assert.equal(mapLayerReady(records, { records }, {}, { overview: true }, []), true);
    assert.equal(mapLayerReady(records, null, {}, { overview: false }, records), true);
    assert.equal(mapLayerReady([], null, null, { overview: true }, []), true);
});

test('camera changes retain existing detail instances and only unload objects leaving the window', () => {
    const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' };
    assert.deepEqual(retainMapDetails([a, b], [a, b]), [a, b]);
    const retained = retainMapDetails([a, b], [b, c]);
    assert.deepEqual(retained, [b]);
    assert.equal(retained[0], b);
    assert.deepEqual(retainMapDetails([a, b], []), []);
});
import { mapDetailWindow, overviewBounds, overviewSvg, waypointOverviewPaths, MAP_DETAIL_LIMIT, MAP_BATCH_SIZE } from './progressiveRendering.js';

test('waypoint overview preserves exact independent segments and route styling without node circles', () => {
    const a = { x: 1.25, y: 2.5, floorId: 'a' };
    const b = { x: 3.75, y: 4.5, floorId: 'a' };
    const c = { x: 6, y: 7, floorId: 'b' };
    const items = [
        { kind: 'edge', edge: { id: 'one' }, a, b },
        { kind: 'node', node: a },
        { kind: 'edge', edge: { id: 'two' }, a: b, b: c },
        { kind: 'edge', edge: { id: 'three' }, a: c, b: a },
    ];
    const before = structuredClone(items);
    assert.deepEqual(waypointOverviewPaths(items, ['three']), [
        { kind: 'normal', path: 'M 1.25,2.5 L 3.75,4.5' },
        { kind: 'connector', path: 'M 3.75,4.5 L 6,7' },
        { kind: 'route', path: 'M 6,7 L 1.25,2.5' },
    ]);
    assert.deepEqual(items, before);
});

test('overview SVG overrides the application root background without discarding shape styles', () => {
    const styles = ':root { background: #dfe4e8; } .room { fill: red; }';
    const markup = '<rect class="room" x="10" y="10" width="10" height="10"/>';
    const svg = overviewSvg(markup, styles, 'studio-canvas', { x: 0, y: 0, width: 100, height: 100 }, 100, 100);
    assert.ok(svg.startsWith('<svg '));
    assert.ok(svg.includes('style="background:transparent!important"'));
    assert.ok(svg.includes(styles));
    assert.ok(svg.includes(markup));
});

const records = Array.from({ length: 10_000 }, (_, id) => ({
    item: Object.freeze({ id }), bounds: { x: id % 100 * 10, y: Math.floor(id / 100) * 10, width: 9, height: 9 },
}));

test('large floors start with an overview and never mount all detail objects', () => {
    assert.deepEqual(mapDetailWindow(records, null, null), { records: [], overview: true });
    const result = mapDetailWindow(records, { x: 0, y: 0, width: 1000, height: 1000, scaleWidth: 1000 }, null);
    assert.equal(result.overview, true);
    assert.equal(result.records.length, 0);
    assert.ok(MAP_BATCH_SIZE < MAP_DETAIL_LIMIT);
});

test('zoom reveals all nearby details and panning replaces distant objects without modifying source data', () => {
    const before = structuredClone(records);
    const close = mapDetailWindow(records, { x: 100, y: 100, width: 50, height: 50, scaleWidth: 50 }, null);
    const moved = mapDetailWindow(records, { x: 800, y: 800, width: 50, height: 50, scaleWidth: 50 }, null);
    assert.equal(close.overview, false);
    assert.ok(close.records.length > 0 && close.records.length <= MAP_DETAIL_LIMIT);
    assert.ok(moved.records.every(record => !close.records.includes(record)));
    assert.deepEqual(records, before);
});

test('selected objects survive viewport changes and overview bounds include the full floor', () => {
    const view = { x: 0, y: 0, width: 1000, height: 1000, scaleWidth: 1000 };
    const result = mapDetailWindow(records, view, item => item.id === 9999);
    assert.deepEqual(result.records, [records[9999]]);
    const bounds = overviewBounds(records);
    assert.ok(bounds.x <= 0 && bounds.y <= 0);
    assert.ok(bounds.x + bounds.width >= 999 && bounds.y + bounds.height >= 999);
    assert.equal(overviewBounds([]).width, 1);
});
