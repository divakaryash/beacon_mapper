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
