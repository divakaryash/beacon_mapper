import { roomSignalColor } from './roomSignal.js';

const TILE_METRES = 128;
const BLUR_PADDING = 3;
const PIXELS_PER_METRE = 4;

export function clippedHeatmapTile(tile, masks) {
    const paths = masks.filter(({ bounds }) =>
        bounds.x <= tile.x + tile.width && bounds.y <= tile.y + tile.height &&
        bounds.x + bounds.width >= tile.x && bounds.y + bounds.height >= tile.y
    ).map(({ polygon }) => `<path clip-rule="evenodd" d="${[polygon, ...(polygon.holes || [])].map(ring =>
        `M ${ring.map(point => `${point.x},${point.y}`).join(' L ')} Z`
    ).join(' ')}"/>`).join('');
    return tile.svg.replace('<g filter=', `<defs><clipPath id="rooms">${paths}</clipPath></defs><g clip-path="url(#rooms)"><g filter=`)
        .replace('</svg>', '</g></svg>');
}

export function heatmapRasterTiles(cells) {
    const tiles = new Map();
    for (const cell of cells) {
        const column = Math.floor(cell.column / TILE_METRES);
        const row = Math.floor(cell.row / TILE_METRES);
        const key = `${column}:${row}`;
        if (!tiles.has(key)) tiles.set(key, {
            key, column, row, colors: new Map(),
            left: cell.column, top: cell.row, right: cell.column + 1, bottom: cell.row + 1,
        });
        const tile = tiles.get(key);
        tile.left = Math.min(tile.left, cell.column);
        tile.top = Math.min(tile.top, cell.row);
        tile.right = Math.max(tile.right, cell.column + 1);
        tile.bottom = Math.max(tile.bottom, cell.row + 1);
    }

    // Neighbouring cells keep the existing 0.45 m blur continuous across tile edges.
    for (const cell of cells) {
        const color = roomSignalColor(cell.rssi);
        const path = `M${cell.column} ${cell.row}h1v1h-1z`;
        const left = Math.floor((cell.column - BLUR_PADDING) / TILE_METRES);
        const right = Math.floor((cell.column + BLUR_PADDING) / TILE_METRES);
        const top = Math.floor((cell.row - BLUR_PADDING) / TILE_METRES);
        const bottom = Math.floor((cell.row + BLUR_PADDING) / TILE_METRES);

        for (let row = top; row <= bottom; row++) {
            for (let column = left; column <= right; column++) {
                const tile = tiles.get(`${column}:${row}`);
                if (!tile) continue;
                if (!tile.colors.has(color)) tile.colors.set(color, []);
                tile.colors.get(color).push(path);
            }
        }
    }

    return [...tiles.values()].map(tile => {
        const x = Math.max(tile.column * TILE_METRES, tile.left - BLUR_PADDING);
        const y = Math.max(tile.row * TILE_METRES, tile.top - BLUR_PADDING);
        const width = Math.min((tile.column + 1) * TILE_METRES, tile.right + BLUR_PADDING) - x;
        const height = Math.min((tile.row + 1) * TILE_METRES, tile.bottom + BLUR_PADDING) - y;
        const pixelWidth = width * PIXELS_PER_METRE;
        const pixelHeight = height * PIXELS_PER_METRE;
        const paths = [...tile.colors].map(([color, paths]) => ({ color, path: paths.join('') }));
        const markup = paths.map(({ color, path }) => `<path fill="${color}" d="${path}"/>`).join('');

        return {
            key: tile.key,
            x,
            y,
            width,
            height,
            pixelWidth,
            pixelHeight,
            paths,
            svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelWidth}" height="${pixelHeight}" viewBox="${x} ${y} ${width} ${height}">
                <defs><filter id="blur" filterUnits="userSpaceOnUse" x="${x - BLUR_PADDING}" y="${y - BLUR_PADDING}" width="${width + 2 * BLUR_PADDING}" height="${height + 2 * BLUR_PADDING}" color-interpolation-filters="sRGB">
                    <feGaussianBlur stdDeviation="0.45" edgeMode="duplicate"/>
                </filter></defs>
                <g filter="url(#blur)" shape-rendering="crispEdges">${markup}</g>
            </svg>`,
        };
    });
}
