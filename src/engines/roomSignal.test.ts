import {annotationLabelObjects,roomAnnotationShapes} from './roomAnnotationClusters.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {IW40_SETTINGS,IW40_CALIBRATION,roomOutsideSignal,roomSignalAtPoint,roomSignalGrid,roomSignalColor,signalRooms,measuredRssi,signalAt,configureRoomBeacon,generateRoomHeatmap,planRoomSignal} from './roomSignal.js';
import {pointInPolygon} from './floorGeometry.js';
const project={widthMeters:30,drawingWidthPixels:30,graph:{nodes:[]},objects:[{id:'class-a',name:'Class A',type:'room',x:0,y:0,width:20,height:10}],roomSignalSettings:{...IW40_SETTINGS,enabled:true,useMeasuredCalibration:false,autoTxPower:false,threshold:-74}};
test('IW40 calibration and TX adjustment',()=>{
  assert.equal(signalAt(3,{...IW40_SETTINGS,useMeasuredCalibration:false}),-62);
  assert.equal(signalAt(3,{...IW40_SETTINGS,useMeasuredCalibration:false,txPower:-11}),-65);
});
test('room placement includes corners and stays inside polygons including holes',()=>{
  const result=planRoomSignal(project),room=result.rooms[0];
  assert.ok(room.beacons.length>1);
  assert.equal(room.uncovered,0);
  for(const b of room.beacons) assert.ok(pointInPolygon(b,room.polygon));
  for(const p of room.polygon) assert.ok(room.beacons.some(b=>Math.hypot(p.x-b.x,p.y-b.y)<=result.radius));
  const hole=[{x:8,y:3},{x:12,y:3},{x:12,y:7},{x:8,y:7}];
  const withHole=planRoomSignal({...project,objects:[{...project.objects[0],holes:[hole]}]}).rooms[0];
  for(const b of withHole.beacons) assert.ok(!pointInPolygon(b,hole));
  assert.equal(planRoomSignal({...project,roomSignalSettings:{...project.roomSignalSettings,interval:100}}).rooms[0].beacons.length,room.beacons.length);
});
test('invalid calibration is rejected',()=>{
  assert.throws(()=>planRoomSignal({...project,widthMeters:0}),/Calibrate/);
  assert.throws(()=>planRoomSignal({...project,roomSignalSettings:{exponent:0}}),/valid signal/);
});
test('already imported API classroom polygons are used without drawing rooms again',()=>{
  const points=[{x:0,y:0},{x:12,y:0},{x:12,y:10},{x:0,y:10}];
  const hole=[{x:5,y:4},{x:7,y:4},{x:7,y:6},{x:5,y:6}];
  const apiProject={...project,annotationData:{features:[]},annotationFloor:'2',objects:[
    {id:'api-class',type:'nonWalkableArea',name:'Class 201',points,holes:[hole],floorId:'floor-1',origin:'reference',metadata:{sourceType:'Classroom',sourceId:'201'}},
    {id:'api-room',type:'walkableArea',name:'Room 202',points:points.map(p=>({...p,x:p.x+15})),metadata:{sourceType:'Room'}},
    {id:'api-wall',type:'nonWalkableArea',name:'Wall',points,metadata:{sourceType:'Wall'}},
    {id:'api-lift',type:'nonWalkableArea',name:'Lift',points,metadata:{sourceType:'Lift'}},
    {id:'api-corridor',type:'walkableArea',name:'Corridor',points,metadata:{sourceType:'Corridor'}}
  ]};
  const result=planRoomSignal(apiProject);
  assert.deepEqual(result.rooms.map(r=>r.name),['Class 201','Room 202']);
  assert.equal(result.rooms[0].polygon.holes.length,1);
  for(const b of result.rooms[0].beacons) assert.ok(!pointInPolygon(b,hole));
  assert.equal(result.rooms[0].uncovered,0);
});
test('API payload through the existing importer reaches the classroom heatmap',async()=>{
  const {createManualAnnotationProject}=await import('../models/floorPlanOverlay.js');
  const feature=(id,type,floor,x)=>({type:'Feature',id,properties:{type,name:id,floor},geometry:{type:'Polygon',coordinates:[[[x,0],[x+.0001,0],[x+.0001,.0001],[x,.0001],[x,0]]]}});
  const imported=createManualAnnotationProject({}, {features:[feature('Class 101','Classroom',0,0),feature('Other floor','Room',1,.0002)]},'0');
  const result=planRoomSignal({...imported,roomSignalSettings:{...IW40_SETTINGS,enabled:true,useMeasuredCalibration:false,autoTxPower:false}});
  assert.deepEqual(result.rooms.map(r=>r.name),['Class 101']);
  assert.ok(result.rooms[0].beacons.length>0);
  assert.equal(result.rooms[0].uncovered,0);
});
test('beacons keep metric clearance from outer walls and holes while corners remain coverage targets',()=>{
  const room={id:'large',name:'Large class',type:'room',x:0,y:0,width:30,height:40,holes:[[{x:12,y:15},{x:18,y:15},{x:18,y:25},{x:12,y:25}]]};
  const result=planRoomSignal({...project,objects:[room]}), planned=result.rooms[0];
  assert.ok(planned.beacons.length>1);
  assert.equal(planned.uncovered,0);
  for(const b of planned.beacons){
    assert.ok(b.x>=1.5 && b.x<=28.5 && b.y>=1.5 && b.y<=38.5);
    const dx=Math.max(12-b.x,0,b.x-18),dy=Math.max(15-b.y,0,b.y-25);
    assert.ok(Math.hypot(dx,dy)>=1.5);
  }
  for(const p of planned.polygon) assert.ok(planned.beacons.some(b=>Math.hypot(p.x-b.x,p.y-b.y)<=result.radius));
});
test('no clearance fit reports a gap instead of putting a beacon against a wall',()=>{
  const result=planRoomSignal({...project,objects:[{...project.objects[0],width:2}]}).rooms[0];
  assert.equal(result.beacons.length,0);
  assert.equal(result.coverage,0);
  assert.match(result.warning,/No placement fits/);
  assert.throws(()=>planRoomSignal({...project,roomSignalSettings:{wallClearance:0}}),/valid signal/);
});
test('wall clearance is configurable in metres at a non-unit drawing scale',()=>{
  const result=planRoomSignal({...project,widthMeters:60,roomSignalSettings:{wallClearance:3}}).rooms[0];
  assert.ok(result.beacons.length>0);
  for(const b of result.beacons) assert.ok(b.x>=3 && b.x<=37 && b.y>=3 && b.y<=17);
});
test('rectangular classrooms use an adaptive straight row instead of redundant corner placements',()=>{
  const small=planRoomSignal({...project,objects:[{...project.objects[0],width:12,height:8}]}).rooms[0];
  assert.equal(small.beacons.length,1);
  const result=planRoomSignal(project),room=result.rooms[0];
  assert.equal(room.beacons.length,2);
  assert.ok(room.beacons.every(b=>Math.abs(b.y-5)<1e-7));
  assert.equal(room.uncovered,0);
  const long=planRoomSignal({...project,objects:[{...project.objects[0],width:40}]}).rooms[0];
  assert.equal(long.beacons.length,4);
  assert.ok(long.beacons.every(b=>Math.abs(b.y-5)<1e-7));
  assert.equal(long.uncovered,0);
  const weaker=planRoomSignal({...project,roomSignalSettings:{...project.roomSignalSettings,txPower:-11}}).rooms[0];
  assert.ok(weaker.beacons.length>room.beacons.length);
});
test('straight rows follow rotated classroom walls and preserve wall clearance',()=>{
  const result=planRoomSignal({...project,objects:[{...project.objects[0],rotation:30}]}),room=result.rooms[0];
  assert.equal(room.uncovered,0);
  assert.equal(room.beacons.length,2);
  const [a,b]=room.beacons;
  assert.ok(Math.abs((b.y-a.y)/(b.x-a.x)-Math.tan(Math.PI/6))<1e-7);
  for(const p of room.beacons) assert.ok(pointInPolygon(p,room.polygon));
});
test('irregular rooms with holes have no removable beacon and retain sampled coverage',()=>{
  const result=planRoomSignal({...project,objects:[{...project.objects[0],width:30,height:25,holes:[[{x:12,y:8},{x:18,y:8},{x:18,y:17},{x:12,y:17}]]}]}),room=result.rooms[0];
  assert.equal(room.uncovered,0);
  const targets=[...room.cells,...room.polygon,...room.polygon.holes.flat()];
  for(let i=0;i<room.beacons.length;i++){
    assert.ok(targets.some(p=>room.beacons.every((b,j)=>j===i||Math.hypot(p.x-b.x,p.y-b.y)>result.radius+1e-7)),`beacon ${i} must supply unique coverage`);
  }
});
test('eight-log IW40 power calibration fits the observations without flattening power changes',()=>{
  assert.equal(IW40_CALIBRATION.reduce((n,row)=>n+row.samples,0),100);
  assert.ok(Math.abs(measuredRssi(-14)-(-71.41696472518457))<1e-8);
  assert.ok(Math.abs(measuredRssi(-11)-(-68.58776045939294))<1e-8);
  assert.ok(measuredRssi(-11)>measuredRssi(-14));
  assert.ok(measuredRssi(-5)>measuredRssi(-8));
  assert.ok(measuredRssi(4)>measuredRssi(2));
  assert.ok(Math.abs(IW40_CALIBRATION.reduce((sum,row)=>sum+row.samples*(row.median-row.fittedRssi),0))<1e-8);
  assert.ok(Math.abs(IW40_CALIBRATION.reduce((sum,row)=>sum+row.samples*row.txPower*(row.median-row.fittedRssi),0))<1e-8);
  for(let tx=-14;tx<8;tx+=.5) assert.ok(measuredRssi(tx)<measuredRssi(tx+.5));
  assert.throws(()=>measuredRssi(9),/−14 to \+8/);
  assert.throws(()=>measuredRssi(NaN),/−14 to \+8/);
});
test('measured calibration drives both signal and radius without fitting distance decay',()=>{
  const settings={...IW40_SETTINGS,enabled:true,txPower:2,autoTxPower:false};
  assert.equal(signalAt(3,settings),measuredRssi(2));
  assert.ok(Math.abs(signalAt(6,settings)-(measuredRssi(2)-30*Math.log10(2)))<1e-9);
  assert.equal(signalAt(3,{...settings,referenceRssi:-99,referenceDistance:10,referenceTxPower:-14}),measuredRssi(2));
  const plan=planRoomSignal({...project,roomSignalSettings:settings});
  assert.ok(Math.abs(signalAt(plan.radius,settings)-(settings.threshold+settings.margin))<1e-9);
  const low=planRoomSignal({...project,roomSignalSettings:{...settings,txPower:-14}});
  assert.ok(low.radius<plan.radius);
  assert.ok(low.rooms[0].beacons.length>=plan.rooms[0].beacons.length);
  assert.throws(()=>planRoomSignal({...project,roomSignalSettings:{...settings,txPower:9}}),/supported TX power/);
});
test('only supported hardware TX levels are accepted for planned and manual reference power',()=>{
  assert.throws(()=>planRoomSignal({...project,roomSignalSettings:{...project.roomSignalSettings,txPower:0}}),/supported TX power/);
  assert.throws(()=>planRoomSignal({...project,roomSignalSettings:{...project.roomSignalSettings,referenceTxPower:-12}}),/supported TX power/);
});
test('automatic planning chooses individual supported powers and covers an asymmetric classroom',()=>{
  const automatic={...project,roomSignalSettings:{...IW40_SETTINGS,enabled:true},objects:[{id:'asymmetric',name:'LR007',type:'room',points:[{x:0,y:0},{x:30,y:0},{x:30,y:10},{x:12,y:10},{x:12,y:22},{x:0,y:22}]}]};
  const plan=planRoomSignal(automatic),room=plan.rooms[0];
  assert.equal(plan.autoTxPower,true);
  assert.equal(room.uncovered,0);
  assert.equal(room.beacons.length,3);
  assert.ok(room.beacons.every(b=>IW40_CALIBRATION.some(p=>p.txPower===b.txPower)));
  assert.ok(room.beacons.some(b=>b.txPower>-14));
  const targets=[...room.cells,...room.polygon,...room.polygon.holes.flat()];
  for(const beacon of room.beacons){
    assert.ok([8,4,2,-2,-5,-8,-11,-14].includes(beacon.txPower));
    assert.ok(pointInPolygon(beacon,room.polygon));
    assert.ok(beacon.wallDistance>=1.5-1e-7);
    assert.ok(Number.isFinite(beacon.outsideRssi));
    assert.ok(Math.abs(signalAt(beacon.radius,{...plan.settings,txPower:beacon.txPower})-(plan.settings.threshold+plan.settings.margin))<1e-7);
  }
  for(const p of targets) assert.ok(room.beacons.some(b=>Math.hypot(p.x-b.x,p.y-b.y)<=b.radius+1e-7));
  for(const cell of room.cells.slice(0,20)) assert.equal(cell.rssi,Math.max(...room.beacons.map(b=>signalAt(Math.hypot(cell.x-b.x,cell.y-b.y),{...plan.settings,txPower:b.txPower}))));
  assert.ok(room.outsideArea>0,'clipping cannot hide predicted outside signal');
});
test('automatic TX ignores the former user power and avoids maximum power when unnecessary',()=>{
  const auto={...project,objects:[{...project.objects[0],width:5,height:5}],roomSignalSettings:{...IW40_SETTINGS,enabled:true,txPower:8}};
  const a=planRoomSignal(auto).rooms[0];
  const b=planRoomSignal({...auto,roomSignalSettings:{...auto.roomSignalSettings,txPower:-14}}).rooms[0];
  assert.deepEqual(a.beacons,b.beacons);
  assert.equal(a.beacons.length,1);
  assert.equal(a.beacons[0].txPower,-14);
});
test('automatic power preserves holes and reports rooms with no safe placement',()=>{
  const room={...project.objects[0],width:20,height:20,holes:[[{x:8,y:8},{x:12,y:8},{x:12,y:12},{x:8,y:12}]]};
  const plan=planRoomSignal({...project,objects:[room],roomSignalSettings:{...IW40_SETTINGS,enabled:true}}).rooms[0];
  assert.equal(plan.uncovered,0);
  for(const b of plan.beacons){assert.ok(pointInPolygon(b,plan.polygon));assert.ok(b.wallDistance>=1.5-1e-7);}
  const narrow=planRoomSignal({...project,objects:[{...room,width:2,height:10,holes:[]}],roomSignalSettings:{...IW40_SETTINGS,enabled:true}}).rooms[0];
  assert.equal(narrow.beacons.length,0);
  assert.equal(narrow.coverage,0);
  assert.match(narrow.warning,/No placement fits/);
});
test('automatic planning prefers below -2 dBm when a small additional beacon covers the classroom',()=>{
  const room=planRoomSignal({...project,objects:[{...project.objects[0],width:30}],roomSignalSettings:{...IW40_SETTINGS,enabled:true}}).rooms[0];
  assert.equal(room.uncovered,0);
  assert.equal(room.beacons.length,2);
  assert.ok(room.beacons.every(b=>b.txPower<-2));
});
test('manual beacon power and interval persist, resize its coverage and can return to automatic',()=>{
  const auto={...project,objects:[{...project.objects[0],width:30,height:10}],roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  const initial=planRoomSignal(auto).rooms[0];
  const edited=configureRoomBeacon(auto,initial,0,{txPower:-14,interval:1200});
  const reloaded=JSON.parse(JSON.stringify(edited));
  const room=planRoomSignal(reloaded).rooms[0];
  assert.equal(room.beacons.length,initial.beacons.length);
  assert.equal(room.beacons[0].manual,true);
  assert.equal(room.beacons[0].txPower,-14);
  assert.equal(room.beacons[0].interval,1200);
  assert.equal(room.beacons[0].x,initial.beacons[0].x);
  assert.equal(room.beacons[0].y,initial.beacons[0].y);
  assert.ok(room.beacons[0].radius<initial.beacons[0].radius);
  assert.ok(room.uncovered>0,'manual low power must reveal the new gaps');
  assert.ok(room.outsideArea<initial.outsideArea);
  const restored=configureRoomBeacon(reloaded,room,0,null);
  assert.equal(Object.keys(restored.roomSignalOverrides).length,0);
  assert.deepEqual(planRoomSignal(restored).rooms[0].beacons,initial.beacons);
});
test('resetting one manual beacon preserves other beacon edits and stable positions',()=>{
  let p={...project,objects:[{...project.objects[0],width:20,height:20}],roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  let room=planRoomSignal(p).rooms[0];
  const original=room.beacons.map(b=>({x:b.x,y:b.y,txPower:b.txPower}));
  p=configureRoomBeacon(p,room,0,{txPower:-11,interval:1000});
  room=planRoomSignal(p).rooms[0];
  p=configureRoomBeacon(p,room,1,{txPower:-5,interval:600});
  room=planRoomSignal(p).rooms[0];
  p=configureRoomBeacon(p,room,0,null);
  room=planRoomSignal(p).rooms[0];
  assert.equal(room.beacons[0].manual,false);
  assert.equal(room.beacons[0].txPower,original[0].txPower);
  assert.equal(room.beacons[1].manual,true);
  assert.equal(room.beacons[1].txPower,-5);
  assert.equal(room.beacons[1].interval,600);
  assert.deepEqual(room.beacons.map(b=>({x:b.x,y:b.y})),original.map(b=>({x:b.x,y:b.y})));
});
test('manual config rejects unsupported power or invalid intervals and does not follow changed geometry',()=>{
  const auto={...project,roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  const room=planRoomSignal(auto).rooms[0];
  for(const config of [{txPower:0,interval:800},{txPower:-8,interval:0},{txPower:-8,interval:NaN}]) assert.throws(()=>configureRoomBeacon(auto,room,0,config),/supported TX power/);
  const edited=configureRoomBeacon(auto,room,0,{txPower:-14,interval:1200});
  const changed=planRoomSignal({...edited,objects:[{...auto.objects[0],width:25}]}).rooms[0];
  assert.match(changed.warning,/no longer match/);
  assert.ok(changed.beacons.every(b=>!b.manual));
});
test('moving a selected beacon persists its position and reset restores its automatic position',()=>{
  const p={...project,roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  const before=planRoomSignal(p).rooms[0];
  const updated=configureRoomBeacon(p,before,0,{position:{x:4,y:5}});
  const after=planRoomSignal(JSON.parse(JSON.stringify(updated))).rooms[0];
  const moved=after.beacons.find(b=>b.id===before.beacons[0].id);
  assert.ok(moved);
  assert.equal(moved.x,4);
  assert.equal(moved.y,5);
  assert.equal(moved.txPower,before.beacons[0].txPower);
  assert.equal(moved.manual,true);
  const reset=configureRoomBeacon(updated,after,after.beacons.indexOf(moved),null);
  assert.deepEqual(planRoomSignal(reset).rooms[0].beacons,before.beacons);
  for(const position of [{x:0,y:5},{x:-1,y:5},{x:NaN,y:5}]) assert.throws(()=>configureRoomBeacon(p,before,0,{position}),/at least 1.5 m/);
});
test('deleting beacons persists without automatic regeneration, including deleting the last beacon',()=>{
  const p={...project,objects:[{...project.objects[0],width:5,height:5}],roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  const before=planRoomSignal(p).rooms[0];
  assert.equal(before.beacons.length,1);
  const edited=configureRoomBeacon(p,before,0,{remove:true});
  const after=planRoomSignal(JSON.parse(JSON.stringify(edited))).rooms[0];
  assert.equal(after.beacons.length,0);
  assert.equal(after.coverage,0);
  assert.ok(after.uncovered>0);
  assert.equal(edited.roomSignalOverrides[before.id].deleted,true);
  assert.equal(planRoomSignal({...edited,roomSignalOverrides:{}}).rooms[0].beacons.length,1);
});
test('overlap cleanup after movement removes redundancy without adding coverage gaps or changing survivor IDs',()=>{
  const p={...project,objects:[{...project.objects[0],width:20,height:20}],roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  const before=planRoomSignal(p).rooms[0];
  const edited=configureRoomBeacon(p,before,1,{position:{x:before.beacons[0].x,y:before.beacons[0].y}});
  const after=planRoomSignal(edited).rooms[0];
  const targets=[...before.cells,...before.polygon,...before.polygon.holes.flat()];
  const expectedGaps=targets.filter(point=>!edited.roomSignalOverrides[before.id].beacons.some(b=>Math.hypot(point.x-b.x,point.y-b.y)<=before.beacons[0].radius+1e-7)).length;
  assert.equal(after.autoRemoved,1);
  assert.equal(after.beacons.length,2);
  assert.equal(after.uncovered,expectedGaps);
  assert.ok(after.beacons.every(b=>before.beacons.some(original=>original.id===b.id)));
  assert.ok(after.beacons.some(b=>b.id===before.beacons[2].id));
  assert.equal(planRoomSignal(JSON.parse(JSON.stringify(edited))).rooms[0].beacons.length,2);
  assert.equal(before.autoRemoved,0,'partial circle overlap does not justify deleting useful beacons');
});
test('two redundant overlapping beacons are automatically removed while one keeps full coverage',()=>{
  const p={...project,objects:[{...project.objects[0],width:5,height:5}],roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  const before=planRoomSignal(p).rooms[0];
  const edited=configureRoomBeacon(p,before,0,{txPower:-8,interval:800});
  const override=edited.roomSignalOverrides[before.id],b=override.beacons[0];
  override.beacons.push({...b,id:'duplicate-2'},{...b,id:'duplicate-3'});
  const after=planRoomSignal(edited).rooms[0];
  assert.equal(after.autoRemoved,2);
  assert.equal(after.beacons.length,1);
  assert.equal(after.coverage,100);
});
test('beacon moves cannot enter polygon holes or their wall-clearance bands',()=>{
  const p={...project,objects:[{...project.objects[0],width:20,height:20,holes:[[{x:8,y:8},{x:12,y:8},{x:12,y:12},{x:8,y:12}]]}],roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  const room=planRoomSignal(p).rooms[0];
  for(const position of [{x:10,y:10},{x:7,y:10}]) assert.throws(()=>configureRoomBeacon(p,room,0,{position}),/inside its classroom/);
});
test('safety margin is zero by default and older saved margins cannot silently change coverage',()=>{
  assert.equal(IW40_SETTINGS.margin,0);
  const plan=planRoomSignal({...project,roomSignalSettings:{...project.roomSignalSettings,margin:6}});
  assert.equal(plan.settings.margin,0);
  assert.ok(Math.abs(signalAt(plan.radius,plan.settings)-plan.settings.threshold)<1e-9);
  const automatic=planRoomSignal({...project,roomSignalSettings:{...IW40_SETTINGS,enabled:true,margin:12}});
  assert.equal(automatic.settings.margin,0);
  for(const b of automatic.rooms[0].beacons) assert.ok(Math.abs(signalAt(b.radius,{...automatic.settings,txPower:b.txPower})-automatic.settings.threshold)<1e-9);
});

test('generate heatmap enables the overlay and restores rooms with all beacons deleted',()=>{
  const p={...project,objects:[{...project.objects[0],width:14,height:14}],roomSignalSettings:{...IW40_SETTINGS,enabled:false}};
  const generated=generateRoomHeatmap(p);
  assert.ok(generated.beaconCount>0);
  assert.equal(generated.project.roomSignalSettings.enabled,true);
  const room=generated.plan.rooms[0];
  const deleted=configureRoomBeacon(generated.project,room,0,{remove:true});
  deleted.roomSignalOverrides[room.id].beacons=[];
  assert.equal(planRoomSignal(deleted).rooms[0].beacons.length,0);
  const regenerated=generateRoomHeatmap(deleted);
  assert.equal(regenerated.beaconCount,generated.beaconCount);
  assert.equal(Object.keys(regenerated.project.roomSignalOverrides).length,0);
});
test('generate heatmap preserves existing non-empty beacon edits and reports invalid placement',()=>{
  const p={...project,objects:[{...project.objects[0],width:20,height:20}],roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  const room=generateRoomHeatmap(p).plan.rooms[0];
  const edited=configureRoomBeacon(p,room,0,{txPower:-14,interval:1200});
  const generated=generateRoomHeatmap(edited);
  assert.deepEqual(generated.project.roomSignalOverrides,edited.roomSignalOverrides,'preserve existing edit data');
  assert.equal(generated.plan.rooms[0].beacons[0].interval,1200);
  assert.throws(()=>generateRoomHeatmap({...p,objects:[{...p.objects[0],width:2}]}),/No classroom beacons/);
  assert.throws(()=>generateRoomHeatmap({...p,objects:[]}),/Load floor annotations/);
});

test('editing TX from -14 to -11 changes beacon radius and RSSI, and every supported power has a distinct radius',()=>{
  let p={...project,objects:[{...project.objects[0],width:5,height:5}],roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  let room=planRoomSignal(p).rooms[0];
  let previousRadius=0;
  for(const profile of IW40_CALIBRATION){
    p=configureRoomBeacon(p,room,0,{txPower:profile.txPower,interval:800});
    room=planRoomSignal(p).rooms[0];
    assert.equal(room.beacons.length,1);
    assert.ok(room.beacons[0].radius>previousRadius);
    assert.equal(room.beacons[0].txPower,profile.txPower);
    previousRadius=room.beacons[0].radius;
  }
  p=configureRoomBeacon(p,room,0,{txPower:-14,interval:800});
  const low=planRoomSignal(p).rooms[0];
  p=configureRoomBeacon(p,low,0,{txPower:-11,interval:800});
  const high=planRoomSignal(p).rooms[0];
  assert.equal(high.beacons[0].id,low.beacons[0].id);
  assert.equal(high.beacons[0].x,low.beacons[0].x);
  assert.equal(high.beacons[0].y,low.beacons[0].y);
  assert.ok(high.beacons[0].radius/low.beacons[0].radius>1.2);
  assert.ok(high.beacons[0].radius/low.beacons[0].radius<1.3);
  assert.ok(high.beacons[0].outsideRssi>low.beacons[0].outsideRssi);
});

test('heatmap uses source room types and excludes kitchens, washrooms and generic polygons',()=>{
  const points=[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}];
  const object=(id,sourceType,type='nonWalkableArea')=>({id,name:id,type,points,metadata:{sourceType}});
  const objects=[
    object('Class 1','Room'),object('Class 2','Classroom'),object('Class 3','Lecture Room'),
    object('Kitchen Area','Kitchen','room'),object('Dish Wash Area','Store','room'),
    object('Washroom','Washroom','room'),object('Male washroom','Male Washroom'),
    object('Classroom named incorrectly','Non Walkable'),object('Shop','Outlet','room'),
    object('Office','Office'),object('Ward','Ward'),object('Room point','Room','poi'),
    {id:'generic',type:'polygon',name:'Classroom',points}
  ];
  assert.deepEqual(signalRooms({...project,objects}).map(o=>o.id),['Class 1','Class 2','Class 3']);
  assert.equal(signalRooms({...project,objects:[{...project.objects[0],name:'Drawn room'}]}).length,1);
});
test('API Room labels cannot make kitchens and dish-wash areas eligible classrooms',async()=>{
  const {createManualAnnotationProject}=await import('../models/floorPlanOverlay.js');
  const feature=(id,type,x)=>({type:'Feature',id,properties:{type,name:id,floor:0},geometry:{type:'Polygon',coordinates:[[[x,0],[x+.0001,0],[x+.0001,.0001],[x,.0001],[x,0]]]}});
  const imported=createManualAnnotationProject({},{features:[feature('Class 101','Room',0),feature('Kitchen Area','Room',.0002),feature('Dish Wash Area','Room',.0004),feature('Washroom','Room',.0006)]},'0');
  const plan=planRoomSignal({...imported,roomSignalSettings:{...IW40_SETTINGS,enabled:true}});
  assert.deepEqual(plan.rooms.map(r=>r.name),['Class 101']);
});

test('room-type service areas are excluded by name regardless of case or separators',()=>{
  const names=['Kitchen Area','DISH WASH AREA','Dish Washing Area','dish-wash area','Dish_Wash_Area','KitchenArea','Wash Room','Male Washroom','Restroom','Bathroom','Toilet'];
  const objects=names.map((name,i)=>({...project.objects[0],id:`service-${i}`,name,metadata:{sourceType:'Room'}}));
  objects.push({...project.objects[0],id:'class',name:'LR012',metadata:{sourceType:'Room'}});
  assert.deepEqual(signalRooms({...project,objects}).map(o=>o.id),['class']);
  const p={...project,objects,roomSignalSettings:{...IW40_SETTINGS,enabled:true},roomSignalOverrides:{'service-0':{beacons:[{x:5,y:5,txPower:-8,interval:800}],deleted:false}}};
  assert.deepEqual(generateRoomHeatmap(p).plan.rooms.map(r=>r.id),['class']);
});

test('1 m heatmap grid combines overlapping room tiles once using strongest same-floor RSSI',()=>{
  const polygon=(x,y,width,height)=>[{x,y},{x:x+width,y},{x:x+width,y:y+height},{x,y:y+height}];
  const a={id:'a',x:.5,y:.5,txPower:-14},b={id:'b',x:3.5,y:.5,txPower:-11};
  const result={settings:{...IW40_SETTINGS},rooms:[
    {id:'room-a',floorId:'f1',polygon:polygon(0,0,2.4,2.2),beacons:[a]},
    {id:'room-b',floorId:'f1',polygon:polygon(2,0,2,2),beacons:[b]},
    {id:'far-room',floorId:'f1',polygon:polygon(12,0,1,1),beacons:[]},
    {id:'other-floor',floorId:'f2',polygon:polygon(0,0,1,1),beacons:[{id:'upstairs',x:.5,y:.5,txPower:8}]}
  ]};
  const grid=roomSignalGrid(result,'f1');
  assert.equal(grid.cellSize,1);
  assert.equal(grid.cells.length,12);
  assert.equal(new Set(grid.cells.map(c=>`${c.column}:${c.row}`)).size,grid.cells.length);
  for(const c of grid.cells){
    assert.ok(Number.isInteger(c.column)&&Number.isInteger(c.row));
    assert.equal(c.x,c.column+.5);assert.equal(c.y,c.row+.5);
    assert.equal(c.rssi,Math.max(...[a,b].map(beacon=>signalAt(Math.hypot(c.x-beacon.x,c.y-beacon.y),{...result.settings,txPower:beacon.txPower}))));
  }
  const far=grid.cells.find(c=>c.column===12);
  assert.ok(Number.isFinite(far.rssi)&&far.rssi<-80,'weak cells remain filled beyond the beacon coverage threshold');
  const moved=roomSignalGrid(result,'f1',{roomId:'room-a',id:'a',x:20,y:.5});
  assert.ok(moved.cells.find(c=>c.column===0&&c.row===0).rssi<grid.cells.find(c=>c.column===0&&c.row===0).rssi);
  assert.equal(a.x,.5,'drag preview must not mutate saved beacon positions');
  assert.deepEqual(roomSignalGrid(result,'missing-floor').cells,[]);
});
test('grid covers partial boundary tiles, negative coordinates, and rooms without beacons',()=>{
  const result={settings:{...IW40_SETTINGS},rooms:[{id:'small',floorId:'f',polygon:[{x:-.2,y:-.2},{x:.2,y:-.2},{x:.2,y:.2},{x:-.2,y:.2}],beacons:[]}]};
  const grid=roomSignalGrid(result,'f');
  assert.equal(grid.cells.length,4,'boundary tiles are drawn and clipped instead of dropping tiles with centres outside the room');
  assert.ok(grid.cells.every(c=>c.rssi===-Infinity));
  assert.equal(roomSignalColor(-Infinity),'#e2e8f0');
});
test('RSSI colours interpolate continuously and clamp weak and strong signals',()=>{
  assert.equal(roomSignalColor(-80),'rgb(37,99,235)');
  assert.equal(roomSignalColor(-77.5),'rgb(36,155,237)');
  assert.equal(roomSignalColor(-20),roomSignalColor(-45));
  assert.equal(roomSignalColor(-120),roomSignalColor(-100));
  assert.notEqual(roomSignalColor(-81),roomSignalColor(-80));
});

test('outside estimates distinguish concrete from an open door and include the -80 threshold',()=>{
  const room={polygon:[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}],doors:[{x:5,y:0}]};
  const beacon={x:5,y:5,txPower:-8},settings={...IW40_SETTINGS,useMeasuredCalibration:false,referenceDistance:5.5,referenceRssi:-80,referenceTxPower:-8};
  const outside=roomOutsideSignal(beacon,room,settings);
  assert.equal(outside.wallRssi,-92);
  assert.equal(outside.doorRssi,-80);
  assert.equal(outside.limitExceeded,true);
  assert.equal(outside.doorKnown,true);
  assert.equal(outside.point.y,-.5);
  const unknown=roomOutsideSignal(beacon,{...room,doors:[]},settings);
  assert.equal(unknown.doorKnown,false);
  assert.equal(unknown.rssi,-80);
  assert.equal(roomOutsideSignal({...beacon,txPower:-11},room,settings).limitExceeded,false);
  const target={x:10.5,y:5};
  const direct=signalAt(5.5,settings);
  assert.ok(roomSignalAtPoint(beacon,target,room,settings)<direct);
  assert.equal(roomSignalAtPoint(beacon,target,{...room,doors:[]},settings),direct);
  assert.equal(roomSignalAtPoint(beacon,{x:6,y:5},room,settings),signalAt(1,settings));
});
test('outside tuning retains indoor coverage and reports unresolved leakage without overwriting manual TX',()=>{
  const p={...project,roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  const room=planRoomSignal(p).rooms[0];
  assert.equal(room.uncovered,0);
  assert.ok(room.beacons.every(b=>Number.isFinite(b.outsideConcreteRssi)&&Number.isFinite(b.outsideDoorRssi)&&!b.doorKnown));
  assert.equal(room.outsideLimitExceeded,room.beacons.some(b=>b.outsideRssi>=-80));
  const edited=configureRoomBeacon(p,room,0,{txPower:8,interval:800});
  const manual=planRoomSignal(edited).rooms[0].beacons.find(b=>b.id===room.beacons[0].id);
  assert.equal(manual.txPower,8);
  assert.equal(manual.outsideLimitExceeded,true);
});

test('API door points are associated with room boundaries without inventing missing doors',async()=>{
  const {createManualAnnotationProject}=await import('../models/floorPlanOverlay.js');
  const room={type:'Feature',id:'class',properties:{type:'Room',name:'LR007',floor:0},geometry:{type:'Polygon',coordinates:[[[0,0],[.0001,0],[.0001,.0001],[0,.0001],[0,0]]]}};
  const door={type:'Feature',id:'door',properties:{type:'Door',floor:0,associatedPolygons:['class']},geometry:{type:'Point',coordinates:[.00005,0]}};
  const imported=createManualAnnotationProject({},{features:[room,door]},'0');
  const p={...imported,roomSignalSettings:{...IW40_SETTINGS,enabled:true}};
  const result=planRoomSignal(p).rooms[0];
  assert.equal(result.doors.length,1);
  assert.ok(result.beacons.every(b=>b.doorKnown));
  const missing=planRoomSignal({...p,annotationData:{features:[room]}}).rooms[0];
  assert.equal(missing.doors.length,0);
  assert.ok(missing.beacons.every(b=>!b.doorKnown));
  assert.throws(()=>planRoomSignal({...p,annotationData:{features:[room,{...door,geometry:{type:'Point',coordinates:[NaN,0]}}]}}),/Door annotation/);
});

test('containment replans leaking automatic placements inward and exposes coverage tradeoffs',()=>{
  const p={...project,objects:[{...project.objects[0],width:20,height:20}],roomSignalSettings:{...IW40_SETTINGS,enabled:true,containOutside:true}};
  const room=planRoomSignal(p).rooms[0];
  assert.ok(room.beacons.length>0);
  assert.ok(room.beacons.every(b=>b.outsideRssi<-80));
  assert.equal(room.outsideLimitExceeded,false);
  assert.ok(room.uncovered>0,'unknown door anywhere means some perimeter coverage is infeasible');
  for(const b of room.beacons)assert.ok(b.wallDistance>5);
  const tiny=planRoomSignal({...p,objects:[{...p.objects[0],width:5,height:5}]}).rooms[0];
  assert.equal(tiny.beacons.length,1);
  assert.match(tiny.warning,/Best-effort/);
  assert.equal(tiny.containmentInfeasible,true);
  assert.equal(tiny.coverage,100);
  assert.equal(generateRoomHeatmap({...p,objects:[{...p.objects[0],width:5,height:5}]}).beaconCount,1);
});

test('containment respects the three-beacon budget and selects supported TX powers',()=>{
  const room=planRoomSignal({...project,objects:[{...project.objects[0],width:20,height:40}],roomSignalSettings:{...IW40_SETTINGS,enabled:true,containOutside:true}}).rooms[0];
  assert.ok(room.beacons.length<=3,'the user requires a hard cap of three');
  assert.ok(room.coverage>50&&room.coverage<100,'report honest gaps under the three-beacon budget');
  assert.ok(room.beacons.every(b=>IW40_CALIBRATION.some(p=>p.txPower===b.txPower)));
  assert.ok(room.beacons.some(b=>b.txPower>-14));
  assert.ok(room.beacons.every(b=>b.outsideRssi<-80));
  assert.ok(room.beacons.every(b=>b.txPower<=-2));
});

test('every eligible room gets a placement and outside conflicts remain flagged',()=>{
  const objects=[{...project.objects[0],id:'large',width:20,height:40},{...project.objects[0],id:'small',x:25,width:5,height:5},{...project.objects[0],id:'kitchen',name:'Kitchen Area',x:35,width:5,height:5}];
  const generated=generateRoomHeatmap({...project,objects});
  assert.deepEqual(generated.plan.rooms.map(r=>r.id),['large','small']);
  assert.ok(generated.plan.rooms[0].beacons.length>0);
  for(const room of generated.plan.rooms)assert.ok(room.beacons.length>=1&&room.beacons.length<=3);
  assert.equal(generated.plan.rooms[1].containmentInfeasible,true);
  assert.match(generated.plan.rooms[1].warning,/Best-effort/);
});

test('worker computes a single shared plan and floor grid without mutating its inputs',async()=>{
  const {computeRoomSignal}=await import('./roomSignalWorker.js');
  const p={...project,roomSignalSettings:{...IW40_SETTINGS,enabled:true,containOutside:true}};
  const before=JSON.stringify(p);
  const output=computeRoomSignal(structuredClone(p));
  assert.equal(JSON.stringify(p),before);
  assert.equal(output.result.rooms.length,1);
  assert.deepEqual(output.grids['floor-1'],roomSignalGrid(output.result,'floor-1'));
  assert.ok(output.result.rooms[0].beacons.length<=3);
  assert.throws(()=>computeRoomSignal({...p,widthMeters:0}),/Calibrate/);
});

test('saved settings from the reverted profile load using the previous IW40 model',()=>{
  const settings={...IW40_SETTINGS,enabled:true};
  const expected=planRoomSignal({...project,roomSignalSettings:settings});
  const restored=planRoomSignal({...project,roomSignalSettings:{...settings,beaconModel:'IW207',interval:1300}});
  assert.deepEqual(restored,expected);
});

test('one sufficient -8 dBm beacon wins without hiding an outside-signal conflict',()=>{
  const p={...project,objects:[{...project.objects[0],width:12,height:12}],roomSignalSettings:{...IW40_SETTINGS,enabled:true,containOutside:true}};
  const room=planRoomSignal(p).rooms[0];
  assert.equal(room.beacons.length,1);
  assert.equal(room.beacons[0].txPower,-8);
  assert.equal(room.coverage,100);
  assert.equal(room.outsideLimitExceeded,true);
  assert.match(room.warning,/Best-effort/);
});
test('a manually boosted beacon is retained and redundant weaker ones are removed',()=>{
  const p={...project,objects:[{...project.objects[0],width:12,height:12}],roomSignalSettings:{...IW40_SETTINGS,enabled:true,containOutside:true}};
  const room=planRoomSignal(p).rooms[0],central=room.beacons[0];
  const snapshot={...room,beacons:[{...central,id:'left',x:4,y:6,txPower:-11},{...central,id:'right',x:8,y:6,txPower:-11},{...central,id:'edited',x:6,y:6,txPower:-11}]};
  const edited=configureRoomBeacon(p,snapshot,2,{txPower:-8,interval:800});
  const after=planRoomSignal(edited).rooms[0];
  assert.equal(after.beacons.length,1);
  assert.equal(after.beacons[0].id,'edited');
  assert.equal(after.beacons[0].txPower,-8);
  assert.equal(after.beacons[0].manual,true);
  assert.equal(after.autoRemoved,2);
  assert.equal(after.uncovered,0);
  assert.equal(after.outsideLimitExceeded,true);
  assert.equal(edited.roomSignalOverrides[room.id].beacons.length,3);
});

test('strict containment checks the boundary rather than a point half a metre outside',()=>{
  const polygon=[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}];
  const room={polygon,doors:[{x:5,y:0}]},beacon={x:5,y:5,txPower:-8};
  const settings={...IW40_SETTINGS,useMeasuredCalibration:false,referenceDistance:5,referenceTxPower:-8,referenceRssi:-80};
  assert.equal(roomOutsideSignal(beacon,room,settings).limitExceeded,false,'0.5 m probe misses the stronger boundary signal');
  const boundary=roomOutsideSignal(beacon,room,{...settings,containOutside:true});
  assert.equal(boundary.rssi,-80);
  assert.equal(boundary.limitExceeded,true,'exactly -80 is rejected outside');
});

test('background worker plans every differently sized classroom instead of only the largest',async()=>{
  const {computeRoomSignal}=await import('./roomSignalWorker.js');
  const sizes=[[5,5],[8,10],[12,12],[20,40]];
  const p={...project,objects:sizes.map(([width,height],i)=>({...project.objects[0],id:`class-${i}`,name:`LR${i}`,x:i*30,width,height})),roomSignalSettings:{...IW40_SETTINGS,enabled:true,containOutside:true}};
  const {result}=computeRoomSignal(p);
  assert.equal(result.rooms.length,4);
  for(const room of result.rooms){assert.ok(room.beacons.length>=1&&room.beacons.length<=3);assert.ok(room.beacons.every(b=>pointInPolygon(b,room.polygon)));}
  assert.ok(result.rooms.slice(0,3).every(room=>room.beacons.length===1));
});

 test('room beacons can be added, persist through planning and enforce placement limits',()=>{
  const p={...project,roomSignalSettings:{...project.roomSignalSettings,autoTxPower:true,containOutside:true}};
  const room={...planRoomSignal(p).rooms[0],beacons:[]};
  const edited=configureRoomBeacon(p,room,null,{add:true,position:{x:4,y:5}});
  const restored=planRoomSignal(JSON.parse(JSON.stringify(edited))).rooms[0];
  assert.equal(restored.beacons.length,1);
  assert.equal(restored.beacons[0].x,4);
  assert.equal(restored.beacons[0].manual,true);
  assert.throws(()=>configureRoomBeacon(p,room,null,{add:true,position:{x:0,y:5}}),/inside its classroom/);
  assert.throws(()=>configureRoomBeacon(p,{...room,beacons:Array(3).fill(restored.beacons[0])},null,{add:true,position:{x:4,y:5}}),/Maximum 3/);
  const deleted=configureRoomBeacon(edited,restored,0,{remove:true});
  assert.equal(planRoomSignal(deleted).rooms[0].beacons.length,0);
  const labels=p=>roomAnnotationShapes(annotationLabelObjects(p.objects));
  assert.deepEqual(labels(deleted),labels(p),'deleting the final heatmap beacon retains the room name and polygon label');
  assert.equal(labels(deleted)[0].name,'Class A');
 });
