import {clientToWorld} from '../engines/coordinates.js';
import React,{useId,useRef,useState} from 'react';
import {roomSignalColor,validRoomBeaconPosition,roomOutsideSignal} from '../engines/roomSignal.js';
export default function RoomSignalOverlay({adding=false,project,onSelect,selection,onEdit,editingDisabled=false,result,grids}) {
  const drag=useRef(null),suppressClick=useRef(false);
  const [preview,setPreview]=useState(null);
  const floor=project.coverageSettings?.floorId||project.graph.nodes[0]?.floorId||'floor-1';
  const grid=grids?.[floor];
  if(!result?.rooms || project.temporaryHtmlDemo)return null;
  const scale=Number(project.widthMeters)/Number(project.drawingWidthPixels);
  const rooms=result.rooms.filter(r=>r.floorId===floor);
  const isSelected=(room,b,index)=>selection?.roomId===room.id && (selection.id ? selection.id===b.id : selection.index===index);
  function point(event){
    const local=clientToWorld(event,event.currentTarget.ownerSVGElement);return {x:local.x*scale,y:local.y*scale};
  }
  function beginDrag(event,room,b,index){
    event.stopPropagation();
    if(event.button!==0)return;
    event.currentTarget.focus();
    onSelect?.({roomId:room.id,id:b.id,index});
    if(editingDisabled || !onEdit)return;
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
  return <g pointerEvents="none" aria-label="Classroom heatmap beacons">
    {adding&&!editingDisabled&&rooms.map(room=><path key={`add-${room.id}`} d={[room.polygon,...room.polygon.holes].map(ring=>`M ${ring.map(p=>`${p.x/scale},${p.y/scale}`).join(' L ')} Z`).join(' ')} fill="transparent" fillRule="evenodd" pointerEvents="all" style={{cursor:'crosshair'}} onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();onEdit?.(room,null,{add:true,position:point(e)});}}/>)}
    {grid?.error&&<text x="12" y="24" fill="#b91c1c" role="alert">{grid.error}</text>}
    {rooms.map(r=><g key={r.id}>{r.beacons.map((b,i)=>{const p=position(r,b),selected=isSelected(r,b,i);/* const outside=selected?roomOutsideSignal({...b,x:p.x,y:p.y},r,result.settings):null; */return <g key={b.id} data-room-beacon-id={b.id} pointerEvents="all" tabIndex="0" role="button" style={{cursor:selected?'grab':'pointer',touchAction:'none'}} aria-label={`Edit or move ${r.name} beacon ${b.name||i+1}, ${b.manual?'manual':'automatic'} TX power ${b.txPower??result.settings.txPower} dBm`}
      onPointerDown={e=>beginDrag(e,r,b,i)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={()=>{drag.current=null;setPreview(null);}} onLostPointerCapture={()=>{drag.current=null;setPreview(null);}}
      onClick={e=>{e.stopPropagation();if(suppressClick.current){suppressClick.current=false;return;}onSelect?.({roomId:r.id,id:b.id,index:i});}}
      onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();onSelect?.({roomId:r.id,id:b.id,index:i});}if(selected&&!editingDisabled&&(e.key==='Delete'||e.key==='Backspace')){e.preventDefault();e.stopPropagation();onEdit?.(r,i,{remove:true});}}}>
      <circle cx={p.x/scale} cy={p.y/scale} r="6" fill="#ef4444" stroke={p.valid===false?'#dc2626':selected?'#fbbf24':'white'} strokeWidth={selected?3:2}/>
      <text x={p.x/scale} y={p.y/scale-12} textAnchor="middle" fontSize="12" fill="white" stroke="#334155" strokeWidth="2" paintOrder="stroke">{b.name||i+1}</text>
      {/*
      {outside?.point&&<g pointerEvents="none">
        <line x1={p.x/scale} y1={p.y/scale} x2={outside.point.x/scale} y2={outside.point.y/scale} stroke={outside.limitExceeded?'#dc2626':'#059669'} strokeWidth="1" strokeDasharray="4 3"/>
        <circle cx={outside.point.x/scale} cy={outside.point.y/scale} r="4" fill={outside.limitExceeded?'#dc2626':'#059669'}/>
        <text x={outside.point.x/scale+8} y={outside.point.y/scale} fontSize="12" fill={outside.limitExceeded?'#b91c1c':'#047857'} stroke="white" strokeWidth="3" paintOrder="stroke">{outside.rssi.toFixed(1)} dBm outside{!outside.doorKnown?' (door?)':''}</text>
      </g>}
      <title>{`IW40 · ${b.name||b.id} · ${r.name} · ${b.txPower??result.settings.txPower} dBm TX (${b.manual?'manual override':'automatically selected'}) · ${b.interval??result.settings.interval} ms · estimated radius ${(b.radius??result.radius).toFixed(1)} m · minimum wall clearance ${result.settings.wallClearance} m · click to select, then drag to move${b.outsideRssi!==undefined?` · outside estimate at 0.5 m: ${b.outsideRssi.toFixed(1)} dBm; concrete ${b.outsideConcreteRssi.toFixed(1)} dBm; open door ${b.outsideDoorRssi.toFixed(1)} dBm (${b.doorKnown?"door position supplied":"unknown door position, worst case"})`:''}`}</title>
      */}
      <title>{`IW40 · ${b.name||b.id} · ${r.name} · ${b.txPower??result.settings.txPower} dBm TX · ${b.interval??result.settings.interval} ms`}</title>
    </g>;})}</g>)}
  </g>;
}

export function RoomSignalHeatmap({project,result,grids,annotationOpacity=1}){
  const prefix=useId();
  if(!result?.rooms||project.temporaryHtmlDemo)return null;
  const floor=project.coverageSettings?.floorId||project.graph.nodes[0]?.floorId||'floor-1',grid=grids?.[floor];
  const scale=Number(project.widthMeters)/Number(project.drawingWidthPixels);
  const rooms=result.rooms.filter(r=>r.floorId===floor),clipId=`${prefix}-signal-rooms`,smoothId=`${prefix}-signal-smooth`;
  return <g pointerEvents="none" aria-label="Estimated classroom RSSI heatmap on a 1 by 1 metre grid">
    <defs>
      <filter id={smoothId} x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
        <feGaussianBlur stdDeviation={.45/scale} edgeMode="duplicate"/>
      </filter>
      <clipPath id={clipId}>{rooms.map(r=><path key={r.id} fillRule="evenodd" clipRule="evenodd" d={[r.polygon,...r.polygon.holes].map(ring=>`M ${ring.map(p=>`${p.x/scale},${p.y/scale}`).join(' L ')} Z`).join(' ')}/>)}</clipPath></defs>
    <g clipPath={`url(#${clipId})`} opacity={.7*annotationOpacity} aria-label="Strongest predicted same-floor beacon signal">
      <g filter={`url(#${smoothId})`} shapeRendering="crispEdges">
      {grid?.cells?.map(c=><rect key={`${c.column}:${c.row}`} data-signal-cell={`${c.column}:${c.row}`} data-rssi={Number.isFinite(c.rssi)?c.rssi.toFixed(1):'none'} x={c.column/scale} y={c.row/scale} width={1/scale} height={1/scale} fill={roomSignalColor(c.rssi)}/>)}
      </g>
    </g>
  </g>;
}
