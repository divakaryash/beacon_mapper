import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heatmapRasterTiles, clippedHeatmapTile } from './heatmapRaster.js';
import { IW40_SETTINGS, planRoomSignal, roomSignalGrid, roomSignalColor } from './roomSignal.js';

test('room masks are baked into tiles after the blur, preserving holes and excluding distant rooms', () => {
    const tile = heatmapRasterTiles([{ column: 2, row: 2, rssi: -80 }])[0];
    const polygon = Object.assign([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], {
        holes: [[{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }]],
    });
    const svg = clippedHeatmapTile(tile, [
        { polygon, bounds: { x: 0, y: 0, width: 10, height: 10 } },
        { polygon: [{ x: 9000, y: 9000 }], bounds: { x: 9000, y: 9000, width: 1, height: 1 } },
    ]);
    assert.ok(svg.includes('clip-rule="evenodd"'));
    assert.ok(svg.includes('M 1,1 L 2,1 L 2,2 Z'));
    assert.ok(!svg.includes('9000'));
    assert.ok(svg.indexOf('<g clip-path=') < svg.indexOf('<g filter='));
});

test('raster tiles retain every cell coordinate and signal color without changing results', () => {
    const cells = Object.freeze([-129, -128, -1, 0, 127, 128, 256].map((column, index) => Object.freeze({
        column, row: column, rssi: [-45, -65, -80, -100, -Infinity, -75, -90][index],
    })));
    const before = structuredClone(cells);
    const tiles = heatmapRasterTiles(cells);

    for (const cell of cells) {
        const tile = tiles.find(tile =>
            cell.column >= tile.x && cell.column < tile.x + tile.width &&
            cell.row >= tile.y && cell.row < tile.y + tile.height
        );
        assert.ok(tile);
        const path = `M${cell.column} ${cell.row}h1v1h-1z`;
        const color = roomSignalColor(cell.rssi);
        assert.ok(tile.svg.includes(path));
        assert.ok([...tile.svg.matchAll(/<path fill="([^"]+)" d="([^"]+)"/g)].some(match =>
            match[1] === color && match[2].includes(path)
        ));
        assert.ok(tile.svg.includes('stdDeviation="0.45"'));
        assert.ok(tile.pixelWidth <= 512 && tile.pixelHeight <= 512);
        assert.equal(tile.pixelWidth / tile.width, 4);
        assert.equal(tile.pixelHeight / tile.height, 4);
    }
    assert.deepEqual(cells, before);
    assert.deepEqual(heatmapRasterTiles([]), []);
});

test('cells at tile seams are included on both sides of the blur', () => {
    const tiles = heatmapRasterTiles([
        { column: 127, row: 127, rssi: -45 },
        { column: 128, row: 128, rssi: -100 },
    ]);
    assert.equal(tiles.length, 2);
    for (const tile of tiles) {
        assert.ok(tile.svg.includes('M127 127h1v1h-1z'));
        assert.ok(tile.svg.includes('M128 128h1v1h-1z'));
    }
});

test('rasterization leaves planned heatmap beacons, coverage, and raw RSSI results unchanged', () => {
    const project = {
        widthMeters: 30, drawingWidthPixels: 300, graph: { nodes: [] },
        objects: [{ id: 'class-a', name: 'Class A', type: 'room', x: 0, y: 0, width: 200, height: 100 }],
        roomSignalSettings: {
            ...IW40_SETTINGS, enabled: true, useMeasuredCalibration: false, autoTxPower: false, threshold: -74,
        },
    };
    const result = planRoomSignal(project);
    const grid = roomSignalGrid(result, 'floor-1');
    const originalResult = structuredClone(result);
    const originalGrid = structuredClone(grid);
    heatmapRasterTiles(grid.cells);

    assert.ok(result.rooms[0].beacons.length > 0);
    assert.deepEqual(result, originalResult);
    assert.deepEqual(grid, originalGrid);
});

test('large and sparse floors use bounded raster images instead of a floor-sized texture', () => {
    const cells = Array.from({ length: 90_000 }, (_, index) => ({
        column: index % 300, row: Math.floor(index / 300), rssi: -80,
    }));
    const tiles = heatmapRasterTiles(cells);
    assert.equal(tiles.length, 9);
    assert.ok(tiles.every(tile => tile.pixelWidth <= 512 && tile.pixelHeight <= 512));
    assert.ok(tiles.every(tile => tile.paths.length === 1));
    const sparse = heatmapRasterTiles([
        { column: -1_000_000, row: -1_000_000, rssi: -60 },
        { column: 1_000_000, row: 1_000_000, rssi: -60 },
    ]);
    assert.equal(sparse.length, 2);
    assert.ok(sparse.every(tile => tile.pixelWidth <= 28 && tile.pixelHeight <= 28));
});
