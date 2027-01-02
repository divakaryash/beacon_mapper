import { SnackbarNotice } from "./Snackbar.jsx";
import { beaconAnnotationExport } from "../models/beaconAnnotationExport.js";
import { downloadFile } from "../models/deploymentExport.js";
import { beaconLabel, nearbyBeacons, nearbyBeaconPois, annotatedBeaconPositions } from "../models/beaconRules.js";
import React, { useEffect, useState } from "react";
import { DEFAULT_PLANNING_SETTINGS } from "../engines/deploymentPlanner.js";
export default function BeaconPanel({ project, tool, update, setTool, selection, setSelection, planner, error, focus, onGenerated }) {
  const result = project.beaconPlan, settings = { ...DEFAULT_PLANNING_SETTINGS, ...project.planningSettings };
  const [exportError, setExportError] = useState("");
  const [minimum, setMinimum] = useState(String(settings.minimumSpacing)), [maximum, setMaximum] = useState(String(settings.maximumSpacing));
  useEffect(() => { setMinimum(String(settings.minimumSpacing)); setMaximum(String(settings.maximumSpacing)); }, [settings.minimumSpacing, settings.maximumSpacing]);
  const min = Number(minimum), max = Number(maximum), validRange = Number.isFinite(min) && Number.isFinite(max) && min > 0 && max >= min;
  let annotated=[];
  if(selection?.startsWith('annotated-')){try{annotated=annotatedBeaconPositions(project);}catch{}}
  const selected=result?.beacons.find(b=>b.id===selection)||annotated.find(b=>b.id===selection);
  const imported=!!selected?.sourceId&&annotated.includes(selected);
  const inspector = planner.inspector?.id === selected?.id ? planner.inspector : null;
  const neighbors = selected ? nearbyBeacons(selected, imported?annotated:result.beacons) : [];
  const pois=selected?nearbyBeaconPois(selected,project):[];
  const floors = [...new Set(project.graph.nodes.map(n => n.floorId))];
  const command = (action, data) => planner.command(action, data, {});
  const setting = (field, value) => result ? command("configure", { [field]: value }) : update({ ...project, planningSettings: { ...settings, [field]: value } });
  return <section className="panel-section graph-panel deployment-panel" data-beacon-details="true">

    {/* {selected&&<section className="panel-section" aria-label="Selected beacon properties" aria-live="polite">
      <h2>Beacon details</h2>
      <h3>{imported?'Annotated':'Model'} beacon {imported?selected.label:beaconLabel(selected)}</h3>
      <p>ID: {imported?selected.sourceId:selected.id}<br/>Floor: {project.annotationFloor??selected.floorId}<br/>Position: ({selected.worldX.toFixed(2)}, {selected.worldY.toFixed(2)}) m</p>
      <small>{imported?'Annotated beacons are read-only.':selected.locked?'This beacon is locked.':'Choose + → Move beacons, then drag the beacon. Tap ✓ when finished.'}</small>
      <h3>Nearest beacons</h3>
      {neighbors.map(b=><p key={b.id}>{beaconLabel(b)} · {b.direction}: {b.meters.toFixed(2)} m</p>)}
      {!neighbors.length&&<p>No nearby beacons on this floor.</p>}
      <h3>Nearest POIs</h3>
      {pois.map((poi,index)=><p key={index}>{poi.name} · {poi.meters.toFixed(2)} m</p>)}
      {!pois.length&&<p>No POIs on this floor.</p>}
      {inspector?.nearestEdge&&<p>Nearest waypoint line: {inspector.nearestEdge.distance.toFixed(2)} m</p>}
      <button type="button" onClick={()=>setSelection(null)}>Close</button>
    </section>} */}

    <form id="beacon-placement-form" onSubmit={event => {
      event.preventDefault();
      if (!planner.busy && validRange) {
        command("generate", { minimumSpacing: min, maximumSpacing: max, spacing: (min + max) / 2 });
        onGenerated?.();
      }
    }}>
    <label>Minimum spacing (m)<input type="number" required min="0.000001" step="any" value={minimum} onChange={e => setMinimum(e.target.value)} /></label>

    <label>Maximum spacing (m)<input type="number" required min={min > 0 ? min : "0.000001"} step="any" value={maximum} onChange={e => setMaximum(e.target.value)} /></label>

    {!validRange && <SnackbarNotice>Enter a positive minimum and a maximum at least as large.</SnackbarNotice>}

    </form>

    <div className="button-row">

      <button disabled={planner.busy || !result?.beacons.length} onClick={() => {
        try {
          downloadFile("beacon-annotated-data.json", beaconAnnotationExport(project));
          setExportError("");
        }
        catch (error) {
          setExportError(error.message);
        }
      }}>Export beacon JSON</button>

      <button disabled={planner.busy} onClick={() => setTool("beaconInsert")}>Place beacon</button>

    </div>

    { <section className="panel-section" aria-label="Edit beacon placement">

      <button className="danger" disabled={planner.busy || !selected || imported || selected.locked} onClick={async () => {
        setTool("pan");
        const output = await command("delete", { id: selection });
        if (output)
          setSelection(null);
      }}>Delete selected beacon</button>

      {selected?.locked && <small>This beacon is locked.</small>}

      {floors.length > 1 && <label>New beacon floor<select disabled={planner.busy} value={project.beaconEditingFloorId || floors[0]} onChange={e => update({ ...project, beaconEditingFloorId: e.target.value })}>

        {floors.map(f => <option key={f}>

          {f}

        </option>)}

      </select></label>}

      {["beaconInsert", "beaconMove"].includes(tool) && <>

        <p role="status">

          {tool === "beaconInsert" ? "Click near a waypoint line to place a beacon along it." : `Click near a waypoint line for the new location of ${beaconLabel(result?.beacons.find(b=>b.id===selection)||selection) || "the selected beacon"}.`}

        </p>

        <button disabled={planner.busy} onClick={() => setTool("pan")}>Cancel · return to pan</button>

      </>}

    </section>}

    <label className="check-label"><input type="checkbox" checked={project.beaconLabelsVisible === true} onChange={e => update({ ...project, beaconLabelsVisible: e.target.checked })} />Show beacon IDs</label>

    {exportError && <SnackbarNotice>

      {exportError}

    </SnackbarNotice>}

    {error && <SnackbarNotice>

      {error}

    </SnackbarNotice>}

  </section>;
}
