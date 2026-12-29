import Supercluster from 'supercluster';
import {test}from'node:test';import assert from'node:assert/strict';
import {annotationLabelObjects,roomAnnotationShapes,clusterRoomAnnotations,roomClusterExpansion,roomLabelText}from'./roomAnnotationClusters.js';
import {pointInPolygon}from'./floorGeometry.js';
const rooms=Array.from({length:20},(_,i)=>({id:`r${i}`,name:`${i} Consultation Room`,type:'room',x:(i%10)*12,y:Math.floor(i/10)*12,width:10,height:10}));
test('polygon labels include every venue category independently of classroom signal eligibility',()=>{
 const objects=['Classroom','Outlet','Consultation Room','Department','Washroom','Kitchen','Lift','Corridor','Wall','Step','Steps','Pillar','Pillars','Piller','Pillers',' steps ','PILLARS','Non Walkable','Non Walkables','non-walkable','NON_WALKABLE','NonWalkable','Beam','Beams',' BEAMS ','Green Area','Green Areas',' green area ','GREEN_AREA','green-area','Restricted Area','Restricted Areas',' restricted area ','RESTRICTED_AREA','restricted-area'].map((sourceType,i)=>({...rooms[0],id:String(i),name:sourceType,type:'nonWalkableArea',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}],metadata:{sourceType}}));
 objects.push({...rooms[0],id:'reference-public-floor',type:'walkableArea',name:'Public floor'},{...rooms[0],id:'boundary',type:'buildingBoundary'},{...rooms[0],id:'beacon',type:'poi'});
 const labels=annotationLabelObjects(objects);
 assert.deepEqual(labels.map(o=>o.name),['Classroom','Outlet','Consultation Room','Department','Washroom','Kitchen','Lift','Corridor']);
 assert.deepEqual(roomAnnotationShapes(labels).map(o=>o.name),labels.map(o=>o.name));
});
test('dense room names become numbered clusters when zoomed out',()=>{
 const shapes=roomAnnotationShapes(rooms),layout=clusterRoomAnnotations(shapes,{x:0,y:0,width:400,height:200},800);
 assert.equal(layout.polygons.length,0);
 assert.ok(layout.clusters.length>1,'nearby chains should split into bounded spatial clusters');
 assert.equal(layout.clusters.reduce((sum,c)=>sum+c.count,0),20);
 assert.ok(layout.clusters.every(c=>c.count<20));
 const left=Math.min(...layout.clusters.map(c=>c.bounds.x));
 const right=Math.max(...layout.clusters.map(c=>c.bounds.x+c.bounds.width));
 assert.equal(right-left,118);
});
test('zooming in replaces clusters with the individual room polygons',()=>{
 const layout=clusterRoomAnnotations(roomAnnotationShapes(rooms),{x:0,y:0,width:60,height:30},800);
 assert.ok(layout.polygons.length>0);assert.equal(layout.clusters.length,0);
 assert.ok(layout.polygons.every(r=>r.bounds.width/layout.scale>=100));
});
test('offscreen rooms do not create labels and isolated small rooms remain discoverable',()=>{
 const shapes=roomAnnotationShapes([rooms[0],{...rooms[1],x:1000}]);
 const layout=clusterRoomAnnotations(shapes,{x:0,y:0,width:400,height:200},800);
 assert.equal(layout.clusters.length,1);assert.equal(layout.clusters[0].count,1);
 assert.deepEqual(clusterRoomAnnotations(shapes,{x:0,y:0,width:0,height:0},0).clusters,[]);
});
test('labels are shortened to fit instead of spilling into adjacent polygons',()=>{
 assert.equal(roomLabelText('102',110),'102');assert.ok(roomLabelText('102 - Consultation Room',110).endsWith('…'));
 assert.equal(roomLabelText('Long name',20),'');
});
test('label anchors stay inside concave rooms and outside holes',()=>{
 const polygon=[{x:0,y:0},{x:20,y:0},{x:20,y:5},{x:5,y:5},{x:5,y:20},{x:0,y:20}];
 const [room]=roomAnnotationShapes([{id:'l',name:'L room',type:'room',points:polygon}]);
 assert.ok(pointInPolygon(room.point,room.polygon));
 const [hole]=roomAnnotationShapes([{...rooms[0],holes:[[{x:3,y:3},{x:7,y:3},{x:7,y:7},{x:3,y:7}]]}]);
 assert.ok(pointInPolygon(hole.point,hole.polygon));
});

test('degenerate rooms do not create unusable zero-size cluster zoom targets',()=>{
 assert.deepEqual(roomAnnotationShapes([{id:'empty',type:'room',points:[]},{id:'zero',type:'room',x:0,y:0,width:0,height:0}]),[]);
});

test('rotated visible bounds retain the original screen scale for labels',()=>{
 const layout=clusterRoomAnnotations(roomAnnotationShapes(rooms),{x:0,y:0,width:400,height:400,scaleWidth:200},800);
 assert.equal(layout.scale,.25);
});

test('cluster IDs, membership and marker objects remain stable while panning', () => {
    const shapes = roomAnnotationShapes(rooms);
    const first = clusterRoomAnnotations(shapes, { x: 0, y: 0, width: 60, height: 40 }, 120);
    const panned = clusterRoomAnnotations(shapes, { x: 30, y: 0, width: 60, height: 40 }, 120);
    const shared = first.clusters.filter(cluster => panned.clusters.some(other => other.id === cluster.id));

    assert.ok(shared.length > 0);
    for (const cluster of shared) {
        assert.equal(panned.clusters.find(other => other.id === cluster.id), cluster);
    }
});

test('cluster clicks target the first zoom level that separates the cluster', () => {
    const shapes = roomAnnotationShapes(rooms);
    const view = { x: 0, y: 0, width: 400, height: 200 };
    const layout = clusterRoomAnnotations(shapes, view, 800);
    const cluster = layout.clusters.find(item => item.isCluster);
    const target = roomClusterExpansion(shapes, cluster, 800);
    const expanded = clusterRoomAnnotations(shapes, {
        x: target.x - target.width / 2,
        y: target.y - target.width / 4,
        width: target.width,
        height: target.width / 2,
    }, 800);

    assert.ok(target.width < view.width);
    assert.ok(!expanded.clusters.some(item => item.id === cluster.id));
});

test('the spatial index is built once for a floor and reused across camera updates', () => {
    const originalLoad = Supercluster.prototype.load;
    let builds = 0;
    Supercluster.prototype.load = function (points) {
        builds++;
        return originalLoad.call(this, points);
    };

    try {
        const shapes = roomAnnotationShapes(rooms);
        for (let i = 0; i < 20; i++) {
            clusterRoomAnnotations(shapes, { x: i * 2, y: 0, width: 400 / (i + 1), height: 200 }, 800);
        }
        assert.equal(builds, 1);

        clusterRoomAnnotations(roomAnnotationShapes(rooms.slice(0, 5)), { x: 0, y: 0, width: 400, height: 200 }, 800);
        assert.equal(builds, 2, 'geometry edits rebuild the index');
    } finally {
        Supercluster.prototype.load = originalLoad;
    }
});

test('panning outside the virtual world never wraps clusters back into the map', () => {
    const layout = clusterRoomAnnotations(roomAnnotationShapes(rooms), {
        x: 10_000_000,
        y: 10_000_000,
        width: 400,
        height: 200,
    }, 800);
    assert.equal(layout.clusters.length, 0);
    assert.equal(layout.polygons.length, 0);
});
