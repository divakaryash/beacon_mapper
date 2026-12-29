import { intersectsViewport } from './mapRendering.js';

export const MAP_BATCH_SIZE = 48;
export const MAP_DETAIL_LIMIT = 480;

export function beaconDisplayKey(project) {
    return JSON.stringify([project.annotationFloor, project.beaconView === 'both', project.annotatedBeaconsOnly === true, project.beaconLabelsVisible === true, project.layers.beacons?.visible === true]);
}

export function displayedBeaconLayers(project) {
    if (!project.layers.beacons?.visible) return [];
    return project.annotatedBeaconsOnly === true ? ['annotated'] : project.beaconView === 'both' ? ['model', 'annotated'] : ['model'];
}

export function mapLayerReady(records, overview, view, desired, visible) {
    return records.length === 0 || overview?.records === records || !!(view && !desired.overview && visible.length > 0);
}

export function retainMapDetails(loaded, desired) {
    const wanted = new Set(desired);
    return loaded.filter(record => wanted.has(record));
}

export function waypointOverviewPaths(items, routeIds = []) {
    const route = new Set(routeIds);
    const paths = new Map();
    for (const item of items) {
        if (item.kind !== 'edge') continue;
        const kind = route.has(item.edge.id) ? 'route' : item.a.floorId !== item.b.floorId ? 'connector' : 'normal';
        if (!paths.has(kind)) paths.set(kind, []);
        paths.get(kind).push(`M ${item.a.x},${item.a.y} L ${item.b.x},${item.b.y}`);
    }
    return [...paths].map(([kind, segments]) => ({ kind, path: segments.join(' ') }));
}

export function overviewSvg(markup, styles, classes, bounds, width, height) {
    // App :root backgrounds also match a standalone SVG root when rasterizing.
    return `<svg xmlns="http://www.w3.org/2000/svg" class="${classes}" style="background:transparent!important" width="${width}" height="${height}" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}"><style>${styles.replaceAll('</style', '<\\/style')}</style>${markup}</svg>`;
}

export function mapDetailWindow(records, view, selected) {
    if (!view) return { records: [], overview: true };
    const margin = view.scaleWidth * 0.08;
    const bounds = {
        x: view.x - margin, y: view.y - margin,
        width: view.width + margin * 2, height: view.height + margin * 2,
    };
    const visible = records.filter(record => intersectsViewport(record.bounds, bounds));
    const pinned = records.filter(record => selected?.(record.item));
    if (visible.length > MAP_DETAIL_LIMIT) return { records: pinned, overview: true };
    return { records: [...new Set([...visible, ...pinned])], overview: false };
}

export function overviewBounds(records) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const { bounds } of records) {
        left = Math.min(left, bounds.x);
        top = Math.min(top, bounds.y);
        right = Math.max(right, bounds.x + bounds.width);
        bottom = Math.max(bottom, bounds.y + bounds.height);
    }
    return records.length ? {
        x: left - 8, y: top - 8, width: Math.max(1, right - left + 16), height: Math.max(1, bottom - top + 16),
    } : { x: 0, y: 0, width: 1, height: 1 };
}
