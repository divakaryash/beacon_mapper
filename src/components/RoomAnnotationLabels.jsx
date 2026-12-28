import React,{useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {roomAnnotationShapes,clusterRoomAnnotations,roomLabelText} from '../engines/roomAnnotationClusters.js';
export default function RoomAnnotationLabels({rooms,viewUpdater,onZoomCluster,onSelect,opacity=1}){
  const group=useRef(null),prefix=useId(),[viewport,setViewport]=useState(null);
  const shapes=useMemo(()=>roomAnnotationShapes(rooms),[rooms]);
  useLayoutEffect(()=>{
    let frame,pending;
    const update=(view,pixelWidth)=>{pending={view:{...view},pixelWidth};if(!frame)frame=requestAnimationFrame(()=>{frame=null;setViewport(pending);});};
    viewUpdater.current=update;
    const svg=group.current.ownerSVGElement,v=svg.viewBox.baseVal;
    setViewport({view:{x:v.x,y:v.y,width:v.width,height:v.height},pixelWidth:svg.getBoundingClientRect().width});
    return ()=>{cancelAnimationFrame(frame);if(viewUpdater.current===update)viewUpdater.current=null;};
  },[viewUpdater]);
  const layout=useMemo(()=>viewport?clusterRoomAnnotations(shapes,viewport.view,viewport.pixelWidth):null,[shapes,viewport]);
  return <g ref={group} data-annotation-room-labels="true" opacity={opacity} visibility={opacity===0?"hidden":"visible"}>
    {layout?.polygons.map((room,i)=>{
      const path=[room.polygon,...room.polygon.holes].map(r=>`M ${r.map(p=>`${p.x},${p.y}`).join(' L ')} Z`).join(' '),clip=`${prefix}-room-${i}`;
      return <g key={room.id} data-annotation-room-id={room.id}>
        <defs><clipPath id={clip}><path d={path} clipRule="evenodd"/></clipPath></defs>
        <path d={path} fill="transparent" fillRule="evenodd" stroke="#0284c7" strokeWidth={layout.scale} onPointerDown={e=>{e.stopPropagation();onSelect?.(room.id);}}><title>{room.name}</title></path>
        <text clipPath={`url(#${clip})`} x={room.point.x} y={room.point.y} dominantBaseline="middle" textAnchor="middle" fontSize={12*layout.scale} fill="#17324d" stroke="white" strokeWidth={3*layout.scale} paintOrder="stroke" pointerEvents="none">{roomLabelText(room.name,room.bounds.width/layout.scale)}</text>
      </g>;
    })}
    {layout?.clusters.map(cluster=><g key={cluster.id} data-room-cluster={cluster.count} role="button" tabIndex="0" aria-label={`Zoom into ${cluster.count} room${cluster.count===1?'':'s'}`} style={{cursor:'zoom-in'}} onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();onZoomCluster(cluster.bounds);}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();onZoomCluster(cluster.bounds);}}}>
      <circle cx={cluster.x} cy={cluster.y} r={17*layout.scale} fill="#0369a1" stroke="white" strokeWidth={2*layout.scale}/>
      <text x={cluster.x} y={cluster.y} textAnchor="middle" dominantBaseline="middle" fontSize={13*layout.scale} fontWeight="700" fill="white" pointerEvents="none">{cluster.count}</text>
      <title>{cluster.count} rooms · click to zoom in</title>
    </g>)}
  </g>;
}
