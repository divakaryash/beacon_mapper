import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildingDisplayKey,applyBuildingDisplaySettings,readBuildingDisplaySettings,saveBuildingDisplaySettings} from '../models/buildingDisplaySettings.js';

const context={environment:'dev',venueName:'Campus',buildingId:'building-a'};
const first={apiMapContext:context,annotationFloor:0,annotatedBeaconsOnly:true,beaconView:'model'};

test('building visibility overrides both new and cached floor defaults',()=>{
  const settings={[buildingDisplayKey(first)!]:{annotatedBeaconsOnly:true,beaconView:'model'}};
  for(const annotationFloor of [1,2,0]){
    const floor={...first,annotationFloor,annotatedBeaconsOnly:false};
    assert.equal(applyBuildingDisplaySettings(floor,settings).annotatedBeaconsOnly,true);
    assert.equal(floor.annotatedBeaconsOnly,false);
  }
});

test('turning annotated beacons off and both layouts on also follow the building',()=>{
  const settings={[buildingDisplayKey(first)!]:{annotatedBeaconsOnly:false,beaconView:'both'}};
  const floor=applyBuildingDisplaySettings({...first,annotationFloor:3},settings);
  assert.equal(floor.annotatedBeaconsOnly,false);
  assert.equal(floor.beaconView,'both');
});

test('buildings and environments keep independent visibility preferences',()=>{
  const settings={[buildingDisplayKey(first)!]:{annotatedBeaconsOnly:true,beaconView:'model'}};
  for(const apiMapContext of [{...context,buildingId:'building-b'},{...context,environment:'maps'}]){
    const floor={...first,apiMapContext,annotatedBeaconsOnly:false};
    assert.equal(applyBuildingDisplaySettings(floor,settings).annotatedBeaconsOnly,false);
  }
  assert.equal(applyBuildingDisplaySettings(null,settings),null);
});

test('building visibility survives a browser reload and same-building reimport',()=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const stored=new Map<string,string>();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>stored.get(key)??null,setItem:(key:string,value:string)=>stored.set(key,value)}});
  try{
    saveBuildingDisplaySettings({[buildingDisplayKey(first)!]:{annotatedBeaconsOnly:true,beaconView:'model'}});
    const reimported={apiMapContext:{...context},annotationFloor:4,annotatedBeaconsOnly:false};
    assert.equal(applyBuildingDisplaySettings(reimported,readBuildingDisplaySettings()).annotatedBeaconsOnly,true);
    stored.set('inps-building-display-v1','broken');
    assert.deepEqual(readBuildingDisplaySettings(),{});
  }finally{
    if(previous)Object.defineProperty(globalThis,'localStorage',previous);else Reflect.deleteProperty(globalThis,'localStorage');
  }
});
