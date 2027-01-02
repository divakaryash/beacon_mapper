import { compileFloorGeometry, visibleGeometrySegment, beaconGeometryConflict, nearestValidGraphPosition } from '../engines/floorGeometry.js';
import { annotationFloors } from './annotatedFloor.js';
import { geometryForProject } from './deployments.js';
export const BEACON_VIEWS = { model: 'Model beacons', data: 'Annotated data beacons', both: 'Both layouts', differences: 'Differences: missing + extra', missing: 'Missing annotated beacons', extra: 'Extra model beacons' };
export const beaconLabel = beacon => {const id=typeof beacon==='object'?beacon?.id:beacon;return (typeof beacon==='object'&&beacon?.name)||(/^IW\d+$/.test(id)?String(Number(id.slice(2))):id);};
export function beaconCountSummary(project) {
  const model = project.beaconPlan?.beacons.length || 0, view = project.beaconView || 'model';
  if (!['data', 'both'].includes(view))
    return `${model} model beacons`;
  const annotated = project.annotationData ? annotationFloors(project.annotationData).features.filter(f => f.properties?.type === 'Beacon' && f.geometry?.type === 'Point' && String(f.properties.floor ?? f.properties.level ?? '0') === String(project.annotationFloor)).length : 0;
  return view === 'data' ? `${annotated} annotated beacons` : `${annotated} annotated beacons · ${model} model beacons`;
}
const distance = (a, b) => Math.hypot(a.worldX - b.worldX, a.worldY - b.worldY);
export function nearbyBeacons(beacon, beacons) {
  return beacons.filter(other=>other.id!==beacon.id && String(other.floorId)===String(beacon.floorId) && other.enabled!==false)
    .map(other=>{
      const dx=other.worldX-beacon.worldX,dy=other.worldY-beacon.worldY;
      const direction=Math.abs(dx)>=Math.abs(dy)?dx<0?'Left':'Right':dy<0?'Front (map up)':'Back (map down)';
      return {id:other.id,name:other.name||other.label,direction,meters:distance(beacon,other)};
    }).filter(other=>Number.isFinite(other.meters))
    .sort((a,b)=>a.meters-b.meters||String(a.id).localeCompare(String(b.id))).slice(0,2);
}

// Distances in the detail view use the same floor and world-metre coordinates as beacons.
export function nearbyBeaconPois(beacon,project) {
  const nodes=project.graph?.nodes||[], scale=Number(project.widthMeters)/Number(project.drawingWidthPixels);
  const types=new Set(['lift','elevator','stairs','stair','staircase','escalator','entrance','entry','exit','landmark','room entrance','poi']);
  const candidates=[
    ...(project.objects||[]).filter(o=>o.type==='poi').map(o=>({...o,
      category:o.category||'POI',floorId:o.floorId??nodes[0]?.floorId,
      worldX:Number.isFinite(o.worldX)?o.worldX:o.x*scale,
      worldY:Number.isFinite(o.worldY)?o.worldY:o.y*scale})),
    ...nodes.filter(n=>types.has(String(n.type).toLowerCase())).map(n=>({...n,category:n.type}))
  ];
  const unique=[];
  for(const poi of candidates){
    if(String(poi.floorId)!==String(beacon.floorId)||![poi.worldX,poi.worldY].every(Number.isFinite))continue;
    const sourceId=poi.metadata?.sourceId??poi.sourceId;
    const name=poi.name||poi.label||poi.category;
    if(unique.some(other=>(sourceId!=null&&String(other.sourceId)===String(sourceId))||
      (other.name===name&&Math.hypot(other.worldX-poi.worldX,other.worldY-poi.worldY)<0.1)))continue;
    unique.push({...poi,sourceId,name,meters:distance(beacon,poi)});
  }
  return unique.sort((a,b)=>a.meters-b.meters||String(a.id).localeCompare(String(b.id))).slice(0,2);
}
export function beaconRuleSummary(project) {
  const beacons = (project.beaconPlan?.beacons || []).filter(b => b.enabled !== false), nodes = project.graph.nodes;
  const floors = compileFloorGeometry(geometryForProject(project));
  const covers = (b, n) => b.floorId === n.floorId && distance(b, n) <= Math.min(b.reliableRadius ?? 6, ['Lift', 'Stairs', 'Escalator'].includes(n.type) ? 5 : Infinity) && visibleGeometrySegment({ x: b.worldX, y: b.worldY }, { x: n.worldX, y: n.worldY }, floors.get(n.floorId));
  const degree = new Map(nodes.map(n => [n.id, 0]));
  for (const e of project.graph.edges) {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
  }
  const graphLandmarks = nodes.filter(n => ['Lift', 'Stairs', 'Escalator', 'Entrance', 'Exit', 'Landmark', 'Room Entrance', 'Junction'].includes(n.type) || degree.get(n.id) >= 3 || n.metadata?.anchorRequired);
  const scale = Number(project.widthMeters) / Number(project.drawingWidthPixels);
  const landmarks = [...graphLandmarks, ...project.objects.filter(o => o.type === 'poi' && !graphLandmarks.some(n => n.metadata?.sourceId && n.metadata.sourceId === o.metadata?.sourceId)).map(o => ({ ...o, floorId: o.floorId || nodes[0]?.floorId, type: o.category, worldX: o.x * scale, worldY: o.y * scale }))];
  const covered = items => items.filter(n => beacons.some(b => covers(b, n))).length;
  const conflicts = beacons.flatMap(b => {
    const rules = new Set();
    for (const w of project.beaconPlan?.warnings || []) {
      if (w.beaconId !== b.id && !w.beaconIds?.includes(b.id))
        continue;
      if (w.code.includes('spacing') || w.code === 'duplicate-beacons')
        rules.add(`${project.planningSettings?.minimumSpacing ?? 6}–${project.planningSettings?.maximumSpacing ?? 10} m spacing`);
      else if (w.code.includes('geometry') || w.code.includes('wall') || w.code.includes('restricted'))
        rules.add('Valid mounting position');
    }
    const served = landmarks.filter(n => covers(b, n));
    if (rules.size && served.length)
      rules.add('Landmark coverage');
    return rules.size >= 2 ? [{ beacon: b, rules: [...rules] }] : [];
  });
  return { landmarks: landmarks.length, landmarksCovered: covered(landmarks), waypoints: nodes.length, waypointsCovered: covered(nodes), conflicts };
}
export function annotatedBeaconPositions(project) {
  const alignment = project.annotationAlignment;
  if (!alignment)
    throw new Error('Import annotated floor data before comparing.');
  const matrix = alignment.geoToNormalizedPdf;
  const floorId = project.graph.nodes[0]?.floorId || project.beaconPlan?.beacons[0]?.floorId || 'floor-1';
  const scale = Number(project.widthMeters) / Number(project.drawingWidthPixels || project.widthMeters);
  const actual = annotationFloors(project.annotationData).features.filter(f => f.properties?.type === 'Beacon' && String(f.properties.floor ?? f.properties.level ?? '0') === String(project.annotationFloor) && f.geometry?.type === 'Point').map((f, index) => {
    const [lon, lat] = f.geometry.coordinates;
    if (!Number.isFinite(lon) || !Number.isFinite(lat))
      throw new Error('Reference beacon has invalid coordinates.');
    const dx = lon - alignment.origin[0], dy = lat - alignment.origin[1];
    let worldX = (dx * matrix[0][0] + dy * matrix[1][0] + matrix[2][0]) * project.widthMeters, worldY = (dx * matrix[0][1] + dy * matrix[1][1] + matrix[2][1]) * project.heightMeters;
    const sourceId=String(f.id??f._id??index+1),override=project.annotatedBeaconOverrides?.[JSON.stringify([String(project.annotationFloor),sourceId])];
    if(override){
      if(![override.worldX,override.worldY].every(Number.isFinite))throw new Error('Annotated beacon edit has invalid coordinates.');
      worldX=override.worldX;worldY=override.worldY;
    }
    return { id: `annotated-${index + 1}`, sourceId, name: String(f.properties.name || index + 1), locked:f.locked===true||f.properties.locked===true, label: beaconLabel(String(f.properties.name || index + 1)), floorId, worldX, worldY, x: worldX / scale, y: worldY / scale };
  });
  if (!actual.length)
    throw new Error('No annotated Beacon points found on this floor.');
  return actual;
}
export function compareAnnotatedBeacons(project, tolerance = 3) {
  const actual = annotatedBeaconPositions(project);
  const planned = (project.beaconPlan?.beacons || []).filter(b => b.enabled !== false && b.floorId === actual[0].floorId);
  const candidates = actual.map(a => planned.map((b, j) => ({ j, meters: distance(a, b) })).filter(p => p.meters <= tolerance).sort((a, b) => a.meters - b.meters));
  const matches = new Map();
  for (let i = 0; i < actual.length; i++) {
    const queue = [i], parents = new Map([[i, null]]), via = new Map();
    let free = null;
    for (let head = 0; head < queue.length && free === null; head++)
      for (const p of candidates[queue[head]]) {
        if (via.has(p.j))
          continue;
        via.set(p.j, queue[head]);
        if (!matches.has(p.j)) {
          free = p.j;
          break;
        }
        const previous = matches.get(p.j);
        if (!parents.has(previous)) {
          parents.set(previous, p.j);
          queue.push(previous);
        }
      }
    while (free !== null) {
      const index = via.get(free), previous = parents.get(index);
      matches.set(free, index);
      free = previous;
    }
  }
  const matched = matches.size, error = [...matches].reduce((sum, [j, i]) => sum + distance(actual[i], planned[j]), 0);
  const matchedActual = new Set(matches.values());
  const pairs = [...matches].map(([j, i]) => ({ annotatedId: actual[i].id, modelId: planned[j].id, distance: distance(actual[i], planned[j]) }));
  return { referenceBeacons: actual, modelBeacons: planned, pairs, missingBeacons: actual.filter((_, i) => !matchedActual.has(i)), extraBeacons: planned.filter((_, j) => !matches.has(j)), matched, actual: actual.length, planned: planned.length, accuracy: 100 * 2 * matched / (actual.length + planned.length), recall: 100 * matched / actual.length, precision: planned.length ? 100 * matched / planned.length : 0, meanError: matched ? error / matched : null, tolerance };
}

export function moveAnnotatedBeacon(project,sourceId,point){
  if(![point?.x,point?.y].every(Number.isFinite))throw new Error('Enter a finite beacon position.');
  const beacon=annotatedBeaconPositions(project).find(b=>b.sourceId===sourceId);
  if(!beacon)throw new Error('Select an annotated beacon on this floor.');
  if(beacon.locked)throw new Error('Unlock the beacon before moving it.');
  const geometry=geometryForProject(project),scale=geometry.metersPerPixel,floors=compileFloorGeometry(geometry);
  const candidate={...beacon,x:point.x,y:point.y,worldX:point.x*scale,worldY:point.y*scale};
  const moved=project.graph.edges.length?nearestValidGraphPosition(candidate,project.graph,floors):candidate;
  if(!moved||beaconGeometryConflict({x:moved.worldX,y:moved.worldY},floors.get(beacon.floorId)))throw new Error('No valid installation position on this floor.');
  const key=JSON.stringify([String(project.annotationFloor),sourceId]);
  return {...project,annotatedBeaconOverrides:{...project.annotatedBeaconOverrides,[key]:{worldX:moved.worldX,worldY:moved.worldY}}};
}
