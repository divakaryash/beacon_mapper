export function floorBeaconName(floor,sequence){
  if(!Number.isSafeInteger(Number(floor))||!Number.isSafeInteger(sequence)||sequence<1)throw new Error('Beacon names require an integer floor and positive sequence.');
  return `${Number(floor)}${String(sequence).padStart(3,'0')}`;
}
function beaconFloor(beacon,project){
  if(project.annotationFloor!==undefined&&project.annotationFloor!==null&&String(project.annotationFloor).trim()!==''&&Number.isSafeInteger(Number(project.annotationFloor)))return Number(project.annotationFloor);
  if(/^\d+$/.test(String(beacon.floorId)))return Number(beacon.floorId);
  const match=/^floor-(\d+)$/.exec(beacon.floorId||'');
  if(match)return Math.max(0,Number(match[1])-1);
  return Math.max(0,[...new Set((project.graph?.nodes||[]).map(n=>n.floorId))].indexOf(beacon.floorId));
}
export function nameBeacons(beacons,project,reserved=[]){
  const counts=new Map(),used=new Set(reserved.map(b=>b.name).filter(Boolean));
  return beacons.map(beacon=>{
    const floor=beaconFloor(beacon,project);let sequence=counts.get(floor)||0,name;
    do{name=floorBeaconName(floor,++sequence);}while(used.has(name));
    used.add(name);counts.set(floor,sequence);return {...beacon,name};
  });
}
export function nameRoomBeacons(result,project){
  const names=nameBeacons(result.rooms.flatMap(r=>r.beacons),project,project.beaconPlan?.beacons||[]);let index=0;
  return {...result,rooms:result.rooms.map(room=>({...room,beacons:room.beacons.map(()=>names[index++])}))};
}
