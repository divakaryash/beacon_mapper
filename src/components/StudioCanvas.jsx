import { SnackbarNotice, useSnackbar } from "./Snackbar.jsx";
import {createPortal} from 'react-dom';
import MapFloatingControls from './MapFloatingControls.jsx';
import ProgressiveMapLayer from './ProgressiveMapLayer.jsx';
import { waypointOverviewPaths, beaconDisplayKey, displayedBeaconLayers } from '../engines/progressiveRendering.js';
import RoomAnnotationLabels from './RoomAnnotationLabels.jsx';
import {apiFloorImage,alignApiFloorImage} from '../models/apiFloorPlans.js';
import {annotationLabelObjects} from '../engines/roomAnnotationClusters.js';
import {placementScreenshotName} from '../models/placementScreenshot.js';
import {exportCanvasPng,downloadFile} from '../models/deploymentExport.js';
import {roomBeaconExcel} from '../models/roomBeaconExcel.js';
import ComputationLoader from './ComputationLoader.jsx';
import {validRoomBeaconPosition, ROOM_SIGNAL_COLOR_STOPS} from "../engines/roomSignal.js";
import RoomSignalOverlay, {RoomSignalHeatmap} from "./RoomSignalOverlay.jsx";
import CoverageSummary from "./CoverageSummary.jsx";
import {
  MODEL_BEACON_COLOR, ANNOTATED_BEACON_COLOR, BEACON_DOT_RADIUS,
  OVERLAPPING_ANNOTATION_RADIUS, overlappingAnnotatedBeaconIds,
} from "../models/beaconMarkers.js";
import { sourceWaypointGraph } from "../models/sourceWaypoints.js";
import { beaconCountSummary, beaconLabel, nearbyBeacons, nearbyBeaconPois, compareAnnotatedBeacons } from "../models/beaconRules.js";
import WaypointCoverageOverlay from "./WaypointCoverageOverlay.jsx";
import { overlayPoint, overlayTransform, snapFloorPlanOverlay } from "../models/floorPlanOverlay.js";
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { pointInPolygon } from '../engines/floorGeometry.js';
import { boundsOf, moveObject, resizeObject, moveVertex, rotatedPoint, rotationFromCenter } from "../engines/geometry.js";
import { clientToWorld, fitView, fitImageView, snapPoint, zoomView, rotatedViewport, panView, mapRotation, gestureView, viewportToWorld, resizeView } from "../engines/coordinates.js";
import { mapObjectBounds, scheduleMapPaint } from '../engines/mapRendering.js';
import { LAYERS, makeObject, visibleAnnotation } from "../models/drawing.js";
import CoverageOverlay from "./CoverageOverlay.jsx";
import { analyzeCoverage } from "../engines/coverage.js";
import { DEFAULT_PLANNING_SETTINGS } from "../engines/deploymentPlanner.js";
import { BEACON_PROFILES } from "../engines/beaconPlacement.js";
import { geometryForProject } from "../models/deployments.js";

const pointString = (points = []) => points.map(({ x, y }) => `${x},${y}`).join(" ");
const polygonTools = new Set(["room", "polygon", "walkableArea", "restrictedArea", "voidArea", "buildingBoundary", "nonWalkableArea"]);
const lineTools = new Set(["polyline", "wall", "walkablePath"]);
const boxTools = new Set(["rectangle"]);

const ObjectShape = memo(function ObjectShape({ object, color, selected, onPointerDown }) {
  const bounds = boundsOf(object);
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const hideLabel = /\b(?:wash\s*rooms?|restrooms?|toilets?)\b/i.test(`${object.name || ""} ${object.category || ""} ${object.metadata?.sourceType || ""}`) || /^D(?:[\s-]*\d|[\s-]*blocks?\b)/i.test(object.name || "");
  const common = { onPointerDown: (event) => onPointerDown(event, object), className: "drawing-object", ...(object.fillColor ? { style: { fill: object.fillColor, fillOpacity: .45, stroke: object.fillColor } } : {}) };
  let shape;

  if (["rectangle", "room"].includes(object.type) && !object.points) {
    shape = <rect {...common} x={object.x} y={object.y} width={object.width} height={object.height} rx={object.type === "room" ? 2 : 0} />;
  } else if (["room", "polygon", "walkableArea", "restrictedArea", "voidArea", "buildingBoundary", "nonWalkableArea"].includes(object.type)) {
    shape = object.holes?.length ? <path {...common} fillRule="evenodd" d={[object.points, ...object.holes].map(ring => `M ${ring.map(p => `${p.x},${p.y}`).join(' L ')} Z`).join(' ')} /> : <polygon {...common} points={pointString(object.points)} />;
  } else if (["polyline", "wall", "walkablePath"].includes(object.type)) {
    shape = <polyline {...common} points={pointString(object.points)} />;
  } else if (object.type === "poi") {
    shape = (
      <g {...common}>

        <circle cx={object.x} cy={object.y} r="12" className={object.origin === "reference" ? "reference-hit-target" : undefined} />

        <circle className="poi-core" cx={object.x} cy={object.y} r={object.origin === "reference" ? 3 : 4} />

        <title>{object.name || object.category} · {object.category}</title>

        {!hideLabel && (object.origin !== "reference" || selected) && <text x={object.x + 17} y={object.y + 5}>
          {object.name || object.category}
        </text>}


      </g>
    );
  } else if (object.type === "text") {
    shape = <text {...common} x={object.x} y={object.y} fontSize={object.fontSize || 18}>
      {object.text}
    </text>;
  }

  return (
    <g data-object-id={object.id} data-origin={object.origin} data-object-type={object.type} data-category={object.category} data-source-type={object.metadata?.sourceType} className={`object-group ${selected ? "is-selected" : ""}`} style={{ "--object-color": color }}>

      <g transform={`rotate(${object.rotation || 0} ${center.x} ${center.y})`}>
        {shape}
      </g>


    </g>
  );
});

const annotationEntryBounds = entry => mapObjectBounds(entry.object);
const graphItemBounds = item => item.bounds;
const beaconBounds = beacon => ({ x: beacon.x - 16, y: beacon.y - 16, width: 32, height: 32 });

const AnnotationObjects = memo(function AnnotationObjects({ objects, layers, selectedId, onPointerDown, viewUpdater, renderAll, onReady }) {
  const entries = useMemo(() => LAYERS.filter(layer => layers[layer.id]?.visible && ![
    'floorPlan', 'navigationGraph', 'beacons', 'navigationBeacons', 'disabledBeacons', 'warnings', 'coverage',
  ].includes(layer.id)).flatMap(layer => objects.filter(object => object.layerId === layer.id && visibleAnnotation(object))
    .map(object => ({ object, color: layer.color }))), [objects, layers]);
  const selected = useCallback(entry => entry.object.id === selectedId, [selectedId]);
  return <ProgressiveMapLayer items={entries} getBounds={annotationEntryBounds} views={viewUpdater} selected={selected} renderAll={renderAll} onReady={onReady}
    renderItem={({ object, color }) => <ObjectShape key={object.id} object={object} color={color} selected={object.id === selectedId} onPointerDown={onPointerDown} />} />;
});

function SelectionHandles({ object, onHandleDown }) {
  if (!object || object.type === "poi" || object.type === "text") return null;
  const bounds = boundsOf(object);
  const handles = {
    nw: [bounds.x, bounds.y], ne: [bounds.x + bounds.width, bounds.y],
    se: [bounds.x + bounds.width, bounds.y + bounds.height], sw: [bounds.x, bounds.y + bounds.height],
  };
  const centerX = bounds.x + bounds.width / 2;
  return (
    <g className="selection-box">

      <rect x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height} />

      {object.points && polygonTools.has(object.type) && object.points.map((point, index) => { const p = rotatedPoint(point, { x: centerX, y: bounds.y + bounds.height / 2 }, object.rotation || 0); return <circle key={`vertex-${index}`} className="resize-handle" cx={p.x} cy={p.y} r="5" aria-label={`Move vertex ${index + 1}`} onPointerDown={event => onHandleDown(event, "vertex", index)} />; })}

      {!(object.points && polygonTools.has(object.type)) && Object.entries(handles).map(([handle, [x, y]]) => (
        <rect key={handle} className="resize-handle" x={x - 5} y={y - 5} width="10" height="10" onPointerDown={(event) => onHandleDown(event, "resize", handle)} />
      ))}

      <line x1={centerX} y1={bounds.y} x2={centerX} y2={bounds.y - 28} />

      <circle className="rotate-handle" cx={centerX} cy={bounds.y - 32} r="6" onPointerDown={(event) => onHandleDown(event, "rotate")} />


    </g>
  );
}

function FloorPlan({ project, source }) {
  if (!source || project.layers.floorPlan?.visible === false) return null;
  const width = Number(project.drawingWidthPixels) || 1200;
  const height = Number(project.drawingHeightPixels) || 800;
  return <image className={`floor-source ${project.floorAnalysis?.method === "aligned-venue-reference" ? "reference-source" : ""}`} href={source} x="0" y="0" width={width} height={height} preserveAspectRatio="none" style={{opacity:1}} />;
}

export default function StudioCanvas({ beaconMoveEnabled=false, onBeaconMoveEnabledChange, mobileGenerationTarget, mobileToolsTarget, onMobileToolsClose, floorLoading = false, onFloorReady, floors = [], floor, onFloorChange, onToolChange, roomSignal, computationBusy, onGenerateHeatmap, roomBeaconSelection, onRoomBeaconEdit, onRoomBeaconSelect, htmlDemo, showHtmlDemo, onShowHtmlDemo, onGenerateHtmlDemo, demoBusy, beaconEditingDisabled, project, tool, poiCategory, selectedId, onSelect, onAdd, onChange, onDelete, graphSelection, setGraphSelection, onGraphAction, route, setBeaconSelection, onBeaconAction, focusLocation, beaconSelection, onOverlayChange, onBeaconViewChange, onAnnotatedBeaconsChange, onBeaconLabelsChange }) {
  const svgRef = useRef(null);
  const roomLabelsView=useRef(null);
  const annotationObjectsView = useRef(new Set());
  const containerRef = useRef(null);
  const [addingRoomBeacon,setAddingRoomBeacon]=useState(false);
  const setBeaconMoveEnabled=onBeaconMoveEnabledChange;
  const movingBeacons = beaconMoveEnabled || tool === 'beaconMove';
  const pinEditing = movingBeacons || tool === 'beaconInsert' || addingRoomBeacon;
  useEffect(() => { setBeaconMoveEnabled(false); setAddingRoomBeacon(false); }, [project.annotationFloor, project.apiMapContext?.buildingId]);
  const [fullscreen, setFullscreen] = useState(false);
  const [mapToolsOpen, setMapToolsOpen] = useState(false);
  const [phoneLayout,setPhoneLayout]=useState(()=>window.matchMedia('(max-width: 600px)').matches);
  useEffect(()=>{
    const media=window.matchMedia('(max-width: 600px)');
    const change=()=>setPhoneLayout(media.matches);
    media.addEventListener('change',change);
    return ()=>media.removeEventListener('change',change);
  },[]);
  const touchPointers = useRef(new Map());
  const notify = useSnackbar();
  const setMapError = useCallback(message => { if (message) notify(message, 'error'); }, [notify]);
  const [displayLoading, setDisplayLoading] = useState('');
  const [heatmapRendering, setHeatmapRendering] = useState(false);
  const displayTask = useRef(null);
  const displayKey = beaconDisplayKey(project);
  function changeBeaconDisplay(patch, apply, label) {
    if (displayTask.current) return;
    const target = { ...project, ...patch };
    const task = { key: beaconDisplayKey(target), waiting: new Set(displayedBeaconLayers(target)) };
    displayTask.current = task;
    setDisplayLoading(label);
    // Commit the preference immediately, before a floor change can cancel rendering.
    try { apply(); }
    catch (error) { displayTask.current = null; setDisplayLoading(''); setMapError(error.message); }
  }
  function beaconLayerSettled(layer) {
    const task = displayTask.current;
    if (!task || task.key !== displayKey) return;
    task.waiting.delete(layer);
    if (!task.waiting.size) { displayTask.current = null; setDisplayLoading(''); }
  }
  useEffect(() => {
    const task = displayTask.current;
    if (task?.key === displayKey && !task.waiting.size) { displayTask.current = null; setDisplayLoading(''); }
  }, [displayKey]);
  useEffect(() => { displayTask.current = null; setDisplayLoading(''); }, [project.annotationFloor, project.apiMapContext?.buildingId]);

  const [annotationOpacity,setAnnotationOpacity]=useState(1),[imageState,setImageState]=useState({url:'',status:''});
  const rotationRef = useRef(0);
  const cameraAnimation = useRef(null);
  const lastMarkerScale = useRef(null);
  const viewportRect = useRef(null);
  const mapElements = useRef({ symbols: [] });
  const cameraPaint = useRef(null);
  if (!cameraPaint.current) cameraPaint.current = scheduleMapPaint(() => handlers.current.paintView());
  const rawApiImage=useMemo(()=>{try{return apiFloorImage(project);}catch(e){return {error:e.message};}},[project.apiMapContext,project.annotationFloor,project.annotationAlignment,project.drawingWidthPixels,project.drawingHeightPixels]);
  const imageReady=rawApiImage?.url===imageState.url&&imageState.status==='ready';
  const apiImage=useMemo(()=>imageReady?alignApiFloorImage(rawApiImage,imageState.width,imageState.height):null,[rawApiImage,imageReady,imageState.width,imageState.height]);
  useEffect(()=>{
    if(!rawApiImage?.url||(imageState.url===rawApiImage.url&&imageState.status==='ready'))return;
    let active=true;const image=new Image();
    setImageState({url:rawApiImage.url,status:'loading'});
    const timeout=setTimeout(()=>{if(active)setImageState({url:rawApiImage.url,status:'error'});active=false;},30000);
    image.onload=()=>{clearTimeout(timeout);if(active)setImageState({url:rawApiImage.url,status:'ready',width:image.naturalWidth,height:image.naturalHeight});};
    image.onerror=()=>{clearTimeout(timeout);if(active)setImageState({url:rawApiImage.url,status:'error'});};
    image.src=rawApiImage.url;
    return ()=>{active=false;clearTimeout(timeout);image.onload=null;image.onerror=null;};
  },[rawApiImage?.url]);
  const imageFailed=rawApiImage?.url===imageState.url&&imageState.status==='error';
  useEffect(()=>setAnnotationOpacity(1),[project.annotationFloor,project.apiMapContext?.buildingId]);
  const fitBoundsRef=useRef(null);
  const drawingBounds={x:0,y:0,width:Number(project.drawingWidthPixels)||1200,height:Number(project.drawingHeightPixels)||800};
  const imageBounds=apiImage?.bounds,x=Math.min(0,imageBounds?.x??0),y=Math.min(0,imageBounds?.y??0);
  fitBoundsRef.current={image:!!apiImage,bounds:{x,y,width:Math.max(drawingBounds.width,imageBounds?imageBounds.x+imageBounds.width:0)-x,height:Math.max(drawingBounds.height,imageBounds?imageBounds.y+imageBounds.height:0)-y}};
  function fitUploadedImage(bounds,rect){
    const topItems=containerRef.current.querySelectorAll('.map-controls,.map-status,.beacon-top-actions,.beacon-summary-toolbar,.mobile-map-actions');
    const bottomItems=containerRef.current.querySelectorAll('.polygon-legend,.canvas-hint');
    const topRects = [...topItems].map(node => node.getBoundingClientRect()).filter(box => box.width && box.height);
    const top = Math.min(rect.height * 0.4, Math.max(0, ...topRects.map(box => box.bottom - rect.top)) + 12);
    const bottomRects = [...bottomItems].map(node => node.getBoundingClientRect()).filter(box => box.width && box.height);
    const bottom = Math.min(rect.height * 0.25, Math.max(0, ...bottomRects.map(box => rect.bottom - box.top)) + 12);
    return fitImageView(bounds,rect.width,rect.height,top,bottom);
  }
  const heatmapReady=!!(project.roomSignalSettings?.enabled&&!project.temporaryHtmlDemo&&!roomSignal.result?.error&&roomSignal.result?.rooms?.length);
  useEffect(()=>{if(!heatmapReady)setAddingRoomBeacon(false);},[heatmapReady]);
  const roomLabels=useMemo(()=>annotationLabelObjects(project.objects),[project.objects]);

  const [exporting,setExporting]=useState(false);
  async function saveScreenshot(){
    setExporting(true);setMapError('');
    try{await exportCanvasPng(svgRef.current,{
      filename:placementScreenshotName(project),
      roomBeaconLabels:Object.fromEntries((roomSignal.result?.rooms||[]).flatMap(room=>
        room.beacons.map(beacon=>[beacon.id,{name:room.name,roomId:room.id}]))),
    });}
    catch(error){setMapError(error.message);}
    finally{setExporting(false);}
  }
  useEffect(() => { const changed = () => setFullscreen(document.fullscreenElement === containerRef.current); document.addEventListener("fullscreenchange", changed); return () => document.removeEventListener("fullscreenchange", changed); }, []);
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const svg = svgRef.current;
      if (!svg) return;

      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const previous = viewportRect.current;
      viewportRect.current = rect;
      if (previous && rect.width === previous.width && rect.height === previous.height) return;
      stopCameraAnimation();
      applyView(resizeView(viewRef.current, rect));
      if (interaction.current?.mode === 'touchGesture') beginTouchGesture();
      else if (interaction.current?.mode === 'pan' && touchPointers.current.size === 1) {
        const pointer = [...touchPointers.current.values()][0];
        Object.assign(interaction.current, {
          view: { ...viewRef.current }, clientX: pointer.clientX, clientY: pointer.clientY,
        });
      }
    });

    observer.observe(svgRef.current);
    const updatePosition = () => { viewportRect.current = svgRef.current.getBoundingClientRect(); };
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', updatePosition, true);
      cameraPaint.current.cancel();
    };
  }, []);
  async function toggleFullscreen() { try { if (document.fullscreenElement) await document.exitFullscreen(); else await containerRef.current.requestFullscreen(); } catch { setMapError("Fullscreen is unavailable in this browser."); } }
  const viewRef = useRef({ x: 0, y: 0, width: 1200, height: 800 });
  const interaction = useRef(null);
  const suppressPanClick = useRef(false);
  const handlers = useRef();
  const objectDown = useCallback((event, object) => handlers.current.handleObjectDown(event, object), []);
  const [draftPoints, setDraftPoints] = useState([]);
  const [draftCursor, setDraftCursor] = useState(null);
  const [rectDraft, setRectDraft] = useState(null);
  const [previewObject, setPreviewObject] = useState(null);
  const [previewOverlay, setPreviewOverlay] = useState(null);
  const overlay = previewOverlay || project.floorPlanOverlay;
  const overlayEditing = tool === "alignMap" && !!overlay && !project.layers.floorPlan?.locked;
  const referencePoints = useMemo(() => project.objects.flatMap(object => object.points || ((Number.isFinite(object.x) && Number.isFinite(object.y)) ? [{ x: object.x, y: object.y }] : [])), [project.objects]);
  const [spacePressed, setSpacePressed] = useState(false);
  const source = useMemo(() => {
    const background = project.floorPlanPreview || project.file;
    return background && background.type !== "application/pdf" ? URL.createObjectURL(background) : null;
  }, [project.file, project.floorPlanPreview]);
  const effectiveOpacity=apiImage||source?annotationOpacity:1;
  const selected = project.objects.find((object) => object.id === selectedId);
  const width = Number(project.drawingWidthPixels) || 1200;
  const height = Number(project.drawingHeightPixels) || 800;

  useEffect(() => () => source && URL.revokeObjectURL(source), [source]);
  useEffect(() => {
    const down = (event) => {
      if (["INPUT", "SELECT", "TEXTAREA"].includes(event.target?.tagName)) return;
      if (event.code === "Space" && !event.repeat) { event.preventDefault(); setSpacePressed(true); }
      if (event.key === "Escape") { onToolChange?.("pan"); setMapToolsOpen(false); setBeaconMoveEnabled(false); setAddingRoomBeacon(false); setDraftPoints([]); setRectDraft(null); }
      if (event.key === "Enter" && draftPoints.length > 1) finishPath();
    };
    const up = (event) => event.code === "Space" && setSpacePressed(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  });

  useEffect(() => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    viewportRect.current = rect;
    const active=fitBoundsRef.current,box=active.bounds;
    const usePaddedFit = active.image || window.matchMedia("(max-width: 900px)").matches;
    const next = usePaddedFit ? fitUploadedImage(box, rect) : fitView(box.width, box.height, rect.width, rect.height);
    if (!usePaddedFit) { next.x += box.x; next.y += box.y; }
    viewRef.current = next;
    applyView(next);
  }, [width, height, source,apiImage]);
  useEffect(() => {
    if (!focusLocation || !Number.isFinite(focusLocation.x) || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect(), w = Math.min(width, 300), h = w * rect.height / rect.width;
    const next = { x: focusLocation.x - w / 2, y: focusLocation.y - h / 2, width: w, height: h }; viewRef.current = next; applyView(next);
  }, [focusLocation]);
  useEffect(() => { const active = interaction.current; if (active?.mode === "beaconMove") svgRef.current.querySelector(`[data-beacon-id="${active.beacon.id}"]`)?.removeAttribute("transform"); }, [project.beaconPlan]);

  useEffect(()=>{
    const svg=svgRef.current;let gesture;
    const wheel=event=>{if(gesture){event.preventDefault();return;}handlers.current.handleWheel(event);};
    const start=event=>{event.preventDefault();handlers.current.stopCameraAnimation();if(touchPointers.current.size>=2)return;gesture={angle:rotationRef.current,view:{...viewRef.current},scale:event.scale||1};};
    const change=event=>{
      event.preventDefault();if(!gesture||touchPointers.current.size>=2)return;
      const view=gesture.view,center={x:view.x+view.width/2,y:view.y+view.height/2};
      viewRef.current=zoomView(view,(event.scale||1)/gesture.scale,center);
      handlers.current.rotateMap(gesture.angle+(event.rotation||0));
    };
    const end=()=>{gesture=null;};
    svg.addEventListener('wheel',wheel,{passive:false});
    svg.addEventListener('gesturestart',start,{passive:false});svg.addEventListener('gesturechange',change,{passive:false});svg.addEventListener('gestureend',end);
    return ()=>{svg.removeEventListener('wheel',wheel);svg.removeEventListener('gesturestart',start);svg.removeEventListener('gesturechange',change);svg.removeEventListener('gestureend',end);};
  },[]);

  function applyView(view) {
    viewRef.current = view;
    cameraPaint.current.request();
  }

  const refreshMapElements = useCallback(() => {
    const svg = svgRef.current;
    if (!svg) return;
    mapElements.current = {
      world: svg.querySelector('[data-map-world]'),
      symbols: [...svg.querySelectorAll('[data-beacon-symbol], [data-map-screen-symbol]')].filter(node => !node.closest('[data-overview-batch]')),
      popup: svg.querySelector('[data-beacon-popup]'),
      rotationLabel: containerRef.current.querySelector('[data-map-rotation]'),
    };
    lastMarkerScale.current = null;
    cameraPaint.current.request();
  }, []);
  useLayoutEffect(refreshMapElements);

  function paintView() {
    const svg = svgRef.current;
    if (!svg) return;

    const view = viewRef.current;
    const pixelWidth = viewportRect.current?.width || 1200;
    const markerScale = view.width / pixelWidth;
    svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.width} ${view.height}`);
    mapElements.current.world?.setAttribute(
      'transform',
      `rotate(${rotationRef.current} ${view.x + view.width / 2} ${view.y + view.height / 2})`
    );
    const visibleView = rotatedViewport(view, rotationRef.current);
    roomLabelsView.current?.(visibleView, pixelWidth);
    for (const update of annotationObjectsView.current) update(visibleView);

    if (markerScale !== lastMarkerScale.current) {
      mapElements.current.symbols.forEach(symbol => {
        symbol.setAttribute('transform', `translate(${symbol.dataset.x} ${symbol.dataset.y}) scale(${markerScale})`);
      });
      lastMarkerScale.current = markerScale;
    }

    const rotationLabel = mapElements.current.rotationLabel;
    const degrees = String(Math.round(rotationRef.current));
    if (rotationLabel && rotationLabel.textContent !== degrees) rotationLabel.textContent = degrees;

    const popup = mapElements.current.popup;
    if (popup) {
      popup.setAttribute('transform', popupTransform(
        Number(popup.dataset.x), Number(popup.dataset.y), Number(popup.dataset.height), pixelWidth
      ));
    }
  }

  function stopCameraAnimation() {
    cancelAnimationFrame(cameraAnimation.current);
    cameraAnimation.current = null;
  }

  useEffect(() => stopCameraAnimation, [project.objects]);

  const zoomToRoomCluster = useCallback(target => {
    stopCameraAnimation();
    const startView = { ...viewRef.current };
    const startCenter = { x: startView.x + startView.width / 2, y: startView.y + startView.height / 2 };
    const targetWidth = Math.max(80, Math.min(startView.width, target.width));
    const started = performance.now();
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 250;

    const tick = now => {
      const progress = duration ? Math.min(1, (now - started) / duration) : 1;
      const eased = progress * (2 - progress);
      const width = startView.width * (targetWidth / startView.width) ** eased;
      const height = width * startView.height / startView.width;
      const centerX = startCenter.x + (target.x - startCenter.x) * eased;
      const centerY = startCenter.y + (target.y - startCenter.y) * eased;
      const next = { x: centerX - width / 2, y: centerY - height / 2, width, height };

      viewRef.current = next;
      applyView(next);
      cameraAnimation.current = progress < 1 ? requestAnimationFrame(tick) : null;
    };

    cameraAnimation.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    if (!movingBeacons) return;
    const room = roomSignal.result?.rooms.find(room => room.id === roomBeaconSelection?.roomId);
    const roomBeacon = room?.beacons.find(beacon => beacon.id === roomBeaconSelection?.id);
    const beacon = project.beaconPlan?.beacons.find(beacon => beacon.id === beaconSelection);
    const scale = Number(project.widthMeters) / Number(project.drawingWidthPixels);
    const point = roomBeacon ? { x: roomBeacon.x / scale, y: roomBeacon.y / scale } : beacon;
    if (point) {
      setMapError('');
      zoomToRoomCluster({ x: point.x, y: point.y, width: viewRef.current.width });
    }
  }, [movingBeacons, beaconSelection, roomBeaconSelection?.id]);

  function rotateMap(angle) {
    rotationRef.current = mapRotation(angle);
    applyView(viewRef.current);
  }

  function popupTransform(x, y, popupHeight, pixelWidth) {
    const view = viewRef.current;
    const scale = view.width / (pixelWidth || viewportRect.current?.width || 1200);
    const left = Math.max(view.x + 4 * scale, Math.min(x + 12 * scale, view.x + view.width - 234 * scale));
    const top = Math.max(view.y + 4 * scale, Math.min(y + 20 * scale, view.y + view.height - (popupHeight + 4) * scale));
    return `translate(${left} ${top}) scale(${scale})`;
  }

  function worldPoint(event) {
    return snapPoint(clientToWorld(event, svgRef.current), Number(project.gridSize), project.snapToGrid);
  }

  useEffect(() => { setDraftPoints([]); setDraftCursor(null); }, [tool]);

  function finishPath() {
    if (draftPoints.length < (polygonTools.has(tool) ? 3 : 2)) return;
    onAdd(makeObject(tool, { points: draftPoints }));
    setDraftPoints([]);
    setDraftCursor(null);
  }

  function beginTouchGesture() {
    const svg = svgRef.current;

    if (!svg || touchPointers.current.size < 2) return;

    // Remove inactive pointers and transfer active captures.
    for (const [id] of touchPointers.current) {
        try {
            svg.setPointerCapture(id);
        } catch (error) {
            if (error.name !== "NotFoundError") throw error;

            touchPointers.current.delete(id);

            console.debug(
                "[TouchGesture] Removed inactive pointer:",
                id
            );
        }
    }

    if (touchPointers.current.size < 2) {
        if (interaction.current?.mode === "touchGesture") {
            interaction.current = null;
        }
        return;
    }

    const [first, second] = [
        ...touchPointers.current.values()
    ];

    const center = {
        clientX: (first.clientX + second.clientX) / 2,
        clientY: (first.clientY + second.clientY) / 2,
    };

    const active = interaction.current;

    if (active?.mode === "beaconMove") {
        svg.querySelector(
            `[data-beacon-id="${active.beacon.id}"]`
        )?.removeAttribute("transform");
    }

    interaction.current = {
        mode: "touchGesture",
        view: { ...viewRef.current },
        anchor: viewportToWorld(
            center,
            viewRef.current,
            viewportRect.current,
            rotationRef.current
        ),
        rotation: rotationRef.current,
        distance: Math.max(
            1,
            Math.hypot(
                second.clientX - first.clientX,
                second.clientY - first.clientY
            )
        ),
        angle: Math.atan2(
            second.clientY - first.clientY,
            second.clientX - first.clientX
        ),
    };
}

  function handleTouchMove(event) {
    const pointer = touchPointers.current.get(event.pointerId);
    if (!pointer) return;

    pointer.clientX = event.clientX;
    pointer.clientY = event.clientY;
    const active = interaction.current;
    if (active?.mode !== "touchGesture" || touchPointers.current.size < 2) return;

    event.preventDefault();
    event.stopPropagation();
    const [first, second] = [...touchPointers.current.values()];
    const dx = second.clientX - first.clientX;
    const dy = second.clientY - first.clientY;
    const angle = active.rotation + (Math.atan2(dy, dx) - active.angle) * 180 / Math.PI;
    const center = {
      x: (first.clientX + second.clientX) / 2,
      y: (first.clientY + second.clientY) / 2,
    };

    viewRef.current = gestureView(
      active.view,
      active.anchor,
      center,
      viewportRect.current,
      Math.hypot(dx, dy) / active.distance,
      angle
    );
    rotateMap(angle);
  }

  function handleTouchEnd(event) {
    touchPointers.current.delete(event.pointerId);
    if (interaction.current?.mode !== "touchGesture") return;

    event.preventDefault();
    event.stopPropagation();
    suppressPanClick.current = true;

    if (touchPointers.current.size >= 2) {
      beginTouchGesture();
    } else if (touchPointers.current.size === 1) {
      const pointer = [...touchPointers.current.values()][0];
      interaction.current = {
        mode: "pan",
        clientX: pointer.clientX,
        clientY: pointer.clientY,
        view: { ...viewRef.current },
        moved: true,
      };
    } else {
      interaction.current = null;
    }
  }

  function confirmPinLocation() {
    stopCameraAnimation();
    cameraPaint.current.flush();
    const view = viewRef.current;
    const point = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
    const scale = Number(project.widthMeters) / Number(project.drawingWidthPixels);
    const position = { x: point.x * scale, y: point.y * scale };
    setMapError('');
    if (addingRoomBeacon) {
      const room = roomSignal.result?.rooms.find(room => pointInPolygon(position, room.polygon));
      if (!room) { setMapError('Move the pin inside a room to place a beacon.'); return; }
      onRoomBeaconEdit?.(room, null, { add: true, position });
      return;
    }
    if (!movingBeacons) { onBeaconAction('insert', point); return; }
    if (roomBeaconSelection) {
      const room = roomSignal.result?.rooms.find(room => room.id === roomBeaconSelection.roomId);
      const index = room?.beacons.findIndex(beacon => beacon.id === roomBeaconSelection.id);
      if (room && index >= 0) {
        if (!validRoomBeaconPosition(room, position, roomSignal.result.settings.wallClearance)) {
          setMapError('Keep the pin inside the selected room and away from walls.'); return;
        }
        if (onRoomBeaconEdit?.(room, index, { position }) === true) setBeaconMoveEnabled(false);
      }
      return;
    }
    const beacon = project.beaconPlan?.beacons.find(beacon => beacon.id === beaconSelection);
    if (beacon) {
      if (beacon.locked || project.layers.beacons?.locked) { setMapError('This beacon is locked.'); return; }
      Promise.resolve(onBeaconAction('move', { ...point, id: beacon.id, floorId: beacon.floorId })).then(saved => { if (saved) setBeaconMoveEnabled(false); });
      return;
    }
    if (beaconSelection) { setMapError('Annotated beacons are read-only. Select a generated beacon.'); return; }
    const tolerance = 28 * view.width / (viewportRect.current?.width || 1200);
    const roomCandidates = (roomSignal.result?.rooms || []).flatMap(room => room.beacons.map((beacon, index) => ({
      ...beacon, x: beacon.x / scale, y: beacon.y / scale, roomId: room.id, index,
    })));
    const nearest = [...(project.beaconPlan?.beacons || []), ...roomCandidates].filter(beacon => !beacon.locked)
      .map(beacon => ({ beacon, distance: Math.hypot(beacon.x - point.x, beacon.y - point.y) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (!nearest || nearest.distance > tolerance) { setMapError('Align the pin over a generated beacon, or tap a beacon to select it.'); return; }
    if (nearest.beacon.roomId) onRoomBeaconSelect?.({ roomId: nearest.beacon.roomId, id: nearest.beacon.id, index: nearest.beacon.index });
    else setBeaconSelection(nearest.beacon.id);
  }

  function handlePointerDown(event) {
    const point = worldPoint(event);
   if (
    (tool === "pan" && !addingRoomBeacon) ||
    spacePressed ||
    event.button === 1
) {
      event.currentTarget.setPointerCapture(event.pointerId);
      interaction.current = { mode: "pan", clientX: event.clientX, clientY: event.clientY, view: { ...viewRef.current } };
      return;
    }
    if (tool === "beaconInsert") return;
    if (tool === "beaconMove") { const beacon = project.beaconPlan?.beacons.find(b => b.id === beaconSelection); if (beacon && !beacon.locked) onBeaconAction("move", { ...point, id: beacon.id, floorId: beacon.floorId }); return; }
    if (tool === "graphNode") { onGraphAction("create", point); return; }
    if (tool === "select" || tool === "move") { onSelect(null); return; }
    if (boxTools.has(tool)) {
      event.currentTarget.setPointerCapture(event.pointerId);
      interaction.current = { mode: "rectangle", start: point, type: tool };
      setRectDraft({ x: point.x, y: point.y, width: 0, height: 0 });
      return;
    }
    if (tool === "poi") { onAdd(makeObject("poi", { x: point.x, y: point.y, category: poiCategory, name: poiCategory })); return; }
    if (tool === "text") { onAdd(makeObject("text", { x: point.x, y: point.y })); return; }
    // Pointer events may report detail=0 (unlike mouse click events).
    if ((polygonTools.has(tool) || lineTools.has(tool)) && event.detail <= 1) {
      const first = draftPoints[0], tolerance = 8 * viewRef.current.width / svgRef.current.getBoundingClientRect().width;
      if ((polygonTools.has(tool) || tool === "polyline") && draftPoints.length >= 3 && Math.hypot(point.x - first.x, point.y - first.y) <= tolerance) {
        onAdd(makeObject(tool, { points: tool === "polyline" ? [...draftPoints, { ...first }] : draftPoints }));
        setDraftPoints([]); setDraftCursor(null); return;
      }
      setDraftPoints((points) => [...points, point]);
      setDraftCursor(point);
    }
  }

  function handleOverlayDown(event, mode = "overlayMove") {
    if (!overlayEditing || spacePressed || event.button !== 0) return;
    event.stopPropagation();
    svgRef.current.setPointerCapture(event.pointerId);
    const start = clientToWorld(event, svgRef.current);
    const initial = { ...overlay };
    interaction.current = { mode, start, overlay: initial, currentOverlay: initial };
  }

  function handleObjectDown(event, object) {
    if (spacePressed || event.button === 1 || !["select", "move", "delete"].includes(tool)) return;
    event.stopPropagation();
    if (project.layers[object.layerId]?.locked) return;
    if (tool === "delete") { onDelete(object.id); return; }
    if (tool !== "select" && tool !== "move") return;
    onSelect(object.id);
    const point = worldPoint(event);
    svgRef.current.setPointerCapture(event.pointerId);
    interaction.current = { mode: "move", object, start: point, current: point };
  }

  function handleBeaconDown(event,beacon,annotated=false){
    if(spacePressed||event.button!==0||!['pan','beaconMove','select','move','delete'].includes(tool))return;
    event.stopPropagation();setBeaconSelection(beacon.id);onSelect(null);
    if(annotated||!movingBeacons||beaconEditingDisabled||beacon.locked||project.layers.beacons?.locked||(!annotated&&project.layers[beacon.enabled===false?'disabledBeacons':'navigationBeacons']?.locked))return;
    if(tool==='delete'){if(!annotated)onBeaconAction('delete',beacon);return;}
    svgRef.current.setPointerCapture(event.pointerId);
    interaction.current={mode:'beaconMove',beacon,annotated,start:worldPoint(event),clientX:event.clientX,clientY:event.clientY};
  }

  function handleHandleDown(event, mode, handle) {
    event.stopPropagation();
    if (!selected || project.layers[selected.layerId]?.locked) return;
    svgRef.current.setPointerCapture(event.pointerId);
    interaction.current = { mode, handle, object: selected };
  }

  function handlePointerMove(event) {
    const active = interaction.current;
    if (!active) {
      if (draftPoints.length) setDraftCursor(worldPoint(event));
      return;
    }
    if(active.mode==='viewRotate'){
      active.moved ||= Math.abs(event.clientX-active.clientX)>=3;
      rotateMap(active.angle+(event.clientX-active.clientX)*.5);return;
    }
    if (active.mode === "pan") {
      if (!active.moved && Math.hypot(event.clientX-active.clientX,event.clientY-active.clientY)<3) return;
      active.moved=true;
      svgRef.current.setPointerCapture(event.pointerId);
      const rect = viewportRect.current;
      const next=panView(active.view,event.clientX-active.clientX,event.clientY-active.clientY,rect.width,rect.height,rotationRef.current);
      viewRef.current = next;
      applyView(next);
      return;
    }
    if (active.mode.startsWith("overlay")) {
      const point = clientToWorld(event, svgRef.current), original = active.overlay;
      let next = { ...original };
      if (active.mode === "overlayMove") {
        next = { ...original, x: original.x + point.x - active.start.x, y: original.y + point.y - active.start.y };
        next = snapFloorPlanOverlay(next, referencePoints, 10 * viewRef.current.width / svgRef.current.getBoundingClientRect().width);
      } else if (active.mode === "overlayScale") {
        const radius = Math.hypot(active.start.x - original.x, active.start.y - original.y);
        next.scale = Math.max(.001, original.scale * Math.hypot(point.x - original.x, point.y - original.y) / Math.max(radius, .001));
      } else {
        const angle = Math.atan2(point.y - original.y, point.x - original.x) - Math.atan2(active.start.y - original.y, active.start.x - original.x);
        next.rotation = original.rotation + angle * 180 / Math.PI;
      }
      active.currentOverlay = next; setPreviewOverlay(next); return;
    }
    const point = worldPoint(event);
    if (active.mode === "graphMove") {
      active.current = point;
      const element = svgRef.current.querySelector(`[data-node-id="${active.node.id}"]`);
      element?.setAttribute("transform", `translate(${point.x - active.start.x} ${point.y - active.start.y})`);
      return;
    }
    if (active.mode === "beaconMove") { if(Math.hypot(event.clientX-active.clientX,event.clientY-active.clientY)<3)return; active.current = point; svgRef.current.querySelector(`[data-beacon-id="${active.beacon.id}"]`)?.setAttribute("transform", `translate(${point.x - active.start.x} ${point.y - active.start.y})`); return; }
    if (active.mode === "rectangle") {
      setRectDraft({ x: Math.min(active.start.x, point.x), y: Math.min(active.start.y, point.y), width: Math.abs(point.x - active.start.x), height: Math.abs(point.y - active.start.y) });
    } else if (active.mode === "move") {
      active.current = point;
      const dx = point.x - active.start.x;
      const dy = point.y - active.start.y;
      svgRef.current.querySelector(`[data-object-id="${active.object.id}"]`)?.setAttribute("transform", `translate(${dx} ${dy})`);
    } else if (active.mode === "vertex") {
      setPreviewObject(moveVertex(active.object, active.handle, point));
    } else if (active.mode === "resize") {
      setPreviewObject(resizeObject(active.object, active.handle, point, Number(project.gridSize) / 2));
    } else if (active.mode === "rotate") {
      setPreviewObject({ ...active.object, rotation: Math.round(rotationFromCenter(active.object, point)) });
    }
  }

  function handlePointerUp(event) {
    const active = interaction.current;
    if (!active) return;
    if (active.mode === 'pan' && active.tapBeacon) {
      suppressPanClick.current = true;
      if (!active.moved && event.type !== 'pointercancel') {
        if (active.tapBeacon.id) setBeaconSelection(active.tapBeacon.id);
        else {
          for (const room of roomSignal.result?.rooms || []) {
            const index = room.beacons.findIndex(beacon => beacon.id === active.tapBeacon.roomId);
            if (index >= 0) { onRoomBeaconSelect?.({ roomId: room.id, id: active.tapBeacon.roomId, index }); break; }
          }
        }
      }
    } else if (["pan","viewRotate"].includes(active.mode)) suppressPanClick.current=!!active.moved;
    if (active.mode.startsWith("overlay")) {
      if (active.currentOverlay !== active.overlay) onOverlayChange(active.currentOverlay);
      setPreviewOverlay(null); interaction.current = null;
      try { svgRef.current.releasePointerCapture(event.pointerId); } catch { /* Capture may already be released. */ }
      return;
    }
    if (active.mode === "beaconMove" && active.current) { svgRef.current.querySelector(`[data-beacon-id="${active.beacon.id}"]`)?.removeAttribute("transform"); onBeaconAction(active.annotated?"moveAnnotated":"move", { ...active.beacon, x: active.beacon.x + active.current.x - active.start.x, y: active.beacon.y + active.current.y - active.start.y }); }
    if (active.mode === "graphMove") {
      svgRef.current.querySelector(`[data-node-id="${active.node.id}"]`)?.removeAttribute("transform");
      if (active.current) onGraphAction("move", { id: active.node.id, x: active.node.x + active.current.x - active.start.x, y: active.node.y + active.current.y - active.start.y });
    }
    if (active.mode === "rectangle" && rectDraft?.width > 2 && rectDraft?.height > 2) {
      const data = active.type === "room" ? {
        points: [
          { x: rectDraft.x, y: rectDraft.y }, { x: rectDraft.x + rectDraft.width, y: rectDraft.y },
          { x: rectDraft.x + rectDraft.width, y: rectDraft.y + rectDraft.height }, { x: rectDraft.x, y: rectDraft.y + rectDraft.height },
        ]
      } : rectDraft;
      onAdd(makeObject(active.type, data));
    }
    if (active.mode === "move") {
      const group = svgRef.current.querySelector(`[data-object-id="${active.object.id}"]`);
      group?.removeAttribute("transform");
      const dx = active.current.x - active.start.x;
      const dy = active.current.y - active.start.y;
      if (dx || dy) onChange(moveObject(active.object, dx, dy));
    }
    if (["resize", "rotate", "vertex"].includes(active.mode) && previewObject) onChange(previewObject);
    try { svgRef.current.releasePointerCapture(event.pointerId); } catch { /* capture may already be released */ }
    interaction.current = null;
    setRectDraft(null);
    setPreviewObject(null);
  }

  function handleWheel(event) {
    event.preventDefault();
    stopCameraAnimation();
    if(event.altKey){rotateMap(rotationRef.current+(event.deltaX||event.deltaY)*.3);return;}
    const anchor = viewportToWorld(event, viewRef.current, viewportRect.current, rotationRef.current);
    const factor = Math.exp(-event.deltaY * 0.0015);
    const next = zoomView(viewRef.current, factor, anchor);
    viewRef.current = next;
    applyView(next);
  }

  function fit() {
    stopCameraAnimation();
    const rect = svgRef.current.getBoundingClientRect();
    viewportRect.current = rect;
    const box=fitBoundsRef.current.bounds;
    const usePaddedFit = fitBoundsRef.current.image || window.matchMedia("(max-width: 900px)").matches;
    const next = usePaddedFit ? fitUploadedImage(box, rect) : fitView(box.width, box.height, rect.width, rect.height);
    if (!usePaddedFit) { next.x += box.x; next.y += box.y; }
    viewRef.current = next;
    applyView(next);
  }

  const displayObjects = previewObject ? project.objects.map((object) => object.id === previewObject.id ? previewObject : object) : project.objects;
  const draftPath = [...draftPoints, ...(draftCursor ? [draftCursor] : [])];
  handlers.current = {
handleObjectDown, handleBeaconDown, handleWheel, rotateMap, stopCameraAnimation, paintView, beaconAction: onBeaconAction, nodeDown: (e, node) => {
      if (spacePressed || e.button === 1 || !["select", "move", "graphConnect"].includes(tool)) return; e.stopPropagation();
      if (tool === "graphConnect" && graphSelection?.kind === "node" && graphSelection.id !== node.id) { onGraphAction("connect", { source: graphSelection.id, target: node.id }); setGraphSelection(null); return; }
      setGraphSelection({ id: node.id, kind: "node" });
      if (!project.layers.navigationGraph?.locked && ["select", "move"].includes(tool)) { svgRef.current.setPointerCapture(e.pointerId); interaction.current = { mode: "graphMove", node, start: worldPoint(e) }; }
    }, edgeDown: (e, edge) => { if (spacePressed || e.button === 1 || !["select", "move"].includes(tool)) return; e.stopPropagation(); setGraphSelection({ id: edge.id, kind: "edge" }); }
};
  const sourceWaypoints = useMemo(() => {
    try { return { graph: sourceWaypointGraph(project) }; }
    catch (error) { return { error: error.message }; }
  }, [project.annotationData, project.waypointData, project.annotationAlignment,
    project.annotationFloor, project.widthMeters, project.drawingWidthPixels, project.drawingHeightPixels]);
  const drawingGraph = sourceWaypoints.graph || project.graph;
  const waypointItems = useMemo(() => {
    const nodes = new Map(drawingGraph.nodes.map(node => [node.id, node]));
    return [
      ...drawingGraph.edges.flatMap(edge => {
        const a = nodes.get(edge.source), b = nodes.get(edge.target);
        if (!a || !b) return [];
        return [{ kind: 'edge', edge, a, b, bounds: {
          x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y),
        } }];
      }),
      ...drawingGraph.nodes.map(node => ({ kind: 'node', node, bounds: beaconBounds(node) })),
    ];
  }, [drawingGraph]);
  const waypointPaths = useMemo(() => waypointOverviewPaths(waypointItems, route?.edgeIds), [waypointItems, route?.edgeIds]);
  const waypointOverview = <g data-waypoint-overview="true" pointerEvents="none">
    {waypointPaths.map(({ kind, path }) => <path key={kind} d={path} fill="none"
      stroke={kind === 'route' ? '#e54263' : kind === 'connector' ? '#dd8b16' : '#8256c7'}
      strokeWidth={project.floorAnalysis ? kind === 'route' ? 3 : 1 : kind === 'route' ? 7 : 4}
      strokeDasharray={kind === 'connector' ? '8 4' : undefined}
      opacity={project.floorAnalysis && kind !== 'route' ? .65 : 1} vectorEffect="non-scaling-stroke" />)}
  </g>;
  const selectedWaypoint = useCallback(item => graphSelection?.id === (item.edge || item.node).id, [graphSelection]);
  const sourceWaypointDrawing = null;
  // Keep the current waypoint overview/detail level when exporting; expanding it
  // adds node circles that are absent from the displayed map.
  const graphDrawing = project.layers.navigationGraph?.visible && !sourceWaypoints.error && <g className="navigation-graph" pointerEvents={sourceWaypoints.graph ? 'none' : undefined}>
    <ProgressiveMapLayer items={waypointItems} getBounds={graphItemBounds} views={annotationObjectsView} selected={selectedWaypoint} overviewElement={waypointOverview} renderItem={item => {
      if (item.kind === 'edge') {
        const { edge, a, b } = item;
        return <line key={`edge-${edge.id}`} data-source-waypoint-id={edge.sourceId} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
          className={`${a.floorId !== b.floorId ? 'floor-connector' : ''} ${route?.edgeIds.includes(edge.id) ? 'route-edge' : ''}`}
          onPointerDown={sourceWaypoints.graph ? undefined : event => handlers.current.edgeDown(event, edge)}>
          <title>{edge.sourceId || edge.id} · {edge.distance.toFixed(2)} m</title>
        </line>;
      }
      const { node } = item;
      return <g key={`node-${node.id}`} data-node-id={node.id} onPointerDown={sourceWaypoints.graph ? undefined : event => handlers.current.nodeDown(event, node)}>
        <circle cx={node.x} cy={node.y} r={node.type === 'Junction' ? 8 : 5} className={graphSelection?.id === node.id ? 'selected-node' : ''} />
        {!sourceWaypoints.graph && (!project.floorAnalysis || graphSelection?.id === node.id) && (node.metadata?.label || node.type !== 'Corridor') && <text x={node.x + 10} y={node.y - 10}>{node.metadata?.label || node.type} · {node.floorId}</text>}
        <title>{node.id} · {node.type} · {node.floorId}</title>
      </g>;
    }} />
  </g>;

  const beaconView = project.beaconView === 'both' ? 'both' : 'model';
  const annotatedBeaconsOnly = project.annotatedBeaconsOnly === true;
  const showAnnotatedBeacons = annotatedBeaconsOnly || beaconView === 'both';
  const comparison = useMemo(() => {
    if (!showAnnotatedBeacons) return null;
    try { return compareAnnotatedBeacons(project); } catch (error) { return { error: error.message }; }
  }, [showAnnotatedBeacons, beaconView, project.annotationData, project.annotationAlignment, project.annotationFloor, project.widthMeters, project.heightMeters, project.drawingWidthPixels, project.graph, project.beaconPlan,project.annotatedBeaconOverrides]);
  useEffect(() => {
    if (comparison?.error && displayTask.current) { displayTask.current = null; setDisplayLoading(''); setMapError(comparison.error); }
  }, [comparison]);
  const modelBeacons = annotatedBeaconsOnly || ['data', 'missing'].includes(beaconView) ? [] : ['differences', 'extra'].includes(beaconView) ? comparison?.extraBeacons || [] : project.beaconPlan?.beacons || [];
  const popupBeacon = project.layers.beacons?.visible ? modelBeacons.find(b => b.id === beaconSelection && project.layers[b.enabled === false ? "disabledBeacons" : "navigationBeacons"]?.visible !== false) : null;
  
const popupNeighbors = popupBeacon
  ? nearbyBeacons(
      popupBeacon,
      project.beaconPlan.beacons
    )
  : [];

const popupPois=popupBeacon?nearbyBeaconPois(popupBeacon,project):[];

const popupReason = popupBeacon
  ? popupBeacon.origin === 'manual'
    ? 'Manual'
    : popupBeacon.placementRule ||
      popupBeacon.placementStrategy ||
      'Automatic'
  : '';

const popupLines = popupBeacon
  ? [
      // 'Why this beacon is here',
      popupReason,
      `Beacon ${beaconLabel(popupBeacon)} · Distances`,
      ...(popupNeighbors.length
        ? popupNeighbors.map(
            b =>
              `${b.direction}: ${beaconLabel(b)} · ${b.meters.toFixed(2)} m`
          )
        : ['No nearby beacons on this floor']),
      'Nearest POIs',
      ...(popupPois.length?popupPois.map(p=>`${p.name} · ${p.meters.toFixed(2)} m`):['No POIs on this floor'])
    ]
  : [];

const popupHeight = popupLines.length * 16 + 12;

  const referenceBeacons = showAnnotatedBeacons ? comparison?.referenceBeacons || [] : [];
  const displayedCoverage = useMemo(() => {
    if (!showAnnotatedBeacons) return { project };
    const profile = project.beaconProfile || BEACON_PROFILES[0];
    const beacons = [...modelBeacons, ...referenceBeacons.map(b => ({ ...b, coverageRadius: profile.coverageRadius, reliableRadius: project.planningSettings?.reliableRadius ?? DEFAULT_PLANNING_SETTINGS.reliableRadius, marginalRadius: project.planningSettings?.marginalRadius ?? DEFAULT_PLANNING_SETTINGS.marginalRadius }))];
    const coverageProject = { ...project, beaconPlan: { beacons }, coverageAnalysis: null };
    try {
      coverageProject.coverageAnalysis = analyzeCoverage({ graph: project.graph, floorGeometry: geometryForProject(project), beacons, profile, configuration: { ...DEFAULT_PLANNING_SETTINGS, ...project.planningSettings, graphOnly: true } });
      return { project: coverageProject };
    } catch (error) { return { project: coverageProject, error: error.message }; }
  }, [project, beaconView, showAnnotatedBeacons, comparison]);
  const missingIds = new Set((comparison?.missingBeacons || []).map(b => b.id));
  const overlappingAnnotations = useMemo(() => overlappingAnnotatedBeaconIds(
    modelBeacons.filter(beacon => project.layers[beacon.enabled === false ? 'disabledBeacons' : 'navigationBeacons']?.visible !== false),
    referenceBeacons,
  ), [modelBeacons, referenceBeacons, project.layers]);
  const warnedBeaconIds = new Set((project.beaconPlan?.warnings || []).flatMap(w => [w.beaconId, ...(w.beaconIds || [])]).filter(Boolean));
  const visibleModelBeacons = useMemo(() => modelBeacons.filter(b => project.layers[b.enabled === false ? "disabledBeacons" : "navigationBeacons"]?.visible !== false), [modelBeacons, project.layers]);
  const selectedModelBeacon = useCallback(beacon => beacon.id === beaconSelection, [beaconSelection]);
  const beaconDrawing = project.layers.beacons?.visible && <g className="beacon-layer">
    <ProgressiveMapLayer items={visibleModelBeacons} onSettled={() => beaconLayerSettled('model')} overviewRevision={project.beaconLabelsVisible} getBounds={beaconBounds} views={annotationObjectsView} selected={selectedModelBeacon} onCommit={refreshMapElements} renderItem={b => <g key={b.id} data-beacon-id={b.id} opacity={b.enabled === false ? .4 : 1} onPointerDown={e=>handlers.current.handleBeaconDown(e,b)}>
      <g data-beacon-symbol="true" data-x={b.x} data-y={b.y} transform={`translate(${b.x} ${b.y}) scale(${viewRef.current.width / (viewportRect.current?.width || 1200)})`}>
      {beaconView !== "both" && project.layers.warnings?.visible && warnedBeaconIds.has(b.id) && <circle r={12} fill="none" stroke="#dc2626" strokeWidth={2.5} />}
      <circle r={BEACON_DOT_RADIUS} fill={MODEL_BEACON_COLOR} stroke={beaconSelection === b.id ? "#172033" : "white"} strokeWidth={beaconSelection === b.id ? 4 : 2} />
      {beaconView !== "both" && b.locked && <text x={10} y={-10} fontSize="12">L</text>}
      {project.beaconLabelsVisible === true && <text className="beacon-id-label" x={14} y={-12} pointerEvents="none">
        {beaconLabel(b)}
      </text>}
      </g>
      <title>
        {`Beacon ${beaconLabel(b)}\n${(beaconSelection === b.id ? nearbyBeacons(b, project.beaconPlan.beacons) : []).map(n => `${n.direction}: ${beaconLabel(n)} · ${n.meters.toFixed(2)} m`).join("\n")}`}
      </title>
    </g>} />
  </g>;
  const mapInterface=(<>
      <div
        id="map-tools-panel"
        className={`map-interface${mapToolsOpen ? " is-open" : ""}`}
        onClick={event => {
          if (event.target.closest(".generate-placement-button, .room-signal-add")) {
            setMapToolsOpen(false);onMobileToolsClose?.();
          }
        }}
      >
      <div className="phone-view-intro"><h3>Map appearance</h3><p>Adjust the map without changing your beacon placement.</p></div>
      {!phoneLayout && !project.temporaryHtmlDemo && <CoverageSummary project={project} busy={beaconEditingDisabled} onGenerateHeatmap={onGenerateHeatmap} />}

      {heatmapReady&&<div className="room-signal-legend" aria-label="Estimated RSSI colour scale" title="Strongest same-floor signal at 1 m cell centres. Scenario: 12 dB concrete, open doors 0 dB. Missing door positions use a conservative unattenuated path.">
        {/* <strong>Estimated signal strength (RSSI)</strong> */}
        <div className="room-signal-threshold"><span>−80 dBm threshold</span></div>
        <div className="room-signal-colors" style={{background:`linear-gradient(to right, ${ROOM_SIGNAL_COLOR_STOPS.map(s=>`rgb(${s.color.join(',')}) ${(-45-s.rssi)/55*100}%`).join(', ')})`}}><i className="room-signal-threshold-marker" aria-hidden="true"/></div>
        <div className="room-signal-scale"><span>≥ −45 dBm</span><span>≤ −100 dBm</span></div>
        <div className="room-signal-description"><span><b>Stronger · ≥ −80 dBm</b>{/* <br/>Yellow → green → cyan → blue */}</span><span><b>Weaker · &lt; −80 dBm</b>{/* <br/>Blue → purple → pale */}</span></div>

      </div>}

      {heatmapReady&&<div className="room-signal-actions">
        <button className="room-signal-add" type="button" disabled={beaconEditingDisabled||!roomSignal.result?.rooms?.length} aria-pressed={addingRoomBeacon} onClick={()=>setAddingRoomBeacon(!addingRoomBeacon)}>{addingRoomBeacon?"Cancel room beacon placement":"Add room beacon"}</button>
        <button className="room-signal-download" type="button" disabled={beaconEditingDisabled||!roomSignal.result?.rooms?.length||!!roomSignal.result?.error} onClick={()=>{try{downloadFile('room-beacons.xlsx',roomBeaconExcel(roomSignal.result));setMapError('');}catch(error){setMapError(error.message);}}}>Download room beacons Excel</button>
      </div>}

      <div className="map-controls">
        <label className="annotation-opacity-control" title={apiImage||source?'Fade annotations to reveal the aligned floor plan':'A calibrated floor plan is needed to blend layers'}>
          <output>{Math.round(effectiveOpacity*100)}%</output>
          <input aria-label="Annotation opacity" type="range" min="0" max="100" step="1" value={effectiveOpacity*100} disabled={!apiImage&&!source} onChange={e=>setAnnotationOpacity(Number(e.target.value)/100)}/>
          <span>Opacity</span>
        </label>
        <div className="phone-opacity-help"><div><span>Floor plan</span><span>Annotations</span></div><p>{apiImage||source?'Slide left to reveal the floor plan. Slide right for clearer annotations.':'Opacity becomes available when this floor has a calibrated floor-plan image.'}</p></div>
        {/* <button type="button" title="Reset map rotation" onClick={() => { stopCameraAnimation(); rotateMap(0); }}>
          Reset rotation · <span data-map-rotation>{Math.round(rotationRef.current)}</span>°
        </button> */}
        {/* <button className="placement-screenshot-button" type="button" disabled={computationBusy||floorLoading||heatmapRendering||exporting} onClick={saveScreenshot}>{exporting?"Saving image…":"Save placement image"}</button> */}
        {/* <button type="button" onClick={toggleFullscreen}>
          {fullscreen ? "Exit fullscreen" : "Fullscreen"}
        </button> */}

        <label className="beacon-layout-toggle">
          <input
            type="checkbox"
            role="switch"
            disabled={showHtmlDemo} checked={beaconView === "both" && !annotatedBeaconsOnly}
            onChange={event => {
              const value = event.target.checked ? 'both' : 'model';
              changeBeaconDisplay({ beaconView: value, annotatedBeaconsOnly: false }, () => onBeaconViewChange(value), 'Loading beacon layouts…');
            }}
          />
          <span className="beacon-layout-switch" aria-hidden="true" />
          Both layouts
        </label>

        <label className="check-label map-beacon-ids">
          <input type="checkbox" checked={project.beaconLabelsVisible === true} onChange={event => {
            const value = event.target.checked;
            changeBeaconDisplay({ beaconLabelsVisible: value }, () => onBeaconLabelsChange?.(value), 'Updating beacon IDs…');
          }} />
          Show beacon IDs
        </label>

        <label className="beacon-layout-toggle">
          <input type="checkbox" role="switch" disabled={showHtmlDemo} checked={annotatedBeaconsOnly} onChange={event => {
            const value = event.target.checked;
            changeBeaconDisplay({ annotatedBeaconsOnly: value }, () => onAnnotatedBeaconsChange(value), 'Loading annotated beacons…');
          }} />
          <span className="beacon-layout-switch" aria-hidden="true" />
          Show annotated beacons
        </label>
        <p className="phone-display-help">Annotated beacons are existing imported positions. This setting follows you across every floor in the building.</p>

        {/* <button type="button" disabled={demoBusy || !project.graph.edges.length} onClick={() => onGenerateHtmlDemo({})}>Generate HTML demo</button>
        {htmlDemo && <>
          <label className="beacon-layout-toggle">
            <input type="checkbox" role="switch" checked={showHtmlDemo} onChange={e=>onShowHtmlDemo(e.target.checked)} />
            <span className="beacon-layout-switch" aria-hidden="true" />HTML demo placement
          </label>
          <small role="status">Model: {htmlDemo.modelCount} · HTML: {htmlDemo.beacons.length} beacons · Demo settings: min {htmlDemo.settings.minD} m / coverage {htmlDemo.settings.maxD} m</small>
          <button type="button" disabled={demoBusy} onClick={() => onGenerateHtmlDemo({minD:project.planningSettings?.minimumSpacing??6,maxD:project.planningSettings?.maximumSpacing??10})}>Compare using current distances</button>
          {showHtmlDemo && <small>Temporary preview · model placement retained · waypoint-only · LOS exception enabled{htmlDemo.inferredPriorities ? ' · POI priorities inferred where absent' : ''}</small>}
        </>} */}

        {displayedCoverage.error && <SnackbarNotice>Coverage unavailable: {displayedCoverage.error}</SnackbarNotice>}

        {!["model", "data", "both"].includes(beaconView) && comparison && !comparison.error && <small role="status">{comparison.actual} annotated · {comparison.planned} active model · {comparison.missingBeacons.length} missing matches · {comparison.extraBeacons.length} extra</small>}


      </div>

      </div>

  </>);
  return (
    <div ref={containerRef} data-beacon-pin-editing={pinEditing} className={`studio-canvas ${project.floorAnalysis ? "reference-canvas" : ""} ${tool === "pan" || spacePressed ? "is-panning" : ""}`}>

      <MapFloatingControls floors={floors} floor={floor ?? project.annotationFloor ?? project.graph.nodes[0]?.floorId ?? '0'}
        floorConfigs={project.apiMapContext?.floorConfigs || []} onFloorChange={onFloorChange} busy={beaconEditingDisabled || computationBusy || floorLoading || !!displayLoading}
        planAvailable={!!(apiImage || source)} showingPlan={effectiveOpacity === 0} onTogglePlan={() => setAnnotationOpacity(effectiveOpacity === 0 ? 1 : 0)}
        placing={addingRoomBeacon || tool === 'beaconInsert'} moving={movingBeacons}
        onPlace={() => { setAddingRoomBeacon(false); setBeaconMoveEnabled(false); onToolChange?.('beaconInsert'); }}
        onPlaceRoom={heatmapReady ? () => { setBeaconMoveEnabled(false); onToolChange?.('pan'); setAddingRoomBeacon(true); } : undefined}
        onMove={() => { setAddingRoomBeacon(false); onToolChange?.('pan'); setBeaconMoveEnabled(true); }}
        onCancel={() => { setAddingRoomBeacon(false); setBeaconMoveEnabled(false); onToolChange?.('pan'); }} />
      {pinEditing && <>
        <div className="beacon-location-pin" aria-hidden="true">
          <svg viewBox="0 0 40 54"><path d="M20 52C17 44 3 29 3 19a17 17 0 1 1 34 0c0 10-14 25-17 33Z" fill="#087e9e" stroke="white" strokeWidth="3"/><circle cx="20" cy="19" r="6" fill="white"/></svg>
          <span />
        </div>
        <div className="beacon-pin-actions">
          <span className="beacon-pin-step">{movingBeacons ? (beaconSelection || roomBeaconSelection ? 'STEP 2 OF 2 · POSITION' : 'STEP 1 OF 2 · SELECT') : 'CHOOSE A LOCATION'}</span>
          <h3>{movingBeacons ? (beaconSelection || roomBeaconSelection ? 'Choose the new position' : 'Which beacon would you like to move?') : addingRoomBeacon ? 'Place a room beacon' : 'Place a navigation beacon'}</h3>
          <p role="status">{movingBeacons ? (beaconSelection || roomBeaconSelection ? 'Drag the map beneath the pin, then confirm the new location.' : 'Tap a generated beacon on the map, or position the pin over it.') : 'Drag the map beneath the pin. The tip marks your chosen location.'}</p>
          <button type="button" disabled={beaconEditingDisabled || computationBusy || floorLoading} onClick={confirmPinLocation}>
            {movingBeacons ? (beaconSelection || roomBeaconSelection ? 'Move beacon here' : 'Select beacon under pin') : 'Place beacon here'}
          </button>
          <button type="button" className="beacon-pin-cancel" onClick={() => { setAddingRoomBeacon(false); setBeaconMoveEnabled(false); onToolChange?.('pan'); }}>Cancel</button>
        </div>
      </>}
      {(floorLoading||displayLoading||computationBusy||exporting)&&<ComputationLoader label={floorLoading ? 'Loading floor…' : displayLoading || (exporting ? 'Preparing export…' : undefined)}/>}
      {heatmapRendering && !floorLoading && !computationBusy && !displayLoading && !exporting && <div className="map-render-status" role="status"><span aria-hidden="true" />Updating heatmap preview…</div>}
      {project.floorAnalysis && <div className="polygon-legend" aria-label="Map colour legend">
        <span><i className="legend-room" />Rooms / shops</span>
        <span>Corridors: navigation paths</span>
        <span><i className="legend-wall" />Walls</span>
        <span><i className="legend-void" />Void areas</span>
        <span><i className="legend-restricted" />Restricted areas</span>
        <span><i className="legend-boundary" />Boundary</span>
        <span style={{ color: MODEL_BEACON_COLOR }}>● {project.temporaryHtmlDemo ? "HTML demo" : "Model"}</span>
        <span style={{ color: ANNOTATED_BEACON_COLOR }}>● Annotated data</span>
      </div>}

      <div className="mobile-map-actions">
        <button
          type="button"
          aria-controls="map-tools-panel"
          aria-expanded={mapToolsOpen}
          onClick={() => setMapToolsOpen(!mapToolsOpen)}
        >
          {mapToolsOpen ? "Close tools" : "Map tools"}
        </button>
        <button
          type="button"
          onClick={() => {
            setMapToolsOpen(false);
            rotateMap(0);
            requestAnimationFrame(fit);
          }}
        >
          Fit map
        </button>
      </div>

      {phoneLayout && mobileToolsTarget ? createPortal(mapInterface,mobileToolsTarget) : mapInterface}
      {phoneLayout && mobileGenerationTarget && !project.temporaryHtmlDemo && createPortal(<CoverageSummary project={project} busy={beaconEditingDisabled||computationBusy} onGenerateHeatmap={()=>{if(onGenerateHeatmap()!==false)onMobileToolsClose?.();}}/>,mobileGenerationTarget)}
      <div className="phone-map-hint">Drag to pan <span>·</span> Pinch to zoom</div>

      {sourceWaypoints.error && <SnackbarNotice>{sourceWaypoints.error}</SnackbarNotice>}
      {comparison?.error && <SnackbarNotice>
        {comparison.error}
      </SnackbarNotice>}

      {/* {imageFailed&&<SnackbarNotice>Floor-plan image could not be loaded. Showing the annotation map.</SnackbarNotice>} */}
      {imageReady&&!apiImage&&<p className="map-status" role="status">Floor-plan calibration does not match this image. Review the floor configuration to enable blending.</p>}


      {/* <button className="fit-button" type="button" onClick={fit}>Fit to screen</button> */}

      <svg
        ref={svgRef}
        aria-label="Infinite floor planning canvas"
        onPointerDownCapture={event => {
          stopCameraAnimation();
          viewportRect.current = svgRef.current.getBoundingClientRect();
          cameraPaint.current.flush();
          // Consume the later click so a beacon gesture cannot activate an underlying room cluster.
          suppressPanClick.current = !!event.target.closest('[data-beacon-id], [data-room-beacon-id]');
          if (event.pointerType === "touch") {
            touchPointers.current.set(event.pointerId, {
              clientX: event.clientX,
              clientY: event.clientY,
              target: event.target.closest('[data-room-beacon-id]') || svgRef.current,
            });

            if (touchPointers.current.size >= 2) {
              event.preventDefault();
              event.stopPropagation();
              beginTouchGesture();
              return;
            }
          }
          if(event.button===2||(event.button===0&&event.altKey)){
            event.preventDefault();event.stopPropagation();event.currentTarget.setPointerCapture(event.pointerId);
            interaction.current={mode:'viewRotate',clientX:event.clientX,angle:rotationRef.current};return;
          }
          const hitBeacon = event.target.closest('[data-beacon-id], [data-room-beacon-id]');
          const readOnlyBeacon = hitBeacon?.hasAttribute('data-reference-beacon-id');
          const pan = (pinEditing && event.button === 0) || spacePressed || event.button === 1 || (tool === 'pan' && event.button === 0 && !addingRoomBeacon && (!hitBeacon || !movingBeacons || readOnlyBeacon));
          if(pan){
            event.preventDefault();event.stopPropagation();
            event.currentTarget.setPointerCapture(event.pointerId);
            interaction.current={mode:'pan',clientX:event.clientX,clientY:event.clientY,view:{...viewRef.current},
              tapBeacon: hitBeacon && (pinEditing || !movingBeacons || readOnlyBeacon) ? { id: hitBeacon.dataset.beaconId, roomId: hitBeacon.dataset.roomBeaconId } : null};
          }
        }}
        onClickCapture={event=>{if(suppressPanClick.current){event.preventDefault();event.stopPropagation();suppressPanClick.current=false;}}}
        onPointerMoveCapture={handleTouchMove}
        onPointerUpCapture={handleTouchEnd}
        onPointerCancelCapture={handleTouchEnd}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={event => {
          const active = interaction.current;
          if (active?.mode === "beaconMove") {
            svgRef.current.querySelector(`[data-beacon-id="${active.beacon.id}"]`)?.removeAttribute("transform");
            interaction.current = null;
          } else if (active?.mode.startsWith("overlay")) {
            interaction.current = null;
            setPreviewOverlay(null);
          } else {
            handlePointerUp(event);
          }
        }}
        onDoubleClick={finishPath}
        onContextMenu={event=>event.preventDefault()}
        onLostPointerCapture={()=>{if(!touchPointers.current.size&&["pan","viewRotate"].includes(interaction.current?.mode))interaction.current=null;}}
      >

        <defs>

          <pattern id="minor-grid" width={project.gridSize} height={project.gridSize} patternUnits="userSpaceOnUse">

            <path d={`M ${project.gridSize} 0 L 0 0 0 ${project.gridSize}`} className="minor-grid" />


          </pattern>

          <pattern id="major-grid" width={project.gridSize * 5} height={project.gridSize * 5} patternUnits="userSpaceOnUse">

            <rect width="100%" height="100%" fill="url(#minor-grid)" />

            <path d={`M ${project.gridSize * 5} 0 L 0 0 0 ${project.gridSize * 5}`} className="major-grid" />


          </pattern>


        </defs>

        <g data-map-world="true" transform={`rotate(${rotationRef.current} ${viewRef.current.x+viewRef.current.width/2} ${viewRef.current.y+viewRef.current.height/2})`}>
        <rect x="-50000" y="-50000" width="100000" height="100000" className="canvas-paper" />

        {!project.floorAnalysis && <rect x="-50000" y="-50000" width="100000" height="100000" fill="url(#major-grid)" />}

        {apiImage?.url&&<image key={apiImage.url} data-api-floorplan="true" href={apiImage.url} width={apiImage.width} height={apiImage.height} transform={apiImage.transform||undefined} preserveAspectRatio="xMidYMid meet" pointerEvents="none"/>}

        {overlay && source && project.layers.floorPlan?.visible !== false && <g data-floor-plan-overlay="true" transform={overlayTransform(overlay)}>

          <image className="manual-floor-source" href={source} width={overlay.width} height={overlay.height} preserveAspectRatio="none" opacity={1} pointerEvents="none" />

          {overlayEditing && <rect x="0" y="0" width={overlay.width} height={overlay.height} fill="transparent" stroke="#087f69" vectorEffect="non-scaling-stroke" pointerEvents="all" style={{ cursor: "move" }} onPointerDown={event => handleOverlayDown(event)} />}


        </g>}

        {!overlay && <FloorPlan project={project} source={source} />}

        <g data-annotation-layer="true" opacity={effectiveOpacity} visibility={overlay?.geojsonVisible === false||effectiveOpacity===0 ? "hidden" : "visible"}>
          {project.floorAnalysis&&<rect x="-50000" y="-50000" width="100000" height="100000" className="canvas-paper" pointerEvents="none"/>}
          <CoverageOverlay project={displayedCoverage.project} scale={Number(project.widthMeters) / Number(project.drawingWidthPixels)} />
          <AnnotationObjects objects={displayObjects} layers={project.layers} selectedId={selectedId} onPointerDown={objectDown} viewUpdater={annotationObjectsView} onReady={() => onFloorReady?.(project.annotationFloor)} />


        </g>

        {overlayEditing && project.layers.floorPlan?.visible !== false && <g className="selection-box overlay-handles">

          {[[0, 0], [overlay.width, 0], [overlay.width, overlay.height], [0, overlay.height]].map(([x, y], index) => { const p = overlayPoint(overlay, { x, y }); return <circle key={index} className="resize-handle" cx={p.x} cy={p.y} r={6 * viewRef.current.width / (svgRef.current?.getBoundingClientRect().width || 1)} aria-label={`Scale floor plan corner ${index + 1}`} onPointerDown={event => handleOverlayDown(event, "overlayScale")} />; })}

          {(() => {
const top = overlayPoint(overlay, { x: overlay.width / 2, y: 0 }), angle = overlay.rotation * Math.PI / 180, offset = 35 * viewRef.current.width / (svgRef.current?.getBoundingClientRect().width || 1) * (overlay.flipY ? -1 : 1), p = { x: top.x - Math.sin(angle) * offset, y: top.y + Math.cos(angle) * offset }; return <>
              <line x1={top.x} y1={top.y} x2={p.x} y2={p.y} />
              <circle className="rotate-handle" cx={p.x} cy={p.y} r={7 * viewRef.current.width / (svgRef.current?.getBoundingClientRect().width || 1)} aria-label="Rotate floor plan" onPointerDown={event => handleOverlayDown(event, "overlayRotate")} />
            </>;
})()}


        </g>}

        {rectDraft && <rect className="drawing-preview" {...rectDraft} />}

        <g data-waypoint-layer="true">
          {sourceWaypointDrawing}
          {graphDrawing}
        </g>

        <RoomSignalHeatmap annotationOpacity={effectiveOpacity} result={roomSignal.result} grids={roomSignal.grids} project={project} onError={setMapError} onLoadingChange={setHeatmapRendering}/>
        <RoomAnnotationLabels
          opacity={effectiveOpacity}
          rooms={roomLabels}
          viewUpdater={roomLabelsView}
          onZoomCluster={zoomToRoomCluster}
        />

        {beaconDrawing}

        {project.layers.beacons?.visible && <g className="annotated-beacons" aria-label="Annotated beacon comparison">
          <ProgressiveMapLayer items={referenceBeacons} onSettled={() => beaconLayerSettled('annotated')} overviewRevision={project.beaconLabelsVisible} getBounds={beaconBounds} views={annotationObjectsView} selected={selectedModelBeacon} onCommit={refreshMapElements} renderItem={b => {
            const missing = beaconView !== 'data' && missingIds.has(b.id);
            const color = ANNOTATED_BEACON_COLOR;
            const radius = overlappingAnnotations.has(b.id) ? OVERLAPPING_ANNOTATION_RADIUS : BEACON_DOT_RADIUS;
            return <g key={b.id} data-beacon-id={b.id} data-reference-beacon-id={b.sourceId} onPointerDown={e=>handleBeaconDown(e,b,true)}>
              <g data-beacon-symbol="true" data-x={b.x} data-y={b.y} transform={`translate(${b.x} ${b.y}) scale(${viewRef.current.width / (viewportRect.current?.width || 1200)})`}>

              <circle cx={0} cy={0} r={radius} fill={color} stroke="white" strokeWidth={beaconSelection===b.id?4:overlappingAnnotations.has(b.id)?1:2} />

              {(project.beaconLabelsVisible === true || beaconSelection === b.id) && <text className="beacon-id-label" x={14} y={-12} pointerEvents="none">
                {b.name ?? b.label}
              </text>}

              <title>
                {`Annotated beacon ${b.label} · ${missing ? 'No model match within 3 m' : 'Imported annotated position'}\n${(beaconSelection === b.id ? nearbyBeacons(b, comparison.referenceBeacons) : []).map(n => `${n.direction}: ${comparison.referenceBeacons.find(p => p.id === n.id)?.label} · ${n.meters.toFixed(2)} m`).join('\n')}\nSource ID: ${b.sourceId}`}
              </title>
              </g>


            </g>;
          }} />
        </g>}

        <RoomSignalOverlay views={annotationObjectsView} adding={false} result={roomSignal.result} grids={roomSignal.grids} project={project} selection={roomBeaconSelection} onEdit={onRoomBeaconEdit} onSelect={onRoomBeaconSelect} editingDisabled={
    beaconEditingDisabled || pinEditing ||
    (!movingBeacons && !addingRoomBeacon)
} />
        {!project.temporaryHtmlDemo && !annotatedBeaconsOnly && <WaypointCoverageOverlay project={project} />}

        {!project.temporaryHtmlDemo && !annotatedBeaconsOnly && beaconView === "model" && project.layers.warnings?.visible && <g pointerEvents="none">
          {(project.beaconPlan?.warnings || []).filter(w => Number.isFinite(w.x)).slice(0, 100).map((w, i) => <circle key={i} cx={w.x} cy={w.y} r="17" fill="none" stroke="#dc2626" strokeDasharray="4 3" strokeWidth="2">
            <title>
              {w.message}
            </title>
          </circle>)}
        </g>}

        {draftPoints.length >= 3 && (polygonTools.has(tool) || tool === "polyline") && <circle className="drawing-preview" cx={draftPoints[0].x} cy={draftPoints[0].y} r={8 * viewRef.current.width / (svgRef.current?.getBoundingClientRect().width || 1)}>
          <title>Click to close polygon</title>
        </circle>}

        {draftPath.length > 1 && (polygonTools.has(tool)
          ? <polygon className="drawing-preview" points={pointString(draftPath)} />
          : <polyline className="drawing-preview" points={pointString(draftPath)} />)}


        {popupBeacon && <g data-beacon-popup="true" data-x={popupBeacon.x} data-y={popupBeacon.y} data-height={popupHeight} transform={popupTransform(popupBeacon.x, popupBeacon.y, popupHeight)} pointerEvents="none" role="status" aria-label={popupLines.join('. ')}>

          <rect width="230" height={popupHeight} rx="4" fill="#444" fillOpacity=".95" stroke="#fff" strokeOpacity=".3" />

          {popupLines.map((line, i) => <text key={i} x="7" y={17 + i * 16} fill="white" style={{ fontSize: 12, fontFamily: 'Arial, sans-serif', fontWeight: i === 0 ? 600 : 400 }}>
            {line}
          </text>)}


        </g>}

        <SelectionHandles object={overlayEditing ? null : previewObject || selected} onHandleDown={handleHandleDown} />


        </g>
      </svg>

      {/* <div className="canvas-hint">
        {tool === "beaconInsert" ? "Move the map under the pin, then confirm placement · Escape to cancel" : tool === "beaconMove" ? "Select a beacon, move the map under the pin, then confirm · Escape to cancel" : overlayEditing ? "Drag image to align · Corners: uniform scale · Round handle: rotate · Wheel: zoom · Space-drag: pan" : "Drag to pan · Wheel/pinch to zoom · Right-drag or Alt-scroll to rotate 360°"}
      </div> */}


    </div>
  );
}
