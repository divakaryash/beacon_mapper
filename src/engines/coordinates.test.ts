import {test} from 'node:test';
import assert from 'node:assert/strict';
import {zoomView,panView,mapRotation,rotatedViewport,clientToWorld,gestureView,viewportToWorld,resizeView} from './coordinates.js';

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

test('touch pinch and rotation keep the same map point under the fingers', () => {
    const view = { x: 10, y: 20, width: 1200, height: 800 };
    const anchor = { x: 340, y: 270 };
    const viewport = { left: 20, top: 56, width: 390, height: 700 };
    const center = { x: 160, y: 370 };

    for (const angle of [-90, 0, 90, 180, 360]) {
        const next = gestureView(view, anchor, center, viewport, 2, angle);
        const radians = angle * Math.PI / 180;
        const dx = anchor.x - next.x - next.width / 2;
        const dy = anchor.y - next.y - next.height / 2;
        const screenX = viewport.left + viewport.width / 2 +
            (dx * Math.cos(radians) - dy * Math.sin(radians)) * viewport.width / next.width;
        const screenY = viewport.top + viewport.height / 2 +
            (dx * Math.sin(radians) + dy * Math.cos(radians)) * viewport.height / next.height;

        assert.equal(next.width, 600);
        assert.ok(Math.abs(screenX - center.x) < 1e-8);
        assert.ok(Math.abs(screenY - center.y) < 1e-8);
    }
});

test('touch zoom uses the existing minimum and maximum zoom limits', () => {
    const view = { x: 0, y: 0, width: 1200, height: 800 };
    const anchor = { x: 600, y: 400 };
    const viewport = { left: 0, top: 0, width: 390, height: 700 };
    const center = { x: 195, y: 350 };

    assert.equal(gestureView(view, anchor, center, viewport, 1000, 90).width, 80);
    assert.equal(gestureView(view, anchor, center, viewport, 0.001, 90).width, 100_000);
});

test('batched wheel input uses the latest rotated camera without reading the SVG transform', () => {
    const viewport = { left: 20, top: 56, width: 390, height: 700 };
    const pointer = { clientX: 135, clientY: 270 };
    for (const angle of [0, 45, 90, 180, 359]) {
        let view = { x: -20, y: 50, width: 390, height: 700 };
        const original = viewportToWorld(pointer, view, viewport, angle);
        for (let index = 0; index < 20; index++) {
            const anchor = viewportToWorld(pointer, view, viewport, angle);
            view = zoomView(view, 1.05, anchor);
        }
        const anchor = viewportToWorld(pointer, view, viewport, angle);
        assert.ok(Math.abs(anchor.x - original.x) < 1e-8);
        assert.ok(Math.abs(anchor.y - original.y) < 1e-8);
    }
});

test('phone viewport resize preserves the center and zoom instead of fitting the entire floor', () => {
    const view = { x: 300, y: 400, width: 390, height: 700 };
    for (const viewport of [{ width: 390, height: 600 }, { width: 700, height: 390 }]) {
        const next = resizeView(view, viewport);
        assert.equal(next.width, view.width);
        assert.equal(next.x + next.width / 2, view.x + view.width / 2);
        assert.equal(next.y + next.height / 2, view.y + view.height / 2);
        assert.equal(next.height / next.width, viewport.height / viewport.width);
    }
});
