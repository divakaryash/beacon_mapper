import { roomAnnotationShapes } from '../engines/roomAnnotationClusters.js';
import { pointInPolygon } from '../engines/floorGeometry.js';

export function placementScreenshotName(project) {
    const building = (project.apiMapContext?.buildingName || project.name || 'Beacon_placement')
        .replace(/[^a-z0-9_ -]/gi, '').trim().replace(/\s+/g, '_').replace(/-/g, '');
    const floor = project.annotationFloor;
    return `${building}${floor === undefined ? '' : `_${Number(floor) === 0 ? 'GF' : `${floor}Floor`}`}.png`;
}

export function screenshotRoomLabels(rooms, ratio, { roomIds = [], beacons = [] } = {}) {
    const placedRooms = new Set(roomIds);
    return roomAnnotationShapes(rooms).filter(room =>
        placedRooms.has(room.id) || beacons.some(beacon => pointInPolygon(beacon, room.polygon))
    ).map(room => {
        const fontSize = Math.min(64 / ratio, room.bounds.width / Math.max(2, room.name.length * .65));
        return { ...room, fontSize };
    });
}
