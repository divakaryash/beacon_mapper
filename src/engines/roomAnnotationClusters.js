import Supercluster from 'supercluster';
import { boundsOf, objectPoints, rotatedPoint } from './geometry.js';
import { pointInPolygon } from './floorGeometry.js';

const clusterIndexes = new WeakMap();
const extent = 512;

export function annotationLabelObjects(objects) {
    return objects.filter(object =>
        object.id !== 'reference-public-floor' &&
        ['room', 'polygon', 'rectangle', 'nonWalkableArea', 'walkableArea', 'restrictedArea', 'voidArea'].includes(object.type) &&
        !/^\s*(?:wall|steps?|pill[ae]rs?|beams?|(?:green|restricted)[\s_-]*areas?|non[\s_-]*walkables?)\s*$/i.test(
            object.metadata?.sourceType || object.category || ''
        )
    );
}

export function roomAnnotationShapes(rooms) {
    return rooms.map((room, index) => {
        const box = boundsOf(room);
        const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const rotate = point => rotatedPoint(point, center, room.rotation || 0);
        const polygon = objectPoints(room).map(rotate);
        polygon.holes = (room.holes || []).map(ring => ring.map(rotate));
        const bounds = boundsOf({ points: polygon });
        let point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };

        if (!pointInPolygon(point, polygon)) {
            const candidates = [];
            for (let y = 1; y < 10; y++) {
                for (let x = 1; x < 10; x++) {
                    candidates.push({ x: bounds.x + bounds.width * x / 10, y: bounds.y + bounds.height * y / 10 });
                }
            }
            point = candidates.find(candidate => pointInPolygon(candidate, polygon)) || polygon[0];
        }

        const path = [polygon, ...polygon.holes]
            .map(ring => `M ${ring.map(p => `${p.x},${p.y}`).join(' L ')} Z`)
            .join(' ');

        return { id: room.id, index, name: room.name || 'Room', polygon, bounds, point, path };
    }).filter(room =>
        room.polygon.length >= 3 &&
        [room.bounds.x, room.bounds.y, room.bounds.width, room.bounds.height, room.point?.x, room.point?.y].every(Number.isFinite) &&
        room.bounds.width > 0 && room.bounds.height > 0
    );
}

function roomClusterIndex(rooms) {
    let cached = clusterIndexes.get(rooms);
    if (cached) return cached;

    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;

    for (const room of rooms) {
        left = Math.min(left, room.bounds.x);
        top = Math.min(top, room.bounds.y);
        right = Math.max(right, room.bounds.x + room.bounds.width);
        bottom = Math.max(bottom, room.bounds.y + room.bounds.height);
    }

    if (!rooms.length) left = top = right = bottom = 0;

    // A fixed virtual world supports the canvas zoom limits without changing cluster IDs when panning.
    const span = 2 ** Math.ceil(Math.log2(Math.max(262144, right - left, bottom - top)));
    const origin = { x: (left + right - span) / 2, y: (top + bottom - span) / 2 };
    const project = (x, y) => [
        (x - origin.x) / span * 360 - 180,
        Math.atan(Math.sinh(Math.PI * (1 - 2 * (y - origin.y) / span))) * 180 / Math.PI,
    ];
    const unproject = ([longitude, latitude]) => {
        const sine = Math.sin(latitude * Math.PI / 180);
        return {
            x: origin.x + (longitude / 360 + 0.5) * span,
            y: origin.y + (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * span,
        };
    };
    const index = new Supercluster({
        radius: 50,
        extent,
        minPoints: 2,
        maxZoom: Math.ceil(Math.log2(span / (extent * 0.25))) - 1,
        map: properties => ({
            minX: properties.minX,
            minY: properties.minY,
            maxX: properties.maxX,
            maxY: properties.maxY,
        }),
        reduce: (accumulated, properties) => {
            accumulated.minX = Math.min(accumulated.minX, properties.minX);
            accumulated.minY = Math.min(accumulated.minY, properties.minY);
            accumulated.maxX = Math.max(accumulated.maxX, properties.maxX);
            accumulated.maxY = Math.max(accumulated.maxY, properties.maxY);
        },
    });

    index.load(rooms.map((room, roomIndex) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: project(room.point.x, room.point.y) },
        properties: {
            roomIndex,
            minX: room.bounds.x,
            minY: room.bounds.y,
            maxX: room.bounds.x + room.bounds.width,
            maxY: room.bounds.y + room.bounds.height,
        },
    })));

    cached = { index, span, origin, project, unproject, markers: new Map() };
    clusterIndexes.set(rooms, cached);
    return cached;
}

export function clusterRoomAnnotations(rooms, view, pixelWidth) {
    if (!(pixelWidth > 0 && view.width > 0)) return { scale: 1, polygons: [], clusters: [] };

    const scale = (view.scaleWidth ?? view.width) / pixelWidth;
    const { index, span, origin, project, unproject, markers } = roomClusterIndex(rooms);
    const padding = 96 * scale;
    const left = Math.max(origin.x, view.x - padding);
    const right = Math.min(origin.x + span, view.x + view.width + padding);
    const top = Math.max(origin.y, view.y - padding);
    const bottom = Math.min(origin.y + span, view.y + view.height + padding);
    const polygons = [];
    const clusters = [];

    if (left > right || top > bottom) return { scale, polygons, clusters };

    const [west, north] = project(left, top);
    const [east, south] = project(right, bottom);
    const zoom = Math.max(0, Math.floor(Math.log2(span / (extent * scale))));

    for (const feature of index.getClusters([west, south, east, north], zoom)) {
        const properties = feature.properties;
        if (properties.cluster) {
            let marker = markers.get(properties.cluster_id);
            if (!marker) {
                const point = unproject(feature.geometry.coordinates);
                marker = {
                    id: properties.cluster_id,
                    count: properties.point_count,
                    label: properties.point_count_abbreviated,
                    isCluster: true,
                    ...point,
                    bounds: {
                        x: properties.minX,
                        y: properties.minY,
                        width: properties.maxX - properties.minX,
                        height: properties.maxY - properties.minY,
                    },
                };
                markers.set(properties.cluster_id, marker);
            }
            clusters.push(marker);
        } else {
            const room = rooms[properties.roomIndex];
            if (room.bounds.width / scale >= 100 && room.bounds.height / scale >= 42) {
                polygons.push(room);
            } else {
                const id = `room-${room.id}`;
                let marker = markers.get(id);
                if (!marker) {
                    marker = {
                        id,
                        roomIndex: properties.roomIndex,
                        name: room.name,
                        count: 1,
                        label: 1,
                        isCluster: false,
                        x: room.point.x,
                        y: room.point.y,
                        bounds: room.bounds,
                    };
                    markers.set(id, marker);
                }
                clusters.push(marker);
            }
        }
    }

    return { scale, polygons, clusters };
}

export function roomClusterExpansion(rooms, cluster, pixelWidth) {
    const { index, span } = roomClusterIndex(rooms);
    const scale = cluster.isCluster
        ? span / (extent * 2 ** index.getClusterExpansionZoom(cluster.id) * 1.001)
        : Math.min(cluster.bounds.width / 110, cluster.bounds.height / 50);

    return {
        x: cluster.x,
        y: cluster.y,
        width: Math.max(80, Math.min(100000, scale * pixelWidth)),
    };
}

export function roomLabelText(name, widthPixels) {
    const limit = Math.max(1, Math.floor((widthPixels - 14) / 7));
    return name.length <= limit ? name : limit < 4 ? '' : name.slice(0, limit - 1) + '…';
}
