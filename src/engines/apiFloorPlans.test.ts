import {normalizeProject} from '../models/drawing.js';
import {outletNamesByFeature} from '../models/outletNames.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeFloorConfigs,preferredFloor,floorLabel,apiFloorImage,alignApiFloorImage} from '../models/apiFloorPlans.js';
import {annotationFloors} from '../models/annotatedFloor.js';
import {createManualAnnotationProject} from '../models/floorPlanOverlay.js';
import {iwayFloorConfigs} from '../models/iwayApi.js';
const id='680350a8f5cf00e849db92af';
const feature=(floor)=>({type:'Feature',id:`r${floor}`,properties:{type:'Room',name:`AC01-LR-${floor}01`,level:floor},geometry:{type:'Polygon',coordinates:[[[0,0],[.001,0],[.001,.002],[0,.002],[0,0]]]}});
test('floors sort numerically and prefer level zero instead of response order',()=>{
  const {floors}=annotationFloors({features:[feature(7),feature(1),feature(0),feature(-1),feature(10)]});
  assert.deepEqual(floors,['-1','0','1','7','10']);assert.equal(preferredFloor(floors),'0');
  assert.equal(preferredFloor(['1','2'],[{floorNumber:2,floorName:'Ground'}]),'2');
  assert.equal(preferredFloor(['1','7']),'1');
});
test('configs are scoped to the building, sorted, and preserve zero and floor names',()=>{
  const rows=[{building_ID:id,level:7,floorName:'Seventh'},{buildingId:'other',floorNumber:0},{buildingId:id,floorNumber:0,level:0,floorName:'Ground'},{buildingId:id,level:1}];
  const configs=normalizeFloorConfigs(rows,id);assert.deepEqual(configs.map(c=>c.floorNumber),[0,1,7]);
  assert.equal(floorLabel('0',configs),'Ground · Floor 0');
  assert.throws(()=>normalizeFloorConfigs({},id),/Invalid/);
  assert.throws(()=>normalizeFloorConfigs([{buildingId:id,floorNumber:0,level:7}],id),/conflicting/);
});
const refs=[{lat:0,lng:0},{lat:0,lng:1},{lat:2,lng:1},{lat:2,lng:0}].map(globalRef=>({globalRef}));
const config={floorNumber:0,floorName:'Ground',floorplan:'floor image.webp',breadth:'100',length:'200',coordinates:refs};
const project={annotationFloor:'0',drawingWidthPixels:100,drawingHeightPixels:200,annotationAlignment:{origin:[0,0],geoToNormalizedPdf:[[1,0],[0,-.5],[0,1]]},apiMapContext:{environment:'dev',buildingId:id,floorConfigs:[config]}};
test('floor image uses the confirmed uploads URL and validated corner transform',()=>{
  const image=apiFloorImage(project);assert.equal(image.url,'https://dev.iwayplus.in/uploads/floor%20image.webp');
  assert.equal(image.aligned,true);assert.equal(image.transform,'matrix(1 0 0 1 0 0)');
  const maps=apiFloorImage({...project,apiMapContext:{...project.apiMapContext,environment:'maps'}});
  assert.ok(maps.url.startsWith('https://maps.iwayplus.in/uploads/'));
  assert.equal(apiFloorImage({...project,annotationFloor:'7'}),null);
});
test('inconsistent or missing references never place beacon overlays on an unverified image',()=>{
  const bad={...config,coordinates:[...refs.slice(0,3),{globalRef:{lat:4,lng:9}}]};
  const image=apiFloorImage({...project,apiMapContext:{...project.apiMapContext,floorConfigs:[bad]}});
  assert.equal(image.aligned,false);assert.equal(image.transform,null);
  assert.throws(()=>apiFloorImage({...project,apiMapContext:{...project.apiMapContext,floorConfigs:[{...config,floorplan:'../secret'}]}}),/filename/);
});
test('building name, source room names and floor context survive annotation import',()=>{
  const context={environment:'dev',buildingId:id,buildingName:'Academic Building 01',floorConfigs:[config]};
  const p=createManualAnnotationProject({apiMapContext:context},{features:[feature(0)]},'0');
  assert.equal(p.name,'Academic Building 01 · Ground · Floor 0');
  assert.ok(p.objects.some(o=>o.name==='AC01-LR-001'));assert.deepEqual(p.apiMapContext,context);
});
test('floor-config API encodes venue names and uses the selected environment and credential',async()=>{
  const original=globalThis.fetch;let captured;
  globalThis.fetch=async(url,options)=>{captured={url:new URL(url),options};return Response.json([]);};
  try{assert.deepEqual(await iwayFloorConfigs('maps','test-only-key','A & B/Campus'),[]);assert.equal(captured.url.origin,'https://maps.iwayplus.in');assert.equal(captured.url.pathname,'/secured/floor-configs-venue/A%20%26%20B%2FCampus');assert.equal(captured.url.searchParams.get('api_key'),'test-only-key');assert.equal(captured.options.method,'GET');}
  finally{globalThis.fetch=original;}
});

test('native image proportions are preserved even when the configured frame has the wrong aspect ratio',async()=>{
  const {fitApiFloorImage}=await import('../models/apiFloorPlans.js');
  const image=fitApiFloorImage(apiFloorImage(project),1600,400);
  const [a,b,c,d]=image.matrix;
  assert.ok(Math.abs(Math.hypot(a,b)-Math.hypot(c,d))<1e-10,'uniform scale on both axes');
  assert.ok(Math.abs(a*c+b*d)<1e-10,'no shear');
  assert.equal(image.width/image.height,4);
  assert.equal(image.bounds.width/image.bounds.height,4);
  assert.equal(image.aligned,false,'do not present a mismatched image as registered to beacon coordinates');
});
test('matching native proportions retain the validated registration and fit fully in the viewport',async()=>{
  const {fitApiFloorImage}=await import('../models/apiFloorPlans.js');
  const {fitView}=await import('./coordinates.js');
  const image=fitApiFloorImage(apiFloorImage(project),1000,2000);
  assert.equal(image.aligned,true);
  for(const [width,height]of [[900,600],[500,900]]){
    const box=image.bounds,view=fitView(box.width,box.height,width,height);view.x+=box.x;view.y+=box.y;
    assert.ok(box.x>=view.x&&box.y>=view.y);
    assert.ok(box.x+box.width<=view.x+view.width+1e-7&&box.y+box.height<=view.y+view.height+1e-7);
  }
  assert.throws(()=>fitApiFloorImage(image,0,100),/Invalid floor image dimensions/);
});

test('image auto-fit reserves space for the toolbar and bottom legend',async()=>{
  const {fitImageView}=await import('./coordinates.js');
  const box={x:-40,y:20,width:2000,height:1400},width=1000,height=700,top=100,bottom=90;
  const view=fitImageView(box,width,height,top,bottom),scale=width/view.width;
  assert.ok((box.y-view.y)*scale>=top);
  assert.ok((box.y+box.height-view.y)*scale<=height-bottom);
  assert.ok((box.x-view.x)*scale>=0&&(box.x+box.width-view.x)*scale<=width);
});

test('mall store labels prefer outletRef.name and retain source unit names',()=>{
  for(const type of ['Store','Outlet']){
    for(const outletRef of [{name:'GUESS'},{name:'  GUESS  '},{name:''},{name:'  '},{name:42},null,undefined]){
      const store=feature(0);
      store.properties={...store.properties,type,name:'F163',outletRef};
      const payload={features:[store]};
      const project=createManualAnnotationProject({},payload,'0');
      const expected=typeof outletRef?.name==='string'&&outletRef.name.trim()?'GUESS':'F163';
      assert.equal(project.objects.find(o=>o.metadata?.sourceId===store.id)?.name,expected);
      assert.equal(project.annotationData.features[0].properties.name,'F163');
    }
  }
});
test('outletRef does not replace hospital or classroom polygon names',()=>{
  const room=feature(0);
  room.properties={...room.properties,name:'Consultation Room',outletRef:{name:'GUESS'}};
  const project=createManualAnnotationProject({},{features:[room]},'0');
  assert.equal(project.objects.find(o=>o.metadata?.sourceId===room.id)?.name,'Consultation Room');
});

test('mall polygon names resolve from separate store points on the same floor',()=>{
  const polygon=feature(0);
  polygon.properties={...polygon.properties,type:'Store',name:'F163'};
  const point={type:'Feature',id:'outlet-point',properties:{type:'Store',level:0,name:'F163',outletRef:{name:'GUESS'}},geometry:{type:'Point',coordinates:[.0005,.001]}};
  const payload={mappingElements:[polygon,point]};
  const project=createManualAnnotationProject({},payload,'0');
  const store=project.objects.find(o=>o.metadata?.sourceId===polygon.id);
  assert.equal(store.name,'GUESS');
  assert.equal(project.annotationData.mappingElements[0].properties.name,'F163');
  const old={...project,objects:project.objects.map(o=>o===store?{...o,name:'F163'}:o)};
  const restored=normalizeProject(old);
  const renamed=restored.objects.find(o=>o.id===store.id);
  assert.equal(renamed.name,'GUESS');
  assert.deepEqual(renamed.points,store.points);
  assert.equal(old.objects.find(o=>o.id===store.id).name,'F163');
  const custom={...old,objects:old.objects.map(o=>o.id===store.id?{...o,name:'Custom name'}:o)};
  assert.equal(normalizeProject(custom).objects.find(o=>o.id===store.id).name,'Custom name');
});
test('outlet matching respects floors and avoids conflicting names',()=>{
  const store=(id,level,name)=>({id,properties:{type:'Store',level,name:'F163',...(name?{outletRef:{name}}:{})}});
  const floor0=store('floor0',0),floor1=store('floor1',1),floor2=store('floor2',2);
  const names=outletNamesByFeature([floor0,floor1,floor2,store('point0',0,'GUESS'),store('point1',1,'ZARA'),store('point2a',2,'Shop A'),store('point2b',2,'Shop B')]);
  assert.equal(names.get('floor0'),'GUESS');
  assert.equal(names.get('floor1'),'ZARA');
  assert.equal(names.has('floor2'),false);
  assert.equal(names.get('point2a'),'Shop A');
});

test('opacity floor image uses calibrated corners including quarter-turned raster uploads',()=>{
 const raw=apiFloorImage(project);
 const apply=(m,x,y)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
 const normal=alignApiFloorImage(raw,1000,2000);
 assert.equal(normal.quarterTurn,false);
 assert.deepEqual(apply(normal.matrix,0,0),[0,0]);
 assert.deepEqual(apply(normal.matrix,1000,2000),[100,200]);
 const rotated=alignApiFloorImage(raw,2000,1000);
 assert.equal(rotated.quarterTurn,true);
 assert.deepEqual(apply(rotated.matrix,0,0),[0,200]);
 assert.deepEqual(apply(rotated.matrix,2000,0),[0,0]);
 assert.deepEqual(apply(rotated.matrix,0,1000),[100,200]);
 assert.equal(alignApiFloorImage(raw,10000,100),null);
 assert.equal(alignApiFloorImage({...raw,aligned:false},100,200),null);
 assert.throws(()=>alignApiFloorImage(raw,0,200),/Invalid/);
});
