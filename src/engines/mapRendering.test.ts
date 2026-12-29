import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rotatedPoint } from './geometry.js';
import { mapObjectBounds, containsViewport, paddedViewport, intersectsViewport, scheduleMapPaint } from './mapRendering.js';

test('culling includes rotated geometry and objects crossing viewport edges', () => {
    const object = Object.freeze({ type: 'rectangle', x: 100, y: 0, width: 10, height: 200, rotation: 90 });
    const bounds = mapObjectBounds(object);
    const viewport = { x: 0, y: 90, width: 20, height: 20 };
    assert.ok(intersectsViewport(bounds, viewport));
    assert.equal(intersectsViewport(bounds, { ...viewport, x: -100 }), false);

    for (const angle of [0, 35, 90, 180, 270, 359]) {
        const rotated = { ...object, rotation: angle };
        const box = mapObjectBounds(rotated);
        for (const point of [{ x: 100, y: 0 }, { x: 110, y: 0 }, { x: 110, y: 200 }, { x: 100, y: 200 }]) {
            const p = rotatedPoint(point, { x: 105, y: 100 }, angle);
            assert.ok(p.x >= box.x - 1e-8 && p.x <= box.x + box.width + 1e-8);
            assert.ok(p.y >= box.y - 1e-8 && p.y <= box.y + box.height + 1e-8);
        }
    }
    assert.ok(intersectsViewport({ x: 0, y: 0, width: 0, height: 100 }, { x: 0, y: 10, width: 100, height: 50 }));
});

test('a retained viewport avoids rebuilding geometry during small pans', () => {
    const view = { x: -20, y: 10, width: 390, height: 700 };
    const retained = paddedViewport(view);
    assert.ok(containsViewport(retained, view));
    assert.ok(containsViewport(retained, { ...view, x: 150 }));
    assert.equal(containsViewport(retained, { ...view, x: 400 }), false);
    assert.equal(containsViewport(null, view), null);
});

test('camera painting coalesces input events and flushes before editing', () => {
    const originalRequest = globalThis.requestAnimationFrame;
    const originalCancel = globalThis.cancelAnimationFrame;
    const frames = new Map<number, FrameRequestCallback>();
    let id = 0;
    globalThis.requestAnimationFrame = callback => {
        frames.set(++id, callback);
        return id;
    };
    globalThis.cancelAnimationFrame = handle => { frames.delete(handle); };

    try {
        let latest = 0;
        const painted: number[] = [];
        const camera = scheduleMapPaint(() => painted.push(latest));
        for (latest = 1; latest <= 100; latest++) camera.request();
        latest = 100;
        assert.equal(frames.size, 1);
        [...frames.values()][0](0);
        assert.deepEqual(painted, [100]);
        assert.equal(frames.size, 0);

        latest = 200;
        camera.request();
        camera.flush();
        assert.deepEqual(painted, [100, 200]);
        assert.equal(frames.size, 0);
        camera.request();
        camera.cancel();
        assert.equal(frames.size, 0);
        assert.deepEqual(painted, [100, 200]);
    } finally {
        globalThis.requestAnimationFrame = originalRequest;
        globalThis.cancelAnimationFrame = originalCancel;
    }
});
