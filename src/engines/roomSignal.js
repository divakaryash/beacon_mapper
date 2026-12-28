import {nameRoomBeacons} from '../models/beaconNames.js';
import {annotationFeatures} from '../models/annotatedFloor.js';
import {objectPoints, boundsOf, rotatedPoint, polygonArea} from './geometry.js';
import {pointInPolygon, selfIntersects, segmentProjection} from './floorGeometry.js';
export const IW40_SETTINGS = {enabled:false, referenceRssi:-62, referenceDistance:3, referenceTxPower:-8, txPower:-8, interval:800, exponent:3, margin:0, threshold:-80, wallClearance:1.5, useMeasuredCalibration:true, autoTxPower:true};
// Weighted linear fit of per-log medians; all measurements were approximately 3 m away.
export const IW40_CALIBRATION = [
  {
    "txPower": -14,
    "samples": 4,
    "median": -70.5,
    "min": -78.0,
    "max": -69.0,
    "source": "ble_scan_data_1797922661179.csv",
    "fittedRssi": -71.41696472518457
  },
  {
    "txPower": -11,
    "samples": 4,
    "median": -73.0,
    "min": -77.0,
    "max": -69.0,
    "source": "ble_scan_data_1797922500509.csv",
    "fittedRssi": -68.58776045939294
  },
  {
    "txPower": -8,
    "samples": 9,
    "median": -62.0,
    "min": -67.0,
    "max": -61.0,
    "source": "ble_scan_data_1797921810870.csv",
    "fittedRssi": -65.75855619360131
  },
  {
    "txPower": -5,
    "samples": 30,
    "median": -64.0,
    "min": -71.0,
    "max": -61.0,
    "source": "ble_scan_data_1797922924796.csv",
    "fittedRssi": -62.92935192780968
  },
  {
    "txPower": -2,
    "samples": 8,
    "median": -61.0,
    "min": -65.0,
    "max": -57.0,
    "source": "ble_scan_data_1797923112125.csv",
    "fittedRssi": -60.100147662018045
  },
  {
    "txPower": 2,
    "samples": 12,
    "median": -54.0,
    "min": -63.0,
    "max": -53.0,
    "source": "ble_scan_data_1797923241359.csv",
    "fittedRssi": -56.3278753076292
  },
  {
    "txPower": 4,
    "samples": 20,
    "median": -54.0,
    "min": -59.0,
    "max": -51.0,
    "source": "ble_scan_data_1797923860183.csv",
    "fittedRssi": -54.441739130434776
  },
  {
    "txPower": 8,
    "samples": 13,
    "median": -52.0,
    "min": -57.0,
    "max": -49.0,
    "source": "ble_scan_data_1797924014839.csv",
    "fittedRssi": -50.66946677604594
  }
];
export const IW40_TX_POWERS = IW40_CALIBRATION.map(row=>row.txPower).reverse();
export function measuredRssi(txPower) {
  if(!Number.isFinite(txPower) || txPower<IW40_CALIBRATION[0].txPower || txPower>IW40_CALIBRATION.at(-1).txPower) throw new Error('Measured IW40 calibration supports TX power from −14 to +8 dBm. Use manual calibration for other powers.');
  const upper=IW40_CALIBRATION.findIndex(row=>row.txPower>=txPower);
  if(upper===0) return IW40_CALIBRATION[0].fittedRssi;
  const a=IW40_CALIBRATION[upper-1],b=IW40_CALIBRATION[upper];
  return a.fittedRssi+(b.fittedRssi-a.fittedRssi)*(txPower-a.txPower)/(b.txPower-a.txPower);
}
export function signalAt(distance, settings) {
  const measured=settings.useMeasuredCalibration;
  const reference=measured ? measuredRssi(settings.txPower) : settings.referenceRssi+settings.txPower-settings.referenceTxPower;
  return reference - 10 * settings.exponent * Math.log10(Math.max(.1, distance) / (measured ? 3 : settings.referenceDistance));
}
// Scenario assumptions, not site measurements: 2.4 GHz concrete 12 dB, open door 0 dB.
export const ROOM_PROPAGATION = {concreteLossDb:12,openDoorLossDb:0,outsideDistance:.5,outsideLimit:-80};
function doorCandidates(project){
  const scale=Number(project.widthMeters)/Number(project.drawingWidthPixels),floorId=project.graph.nodes[0]?.floorId||'floor-1';
  const isDoor=type=>/^(door|room[\s_-]*entrance|classroom[\s_-]*entrance)$/i.test(String(type||''));
  const doors=project.objects.filter(o=>o.type==='poi'&&isDoor(o.metadata?.sourceType||o.category)).map(o=>({x:o.x*scale,y:o.y*scale,floorId:o.floorId||floorId,associated:o.metadata?.associatedPolygons||[]}));
  const alignment=project.annotationAlignment;
  if(project.annotationData&&alignment){
    const matrix=alignment.geoToNormalizedPdf;
    for(const feature of annotationFeatures(project.annotationData)){
      if(feature.geometry?.type!=='Point'||!isDoor(feature.properties?.type)||String(feature.properties?.floor??feature.properties?.level??'0')!==String(project.annotationFloor)) continue;
      const [lon,lat]=feature.geometry.coordinates;
      if(![lon,lat].every(Number.isFinite)||Math.abs(lon)>180||Math.abs(lat)>90) throw new Error('Door annotation has invalid coordinates.');
      const dx=lon-alignment.origin[0],dy=lat-alignment.origin[1];
      doors.push({x:(dx*matrix[0][0]+dy*matrix[1][0]+matrix[2][0])*project.drawingWidthPixels*scale,y:(dx*matrix[0][1]+dy*matrix[1][1]+matrix[2][1])*project.drawingHeightPixels*scale,floorId,associated:feature.properties?.associatedPolygons||[]});
    }
  }
  if(doors.some(d=>![d.x,d.y].every(Number.isFinite)||!Array.isArray(d.associated))) throw new Error('Door annotation has invalid coordinates.');
  return doors;
}
function nearestRoomBoundary(point,polygon){
  return [polygon,...(polygon.holes||[])].reduce((nearest,ring)=>ring.reduce((best,a,i)=>{const p=segmentProjection(point,a,ring[(i+1)%ring.length]);return !best||p.distance<best.distance?p:best;},nearest),null);
}
function probeBeyond(point,boundary,polygon){
  const dx=boundary.x-point.x,dy=boundary.y-point.y,d=Math.hypot(dx,dy);
  if(d>1e-9){const p={x:boundary.x+ROOM_PROPAGATION.outsideDistance*dx/d,y:boundary.y+ROOM_PROPAGATION.outsideDistance*dy/d};if(!pointInPolygon(p,polygon))return p;}
  for(let i=0;i<16;i++){const p={x:boundary.x+ROOM_PROPAGATION.outsideDistance*Math.cos(i*Math.PI/8),y:boundary.y+ROOM_PROPAGATION.outsideDistance*Math.sin(i*Math.PI/8)};if(!pointInPolygon(p,polygon))return p;}
  return null;
}
export function roomOutsideSignal(beacon,room,settings){
  const profile={...settings,txPower:beacon.txPower??settings.txPower};
  const boundary=nearestRoomBoundary(beacon,room.polygon),wallPoint=settings.containOutside?{x:boundary.x,y:boundary.y}:probeBeyond(beacon,boundary,room.polygon);
  const outsideOffset=settings.containOutside?0:ROOM_PROPAGATION.outsideDistance;
  const wallRssi=signalAt(boundary.distance+outsideOffset,profile)-ROOM_PROPAGATION.concreteLossDb;
  const known=!!room.doors?.length;
  const door=known ? room.doors.reduce((a,b)=>Math.hypot(beacon.x-a.x,beacon.y-a.y)<=Math.hypot(beacon.x-b.x,beacon.y-b.y)?a:b) : boundary;
  const doorDistance=Math.hypot(beacon.x-door.x,beacon.y-door.y);
  const doorRssi=signalAt(doorDistance+outsideOffset,profile)-ROOM_PROPAGATION.openDoorLossDb;
  const doorPoint=settings.containOutside?{x:door.x,y:door.y}:probeBeyond(beacon,door,room.polygon);
  const rssi=Math.max(wallRssi,doorRssi);
  return {wallRssi,doorRssi,rssi,doorKnown:known,point:doorRssi>=wallRssi?doorPoint:wallPoint,kind:doorRssi>=wallRssi?'door':'concrete wall',limitExceeded:rssi>=ROOM_PROPAGATION.outsideLimit};
}
export function roomSignalAtPoint(beacon,point,room,settings){
  const profile={...settings,txPower:beacon.txPower??settings.txPower};
  const direct=signalAt(Math.hypot(point.x-beacon.x,point.y-beacon.y),profile);
  if(!room.polygon||pointInPolygon(point,room.polygon)||!room.doors?.length) return direct;
  // shortcut: one room-boundary loss and a two-segment open-door path; extra walls and diffraction need site calibration.
  const throughWall=direct-ROOM_PROPAGATION.concreteLossDb;
  const throughDoor=room.doors.reduce((best,door)=>Math.max(best,signalAt(Math.hypot(door.x-beacon.x,door.y-beacon.y)+Math.hypot(point.x-door.x,point.y-door.y),profile)-ROOM_PROPAGATION.openDoorLossDb),-Infinity);
  return Math.max(throughWall,throughDoor);
}
function limitOutsidePower(beacon,room,settings,profiles,requiredRadius){
  if(beacon.manual||!roomOutsideSignal(beacon,room,settings).limitExceeded) return beacon;
  const feasible=profiles.filter(p=>p.txPower<=beacon.txPower && p.radius+1e-7>=requiredRadius);
  const allowed=feasible.filter(p=>!roomOutsideSignal({...beacon,...p},room,settings).limitExceeded);
  const profile=allowed.at(-1)||feasible[0]||beacon;
  return profile.txPower<beacon.txPower?{...beacon,...profile,powerReducedFrom:beacon.txPower}:beacon;
}
export const ROOM_SIGNAL_COLOR_STOPS = [
  {rssi:-45,color:[253,224,71]},
  {rssi:-55,color:[163,230,53]},
  {rssi:-65,color:[34,197,94]},
  {rssi:-75,color:[34,211,238]},
  {rssi:-80,color:[37,99,235]},
  {rssi:-90,color:[168,85,247]},
  {rssi:-100,color:[224,231,255]}
];
export function roomSignalColor(rssi){
  if(!Number.isFinite(rssi)) return '#e2e8f0';
  const stops=ROOM_SIGNAL_COLOR_STOPS;
  let color=stops.at(-1).color;
  if(rssi>=stops[0].rssi) color=stops[0].color;
  else for(let i=1;i<stops.length;i++) if(rssi>=stops[i].rssi){
    const a=stops[i-1],b=stops[i],t=(a.rssi-rssi)/(a.rssi-b.rssi);
    color=a.color.map((v,j)=>Math.round(v+(b.color[j]-v)*t));break;
  }
  return `rgb(${color.join(',')})`;
}
export function roomSignalGrid(result,floorId,preview=null){
  const rooms=result.rooms.filter(r=>r.floorId===floorId),tiles=new Map();
  const beacons=rooms.flatMap(room=>room.beacons.map(b=>({
    beacon:preview?.roomId===room.id && preview.id===b.id ? {...b,x:preview.x,y:preview.y} : b,
    room,settings:{...result.settings,txPower:b.txPower??result.settings.txPower}
  })));
  for(const room of rooms){
    const bounds=boundsOf({points:room.polygon});
    for(let row=Math.floor(bounds.y);row<Math.ceil(bounds.y+bounds.height);row++)
      for(let column=Math.floor(bounds.x);column<Math.ceil(bounds.x+bounds.width);column++){
        const key=`${column}:${row}`;
        if(tiles.has(key)) continue;
        if(tiles.size>=100000) throw new Error('The 1 m heatmap exceeds 100,000 cells. Select a smaller floor.');
        const x=column+.5,y=row+.5;
        const rssi=beacons.reduce((strongest,{beacon,room,settings})=>Math.max(strongest,roomSignalAtPoint(beacon,{x,y},room,settings)),-Infinity);
        tiles.set(key,{column,row,x,y,rssi});
      }
  }
  return {cellSize:1,cells:[...tiles.values()]};
}
export function signalRooms(project) {
  return project.objects.filter(o => {
    if(!['room','polygon','rectangle','nonWalkableArea','walkableArea','restrictedArea'].includes(o.type)) return false;
    if(/kitchen|dishwash|washroom|restroom|bathroom|toilet/i.test([o.name,o.category,o.metadata?.sourceType].join(' ').replace(/[\s_-]+/g,''))) return false;
    const type=String(o.metadata?.sourceType ?? (o.type==='room' ? o.type : o.category ?? o.type)).replace(/[\s_-]/g,'').toLowerCase();
    return ['room','classroom','lectureroom'].includes(type);
  });
}
export function planRoomSignal(project){return nameRoomBeacons(buildRoomSignal(project),project);}
function buildRoomSignal(project) {
  const {beaconModel,...savedSettings}=project.roomSignalSettings||{};
  const s={...IW40_SETTINGS,...savedSettings,...(beaconModel==='IW207'?{interval:IW40_SETTINGS.interval}:{}),margin:0};
  const scale=Number(project.widthMeters)/Number(project.drawingWidthPixels);
  if (!(scale>0) || !Number.isFinite(scale) || project.floorAnalysis?.scaleAssumed) throw new Error('Calibrate the floor plan dimensions first.');
  if (!Object.values(s).every(v=>typeof v==='boolean'||Number.isFinite(v)) || s.referenceDistance<=0 || s.exponent<1 || s.exponent>6 || s.interval<=0 || s.margin<0 || s.wallClearance<=0 || s.referenceRssi>=0 || s.threshold>=0 || s.txPower < -100 || s.txPower>20) throw new Error('Enter valid signal settings (path-loss exponent 1–6).');
  if((!s.autoTxPower && !IW40_TX_POWERS.includes(s.txPower)) || (!s.useMeasuredCalibration && !IW40_TX_POWERS.includes(s.referenceTxPower))) throw new Error('Select a supported TX power: 8, 4, 2, −2, −5, −8, −11 or −14 dBm.');
  if(s.autoTxPower) return optimizeRoomSignals(project,s);
  const radius=3*10**((signalAt(3,s)-s.threshold-s.margin)/(10*s.exponent));
  if (!(radius>=.1 && radius<=100)) throw new Error('Estimated radius must be between 0.1 and 100 m.');
  const rooms=signalRooms(project);
  if (!rooms.length) throw new Error(project.annotationData ? 'No room or classroom polygons found in the loaded API floor. Check the selected floor and polygon types.' : 'Load floor annotations from the API or draw classroom polygons first.');
  let totalCells=0;
  return {settings:s,radius,rooms:rooms.map(room=>{
    const box=boundsOf(room), center={x:box.x+box.width/2,y:box.y+box.height/2};
    const transform=p=>{const q=rotatedPoint(p,center,room.rotation||0);return {x:q.x*scale,y:q.y*scale};};
    const polygon=objectPoints(room).map(transform);polygon.holes=(room.holes||[]).map(h=>h.map(transform));
    if (polygon.length<3 || polygon.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)) || polygonArea(polygon)<=0 || selfIntersects(polygon)) throw new Error(`Invalid classroom polygon: ${room.name||room.id}`);
    if (polygon.holes.some(h=>h.length<3 || h.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)) || polygonArea(h)<=0 || selfIntersects(h))) throw new Error(`Invalid hole in classroom: ${room.name||room.id}`);
    const bounds=boundsOf({points:polygon});
    const step=Math.max(.25,Math.sqrt(bounds.width*bounds.height/4000));
    totalCells+=Math.ceil(bounds.width/step)*Math.ceil(bounds.height/step);
    if(totalCells>100000) throw new Error('Too many classroom samples. Plan a smaller floor or check polygon dimensions.');
    const cells=[];
    for(let y=bounds.y+step/2;y<bounds.y+bounds.height;y+=step) for(let x=bounds.x+step/2;x<bounds.x+bounds.width;x+=step) if(pointInPolygon({x,y},polygon)) cells.push({x,y});
    if (!cells.length) throw new Error(`Classroom ${room.name||room.id} is too small for the sampling grid.`);
    const rings=[polygon,...polygon.holes];
    const validPlacement=p=>pointInPolygon(p,polygon) && rings.every(ring=>ring.every((a,i)=>segmentProjection(p,a,ring[(i+1)%ring.length]).distance>=s.wallClearance-1e-7));
    const candidates=cells.filter(validPlacement);
    // shortcut: free-space distance inside each room; upgrade with multi-distance surveys and wall measurements for RF validation.
    const samples=[...cells,...polygon,...polygon.holes.flat()], nearest=samples.map(()=>Infinity);
    let beacons=[];
    while(candidates.length && beacons.length<256){
      let worst=0;for(let i=1;i<nearest.length;i++) if(nearest[i]>nearest[worst]) worst=i;
      if(nearest[worst]<=radius) break;
      const target=beacons.length ? samples[worst] : {x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};
      const candidate=candidates.reduce((a,b)=>Math.hypot(a.x-target.x,a.y-target.y)<=Math.hypot(b.x-target.x,b.y-target.y)?a:b);
      if(beacons.includes(candidate)) break;
      beacons.push(candidate);
      samples.forEach((p,i)=>nearest[i]=Math.min(nearest[i],Math.hypot(p.x-candidate.x,p.y-candidate.y)));
    }
    const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    // Remove only beacons whose entire sampled coverage is supplied by the others.
    function prune(list){
      const counts=samples.map(p=>list.filter(b=>distance(p,b)<=radius+1e-7).length);
      for(let i=list.length-1;i>=0;i--){
        const coveredIndices=[];
        samples.forEach((p,j)=>{if(distance(p,list[i])<=radius+1e-7) coveredIndices.push(j);});
        if(coveredIndices.every(j=>counts[j]>1)){
          coveredIndices.forEach(j=>counts[j]--);
          list.splice(i,1);
        }
      }
      return list;
    }
    beacons=prune(beacons);
    // Try a row along the longest wall; the narrowest corner reach determines spacing.
    const edge=polygon.reduce((best,a,i)=>{const b=polygon[(i+1)%polygon.length];return distance(a,b)>distance(best[0],best[1])?[a,b]:best;},[polygon[0],polygon[1]]);
    const angle=Math.atan2(edge[1].y-edge[0].y,edge[1].x-edge[0].x),ux=Math.cos(angle),uy=Math.sin(angle);
    const projected=polygon.map(p=>({u:p.x*ux+p.y*uy,v:-p.x*uy+p.y*ux}));
    const minU=Math.min(...projected.map(p=>p.u)),maxU=Math.max(...projected.map(p=>p.u)),minV=Math.min(...projected.map(p=>p.v)),maxV=Math.max(...projected.map(p=>p.v));
    const halfWidth=(maxV-minV)/2,midV=(maxV+minV)/2;
    if(halfWidth<radius && maxU-minU>=2*s.wallClearance){
      const spacing=2*Math.sqrt(radius**2-halfWidth**2),count=Math.max(1,Math.ceil((maxU-minU)/spacing));
      if(count<=256){
        const row=Array.from({length:count},(_,i)=>{
          const u=Math.max(minU+s.wallClearance,Math.min(maxU-s.wallClearance,minU+(i+.5)*(maxU-minU)/count));
          return {x:u*ux-midV*uy,y:u*uy+midV*ux};
        });
        if(row.every(validPlacement) && samples.every(p=>row.some(b=>distance(p,b)<=radius+1e-7))){
          const reducedRow=prune(row);
          if(reducedRow.length<=beacons.length || nearest.some(d=>d>radius)) beacons=reducedRow;
        }
      }
    }
    samples.forEach((p,i)=>nearest[i]=beacons.reduce((best,b)=>Math.min(best,distance(p,b)),Infinity));
    const covered=nearest.filter(d=>d<=radius+1e-7).length;
    return {id:room.id,sourceId:room.metadata?.sourceId??room.id,name:room.name||'Classroom',floorId:room.floorId||project.graph.nodes[0]?.floorId||'floor-1',polygon,step,beacons,warning:candidates.length?'':`No placement fits the ${s.wallClearance} m wall clearance. Review this room or reduce clearance.`,coverage:100*covered/samples.length,uncovered:samples.length-covered,cells:cells.map((p,i)=>({...p,rssi:signalAt(nearest[i],s)}))};
  })};
}

function optimizeRoomSignals(project,settings){
  const profiles=IW40_TX_POWERS.slice().reverse().map(txPower=>{
    const reference=signalAt(3,{...settings,txPower});
    return {txPower,radius:3*10**((reference-settings.threshold-settings.margin)/(10*settings.exponent)),detectionRadius:3*10**((reference-settings.threshold)/(10*settings.exponent))};
  }).filter(p=>p.radius>=.1 && p.radius<=100 && Number.isFinite(p.detectionRadius));
  if(!profiles.length) throw new Error('No supported TX power gives an estimated radius between 0.1 and 100 m.');
  const plans=profiles.map(profile=>planRoomSignal({...project,roomSignalSettings:{...settings,autoTxPower:false,txPower:profile.txPower}}));
  const doors=doorCandidates(project);
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const rooms=plans[0].rooms.map((base,index)=>{
    const targets=[...base.cells,...base.polygon,...base.polygon.holes.flat()],rings=[base.polygon,...base.polygon.holes];
    const roomDoors=doors.filter(d=>d.floorId===base.floorId && (!d.associated.length||d.associated.map(String).some(id=>[String(base.id),String(base.sourceId)].includes(id))) && nearestRoomBoundary(d,base.polygon).distance<=1).map(d=>{const p=nearestRoomBoundary(d,base.polygon);return {x:p.x,y:p.y};});
    const propagationRoom={...base,doors:roomDoors};
    const bounds=boundsOf({points:base.polygon}),extent=Math.max(...profiles.map(p=>p.detectionRadius));
    // shortcut: bounded outside-area raster and assumed boundary losses; use surveyed propagation for verified containment.
    const outsideStep=Math.max(.5,Math.sqrt((bounds.width+2*extent)*(bounds.height+2*extent)/2000)),outside=[];
    if(!Number.isFinite(outsideStep)) throw new Error('Signal settings produce an unbounded outside-area estimate.');
    for(let y=bounds.y-extent+outsideStep/2;y<bounds.y+bounds.height+extent;y+=outsideStep)
      for(let x=bounds.x-extent+outsideStep/2;x<bounds.x+bounds.width+extent;x+=outsideStep)
        if(!pointInPolygon({x,y},base.polygon)) outside.push({x,y});
    const area=(polygonArea(base.polygon)-base.polygon.holes.reduce((sum,h)=>sum+polygonArea(h),0));
    if(!(area>0)) throw new Error(`Invalid usable classroom area: ${base.name}`);
    let best;
    for(let variant=0;variant<plans.length;variant++){
      const room=plans[variant].rooms[index],beacons=room.beacons.map(b=>({...b,...profiles[variant]}));
      const counts=targets.map(p=>beacons.filter(b=>distance(p,b)<=b.radius+1e-7).length);
      for(const beacon of beacons){
        const exclusive=targets.filter((p,i)=>counts[i]===1 && distance(p,beacon)<=beacon.radius+1e-7);
        const positions=[beacon];
        if(exclusive.length){
          const box=boundsOf({points:exclusive});
          positions.push({x:box.x+box.width/2,y:box.y+box.height/2});
          positions.push({x:exclusive.reduce((sum,p)=>sum+p.x,0)/exclusive.length,y:exclusive.reduce((sum,p)=>sum+p.y,0)/exclusive.length});
        }
        let choice;
        for(const position of positions){
          const clearance=Math.min(...rings.map(ring=>Math.min(...ring.map((a,i)=>segmentProjection(position,a,ring[(i+1)%ring.length]).distance))));
          if(!pointInPolygon(position,base.polygon) || clearance<settings.wallClearance-1e-7) continue;
          const required=exclusive.reduce((max,p)=>Math.max(max,distance(p,position)),0);
          const lower=profiles.find(p=>p.txPower<=beacon.txPower && p.radius+1e-7>=required);
          if(!lower) continue;
          const limited=limitOutsidePower({...position,...lower},propagationRoom,settings,profiles,required);
          if(limited.radius+1e-7<required) continue;
          const spill=settings.containOutside?Math.max(0,roomOutsideSignal(limited,propagationRoom,settings).rssi-ROOM_PROPAGATION.outsideLimit):outside.filter(p=>roomSignalAtPoint(limited,p,propagationRoom,settings)>=ROOM_PROPAGATION.outsideLimit).length;
          if(!choice || spill<choice.spill || (spill===choice.spill && (limited.txPower<choice.txPower || (limited.txPower===choice.txPower && clearance>choice.clearance)))) choice={...limited,spill,clearance};
        }
        if(!choice) continue;
        targets.forEach((p,i)=>{
          if(distance(p,beacon)<=beacon.radius+1e-7) counts[i]--;
          if(distance(p,choice)<=choice.radius+1e-7) counts[i]++;
        });
        Object.assign(beacon,choice);
      }
      for(let i=beacons.length-1;i>=0;i--){
        const covered=[];targets.forEach((p,j)=>{if(distance(p,beacons[i])<=beacons[i].radius+1e-7) covered.push(j);});
        if(covered.every(j=>counts[j]>1)){covered.forEach(j=>counts[j]--);beacons.splice(i,1);}
      }
      const uncovered=counts.filter(count=>!count).length;
      const outsideArea=settings.containOutside?0:outside.filter(p=>beacons.some(b=>roomSignalAtPoint(b,p,propagationRoom,settings)>=ROOM_PROPAGATION.outsideLimit)).length*outsideStep**2;
      // One classroom-area of predicted spill counts like one additional beacon.
      // Prefer the supported powers below −2 dBm; higher power must justify its cost.
      const powerPenalty=beacons.reduce((sum,b)=>sum+Math.max(0,(b.txPower+5)/3),0);
      const score=beacons.length+outsideArea/area+powerPenalty,totalPower=beacons.reduce((sum,b)=>sum+b.txPower,0);
      const outsideViolation=beacons.some(b=>roomOutsideSignal(b,propagationRoom,settings).limitExceeded)?1:0;
      if(!best || uncovered<best.uncovered || (uncovered===best.uncovered && (outsideViolation<best.outsideViolation || (outsideViolation===best.outsideViolation && (score<best.score-1e-7 || (Math.abs(score-best.score)<1e-7 && (beacons.length<best.beacons.length || (beacons.length===best.beacons.length && totalPower<best.totalPower)))))))) best={...room,beacons,uncovered,outsideArea,score,totalPower,outsideViolation};
    }
    let singleChoice;
    if(settings.containOutside){
      const positions=[{x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2},...base.cells];
      for(const position of positions){
        if(!validRoomBeaconPosition(base,position,settings.wallClearance))continue;
        const required=Math.max(...base.polygon.map(p=>distance(p,position)));
        const profile=profiles.find(p=>p.txPower<=-2&&p.radius+1e-7>=required);
        if(!profile)continue;
        const candidate={...position,...profile},outside=roomOutsideSignal(candidate,propagationRoom,settings);
        if(!singleChoice || Number(outside.limitExceeded)<singleChoice.violation || (Number(outside.limitExceeded)===singleChoice.violation&&(candidate.txPower<singleChoice.txPower || (candidate.txPower===singleChoice.txPower&&outside.rssi<singleChoice.spill))))singleChoice={...candidate,violation:Number(outside.limitExceeded),spill:outside.rssi};
      }
      if(singleChoice)best={...best,beacons:[singleChoice],uncovered:0,outsideViolation:singleChoice.violation};
      else singleChoice=null;
    }
    if(settings.containOutside && (!singleChoice&&(best.outsideViolation||best.beacons.length>3))){
      // shortcut: sampled placements with a three-beacon budget; report gaps and infeasible containment.
      let candidates=base.cells.filter(p=>validRoomBeaconPosition(base,p,settings.wallClearance)).map(p=>{
        const profile=profiles.filter(profile=>!roomOutsideSignal({...p,...profile},propagationRoom,settings).limitExceeded).at(-1);
        return profile?{...p,...profile}:null;
      }).filter(Boolean);
      if(!candidates.length)candidates=base.cells.filter(p=>validRoomBeaconPosition(base,p,settings.wallClearance)).map(p=>({...p,...profiles[0]}));
      candidates=candidates.map(b=>({...b,outsideRssi:roomOutsideSignal(b,propagationRoom,settings).rssi,covered:targets.map((p,i)=>(p.x-b.x)**2+(p.y-b.y)**2<=(b.radius+1e-7)**2?i:-1).filter(i=>i>=0)}));
      const reachableSet=new Set();
      for(const b of candidates) for(const i of b.covered) reachableSet.add(i);
      const reachable=[...reachableSet];
      const remaining=new Set(reachable),contained=[];
      // Stop at 95% of achievable coverage or the hard three-beacon cap.
      const gapBudget=Math.floor(reachable.length*.05);
      while(remaining.size>gapBudget && contained.length<3){
        let choice,gain=[];
        for(const candidate of candidates){
          const covered=candidate.covered.filter(i=>remaining.has(i));
          if(covered.length>gain.length || (covered.length===gain.length&&covered.length&&candidate.outsideRssi<choice.outsideRssi)){choice=candidate;gain=covered;}
        }
        if(!gain.length)break;
        const {covered,...beacon}=choice;
        contained.push(beacon);gain.forEach(i=>remaining.delete(i));
      }
      for(let i=contained.length-1;i>=0;i--){
        const other=contained.filter((_,j)=>j!==i);
        if(reachable.filter(k=>!other.some(b=>distance(targets[k],b)<=b.radius+1e-7)).length<=gapBudget) contained.splice(i,1);
      }
      best={...best,beacons:contained,uncovered:targets.filter(p=>!contained.some(b=>distance(p,b)<=b.radius+1e-7)).length};
    }
    let chosen=best.beacons,warning=best.warning;
    const override=project.roomSignalOverrides?.[base.id];
    if(override){
      if(override.geometry!==JSON.stringify([base.polygon,...base.polygon.holes]) || (!Array.isArray(override.beacons) || override.beacons.length>256)) warning='Saved beacon edits no longer match this classroom geometry. Reset its edits before applying a new configuration.';
      else chosen=override.beacons.map(b=>{
        const profile=profiles.find(p=>p.txPower===b.txPower);
        if(!profile || !Number.isFinite(b.interval) || b.interval<=0 || !Number.isFinite(b.x) || !Number.isFinite(b.y) || !pointInPolygon(b,base.polygon) || rings.some(ring=>ring.some((a,i)=>segmentProjection(b,a,ring[(i+1)%ring.length]).distance<settings.wallClearance-1e-7))) throw new Error(`Saved beacon configuration is invalid for ${base.name}. Restore automatic settings or review wall clearance.`);
        return {...b,...profile};
      });
    }
    chosen=chosen.map((b,i)=>({...b,id:b.id??`${base.id}-beacon-${i+1}`}));
    const chosenCounts=targets.map(p=>chosen.filter(b=>distance(p,b)<=b.radius+1e-7).length);
    for(const beacon of chosen){
      let required=0;
      targets.forEach((p,i)=>{const d=distance(p,beacon);if(chosenCounts[i]===1&&d<=beacon.radius+1e-7)required=Math.max(required,d);});
      const limited=limitOutsidePower(beacon,propagationRoom,settings,profiles,required);
      targets.forEach((p,i)=>{if(distance(p,beacon)<=beacon.radius+1e-7&&distance(p,limited)>limited.radius+1e-7)chosenCounts[i]--;});
      Object.assign(beacon,limited);
    }
    if(settings.containOutside && chosen.length>3){
      const remaining=new Set(targets.map((_,i)=>i)),limited=[];
      while(limited.length<3){
        let choice,gain=[];
        for(const b of chosen.filter(b=>!limited.includes(b))){
          const covered=[...remaining].filter(i=>distance(targets[i],b)<=b.radius+1e-7);
          if(!choice || (b.manual&&!choice.manual) || (!!b.manual===!!choice.manual&&covered.length>gain.length)){choice=b;gain=covered;}
        }
        limited.push(choice);gain.forEach(i=>remaining.delete(i));
      }
      chosen=limited;
      warning='Maximum 3 beacons per room applied to saved placements. Review retained configurations and coverage.';
    }
    if(settings.containOutside && !chosen.length && !warning) warning='No supported TX power can stay below −80 dBm outside this room in the assumed open-door scenario. No automatic beacon placed.';
    const autoRemoved=chosen.some(b=>b.added)?0:removeRedundantRoomBeacons(chosen,targets);
    const beacons=chosen.map(b=>{
      const wallDistance=Math.min(...rings.map(ring=>Math.min(...ring.map((a,i)=>segmentProjection(b,a,ring[(i+1)%ring.length]).distance))));
      const outside=roomOutsideSignal(b,propagationRoom,settings);
      return {...b,interval:b.interval??settings.interval,wallDistance,outsideRssi:outside.rssi,outsideConcreteRssi:outside.wallRssi,outsideDoorRssi:outside.doorRssi,outsideProbe:outside.point,outsideKind:outside.kind,doorKnown:outside.doorKnown,outsideLimitExceeded:outside.limitExceeded};
    });
    if(settings.containOutside && beacons.some(b=>b.outsideLimitExceeded)) warning=warning||'Best-effort placement: outside RSSI may reach −80 dBm or stronger with this configuration. Door positions or physical changes are needed to verify containment.';
    const uncovered=targets.filter(p=>!beacons.some(b=>distance(p,b)<=b.radius+1e-7)).length;
    const outsideArea=outside.filter(p=>beacons.some(b=>roomSignalAtPoint(b,p,propagationRoom,settings)>=ROOM_PROPAGATION.outsideLimit)).length*outsideStep**2;
    return {...best,doors:roomDoors,beacons,warning,uncovered,outsideArea,autoRemoved,outsideLimitExceeded:beacons.some(b=>b.outsideLimitExceeded),containmentInfeasible:settings.containOutside&&beacons.some(b=>b.outsideLimitExceeded),coverage:100*(1-uncovered/targets.length),cells:base.cells.map(p=>({...p,rssi:beacons.reduce((rssi,b)=>Math.max(rssi,signalAt(distance(p,b),{...settings,txPower:b.txPower})),-Infinity)}))};
  });
  return {...plans[0],settings,autoTxPower:true,radius:Math.max(0,...rooms.flatMap(r=>r.beacons.map(b=>b.radius))),rooms};
}

export function validRoomBeaconPosition(room,point,clearance){
  return Number.isFinite(point?.x) && Number.isFinite(point?.y) && pointInPolygon(point,room.polygon) && [room.polygon,...room.polygon.holes].every(ring=>ring.every((a,i)=>segmentProjection(point,a,ring[(i+1)%ring.length]).distance>=clearance-1e-7));
}

function removeRedundantRoomBeacons(beacons,targets){
  const covers=(p,b)=>Math.hypot(p.x-b.x,p.y-b.y)<=b.radius+1e-7;
  const counts=targets.map(p=>beacons.filter(b=>covers(p,b)).length);
  const coversUnion=b=>targets.every((p,i)=>!counts[i]||covers(p,b));
  const single=beacons.find(b=>b.manual&&coversUnion(b))||beacons.find(coversUnion);
  if(single&&beacons.length>1){const removed=beacons.length-1;beacons.splice(0,beacons.length,single);return removed;}
  let removed=0;
  for(let i=beacons.length-1;i>=0;i--){
    const covered=[];targets.forEach((p,j)=>{if(covers(p,beacons[i])) covered.push(j);});
    if(covered.every(j=>counts[j]>1)){covered.forEach(j=>counts[j]--);beacons.splice(i,1);removed++;}
  }
  return removed;
}

export function configureRoomBeacon(project,room,index,config){
  const adding=config?.add===true;
  if(adding && (!room?.beacons || room.beacons.length>=3)) throw new Error('Maximum 3 beacons per room.');
  if(!adding && !room?.beacons?.[index]) throw new Error('Select a classroom beacon first.');
  const moving=!!config?.position,deleting=config?.remove===true;
  if(config && !moving && !deleting && (!IW40_TX_POWERS.includes(config.txPower) || !Number.isFinite(config.interval) || config.interval<=0)) throw new Error('Select a supported TX power and a positive advertising interval.');
  const clearance=project.roomSignalSettings?.wallClearance??IW40_SETTINGS.wallClearance;
  if(moving && !validRoomBeaconPosition(room,config.position,clearance)) throw new Error(`Keep the beacon inside its classroom, at least ${clearance} m from walls and holes.`);
  const overrides={...project.roomSignalOverrides};
  const saved=overrides[room.id];
  if(saved && saved.geometry!==JSON.stringify([room.polygon,...room.polygon.holes])) throw new Error('Classroom geometry changed. Reset this classroom’s saved edits first.');
  const beacons=room.beacons.map(b=>({id:b.id,x:b.x,y:b.y,txPower:b.txPower,interval:b.interval,manual:!!b.manual,added:!!b.added,automaticX:b.automaticX??b.x,automaticY:b.automaticY??b.y,automaticTxPower:b.automaticTxPower??b.txPower,automaticInterval:b.automaticInterval??b.interval}));
  if(adding){
    const settings={...IW40_SETTINGS,...project.roomSignalSettings};
    let number=1;while(beacons.some(b=>b.id===`${room.id}-manual-${number}`))number++;
    beacons.push({id:`${room.id}-manual-${number}`,...config.position,txPower:settings.txPower,interval:settings.interval,manual:true,added:true});
  }
  else if(deleting) beacons.splice(index,1);
  else if(moving) beacons[index]={...beacons[index],x:config.position.x,y:config.position.y,manual:true};
  else if(!config && beacons[index].added) beacons.splice(index,1);
  else beacons[index]=config ? {...beacons[index],txPower:config.txPower,interval:config.interval,manual:true} : {...beacons[index],x:beacons[index].automaticX,y:beacons[index].automaticY,txPower:beacons[index].automaticTxPower,interval:beacons[index].automaticInterval,manual:false};
  const deleted=deleting || !!saved?.deleted;
  if(deleted || beacons.some(b=>b.manual)) overrides[room.id]={geometry:JSON.stringify([room.polygon,...room.polygon.holes]),beacons,deleted};
  else delete overrides[room.id];
  return {...project,roomSignalOverrides:overrides};
}

export function prepareRoomHeatmap(project){
  const {beaconModel,...savedSettings}=project.roomSignalSettings||{};
  return{...project,roomSignalSettings:{...IW40_SETTINGS,...savedSettings,...(beaconModel==='IW207'?{interval:IW40_SETTINGS.interval}:{}),enabled:true,autoTxPower:true,containOutside:true,margin:0},roomSignalOverrides:Object.fromEntries(Object.entries(project.roomSignalOverrides||{}).filter(([,override])=>!Array.isArray(override?.beacons)||override.beacons.length>0))};
}

export function generateRoomHeatmap(project){
  const next=prepareRoomHeatmap(project);
  const plan=planRoomSignal(next),beaconCount=plan.rooms.reduce((sum,room)=>sum+room.beacons.length,0);
  if(!beaconCount && !plan.rooms.some(room=>room.warning?.startsWith('No supported TX power'))) throw new Error('No classroom beacons could be placed. Check the classroom polygons, map dimensions and minimum wall clearance.');
  return {project:next,plan,beaconCount};
}
