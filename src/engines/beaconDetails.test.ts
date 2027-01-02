import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dismissBeaconDetails } from './beaconDetails.js';

test('outside mouse and touch presses dismiss beacon details', () => {
    for (const pointerType of ['mouse', 'touch']) {
        assert.equal(dismissBeaconDetails({ pointerType, target: { closest: () => null }, clientX: 10, clientY: 10 }, undefined), true);
    }
});

test('beacons, details inputs and the mobile details opener preserve selection', () => {
    const event = { target: { closest: selector => {
        assert.ok(selector.includes('[data-room-beacon-id]'));
        assert.ok(selector.includes('[data-beacon-details]'));
        assert.ok(selector.includes('.mobile-settings-button'));
        return {};
    } }, clientX: 10, clientY: 10 };
    assert.equal(dismissBeaconDetails(event, undefined), false);
});

test('the pointer-transparent map tooltip counts as inside only within its visible bounds', () => {
    const bounds = { left: 20, right: 120, top: 30, bottom: 100 };
    const event = { target: { closest: () => null }, clientX: 50, clientY: 60 };
    assert.equal(dismissBeaconDetails(event, bounds), false);
    assert.equal(dismissBeaconDetails({ ...event, clientX: 121 }, bounds), true);
    assert.equal(dismissBeaconDetails({ ...event, clientY: 29 }, bounds), true);
});

import { nearbyBeacons, nearbyBeaconPois } from '../models/beaconRules.js';

test('beacon details show the two closest overall even in the same direction', () => {
    const beacon = { id: 'a', floorId: '1', worldX: 0, worldY: 0 };
    const others = [
        { id: 'far', floorId: '1', worldX: 0, worldY: -9 },
        { id: 'first', floorId: '1', worldX: 1, worldY: 0 },
        { id: 'second', floorId: '1', worldX: 2, worldY: 0 },
        { id: 'disabled', floorId: '1', worldX: .1, worldY: 0, enabled: false },
        { id: 'other-floor', floorId: '2', worldX: .1, worldY: 0 },
    ];
    assert.deepEqual(nearbyBeacons(beacon, [beacon, ...others]).map(b => b.id), ['first', 'second']);
    assert.equal(nearbyBeacons(beacon, []).length, 0);
});

test('nearest POIs use metre coordinates, deduplicate imported landmarks, and stay on this floor', () => {
    const beacon = { id: 'a', floorId: '1', worldX: 0, worldY: 0 };
    const project = { widthMeters: 100, drawingWidthPixels: 1000, objects: [
        { id: 'lift', type: 'poi', name: 'Lift A', category: 'Lift', floorId: '1', x: 20, y: 0, metadata: { sourceId: 'lift-source' } },
        { id: 'entry', type: 'poi', name: 'Main entry', category: 'Entrance', floorId: '1', x: 30, y: 0 },
        { id: 'exit', type: 'poi', name: 'Exit', category: 'Exit', floorId: '1', x: 40, y: 0 },
        { id: 'other', type: 'poi', name: 'Stairs', category: 'Stairs', floorId: '2', x: 1, y: 0 },
    ], graph: { nodes: [
        { id: 'lift-node', type: 'Lift', name: 'Lift A', floorId: '1', worldX: 2, worldY: 0, metadata: { sourceId: 'lift-source' } },
        { id: 'waypoint', type: 'Corridor', floorId: '1', worldX: .1, worldY: 0 },
    ] } };
    const pois = nearbyBeaconPois(beacon, project);
    assert.deepEqual(pois.map(p => [p.name, p.meters]), [['Lift A', 2], ['Main entry', 3]]);
    assert.equal(nearbyBeaconPois(beacon, { objects: [], graph: { nodes: [] } }).length, 0);
});

 test('pin editing retains selection during map drags and confirm presses', () => {
    for (const pointerType of ['mouse', 'touch']) {
        const event = { pointerType, target: { closest: selector => selector.includes('[data-beacon-pin-editing="true"]') ? {} : null } };
        assert.equal(dismissBeaconDetails(event, undefined), false);
    }
 });
