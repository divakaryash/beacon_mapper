import { objectPoints, boundsOf, rotatedPoint, polygonArea } from "./geometry.js";
const EPS = 1e-8;
const cross = (a, b) => a.x * b.y - a.y * b.x;
const subtract = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export function segmentProjection(point, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared)) : 0;
  return { t, x: a.x + t * dx, y: a.y + t * dy, distance: Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy) };
}
export function pointInPolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[j], b = polygon[i];
    if (segmentProjection(point, a, b).distance < EPS)
      return true;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  if (inside && polygon.holes?.some(hole => pointInPolygon(point, hole) && !hole.some((a, i) => segmentProjection(point, a, hole[(i + 1) % hole.length]).distance < EPS)))
    return false;
  return inside;
}
const inPolygons = (point, polygons, bounds, index) => polygonCandidates(polygons, index, point, point).some(p => {
  const box = bounds?.get(p);
  return (!box || (point.x >= box.x - EPS && point.x <= box.x + box.width + EPS && point.y >= box.y - EPS && point.y <= box.y + box.height + EPS)) && pointInPolygon(point, p);
});
const inPaths = (point, paths) => paths.some(path => path.points.slice(1).some((b, i) => segmentProjection(point, path.points[i], b).distance <= path.width / 2 + EPS));
export function selfIntersects(polygon) {
  let end = polygon.length;
  // Ignore repeated closing vertices for validation without changing the supplied geometry.
  while (end > 3 && Math.hypot(polygon[0].x - polygon[end - 1].x, polygon[0].y - polygon[end - 1].y) < EPS) {
    end--;
  }
  const points = end === polygon.length ? polygon : polygon.slice(0, end);
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++) {
      if (j === i + 1 || (i === 0 && j === points.length - 1))
        continue;
      const a = points[i], b = points[(i + 1) % points.length], c = points[j], d = points[(j + 1) % points.length], r = subtract(b, a), s = subtract(d, c), delta = subtract(c, a), den = cross(r, s);
      if (Math.abs(den) > EPS) {
        const t = cross(delta, s) / den, u = cross(delta, r) / den;
        if (t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS)
          return true;
      }
      else if (Math.abs(cross(delta, r)) < EPS && [segmentProjection(c, a, b).distance, segmentProjection(d, a, b).distance, segmentProjection(a, c, d).distance, segmentProjection(b, c, d).distance].some(d => d < EPS))
        return true;
    }
  return false;
}
// Engine inputs are metres. This adapter is the only place drawing pixels are converted.
export const isVoidArea = object => ![object.type, object.geometryRole].includes("restrictedArea") && ![object.category, object.metadata?.sourceType].includes("Restricted Area") && (object.type === "voidArea" || object.geometryRole === "voidArea" || [object.name, object.category, object.metadata?.sourceType].some(value => /^void(?: area)?$/i.test(value || "")));
export function compileFloorGeometry(input = {}) {
  const floors = new Map();
  if (input.floors)
    for (const f of input.floors)
      floors.set(f.floorId, { boundaries: [], walkableAreas: [], restrictedAreas: [], voidAreas: [], nonWalkableAreas: [], walls: [], walkablePaths: [], ...f });
  else if (input.objects) {
    const scale = Number(input.metersPerPixel);
    if (!Number.isFinite(scale) || scale <= 0)
      throw new Error("Floor geometry requires a positive metres-per-pixel scale.");
    for (const object of input.objects) {
      const area = ["room", "polygon", "rectangle", "walkableArea", "restrictedArea", "voidArea", "nonWalkableArea"].includes(object.type);
      const restricted = object.type === "restrictedArea" || object.geometryRole === "restrictedArea" || (area && ((object.layerId === "restrictedAreas" && object.type !== "nonWalkableArea" && !isVoidArea(object)) || object.category === "Restricted Area" || object.metadata?.sourceType === "Restricted Area"));
      const blocked = area && ["Wall", "Lift", "Escalator", "Escalator-up", "Escalator-down", "Stairs", "Steps", "Non Walkable", "Green Area"].includes(object.metadata?.sourceType || object.category);
      const role = restricted ? "restrictedArea" : isVoidArea(object) ? "voidArea" : blocked ? "nonWalkableArea" : object.geometryRole || (["room", "polygon", "rectangle"].includes(object.type) ? "nonWalkableArea" : object.type);
      if (!["buildingBoundary", "walkableArea", "restrictedArea", "voidArea", "nonWalkableArea", "wall", "walkablePath"].includes(role))
        continue;
      const floorId = object.floorId || input.defaultFloorId || "floor-1";
      if (!floors.has(floorId))
        floors.set(floorId, { floorId, boundaries: [], walkableAreas: [], restrictedAreas: [], voidAreas: [], nonWalkableAreas: [], walls: [], walkablePaths: [] });
      const floor = floors.get(floorId), bounds = boundsOf(object), center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
      const points = objectPoints(object).map(p => rotatedPoint(p, center, object.rotation || 0)).map(p => ({ x: p.x * scale, y: p.y * scale }));
      if (object.holes?.length)
        points.holes = object.holes.map(hole => hole.map(p => rotatedPoint(p, center, object.rotation || 0)).map(p => ({ x: p.x * scale, y: p.y * scale })));
      if (points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
        throw new Error("Geometry coordinates must be finite.");
      if (role === "wall" || role === "walkablePath") {
        const width = Number(role === "wall" ? object.thicknessMeters ?? .2 : object.widthMeters ?? 2);
        if (!(width > 0) || !Number.isFinite(width) || points.length < 2)
          throw new Error("Walls and walkable paths require a positive width and two points.");
        floor[role === "wall" ? "walls" : "walkablePaths"].push({ points, width });
      }
      else {
        if (points.length < 3)
          throw new Error("Area geometry requires at least three points.");
        floor[{ buildingBoundary: "boundaries", walkableArea: "walkableAreas", restrictedArea: "restrictedAreas", voidArea: "voidAreas", nonWalkableArea: "nonWalkableAreas" }[role]].push(points);
        if (/^wall$/i.test(object.metadata?.sourceType || object.category || '')) {
          floor.physicalWallPolygons ??= [];
          floor.physicalWallPolygons.push(points);
        }
        if (role === 'walkableArea') {
          floor.walkableRegionMetadata ??= [];
          floor.walkableRegionMetadata.push({ id: object.id, category: object.category, name: object.name });
        }
      }
    }
  }
  for (const floor of floors.values()) {
    for (const polygons of [floor.boundaries, floor.walkableAreas, floor.restrictedAreas, floor.voidAreas || [], floor.nonWalkableAreas])
      for (const outer of polygons)
        for (const polygon of [outer, ...(outer.holes || [])])
          if (polygon.length < 3 || polygonArea(polygon) <= EPS || polygon.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)) || selfIntersects(polygon))
            throw new Error("Invalid, self-intersecting or zero-area floor polygon.");
    for (const path of [...floor.walls, ...floor.walkablePaths])
      if (path.points.length < 2 || !(path.width > 0) || !Number.isFinite(path.width) || path.points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
        throw new Error("Invalid floor path width or coordinates.");
  }
  // Supplied waypoint lines are permitted installation/walking locations, even in exclusions.
  // Index narrow segments rather than opening the surrounding polygon for placement.
  for (const floor of floors.values()) {
    floor.trustedWaypointBins = new Map();
    floor.longTrustedWaypoints = [];
  }
  for (const path of input.trustedWaypointPaths || []) {
    const floor = floors.get(path.floorId);
    if (!floor) continue;
    if (!Array.isArray(path.points) || path.points.length < 2 || path.points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
      throw new Error('Trusted waypoints require finite metric coordinates.');
    }
    for (let index = 1; index < path.points.length; index++) {
      const a = path.points[index - 1], b = path.points[index];
      const segment = {a, b};
      const minX = Math.floor((Math.min(a.x, b.x) - .01) / 5);
      const maxX = Math.floor((Math.max(a.x, b.x) + .01) / 5);
      const minY = Math.floor((Math.min(a.y, b.y) - .01) / 5);
      const maxY = Math.floor((Math.max(a.y, b.y) + .01) / 5);
      if ((maxX - minX + 1) * (maxY - minY + 1) > 128) {
        floor.longTrustedWaypoints.push(segment);
        continue;
      }
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const key = `${x}:${y}`;
          if (!floor.trustedWaypointBins.has(key)) floor.trustedWaypointBins.set(key, []);
          floor.trustedWaypointBins.get(key).push(segment);
        }
      }
    }
  }
  // Compiled geometry is a snapshot; reject distant polygons before testing detailed boundaries.
  for (const floor of floors.values())
    floor.polygonBounds = new Map([floor.boundaries, floor.walkableAreas, floor.restrictedAreas, floor.voidAreas || [], floor.nonWalkableAreas].flat().map(p => [p, boundsOf({ points: p })]));
  for (const floor of floors.values()) {
    floor.polygonIndex = new Map();
    for (const polygons of [floor.boundaries, floor.walkableAreas, floor.restrictedAreas, floor.voidAreas || [], floor.nonWalkableAreas]) {
      const index = { bins: new Map(), large: [] };
      floor.polygonIndex.set(polygons, index);
      for (const polygon of polygons) {
        const box = floor.polygonBounds.get(polygon), minX = Math.floor((box.x - EPS) / 5), maxX = Math.floor((box.x + box.width + EPS) / 5), minY = Math.floor((box.y - EPS) / 5), maxY = Math.floor((box.y + box.height + EPS) / 5);
        if ((maxX - minX + 1) * (maxY - minY + 1) > 64) {
          index.large.push(polygon);
          continue;
        }
        for (let x = minX; x <= maxX; x++)
          for (let y = minY; y <= maxY; y++) {
            const key = `${x}:${y}`;
            if (!index.bins.has(key))
              index.bins.set(key, []);
            index.bins.get(key).push(polygon);
          }
      }
    }
  }
  for (const floor of floors.values())
    floor.allowVoidBeacons = input.allowVoidBeacons === true;
  return floors;
}
export function geometryConflict(point, floor, { requireWalkable = true, allowVoid = false } = {}) {
  if (!floor?.boundaries.length)
    return "missing-building-boundary";
  if (!inPolygons(point, floor.boundaries, floor.polygonBounds, floor.polygonIndex?.get(floor.boundaries)))
    return "outside-building";
  const trustedSegments = floor.trustedWaypointBins?.get(`${Math.floor(point.x / 5)}:${Math.floor(point.y / 5)}`) || [];
  if ([...trustedSegments, ...(floor.longTrustedWaypoints || [])].some(({a, b}) => segmentProjection(point, a, b).distance <= .01 + EPS)) {
    return null;
  }
  if (inPaths(point, floor.walls))
    return "inside-wall";
  if (inPolygons(point, floor.restrictedAreas, floor.polygonBounds, floor.polygonIndex?.get(floor.restrictedAreas)))
    return "restricted-area";
  if (inPolygons(point, floor.nonWalkableAreas, floor.polygonBounds, floor.polygonIndex?.get(floor.nonWalkableAreas)))
    return "non-walkable-area";
  const inVoid = inPolygons(point, floor.voidAreas || [], floor.polygonBounds, floor.polygonIndex?.get(floor.voidAreas));
  if (inVoid && !allowVoid)
    return "non-walkable-area";
  if (requireWalkable && !(inVoid && allowVoid)) {
    if (!floor.walkableAreas.length && !floor.walkablePaths.length)
      return "missing-walkable-geometry";
    if (!inPolygons(point, floor.walkableAreas, floor.polygonBounds, floor.polygonIndex?.get(floor.walkableAreas)) && !inPaths(point, floor.walkablePaths))
      return "non-walkable-area";
  }
  return null;
}
function lineCuts(a, b, c, d, cuts) {
  const r = subtract(b, a), s = subtract(d, c), den = cross(r, s), delta = subtract(c, a);
  if (Math.abs(den) > EPS) {
    const t = cross(delta, s) / den, u = cross(delta, r) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1)
      cuts.push(t);
  }
  else if (Math.abs(cross(delta, r)) < EPS) {
    cuts.push(segmentProjection(c, a, b).t, segmentProjection(d, a, b).t);
  }
}
function circleCuts(a, b, center, radius, cuts) {
  const d = subtract(b, a), f = subtract(a, center), aa = d.x * d.x + d.y * d.y;
  if (!aa)
    return;
  const bb = 2 * (f.x * d.x + f.y * d.y), cc = f.x * f.x + f.y * f.y - radius * radius, disc = bb * bb - 4 * aa * cc;
  if (disc < 0)
    return;
  for (const t of [(-bb - Math.sqrt(disc)) / (2 * aa), (-bb + Math.sqrt(disc)) / (2 * aa)])
    if (t >= 0 && t <= 1)
      cuts.push(t);
}
// Split at polygon and capsule boundaries, then classify intervals. No sampling can miss a thin wall.
export function validGraphIntervals(a, b, floor, { requireWalkable = true, allowVoid = false } = {}) {
  if (!floor?.boundaries.length)
    return [];
  const cuts = [0, 1];
  for (const polygons of [floor.boundaries, floor.walkableAreas, floor.restrictedAreas, floor.voidAreas || [], floor.nonWalkableAreas])
    for (const polygon of polygonCandidates(polygons, floor.polygonIndex?.get(polygons), a, b)) {
      const box = floor.polygonBounds?.get(polygon);
      if (box && (Math.max(a.x, b.x) < box.x - EPS || Math.min(a.x, b.x) > box.x + box.width + EPS || Math.max(a.y, b.y) < box.y - EPS || Math.min(a.y, b.y) > box.y + box.height + EPS))
        continue;
      for (const ring of [polygon, ...(polygon.holes || [])])
        for (let i = 0; i < ring.length; i++)
          lineCuts(a, b, ring[i], ring[(i + 1) % ring.length], cuts);
    }
  for (const path of [...floor.walls, ...floor.walkablePaths])
    for (let i = 1; i < path.points.length; i++) {
      const c = path.points[i - 1], d = path.points[i], length = Math.hypot(d.x - c.x, d.y - c.y), r = path.width / 2;
      circleCuts(a, b, c, r, cuts);
      circleCuts(a, b, d, r, cuts);
      if (length) {
        const normal = { x: -(d.y - c.y) * r / length, y: (d.x - c.x) * r / length };
        for (const sign of [-1, 1])
          lineCuts(a, b, { x: c.x + sign * normal.x, y: c.y + sign * normal.y }, { x: d.x + sign * normal.x, y: d.y + sign * normal.y }, cuts);
      }
    }
  cuts.sort((a, b) => a - b);
  const unique = cuts.filter((t, i) => !i || t - cuts[i - 1] > EPS), intervals = [];
  for (let i = 1; i < unique.length; i++) {
    const start = unique[i - 1], end = unique[i], t = (start + end) / 2;
    if (end - start > EPS && !geometryConflict({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, floor, { requireWalkable, allowVoid })) {
      const previous = intervals.at(-1);
      if (previous && Math.abs(previous[1] - start) < EPS)
        previous[1] = end;
      else
        intervals.push([start, end]);
    }
  }
  return intervals;
}
export function beaconGeometryConflict(point, floor, options = {}) { return geometryConflict(point, floor, { ...options, allowVoid: floor?.allowVoidBeacons === true }); }
export function visibleGeometrySegment(a, b, floor) {
  if (Math.hypot(b.x - a.x, b.y - a.y) < EPS)
    return !beaconGeometryConflict(a, floor, { requireWalkable: false });
  const intervals = validGraphIntervals(a, b, floor, { requireWalkable: false, allowVoid: floor?.allowVoidBeacons === true });
  return intervals.reduce((sum, [start, end]) => sum + end - start, 0) >= 1 - 1e-7;
}
export function nearestValidGraphPosition(beacon, graph, floors) {
  const nodes = graph.nodes instanceof Map ? graph.nodes : new Map(graph.nodes.map(n => [n.id, n]));
  const edges = graph.edges instanceof Map ? [...graph.edges.values()] : graph.edges;
  let best = null, bestDistance = Infinity;
  const point = { x: beacon.worldX, y: beacon.worldY }, floor = floors.get(beacon.floorId);
  if (!floor?.boundaries.length || (!floor.walkableAreas.length && !floor.walkablePaths.length))
    return null;
  for (const node of nodes.values())
    if (node.floorId === beacon.floorId && !geometryConflict({ x: node.worldX, y: node.worldY }, floor)) {
      const d = Math.hypot(point.x - node.worldX, point.y - node.worldY);
      if (d < bestDistance) {
        bestDistance = d;
        best = { ...beacon, x: node.x, y: node.y, worldX: node.worldX, worldY: node.worldY, nodeId: node.id, edgeId: undefined, edgeOffset: undefined, anchorNodeId: beacon.anchorNodeId || beacon.nodeId };
      }
    }
  for (const edge of edges) {
    const a = nodes.get(edge.source), b = nodes.get(edge.target);
    if (!a || !b || a.floorId !== beacon.floorId || b.floorId !== beacon.floorId)
      continue;
    const start = { x: a.worldX, y: a.worldY }, end = { x: b.worldX, y: b.worldY };
    const projected = segmentProjection(point, start, end), length = Math.hypot(end.x - start.x, end.y - start.y);
    for (const [lo, hi] of validGraphIntervals(start, end, floor)) {
      const margin = Math.min((hi - lo) / 4, 1e-5 / Math.max(length, 1e-5));
      const t = Math.max(lo + margin, Math.min(hi - margin, projected.t)), worldX = start.x + t * (end.x - start.x), worldY = start.y + t * (end.y - start.y), d = Math.hypot(point.x - worldX, point.y - worldY);
      if (d < bestDistance && !geometryConflict({ x: worldX, y: worldY }, floor)) {
        bestDistance = d;
        best = { ...beacon, x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), worldX, worldY, edgeId: edge.id, edgeOffset: t * edge.distance, nodeId: undefined, anchorNodeId: beacon.anchorNodeId || beacon.nodeId };
      }
    }
  }
  return best;
}
function polygonCandidates(polygons, index, a, b) {
  if (!index)
    return polygons;
  const minX = Math.floor((Math.min(a.x, b.x) - EPS) / 5), maxX = Math.floor((Math.max(a.x, b.x) + EPS) / 5), minY = Math.floor((Math.min(a.y, b.y) - EPS) / 5), maxY = Math.floor((Math.max(a.y, b.y) + EPS) / 5);
  if ((maxX - minX + 1) * (maxY - minY + 1) > 128)
    return polygons;
  const candidates = new Set(index.large);
  for (let x = minX; x <= maxX; x++)
    for (let y = minY; y <= maxY; y++)
      for (const p of index.bins.get(`${x}:${y}`) || [])
        candidates.add(p);
  return [...candidates];
}

// Signal visibility against actual walls only. Furniture, escalator outlines,
// walkability exclusions and trusted route overrides are not signal barriers.
const physicalWallFloors = new WeakMap();
export function visibleAcrossPhysicalWalls(a, b, floor) {
  if (!floor) return false;
  let wallsOnly = physicalWallFloors.get(floor);
  if (!wallsOnly) {
    wallsOnly = { ...floor, restrictedAreas: [], voidAreas: [], nonWalkableAreas: floor.physicalWallPolygons || [],
      polygonIndex: undefined, trustedWaypointBins: undefined, longTrustedWaypoints: undefined };
    physicalWallFloors.set(floor, wallsOnly);
  }
  return visibleGeometrySegment(a, b, wallsOnly);
}
