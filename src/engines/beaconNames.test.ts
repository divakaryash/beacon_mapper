import{test}from'node:test';import assert from'node:assert/strict';
import{floorBeaconName,nameBeacons}from'../models/beaconNames.js';
import{beaconLabel}from'../models/beaconRules.js';
import{planRoomSignal,IW40_SETTINGS}from'./roomSignal.js';
import{beaconCsv}from'../models/deploymentExport.js';
test('beacon names use the actual floor and a zero-padded sequence',()=>{
 assert.equal(floorBeaconName(0,1),'0001');assert.equal(floorBeaconName(1,1),'1001');assert.equal(floorBeaconName(2,1),'2001');
 assert.equal(floorBeaconName(0,12),'0012');assert.equal(floorBeaconName(10,1),'10001');
 assert.throws(()=>floorBeaconName(0,0));
});
test('naming preserves internal IDs and counts independently on each floor',()=>{
 const source=[{id:'a',floorId:'floor-1'},{id:'b',floorId:'floor-2'},{id:'c',floorId:'floor-1'}];
 const named=nameBeacons(source,{graph:{nodes:[]}});assert.deepEqual(named.map(b=>b.name),['0001','1001','0002']);
 assert.deepEqual(named.map(b=>b.id),['a','b','c']);assert.equal(source[0].name,undefined);
 assert.equal(nameBeacons(source,{annotationFloor:'2'})[0].name,'2001');
});
test('room numbering continues across classrooms and avoids waypoint beacon names',()=>{
 const p={annotationFloor:'1',widthMeters:40,drawingWidthPixels:40,graph:{nodes:[]},objects:[{id:'a',type:'room',x:0,y:0,width:5,height:5},{id:'b',type:'room',x:10,y:0,width:5,height:5}],roomSignalSettings:{...IW40_SETTINGS,enabled:true,containOutside:true},beaconPlan:{beacons:[{id:'IW001',name:'1001'}]}};
 const rooms=planRoomSignal(p).rooms;
 assert.deepEqual(rooms.flatMap(r=>r.beacons.map(b=>b.name)),['1002','1003']);
 assert.equal(planRoomSignal({...p,annotationFloor:'0',beaconPlan:null}).rooms[0].beacons[0].name,'0001');
});
test('map labels and CSV preserve leading zeros while retaining legacy ID handling',()=>{
 assert.equal(beaconLabel({id:'IW001',name:'0001'}),'0001');assert.equal(beaconLabel('IW001'),'1');
 assert.match(beaconCsv([{id:'IW001',name:'0001'}]),/"id","name","floorId"/);
 assert.match(beaconCsv([{id:'IW001',name:'0001'}]),/"IW001","0001"/);
});
