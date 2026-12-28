import {boundsOf,objectPoints,rotatedPoint} from './geometry.js';
import {pointInPolygon} from './floorGeometry.js';
export function annotationLabelObjects(objects){
  return objects.filter(o=>o.id!=='reference-public-floor'&&['room','polygon','rectangle','nonWalkableArea','walkableArea','restrictedArea','voidArea'].includes(o.type)&&!/^\s*(?:wall|steps?|pill[ae]rs?|beams?|(?:green|restricted)[\s_-]*areas?|non[\s_-]*walkables?)\s*$/i.test(o.metadata?.sourceType||o.category||''));
}
export function roomAnnotationShapes(rooms){
  return rooms.map(room=>{
    const box=boundsOf(room),center={x:box.x+box.width/2,y:box.y+box.height/2};
    const rotate=p=>rotatedPoint(p,center,room.rotation||0);
    const polygon=objectPoints(room).map(rotate);polygon.holes=(room.holes||[]).map(r=>r.map(rotate));
    const bounds=boundsOf({points:polygon});let point={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};
    if(!pointInPolygon(point,polygon)){
      const candidates=[];
      for(let y=1;y<10;y++)for(let x=1;x<10;x++)candidates.push({x:bounds.x+bounds.width*x/10,y:bounds.y+bounds.height*y/10});
      point=candidates.find(p=>pointInPolygon(p,polygon))||polygon[0];
    }
    return {id:room.id,name:room.name||'Room',polygon,bounds,point};
  }).filter(r=>r.polygon.length>=3&&[r.bounds.x,r.bounds.y,r.bounds.width,r.bounds.height,r.point?.x,r.point?.y].every(Number.isFinite)&&r.bounds.width>0&&r.bounds.height>0);
}
export function clusterRoomAnnotations(rooms,view,pixelWidth){
  if(!(pixelWidth>0&&view.width>0))return {scale:1,polygons:[],clusters:[]};
  const scale=(view.scaleWidth??view.width)/pixelWidth,visible=rooms.filter(r=>r.bounds.x+r.bounds.width>=view.x&&r.bounds.x<=view.x+view.width&&r.bounds.y+r.bounds.height>=view.y&&r.bounds.y<=view.y+view.height);
  const polygons=[],small=[];
  for(const r of visible)(r.bounds.width/scale>=100&&r.bounds.height/scale>=42?polygons:small).push(r);
  const radius=64*scale,parents=small.map((_,i)=>i),buckets=new Map();
  function root(i){while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;}
  small.forEach((room,i)=>{
    const col=Math.floor(room.point.x/radius),row=Math.floor(room.point.y/radius);
    for(let x=col-1;x<=col+1;x++)for(let y=row-1;y<=row+1;y++)for(const j of buckets.get(`${x}:${y}`)||[]){
      if(Math.hypot(room.point.x-small[j].point.x,room.point.y-small[j].point.y)<=radius)parents[root(i)]=root(j);
    }
    const key=`${col}:${row}`;if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(i);
  });
  const groups=new Map();small.forEach((r,i)=>{const key=root(i);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);});
  const clusters=[...groups.values()].map(members=>{
    const x=Math.min(...members.map(r=>r.bounds.x)),y=Math.min(...members.map(r=>r.bounds.y));
    return {id:members.map(r=>r.id).sort().join('|'),count:members.length,x:members.reduce((s,r)=>s+r.point.x,0)/members.length,y:members.reduce((s,r)=>s+r.point.y,0)/members.length,bounds:{x,y,width:Math.max(...members.map(r=>r.bounds.x+r.bounds.width))-x,height:Math.max(...members.map(r=>r.bounds.y+r.bounds.height))-y}};
  });
  return {scale,polygons,clusters};
}
export function roomLabelText(name,widthPixels){
  const limit=Math.max(1,Math.floor((widthPixels-14)/7));
  return name.length<=limit?name:limit<4?'':name.slice(0,limit-1)+'…';
}
