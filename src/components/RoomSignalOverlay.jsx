const rasterCache = new WeakMap();
import { SnackbarNotice } from "./Snackbar.jsx";
import ProgressiveMapLayer from './ProgressiveMapLayer.jsx';
import {clientToWorld} from '../engines/coordinates.js';
import React,{memo,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {validRoomBeaconPosition,roomOutsideSignal} from '../engines/roomSignal.js';
import { boundsOf } from '../engines/geometry.js';
import { heatmapRasterTiles, clippedHeatmapTile } from '../engines/heatmapRaster.js';
export default function RoomSignalOverlay({views,renderAll=false,adding=false,project,onSelect,selection,onEdit,editingDisabled=false,result,grids}) {
  const drag=useRef(null),suppressClick=useRef(false);
  const [preview,setPreview]=useState(null);
  const floor=project.coverageSettings?.floorId||project.graph.nodes[0]?.floorId||'floor-1';
  const grid=grids?.[floor];
  const scale=Number(project.widthMeters)/Number(project.drawingWidthPixels);
  const fallbackViews = useRef(new Set());
  const rooms = useMemo(() => (result?.rooms || []).filter(room => room.floorId === floor), [result, floor]);
  const markers = useMemo(() => rooms.flatMap(r => r.beacons.map((b, i) => ({ r, b, i }))), [rooms]);
  const markerBounds = useCallback(({ b }) => ({ x: b.x / scale - 16, y: b.y / scale - 16, width: 32, height: 32 }), [scale]);
  const selectedMarker = useCallback(({ r, b, i }) => selection?.roomId === r.id && (selection.id ? selection.id === b.id : selection.index === i), [selection]);
  if (!result?.rooms || project.temporaryHtmlDemo) return null;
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
    {grid?.error&&<SnackbarNotice>{grid.error}</SnackbarNotice>}
    <ProgressiveMapLayer items={markers} getBounds={markerBounds} views={views || fallbackViews} selected={selectedMarker} renderAll={renderAll} renderItem={({ r, b, i }) => {const p=position(r,b),selected=isSelected(r,b,i);/* const outside=selected?roomOutsideSignal({...b,x:p.x,y:p.y},r,result.settings):null; */return <g key={b.id} data-room-beacon-id={b.id} pointerEvents="all" tabIndex="0" role="button" style={{cursor:selected?'grab':'pointer',touchAction:'none'}} aria-label={`Edit or move ${r.name} beacon ${b.name||i+1}, ${b.manual?'manual':'automatic'} TX power ${b.txPower??result.settings.txPower} dBm`}
      onPointerDown={e=>beginDrag(e,r,b,i)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={()=>{drag.current=null;setPreview(null);}} onLostPointerCapture={()=>{drag.current=null;setPreview(null);}}
      onClick={e=>{e.stopPropagation();if(suppressClick.current){suppressClick.current=false;return;}onSelect?.({roomId:r.id,id:b.id,index:i});}}
      onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();onSelect?.({roomId:r.id,id:b.id,index:i});}if(selected&&!editingDisabled&&(e.key==='Delete'||e.key==='Backspace')){e.preventDefault();e.stopPropagation();onEdit?.(r,i,{remove:true});}}}>
      <circle cx={p.x/scale} cy={p.y/scale} r="6" fill="#ef4444" stroke={p.valid===false?'#dc2626':selected?'#fbbf24':'white'} strokeWidth={selected?3:2}/>
      {/*
      {outside?.point&&<g pointerEvents="none">
        <line x1={p.x/scale} y1={p.y/scale} x2={outside.point.x/scale} y2={outside.point.y/scale} stroke={outside.limitExceeded?'#dc2626':'#059669'} strokeWidth="1" strokeDasharray="4 3"/>
        <circle cx={outside.point.x/scale} cy={outside.point.y/scale} r="4" fill={outside.limitExceeded?'#dc2626':'#059669'}/>
        <text x={outside.point.x/scale+8} y={outside.point.y/scale} fontSize="12" fill={outside.limitExceeded?'#b91c1c':'#047857'} stroke="white" strokeWidth="3" paintOrder="stroke">{outside.rssi.toFixed(1)} dBm outside{!outside.doorKnown?' (door?)':''}</text>
      </g>}
      <title>{`IW40 · ${b.name||b.id} · ${r.name} · ${b.txPower??result.settings.txPower} dBm TX (${b.manual?'manual override':'automatically selected'}) · ${b.interval??result.settings.interval} ms · estimated radius ${(b.radius??result.radius).toFixed(1)} m · minimum wall clearance ${result.settings.wallClearance} m · click to select, then drag to move${b.outsideRssi!==undefined?` · outside estimate at 0.5 m: ${b.outsideRssi.toFixed(1)} dBm; concrete ${b.outsideConcreteRssi.toFixed(1)} dBm; open door ${b.outsideDoorRssi.toFixed(1)} dBm (${b.doorKnown?"door position supplied":"unknown door position, worst case"})`:''}`}</title>
      */}
      <title>{`IW40 · ${b.name||b.id} · ${r.name} · ${b.txPower??result.settings.txPower} dBm TX · ${b.interval??result.settings.interval} ms`}</title>
    </g>;}} />
  </g>;
}

export const RoomSignalHeatmap = memo(function RoomSignalHeatmap({ project, result, grids, annotationOpacity = 1, onError, onLoadingChange }) {
    const callbacks = useRef({onError,onLoadingChange});
    callbacks.current = {onError,onLoadingChange};
    const floor = project.coverageSettings?.floorId || project.graph.nodes[0]?.floorId || 'floor-1';
    const grid = grids?.[floor];
    const tiles = useMemo(() => heatmapRasterTiles(grid?.cells || []), [grid]);
    const [raster, setRaster] = useState(null);
    const masks = useMemo(() => (result?.rooms || []).filter(room => room.floorId === floor)
        .map(room => ({ polygon: room.polygon, bounds: boundsOf({ points: room.polygon }) })), [result, floor]);

    useEffect(() => {
        const cached = grid && rasterCache.get(grid);
        if (cached && cached.polygons.length === masks.length && cached.polygons.every((polygon, i) => polygon === masks[i].polygon)) {
            setRaster({grid, images:cached.images});
            callbacks.current.onLoadingChange?.(false);
            return;
        }
        let active = true;
        callbacks.current.onLoadingChange?.(tiles.length > 0);
        let pendingImage;
        let pendingUrl;

        async function rasterize() {
            const images = [];
            for (const tile of tiles) {
                if (!active) return;
                const canvas = document.createElement('canvas');
                canvas.width = tile.pixelWidth;
                canvas.height = tile.pixelHeight;
                const context = canvas.getContext('2d');
                if (!context) throw new Error('Heatmap preview could not allocate a drawing surface.');

                const image = new Image();
                pendingImage = image;
                pendingUrl = URL.createObjectURL(new Blob([clippedHeatmapTile(tile, masks)], { type: 'image/svg+xml' }));
                try {
                    await new Promise((resolve, reject) => {
                        image.onload = resolve;
                        image.onerror = reject;
                        image.src = pendingUrl;
                    });
                    if (!active) return;
                    context.drawImage(image, 0, 0);
                    images.push({
                        key: tile.key, x: tile.x, y: tile.y, width: tile.width, height: tile.height,
                        href: canvas.toDataURL('image/png'),
                    });
                } finally {
                    URL.revokeObjectURL(pendingUrl);
                    pendingUrl = null;
                    pendingImage = null;
                }
            }
            if (active) { if (grid) rasterCache.set(grid, {images, polygons:masks.map(mask=>mask.polygon)}); setRaster({ grid, images }); }
        }

        // Do not mount thousands of SVG cells or clip paths while preparing the image tiles.
        rasterize()
            .catch(() => { if (active) callbacks.current.onError?.('Heatmap preview could not be rendered. The calculated results are still available for export.'); })
            .finally(() => { if (active) callbacks.current.onLoadingChange?.(false); });
        return () => {
            active = false;
            callbacks.current.onLoadingChange?.(false);
            if (pendingImage) {
                pendingImage.onload = pendingImage.onerror = null;
                pendingImage.src = '';
            }
            if (pendingUrl) URL.revokeObjectURL(pendingUrl);
        };
    }, [grid, tiles, masks]);

    if (!result?.rooms || project.temporaryHtmlDemo) return null;
    const scale = Number(project.widthMeters) / Number(project.drawingWidthPixels);
    const images = raster?.grid === grid ? raster.images : null;
    return <g pointerEvents="none" opacity={.7 * annotationOpacity} aria-label="Estimated classroom RSSI heatmap on a 1 by 1 metre grid" aria-busy={!images}>
        {images?.map(tile => <image key={tile.key} data-signal-tile={tile.key} href={tile.href}
            x={tile.x / scale} y={tile.y / scale} width={tile.width / scale} height={tile.height / scale} preserveAspectRatio="none" />)}
    </g>;
});
