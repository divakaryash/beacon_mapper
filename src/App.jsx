import { SnackbarNotice, useSnackbar } from "./components/Snackbar.jsx";
import {buildingDisplayKey,applyBuildingDisplaySettings,readBuildingDisplaySettings,saveBuildingDisplaySettings} from './models/buildingDisplaySettings.js';
import {nameBeacons} from './models/beaconNames.js';
import { dismissBeaconDetails } from './engines/beaconDetails.js';
import {clientRoute} from './models/clientRoute.js';
import {useApiAnnotationImport} from './hooks/useApiAnnotationImport.js';
import ComputationLoader from './components/ComputationLoader.jsx';
import {useRoomSignal} from './hooks/useRoomSignal.js';
import {configureRoomBeacon,prepareRoomHeatmap} from "./engines/roomSignal.js";
import {beaconCountSummary} from "./models/beaconRules.js";
import ApiAnnotationImport from "./components/ApiAnnotationImport.jsx";
import { loadAnnotationInBatches } from "./models/loadAnnotationInBatches.js";
import FloorPlanAlignment from "./components/FloorPlanAlignment.jsx";
import {annotationSetup,annotationFloorNumbers} from "./models/annotatedFloor.js";
import {validateFloorPlanSetup} from "./models/floorPlanSetup.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import StudioCanvas from "./components/StudioCanvas.jsx";
import GraphPanel from "./components/GraphPanel.jsx";
import BeaconPanel from "./components/BeaconPanel.jsx";
import CoveragePanel from "./components/CoveragePanel.jsx";
import ResponsiveRoomBeaconDetails from "./components/ResponsiveRoomBeaconDetails.jsx";
import { BEACON_PROFILES } from "./engines/beaconPlacement.js";
import { NavigationGraph } from "./engines/navigationGraph.js";
import { calculateScale, formatScale } from "./domain/scale.js";
import { measurements, moveObject } from "./engines/geometry.js";
import { useHistory } from "./hooks/useHistory.js";
import { defaultLayers, LAYERS, normalizeProject, POI_CATEGORIES, TOOLS } from "./models/drawing.js";
import { clearProject, loadProject, saveProject } from "./storage/projectStore.js";
import {sampleMall,sampleFloorSvg} from "./samples/sampleMall.js";
import { isPdf, readFloorPlan, analyzeImportedFloor, matchingFloorReference } from "./models/floorPlanImport.js";
import {useDeploymentPlanner} from "./hooks/useDeploymentPlanner.js";
import InstallAppButton from "./components/InstallAppButton.jsx";

function LayersPanel({ project, update }) {
  const panelLayers = LAYERS.filter(layer => ['pois', 'beacons', 'coverage', 'warnings'].includes(layer.id));
  function setLayer(id, field, value) {
    update({ ...project, layers: { ...project.layers, [id]: { ...project.layers[id], [field]: value } } });
  }
  return (
    <section className="panel-section">
      <div className="section-title"><h2>Layers</h2><span>{panelLayers.length}</span></div>
      <div className="layer-list">
        {panelLayers.map((layer) => (
          <div className="layer-row" key={layer.id}>
            <span className="layer-color" style={{ background: layer.color }} />
            <span>{layer.label}</span>
            <button type="button" title={project.layers[layer.id]?.visible ? "Hide layer" : "Show layer"} onClick={() => setLayer(layer.id, "visible", !project.layers[layer.id]?.visible)}>{project.layers[layer.id]?.visible ? "◉" : "○"}</button>
            <button type="button" title={project.layers[layer.id]?.locked ? "Unlock layer" : "Lock layer"} onClick={() => setLayer(layer.id, "locked", !project.layers[layer.id]?.locked)}>{project.layers[layer.id]?.locked ? "🔒" : "·"}</button>
          </div>
        ))}
      </div>
    </section>
  );
}

function Inspector({ object, metersPerPixel, onChange, onDuplicate, onDelete }) {
  if (!object) return <section className="panel-section inspector-empty"><h2>Properties</h2><p>Select an object to inspect its geometry and edit its details.</p></section>;
  const metrics = measurements(object, metersPerPixel);
  const detailed = object.type === "room" || object.type === "poi";
  const field = (name, value) => onChange({ ...object, [name]: value,...(name==="geometryRole"&&value==="voidArea"?{type:"voidArea",layerId:"voidAreas",category:"Void",metadata:{...object.metadata,sourceType:"Void"}}:name==="geometryRole"&&value==="restrictedArea"?{type:"restrictedArea",layerId:"restrictedAreas",category:"Restricted Area",metadata:{...object.metadata,sourceType:"Restricted Area"}}:{}) });
  return (
    <section className="panel-section">
      <div className="section-title"><h2>Properties</h2><span>{object.type}</span></div>
      <label>ID<input value={object.id} readOnly /></label>
      {detailed && <>
        <label>Name<input value={object.name || ""} onChange={(event) => field("name", event.target.value)} /></label>
        <label>Category<input value={object.category || ""} onChange={(event) => field("category", event.target.value)} /></label>
        <label>Floor<input value={object.floor || ""} onChange={(event) => field("floor", event.target.value)} /></label>
      </>}
      {object.type === "text" && <label>Text<input value={object.text || ""} onChange={(event) => field("text", event.target.value)} /></label>}
      <label>Rotation<input type="number" value={Math.round(object.rotation || 0)} onChange={(event) => field("rotation", Number(event.target.value))} /></label>
      <label>Geometry floor ID<input value={object.floorId||"floor-1"} onChange={e=>field("floorId",e.target.value)}/></label>
      {["rectangle","room","polygon","buildingBoundary","walkableArea","restrictedArea","voidArea","nonWalkableArea"].includes(object.type)&&<label>Geometry role<select value={object.geometryRole||(["rectangle","room","polygon"].includes(object.type)?"none":object.type)} onChange={e=>field("geometryRole",e.target.value)}>{[["none","Drawing only"],["buildingBoundary","Building boundary"],["walkableArea","Walkable area"],["restrictedArea","Restricted area"],["voidArea","Void area"],["nonWalkableArea","Non-walkable area"]].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
      {object.type==="wall"&&<label>Wall thickness (m)<input type="number" min=".01" step=".05" value={object.thicknessMeters??.2} onChange={e=>field("thicknessMeters",Number(e.target.value))}/></label>}
      {object.type==="walkablePath"&&<label>Walkable width (m)<input type="number" min=".1" step=".1" value={object.widthMeters??2} onChange={e=>field("widthMeters",Number(e.target.value))}/></label>}
      <div className="metrics-grid">
        {metrics.area !== null && <div><span>Area</span><strong>{metrics.area.toFixed(2)} m²</strong></div>}
        {metrics.perimeter !== null && <div><span>Perimeter</span><strong>{metrics.perimeter.toFixed(2)} m</strong></div>}
        {metrics.length !== null && <div><span>Length</span><strong>{metrics.length.toFixed(2)} m</strong></div>}
        <div><span>Coordinates</span><strong>{object.points?.length ?? 1}</strong></div>
      </div>
      <div className="coordinate-list">
        {(object.points || [{ x: object.x, y: object.y }]).map((point, index) => <code key={index}>{index + 1}: {point.x.toFixed(1)}, {point.y.toFixed(1)} px</code>)}
      </div>
      <div className="button-row"><button className="secondary" type="button" onClick={onDuplicate}>Duplicate</button><button className="danger" type="button" onClick={onDelete}>Delete</button></div>
    </section>
  );
}

export default function App() {
  const clientLink=useMemo(()=>clientRoute(window.location.pathname),[]);
  const client=clientLink.mode==='client';
  const history = useHistory();
  const committedProject = history.project;
  const [liveProject,setLiveProject]=useState(null);
  const [htmlDemo,setHtmlDemo]=useState(null);
  const [showHtmlDemo,setShowHtmlDemo]=useState(false);
  useEffect(()=>{setHtmlDemo(null);setShowHtmlDemo(false);},[committedProject?.graph,committedProject?.objects,committedProject?.beaconPlan,committedProject?.widthMeters]);
  const [buildingDisplaySettings,setBuildingDisplaySettings]=useState(readBuildingDisplaySettings);
  const displaySettingsRef=useRef(buildingDisplaySettings);
  const project=useMemo(()=>applyBuildingDisplaySettings(liveProject||committedProject,buildingDisplaySettings),[liveProject,committedProject,buildingDisplaySettings]);
  const displayProjectRef=useRef(project);displayProjectRef.current=project;
  function setBuildingDisplay(patch){
    const current=displayProjectRef.current;
    if(!current)return;
    const next={...current,...patch},key=buildingDisplayKey(current);
    if(key){
      const settings={...displaySettingsRef.current,[key]:{annotatedBeaconsOnly:next.annotatedBeaconsOnly===true,beaconView:next.beaconView||'model'}};
      displaySettingsRef.current=settings;setBuildingDisplaySettings(settings);saveBuildingDisplaySettings(settings);
    }
    update(next);
  }
  const roomSignal=useRoomSignal(project);
  const [tool, setTool] = useState("pan");
  const [beaconMoveEnabled,setBeaconMoveEnabled]=useState(false);
  const [poiCategory, setPoiCategory] = useState("Store");
  const [selectedId, setSelectedId] = useState(null);
  const notify = useSnackbar();
  const [status, setStatus] = useState("Loading local project…");
  const [graphSelection, setGraphSelection] = useState(null);
  const [route, setRoute] = useState(null);
  const [beaconSelection,setBeaconSelection]=useState(null);
  const [roomBeaconSelection,setRoomBeaconSelection]=useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileToolsTarget,setMobileToolsTarget]=useState(null);
  const [mobileGenerationTarget,setMobileGenerationTarget]=useState(null);
  const [guideStep,setGuideStep]=useState(1);
  const guideBody=useRef(null);
  useEffect(()=>{if(guideBody.current)guideBody.current.scrollTop=0;},[guideStep]);

  useEffect(() => {
    if (!beaconSelection && !roomBeaconSelection) return;
    const dismiss = event => {
      const popup = document.querySelector('[data-beacon-popup]');
      if (!dismissBeaconDetails(event, popup?.getBoundingClientRect())) return;
      setBeaconSelection(null);
      setRoomBeaconSelection(null);
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [beaconSelection, roomBeaconSelection]);



  useEffect(() => {
    if (!settingsOpen) return;

    const dismiss = event => {
      if (event.key === "Escape") setSettingsOpen(false);
    };

    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [settingsOpen]);

  useEffect(()=>setRoomBeaconSelection(null),[project?.annotationFloor,project?.annotationData]);
  useEffect(() => {
    if (/could not|unavailable|failed|invalid|error|first/i.test(status)) notify(status, 'error');
  }, [status, notify]);
  const [importError, setImportError] = useState("");
  useEffect(()=>{
    if(!importError)return;
    const timeout=setTimeout(()=>setImportError(''),5000);
    return ()=>clearTimeout(timeout);
  },[importError]);
  const [importing, setImporting] = useState(false);
  const importRequest = useRef(0);
  const [importMode,setImportMode]=useState("annotated");
  const [pendingMap,setPendingMap]=useState(null);
  const [annotationData,setAnnotationData]=useState(null);
  const [waypointData,setWaypointData]=useState(null);
  const [annotationFloor,setAnnotationFloor]=useState("");
  const mapFloors = useMemo(() => annotationData ? annotationFloorNumbers(annotationData) : [], [annotationData]);
  const [floorLoading, setFloorLoading] = useState(false);
  const pendingFloor = useRef(null);
  const floorProjects=useRef(new Map());
  const annotationImportController = useRef(null);
  useEffect(() => () => annotationImportController.current?.abort(), []);
  function annotationJob(options) {
    annotationImportController.current?.abort();
    const controller = new AbortController();
    annotationImportController.current = controller;
    return loadAnnotationInBatches(options, controller.signal);
  }
  async function selectAnnotationFloor(floor){
    if (pendingFloor.current !== null || String(floor) === String(annotationFloor)) return;
    pendingFloor.current = String(floor);
    setFloorLoading(true);
    // Paint the loader before synchronous floor preparation occupies the main thread.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    try{
      let setup;
      if(project?.annotationData===annotationData){
        floorProjects.current.set(project.annotationFloor,project);
        let next = floorProjects.current.get(floor);
        if (next) {
          ({ setup } = await annotationJob({ payload: annotationData, floor, inspectOnly: true }));
        } else {
          const result = await annotationJob({ payload: annotationData, routePayload: waypointData, floor,
            imported: { apiMapContext: project.apiMapContext }, defaults: { layers: defaultLayers(), gridSize: 20, snapToGrid: false } });
          setup = result.setup;
          next = result.project;
        }
        ++importRequest.current;
        setLiveProject(null);history.reset(applyBuildingDisplaySettings({...next,annotatedBeaconsOnly:displayProjectRef.current?.annotatedBeaconsOnly===true,beaconView:displayProjectRef.current?.beaconView||'model'},displaySettingsRef.current));
        setSelectedId(null);setGraphSelection(null);setBeaconSelection(null);setRoute(null);
        setTool(next.floorPlanOverlay?"alignMap":"select");
        setStatus(`Floor ${floor} loaded`);
      }
      if (!setup) ({ setup } = await annotationJob({ payload: annotationData, floor, inspectOnly: true }));
      setUploadSetup(setup);setAnnotationFloor(floor);setImportError("");
      if (project?.annotationData !== annotationData) { pendingFloor.current = null; setFloorLoading(false); }
    }catch(error){ pendingFloor.current = null; setFloorLoading(false); if (error.name !== 'AbortError') setImportError(error.message); }
  }
  function floorReady(floor) {
    if (pendingFloor.current === String(floor)) {
      pendingFloor.current = null;
      setFloorLoading(false);
    }
  }
  async function loadAnnotationPayload(payload,importImmediately=false,apiMapContext=null){
    const { floor: initialFloor, setup } = await annotationJob({ payload, floorConfigs: apiMapContext?.floorConfigs, inspectOnly: true });
    floorProjects.current.clear();setAnnotationData(payload);setWaypointData(null);
    setAnnotationFloor(initialFloor);setUploadSetup(setup);setImportMode("annotated");setImportError("");
    if(importImmediately)return importFloorPlan(pendingMap,{payload,floor:initialFloor,setup,apiMapContext});
  }
  const apiSource=useApiAnnotationImport({scope:client?clientLink:null,onLoad:(payload,context)=>loadAnnotationPayload(payload,true,context)});
  const annotationFields=<section>
    <ApiAnnotationImport source={apiSource} floorConfigs={project?.apiMapContext?.floorConfigs||[]} disabled={importing || floorLoading} floors={mapFloors} floor={annotationFloor} onFloorChange={selectAnnotationFloor}/>
  </section>;
  const [uploadSetup,setUploadSetup]=useState({latitude:"",longitude:"",widthMeters:"",heightMeters:""});
  let uploadReady = false;
  try { validateFloorPlanSetup(uploadSetup); uploadReady = true; } catch {}
  const [focusLocation,setFocusLocation]=useState(null);
  const [planningError,setPlanningError]=useState("");
  const committedRef=useRef(committedProject);committedRef.current=committedProject;
  const planner=useDeploymentPlanner(committedProject,(output,preview,action)=>{
    const current=committedRef.current;if(!current)return;
    if(action === "htmlDemo") { setHtmlDemo({...output.htmlDemo,beacons:nameBeacons(output.htmlDemo.beacons,current)}); setShowHtmlDemo(true); setBeaconSelection(null); setPlanningError(""); return; }
    const profile=[...BEACON_PROFILES,...(current.beaconProfiles||[])].find(p=>p.id===output.settings.defaultProfileId);
    const next={...current,...output.sourceUpdate,beaconPlan:{...output.plan,beacons:nameBeacons(output.plan.beacons,current)},coverageAnalysis:output.coverage,planningSettings:output.settings,coverageSettings:{...current.coverageSettings,cellSize:output.settings.cellSize},beaconProfile:profile,autoPlanPending:false,deploymentError:null,placementNeedsReview:!!current.floorAnalysis?.scaleAssumed,layers:action==="generate"?{...current.layers,beacons:{visible:true,locked:false},coverage:{...current.layers.coverage,visible:!current.floorAnalysis}}:current.layers};
    setPlanningError("");if(preview)setLiveProject(next);else {setLiveProject(null);history.commit(next);}
  },error=>{setPlanningError(error);setLiveProject(null);if(committedRef.current)history.commit({...committedRef.current,autoPlanPending:false,deploymentError:error});});
  useEffect(()=>setLiveProject(null),[committedProject]);
  const autoPlanning=useRef(null);
  useEffect(()=>{
    if(!committedProject?.autoPlanPending||autoPlanning.current===committedProject.graph)return;
    autoPlanning.current=committedProject.graph;
    planner.command("generate");
  },[committedProject]);
  useEffect(()=>{if(committedProject?.beaconPlan?.beacons.some(b=>b.id===beaconSelection))planner.command("inspect",{}, {selection:beaconSelection});},[beaconSelection,committedProject?.beaconPlan]);

  useEffect(() => {
    if(client||clientLink.error){setStatus('Select a building');return;}
    loadProject().then(async (saved) => {
      if (isPdf(saved?.file) && !saved.floorPlanPreview) {
        try {
          const rendered = await readFloorPlan(saved.file);
          // Preserve existing drawing coordinates when repairing a previously saved PDF.
          saved = { ...saved, floorPlanPreview: rendered.floorPlanPreview, pdfPageCount: rendered.pdfPageCount };
        } catch (error) { setImportError(`PDF could not be opened: ${error.message}. Re-import the file to retry.`); }
      }
      if(saved?.annotationData){
        setAnnotationData(saved.annotationData);setAnnotationFloor(saved.annotationFloor);setWaypointData(saved.waypointData||null);
        setUploadSetup(annotationSetup(saved.annotationData,saved.annotationFloor));setImportMode("annotated");
      }
      const restored=normalizeProject(saved);
      history.reset(restored);
      setStatus(saved ? "Restored from this browser" : "No project loaded");
      if(saved&&saved.floorAnalysis?.method!=="aligned-venue-reference"&&saved.floorAnalysis?.method!=="uploaded-annotations"){
        try {
          const reference=await matchingFloorReference(saved);
          if(reference){
            const detected=await analyzeImportedFloor(saved,Number(saved.widthMeters)/saved.drawingWidthPixels);
            if(committedRef.current?.objects!==restored.objects)return;
            // Keep the previous drawing in undo history when replacing a bad inferred map.
            history.commit(normalizeProject({...restored,referencePresentationInitialized:false,objects:detected.objects,graph:detected.graph,widthMeters:detected.widthMeters,heightMeters:detected.heightMeters,floorAnalysis:detected.analysis,beaconPlan:null,coverageAnalysis:null,activeDeploymentId:null,placementNeedsReview:false,planningSettings:{...restored.planningSettings,nextBeaconNumber:1,cellSize:1,additionalBeaconBudget:100},autoPlanPending:false,layers:{...restored.layers,navigationGraph:{visible:true,locked:false},beacons:{visible:true,locked:false},coverage:{visible:true,locked:false}}}));
          }
        }catch(error){setImportError(`Reference correction could not be applied: ${error.message}`);}
      }
    }).catch(() => setStatus("Local storage is unavailable"));
  }, []);

  useEffect(() => {
    if (!committedProject||client||clientLink.error) return;
    setStatus("Saving…");
    const timer = setTimeout(() => saveProject(committedProject).then(() => setStatus("Saved locally")).catch(() => setStatus("Could not save locally")), 250);
    return () => clearTimeout(timer);
  }, [committedProject]);

  const selected = project?.objects.find((object) => object.id === selectedId);
  const scale = calculateScale(project?.widthMeters, project?.drawingWidthPixels);

  useEffect(() => {
    function shortcuts(event) {
      const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") { event.preventDefault(); event.shiftKey ? history.redo() : history.undo(); return; }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") { event.preventDefault(); history.redo(); return; }
      if (typing) return;
      if (event.key === "Escape") setTool("pan");

    }
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [project, selectedId]);

  function update(next) {
    const changed=project&&(next.graph!==project.graph||next.objects!==project.objects||next.widthMeters!==project.widthMeters||next.heightMeters!==project.heightMeters||next.drawingWidthPixels!==project.drawingWidthPixels||next.drawingHeightPixels!==project.drawingHeightPixels);
    if(project?.floorAnalysis&&next.widthMeters!==project.widthMeters&&Number(next.widthMeters)>0){
      const scale=Number(next.widthMeters)/next.drawingWidthPixels;
      next={...next,heightMeters:next.drawingHeightPixels*scale,graph:{...next.graph,nodes:next.graph.nodes.map(n=>({...n,worldX:n.x*scale,worldY:n.y*scale})),edges:next.graph.edges.map(e=>{const a=next.graph.nodes.find(n=>n.id===e.source),b=next.graph.nodes.find(n=>n.id===e.target);return {...e,distance:Math.hypot(a.x-b.x,a.y-b.y)*scale};})},beaconPlan:null,coverageAnalysis:null,planningSettings:{...next.planningSettings,nextBeaconNumber:1},autoPlanPending:false,floorAnalysis:{...next.floorAnalysis,scaleAssumed:false,scaleSource:{kind:'user-dimensions',widthMeters:Number(next.widthMeters),heightMeters:next.drawingHeightPixels*scale}}};
    }
    history.commit(changed?{...next,placementNeedsReview:!!next.beaconPlan,coverageAnalysis:null}:next);
  }
  function generateHeatmap(){
    try{
      update(prepareRoomHeatmap(project));setRoomBeaconSelection(null);setImportError('');
      setStatus('Computing classroom placement and heatmap…');return true;
    }catch(error){setImportError(error.message);setStatus('Heatmap generation failed');return false;}
  }
  useEffect(()=>{
    if(!roomSignal.result)return;
    if(roomSignal.result.error){setImportError(roomSignal.result.error);setStatus('Heatmap computation failed');return;}
    const rooms=roomSignal.result.rooms;
    setImportError('');
    // setStatus(`Heatmap ready · ${rooms.reduce((n,r)=>n+r.beacons.length,0)} beacons · ${rooms.filter(r=>r.uncovered>0).length} room(s) with gaps · ${rooms.filter(r=>r.outsideLimitExceeded).length} room(s) with outside signal ≥ −80 dBm`);
    // setStatus(`Heatmap ready · ${rooms.reduce((n,r)=>n+r.beacons.length,0)} beacons${rooms.some(r=>r.containmentInfeasible)?`· ${rooms.filter(r=>r.uncovered>0).length} room(s) with coverage gaps`:""}`);
  },[roomSignal.result]);
  function editRoomBeacon(room,index,config){
    try{update(configureRoomBeacon(project,room,index,config));setImportError('');if(config?.remove)setRoomBeaconSelection(null);notify(config?.remove ? 'Beacon deleted' : config?.add ? 'Beacon placed' : config?.position ? 'Beacon moved' : 'Beacon settings saved', 'success');return true;}catch(error){setImportError(error.message);return false;}
  }
  async function beaconAction(action,data,preview=false){
    if(action==='moveAnnotated'){
      setImportError('Annotated beacons are read-only. Only generated beacons can be moved.');
      return;
    }
    if(!scale||(!project.beaconPlan&&action!=="insert"))return;
    if(!preview)setTool("pan");
    const output=await planner.command(action,{...data,snapToWaypoint:["move","insert"].includes(action)&&project.graph.edges.length>0,floorId:data.floorId||project.beaconEditingFloorId||project.graph.nodes[0]?.floorId||"floor-1",worldX:data.x*scale,worldY:data.y*scale},{preview,selection:data.id});
    if(output&&!preview)setBeaconSelection(data.id||output.plan.beacons.at(-1)?.id||null);
    if (output && !preview && ['move','insert','delete'].includes(action)) notify(action === 'move' ? 'Beacon moved' : action === 'insert' ? 'Beacon placed' : 'Beacon deleted', 'success');
    return !!output;
  }
  function graphAction(action, data) {
    if (!scale) { setStatus("Calibrate scale first"); return; }
    const graph = new NavigationGraph(project.graph);
    try {
      if (action === "create") graph.addNode({ ...data, worldX: data.x * scale, worldY: data.y * scale, floorId: "floor-1" }, { snapDistance: .15 });
      if (action === "move") {
        const current = graph.nodes.get(data.id);
        const near = graph.findNearbyNode(current.floorId, data.x * scale, data.y * scale, .15, data.id);
        if (near) graph.mergeNodes(data.id, near.id);
        else graph.moveNode(data.id, { ...data, worldX: data.x * scale, worldY: data.y * scale });
      }
      if (action === "connect") {
        const a = graph.nodes.get(data.source), b = graph.nodes.get(data.target);
        const crossFloor = a.floorId !== b.floorId;
        graph.addEdge({ ...data, edgeType: crossFloor ? "Lift Connection" : "Walkway", ...(crossFloor ? {distance:3} : {}) });
      }
      update({ ...project, graph: graph.serialize(), layers: { ...project.layers, navigationGraph: { visible:true, locked:false } } });
      setRoute(null);
    } catch (error) { setStatus(error.message); }
  }
  function updateObject(nextObject) { update({ ...project, objects: project.objects.map((object) => object.id === nextObject.id ? nextObject : object) }); }
  function addObject(object) { update({ ...project, objects: [...project.objects, object] }); setSelectedId(object.id); setTool("select"); }
  function deleteObject(id) { update({ ...project, objects: project.objects.filter((object) => object.id !== id) }); setSelectedId(null); }
  function duplicateObject(object) {
    const duplicate = moveObject({ ...object, id: `${object.type}-${crypto.randomUUID()}`, name: object.name ? `${object.name} copy` : object.name }, Number(project.gridSize), Number(project.gridSize));
    addObject(duplicate);
  }

  async function importFloorPlan(file,annotation=null) {
    const data=annotation?.payload??annotationData,floor=annotation?.floor??annotationFloor;
    if (!file && !data) return;
    const request = ++importRequest.current;
    setImporting(true);
    setImportError("");
    setPlanningError("");
    setLiveProject(null);
    const base = { objects: [], graph:{nodes:[],edges:[]}, layers: defaultLayers(), gridSize: 20, snapToGrid: false };
    try {
      const setup=validateFloorPlanSetup(annotation?.setup??uploadSetup);
      const annotated=!!annotation||importMode==="annotated";
      const imported = file?await readFloorPlan(file,{annotated}):{};
      if(request!==importRequest.current)return;
      let next;
      if(annotated){
        const result = await annotationJob({ imported: { ...imported, apiMapContext: annotation?.apiMapContext }, payload: data, floor,
          routePayload: annotation ? null : waypointData, defaults: base,
          layers: { ...base.layers, navigationGraph: { visible: true, locked: false }, beacons: { visible: true, locked: false }, coverage: { visible: false, locked: false } } });
        next = result.project;
      }else{
        imported.drawingHeightPixels=imported.drawingWidthPixels*setup.heightMeters/setup.widthMeters;
        const metersPerPixel=setup.widthMeters/imported.drawingWidthPixels;
        const detected=await analyzeImportedFloor(imported,metersPerPixel);
        next={...imported,name:file.name,widthMeters:setup.widthMeters,heightMeters:setup.heightMeters,geographicOrigin:{latitude:setup.latitude,longitude:setup.longitude},objects:detected.objects,graph:detected.graph,floorAnalysis:detected.analysis,autoPlanPending:false};
      }
      if(request!==importRequest.current)return;
      history.reset(annotated ? next : normalizeProject({...base,...next,layers:{...base.layers,navigationGraph:{visible:true,locked:false},beacons:{visible:true,locked:false},coverage:{visible:false,locked:false}}}));
      setPendingMap(null);setSelectedId(null);setGraphSelection(null);setBeaconSelection(null);setRoute(null);
      floorProjects.current.clear();
      if(window.matchMedia('(max-width: 600px)').matches){setGuideStep(2);setSettingsOpen(true);}
      setTool(next.floorPlanOverlay?"alignMap":"select");
      setStatus(annotated?`Floor ${floor} imported`:"Map imported · generate placement when ready");
    } catch (error) {
      if (request === importRequest.current) setImportError(`Could not import floor plan: ${error.message}`);
    } finally { if (request === importRequest.current) setImporting(false); }
  }

  async function reset() { annotationImportController.current?.abort(); pendingFloor.current = null; setFloorLoading(false); ++importRequest.current;setImporting(false);await clearProject(); history.reset(null); setSelectedId(null); setStatus("No project loaded"); }

  const projectStats = useMemo(() => project ? {
    rooms: project.objects.filter((object) => object.type === "room").length,
    pois: project.objects.filter((object) => object.type === "poi").length,
    objects: project.objects.length,
  } : null, [project]);

  if(clientLink.error)return <main className="welcome"><section className="welcome-card"><h1>Page doesn’t exist</h1><SnackbarNotice>{clientLink.error}</SnackbarNotice></section></main>;

  if (!project) return (
    <main className="welcome">
        {(importing || apiSource.busy) && <ComputationLoader />}

        <section className="welcome-card">

            <p className="eyebrow">
                {client
                    ? "Beacon planning"
                    : "INPS · Local planning workspace"}
            </p>

            <h1>Load your building. Plan beacon placement.</h1>

            {!client && (
                <p>
                    Load your floor geometry and waypoints from
                    the iway API. Generate beacons when you choose.
                    Planning data stays in this browser; API imports
                    contact the selected iway server.
                </p>
            )}

            <div className="phone-welcome-steps"
                 aria-label="Planning workflow">
                <span><b>1</b> Location</span>
                <span><b>2</b> Generate</span>
                <span><b>3</b> Map view</span>
            </div>

            {annotationFields}

            {importError && <SnackbarNotice>{importError}</SnackbarNotice>}

        </section>
    </main>
);

  return (
    <main className="app-shell">
      <header className="app-header">
        <button
          type="button"
          className="mobile-settings-button"
          aria-label={settingsOpen ? 'Close settings' : beaconSelection || roomBeaconSelection ? 'Open beacon details' : 'Open settings'}
          aria-controls="planner-settings"
          aria-expanded={settingsOpen}
          onClick={() => {if(beaconSelection)setGuideStep(2);else if(roomBeaconSelection)setGuideStep(3);setSettingsOpen(!settingsOpen);}}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div><p className="eyebrow">Indoor Navigation Planning Studio</p><h1>{project.name || "Untitled floor"}</h1></div>
        <div className="project-stats"><span>{projectStats.rooms} rooms</span><span>{projectStats.pois} POIs</span><span>{projectStats.objects} objects</span>{(project.beaconPlan||project.annotationData)&&<span>{beaconCountSummary(project)}</span>}</div>
<div className="header-actions">

    <InstallAppButton />

    <button
        type="button"
        disabled={!history.canUndo}
        onClick={history.undo}
    >
        Undo
    </button>

    <button
        type="button"
        disabled={!history.canRedo}
        onClick={history.redo}
    >
        Redo
    </button>

    <span className="status">{/could not|unavailable|failed|invalid|error|first/i.test(status) ? "Needs attention" : status}</span>

</div>
      </header>

      {settingsOpen && (
        <button
          type="button"
          className="settings-backdrop"
          aria-label="Close settings"
          onClick={() => setSettingsOpen(false)}
        />
      )}

      <aside id="planner-settings" className={`left-panel${settingsOpen ? " is-open" : ""}`} data-guide-step={guideStep}>
        <div className="phone-guide-header">
          <div className="phone-guide-title"><div><span className="phone-kicker">PLANNING WORKSPACE</span><h2>Build your beacon plan</h2></div><button type="button" aria-label="Close planning tools" onClick={()=>setSettingsOpen(false)}>×</button></div>
          <nav className="phone-stepper" aria-label="Planning steps">
            {['Location','Generate','Map view'].map((name,index)=><button key={name} type="button" aria-current={guideStep===index+1?'step':undefined} onClick={()=>setGuideStep(index+1)}><span>{index+1}</span>{name}</button>)}
          </nav>
        </div>
        <div className="phone-guide-body" ref={guideBody}><div className="phone-step-intro" aria-live="polite"><span className="phone-kicker">STEP {guideStep} OF 3</span><h2>{['Choose your location','Create your plan','Make the map yours'][guideStep-1]}</h2><p>{['Select a venue and building, load the map, then choose a floor.','Generate navigation beacons or check room signal coverage. Each action runs separately.','Blend the floor plan and annotations, then choose which beacons to see.'][guideStep-1]}</p></div>
        <button type="button" className="mobile-panel-close" onClick={()=>setSettingsOpen(false)}>Back to map</button>
        {importing&&<p role="status">Importing floor plan…</p>}
        <section className="panel-section phone-location-step">
          <div className="section-title"><h2>Floor plan</h2><span>{formatScale(scale)}</span></div>
          {annotationFields}
          {importError && <SnackbarNotice>{importError}</SnackbarNotice>}
          {tool === "poi" && <label>POI type<select value={poiCategory} onChange={(event) => setPoiCategory(event.target.value)}>{POI_CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></label>}
        </section>
        <div className="mobile-tools-slot phone-view-step" ref={setMobileToolsTarget} />
        <div className="phone-generation-step">
        <div className="phone-card-title"><span className="phone-card-icon">01</span><div><h3>Navigation beacons</h3><p>Set the distance between beacons on waypoint paths.</p></div></div>
        <BeaconPanel onGenerated={()=>{if(window.matchMedia('(max-width: 600px)').matches)setSettingsOpen(false);}} project={project} tool={tool} update={update} setTool={nextTool => {
          setTool(nextTool);
          if (["beaconInsert", "beaconMove"].includes(nextTool)) setSettingsOpen(false);
        }} selection={beaconSelection} setSelection={setBeaconSelection} planner={planner} error={planningError} focus={location=>setFocusLocation({...location,request:Date.now()})}/>
        <div className="mobile-generation-slot" ref={setMobileGenerationTarget} />
        </div>
        <div className="phone-view-step phone-secondary-tools">
        {!beaconSelection&&<ResponsiveRoomBeaconDetails moving={beaconMoveEnabled||tool==='beaconMove'} busy={roomSignal.busy} result={roomSignal.result} project={project} update={update} selection={roomBeaconSelection} setSelection={setRoomBeaconSelection} />}
        <LayersPanel project={project} update={update} />
        {!client&&<button className="reset" type="button" onClick={reset}>Clear local project</button>}
        </div>
        </div>
        <div className="phone-guide-footer"><button type="button" className="phone-step-back" onClick={()=>guideStep===1?setSettingsOpen(false):setGuideStep(guideStep-1)}>{guideStep===1?'View map':'Back'}</button><button type="button" onClick={()=>guideStep===3?setSettingsOpen(false):setGuideStep(guideStep+1)} disabled={importing||floorLoading||apiSource.busy}>{guideStep===1?'Next: generate →':guideStep===2?'Next: map view →':'Done · view map'}</button></div>
      </aside>

      <section className="canvas-area">{importError&&<SnackbarNotice>{importError}</SnackbarNotice>}<StudioCanvas beaconMoveEnabled={beaconMoveEnabled} onBeaconMoveEnabledChange={value=>{setBeaconMoveEnabled(value);if(!value)setRoomBeaconSelection(null);}} mobileGenerationTarget={mobileGenerationTarget} mobileToolsTarget={mobileToolsTarget} onMobileToolsClose={()=>setSettingsOpen(false)} floorLoading={floorLoading} onFloorReady={floorReady} floors={mapFloors} floor={annotationFloor} onFloorChange={selectAnnotationFloor} onToolChange={setTool} roomSignal={roomSignal} computationBusy={roomSignal.busy||planner.busy||importing||apiSource.busy} onGenerateHeatmap={generateHeatmap} roomBeaconSelection={roomBeaconSelection} onRoomBeaconEdit={editRoomBeacon} onRoomBeaconSelect={selection=>{setRoomBeaconSelection(selection);setSelectedId(null);setBeaconSelection(null);}} beaconEditingDisabled={planner.busy||roomSignal.busy||showHtmlDemo} demoBusy={planner.busy} project={showHtmlDemo&&htmlDemo?{...project,beaconPlan:{...project.beaconPlan,beacons:htmlDemo.beacons},coverageAnalysis:null,beaconView:'model',annotatedBeaconsOnly:false,temporaryHtmlDemo:true}:project} htmlDemo={htmlDemo} showHtmlDemo={showHtmlDemo} onShowHtmlDemo={value=>{setShowHtmlDemo(value);setBeaconSelection(null);}} onGenerateHtmlDemo={options=>planner.command("htmlDemo",options)} onBeaconViewChange={beaconView=>setBuildingDisplay({beaconView,annotatedBeaconsOnly:false})} onAnnotatedBeaconsChange={annotatedBeaconsOnly=>setBuildingDisplay({annotatedBeaconsOnly})} onBeaconLabelsChange={beaconLabelsVisible=>update({...project,beaconLabelsVisible})} onOverlayChange={floorPlanOverlay=>update({...project,floorPlanOverlay})} tool={!planner.busy&&["beaconInsert","beaconMove"].includes(tool)?tool:"pan"} poiCategory={poiCategory} selectedId={null} onSelect={setSelectedId} onAdd={addObject} onChange={updateObject} onDelete={deleteObject} graphSelection={graphSelection} setGraphSelection={setGraphSelection} onGraphAction={graphAction} route={route} setBeaconSelection={id=>{setBeaconSelection(id);if(id)setRoomBeaconSelection(null);}} onBeaconAction={beaconAction} focusLocation={focusLocation} beaconSelection={beaconSelection}/></section>

    </main>
  );
}
