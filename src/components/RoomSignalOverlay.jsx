import React,{useId,useMemo,useRef,useState} from 'react';
import {planRoomSignal,SIGNAL_RAINBOW_STOPS,validRoomBeaconPosition} from '../engines/roomSignal.js';
export default function RoomSignalOverlay({project,onSelect,selection,onEdit,editingDisabled=false}) {
  const prefix=useId(),drag=useRef(null),suppressClick=useRef(false);
  const [preview,setPreview]=useState(null);
  const result=useMemo(()=>{if(!project.roomSignalSettings?.enabled)return null;try{return planRoomSignal({...project,roomSignalSettings:{...project.roomSignalSettings,autoTxPower:true}});}catch{return null;}},[project.objects,project.widthMeters,project.drawingWidthPixels,project.floorAnalysis,project.roomSignalSettings,project.graph,project.annotationData,project.annotationFloor,project.roomSignalOverrides]);
  if(!result || project.temporaryHtmlDemo)return null;
  const scale=Number(project.widthMeters)/Number(project.drawingWidthPixels),floor=project.coverageSettings?.floorId||project.graph.nodes[0]?.floorId||'floor-1';
  const rooms=result.rooms.filter(r=>r.floorId===floor),gradientId=`${prefix}-rainbow`;
  const isSelected=(room,b,index)=>selection?.roomId===room.id && (selection.id ? selection.id===b.id : selection.index===index);
  function point(event){
    const svg=event.currentTarget.ownerSVGElement,p=svg.createSVGPoint();p.x=event.clientX;p.y=event.clientY;
    const local=p.matrixTransform(svg.getScreenCTM().inverse());return {x:local.x*scale,y:local.y*scale};
  }
  function beginDrag(event,room,b,index){
    event.stopPropagation();
    if(event.button!==0)return;
    event.currentTarget.focus();
    onSelect?.({roomId:room.id,id:b.id,index});
    if(editingDisabled || !onEdit || !isSelected(room,b,index))return;
    const start=point(event);
    drag.current={room,b,index,start,clientX:event.clientX,clientY:event.clientY};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveDrag(event){
    if(!drag.current)return;
    event.preventDefault();const {room,b,start}=drag.current,p=point(event);
    const next={x:b.x+p.x-start.x,y:b.y+p.y-start.y};
    setPreview({roomId:room.id,id:b.id,...next,valid:validRoomBeaconPosition(room,next,result.settings.wallClearance)});
  }
  function endDrag(event){
    const active=drag.current;if(!active)return;
    drag.current=null;setPreview(null);
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
    if(Math.hypot(event.clientX-active.clientX,event.clientY-active.clientY)<3)return;
    suppressClick.current=true;
    const p=point(event);
    onEdit?.(active.room,active.index,{position:{x:active.b.x+p.x-active.start.x,y:active.b.y+p.y-active.start.y}});
  }
  const position=(room,b)=>preview?.roomId===room.id && preview.id===b.id?preview:b;
  return <g pointerEvents="none" aria-label="Estimated circular rainbow classroom heatmap">
    <defs>
      <radialGradient id={gradientId}>{SIGNAL_RAINBOW_STOPS.map(s=><stop key={s.offset} offset={`${s.offset*100}%`} stopColor={s.color} stopOpacity={s.opacity}/>)}</radialGradient>
      {rooms.map((r,index)=><clipPath key={r.id} id={`${prefix}-room-${index}`}><path fillRule="evenodd" clipRule="evenodd" d={[r.polygon,...r.polygon.holes].map(ring=>`M ${ring.map(p=>`${p.x/scale},${p.y/scale}`).join(' L ')} Z`).join(' ')}/></clipPath>)}
    </defs>
    {rooms.map((r,index)=><g key={r.id} clipPath={`url(#${prefix}-room-${index})`}>
      {r.beacons.map(b=>{const p=position(r,b);return <circle key={b.id} cx={p.x/scale} cy={p.y/scale} r={(b.radius??result.radius)/scale} fill={`url(#${gradientId})`}/>;})}
    </g>)}
    {rooms.map(r=><g key={r.id}>{r.beacons.map((b,i)=>{const p=position(r,b),selected=isSelected(r,b,i);return <g key={b.id} data-room-beacon-id={b.id} pointerEvents="all" tabIndex="0" role="button" style={{cursor:selected?'grab':'pointer',touchAction:'none'}} aria-label={`Edit or move ${r.name} beacon ${i+1}, ${b.manual?'manual':'automatic'} TX power ${b.txPower??result.settings.txPower} dBm`}
      onPointerDown={e=>beginDrag(e,r,b,i)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={()=>{drag.current=null;setPreview(null);}} onLostPointerCapture={()=>{drag.current=null;setPreview(null);}}
      onClick={e=>{e.stopPropagation();if(suppressClick.current){suppressClick.current=false;return;}onSelect?.({roomId:r.id,id:b.id,index:i});}}
      onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();onSelect?.({roomId:r.id,id:b.id,index:i});}if(selected&&!editingDisabled&&(e.key==='Delete'||e.key==='Backspace')){e.preventDefault();e.stopPropagation();onEdit?.(r,i,{remove:true});}}}>
      <circle cx={p.x/scale} cy={p.y/scale} r="6" fill="#ef4444" stroke={p.valid===false?'#dc2626':selected?'#fbbf24':'white'} strokeWidth={selected?3:2}/>
      <text x={p.x/scale} y={p.y/scale-12} textAnchor="middle" fontSize="12" fill="white" stroke="#334155" strokeWidth="2" paintOrder="stroke">{r.name} · {i+1}</text>
      <title>{`IW40 · ${r.name} · ${b.txPower??result.settings.txPower} dBm TX (${b.manual?'manual override':'automatically selected'}) · ${b.interval??result.settings.interval} ms · estimated radius ${(b.radius??result.radius).toFixed(1)} m · minimum wall clearance ${result.settings.wallClearance} m · click to select, then drag to move${b.outsideRssi!==undefined?` · predicted RSSI 0.5 m beyond nearest wall: ${b.outsideRssi.toFixed(1)} dBm (no wall attenuation)`:''}`}</title>
    </g>;})}</g>)}
  </g>;
}
