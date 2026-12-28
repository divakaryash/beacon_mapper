import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createManualAnnotationProject} from '../models/floorPlanOverlay.js';
import {annotatedBeaconPositions,moveAnnotatedBeacon} from '../models/beaconRules.js';
const floor={type:'Feature',id:'floor',properties:{type:'Corridor',level:0,isWalkable:true},geometry:{type:'Polygon',coordinates:[[[0,0],[.001,0],[.001,.001],[0,.001],[0,0]]]}};
const beacon={type:'Feature',id:'source-beacon',properties:{type:'Beacon',name:'0001',level:0},geometry:{type:'Point',coordinates:[.0005,.0005]}};
const make=(features=[floor,beacon])=>createManualAnnotationProject({},{mappingElements:features},'0');
test('annotated beacon movement persists locally without changing source annotations',()=>{
 const project=make(),before=annotatedBeaconPositions(project)[0];
 const moved=moveAnnotatedBeacon(project,before.sourceId,{x:before.x+5,y:before.y+3});
 const after=annotatedBeaconPositions(JSON.parse(JSON.stringify(moved)))[0];
 assert.ok(Math.abs(after.x-before.x-5)<1e-9);
 assert.ok(Math.abs(after.y-before.y-3)<1e-9);
 assert.equal(after.sourceId,before.sourceId);
 assert.equal(after.label,before.label);
 assert.equal(moved.annotationData,project.annotationData);
 assert.deepEqual(annotatedBeaconPositions(project)[0],before);
 const otherFloor={...moved,annotationFloor:'1',annotationData:{mappingElements:[floor,beacon].map(f=>({...f,properties:{...f.properties,level:1}}))}};
 assert.ok(Math.abs(annotatedBeaconPositions(otherFloor)[0].worldX-before.worldX)<1e-9);
});
test('annotated beacon movement retains locks and validates installation positions',()=>{
 const project=make(),before=annotatedBeaconPositions(project)[0];
 assert.throws(()=>moveAnnotatedBeacon(project,before.sourceId,{x:NaN,y:0}),/finite/);
 assert.throws(()=>moveAnnotatedBeacon(project,'missing',{x:10,y:10}),/Select/);
 assert.throws(()=>moveAnnotatedBeacon(project,before.sourceId,{x:-100,y:-100}),/valid installation/);
 assert.throws(()=>moveAnnotatedBeacon(make([floor,{...beacon,locked:true}]),before.sourceId,{x:before.x+5,y:before.y}),/Unlock/);
});
test('annotated waypoint beacons use the existing valid-route snapping',()=>{
 const path={type:'Feature',id:'path',properties:{level:0,lineCategory:'waypoint'},geometry:{type:'LineString',coordinates:[[.0001,.0005],[.0009,.0005]]}};
 const project=make([floor,beacon,path]),before=annotatedBeaconPositions(project)[0];
 const moved=moveAnnotatedBeacon(project,before.sourceId,{x:before.x+10,y:before.y+30});
 const after=annotatedBeaconPositions(moved)[0];
 assert.ok(Math.abs(after.y-before.y)<1e-7);
 assert.ok(after.x>before.x);
});
