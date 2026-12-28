import {test} from 'node:test';
import assert from 'node:assert/strict';
import {zoomView,panView,mapRotation,rotatedViewport,clientToWorld} from './coordinates.js';

test('zoom clamps at both limits while preserving the anchor and aspect ratio',()=>{
  const view={x:10,y:20,width:800,height:400},anchor={x:210,y:120};
  for(const [factor,width] of [[1000,80],[.0001,100_000]]){
    const next=zoomView(view,factor,anchor);
    assert.equal(next.width,width);
    assert.equal(next.height/next.width,.5);
    assert.equal((anchor.x-next.x)/next.width,.25);
    assert.equal((anchor.y-next.y)/next.height,.25);
  }
});
test('zoom out recovers from a cluster view below the minimum width',()=>{
  const next=zoomView({x:0,y:0,width:2,height:1},.9,{x:1,y:.5});
  assert.equal(next.width,80);
  assert.ok(zoomView(next,.5,{x:1,y:.5}).width>next.width);
});

test('camera rotates through 360 degrees and pans in screen directions at every angle',()=>{
 const view={x:10,y:20,width:800,height:400};
 for(const angle of [0,90,180,270,360]){
  const next=panView(view,100,0,800,400,angle);
  const dx=view.x-next.x,dy=view.y-next.y,radians=angle*Math.PI/180;
  assert.ok(Math.abs(dx*Math.cos(radians)-dy*Math.sin(radians)-100)<1e-9);
  assert.ok(Math.abs(dx*Math.sin(radians)+dy*Math.cos(radians))<1e-9);
 }
 assert.equal(mapRotation(725),5);assert.equal(mapRotation(-90),270);
 const bounds=rotatedViewport(view,90);
 assert.ok(Math.abs(bounds.width-400)<1e-9);assert.ok(Math.abs(bounds.height-800)<1e-9);
 assert.equal(bounds.scaleWidth,800);
});
test('pointer editing uses the same rotated transform as the map',()=>{
 const inverse={rotated:true};
 const svg={createSVGPoint:()=>({matrixTransform(matrix){assert.equal(matrix,inverse);return {x:12,y:34};}}),querySelector:()=>({getScreenCTM:()=>({inverse:()=>inverse})})};
 assert.deepEqual(clientToWorld({clientX:1,clientY:2},svg),{x:12,y:34});
});
