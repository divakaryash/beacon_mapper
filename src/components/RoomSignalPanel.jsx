import React,{useEffect,useRef,useState} from 'react';
import {IW40_TX_POWERS,configureRoomBeacon,signalAt,ROOM_PROPAGATION} from '../engines/roomSignal.js';
export default function RoomSignalPanel({project,update,selection,setSelection,result}) {

  const selectedRoom=result?.rooms?.find(r=>r.id===selection?.roomId);
  const selectedIndex=selection?.id ? selectedRoom?.beacons.findIndex(b=>b.id===selection.id) : selection?.index;
  const selected=selectedRoom?.beacons[selectedIndex];
  const [draftPower,setDraftPower]=useState(-8),[draftInterval,setDraftInterval]=useState('800'),[draftX,setDraftX]=useState(''),[draftY,setDraftY]=useState(''),[error,setError]=useState('');
  const editorRef=useRef(null);
  useEffect(()=>{if(selected){setDraftPower(selected.txPower);setDraftInterval(String(selected.interval));setDraftX(selected.x.toFixed(2));setDraftY(selected.y.toFixed(2));}setError('');},[selection?.roomId,selection?.id,selection?.index,selected?.txPower,selected?.interval,selected?.x,selected?.y]);
  useEffect(()=>{if(selected) editorRef.current?.scrollIntoView({block:'nearest',behavior:'smooth'});},[selection?.roomId,selection?.id,selection?.index]);
  function saveBeacon(config){try{update(configureRoomBeacon(project,selectedRoom,selectedIndex,config));setError('');if(config?.remove)setSelection?.(null);}catch(e){setError(e.message);}}
  return <section className="panel-section" aria-label="Classroom beacon details" data-beacon-details="true">
    <h2>Beacon details</h2>
    {selected?<section ref={editorRef} aria-label="Selected classroom beacon configuration">
      <h3>{selectedRoom.name} · beacon {selected.name||selectedIndex+1}</h3>
      <form onSubmit={e=>{e.preventDefault();saveBeacon({txPower:draftPower,interval:Number(draftInterval)});}} onKeyDown={e=>e.stopPropagation()}>
        <label>TX power (dBm)<select value={draftPower} onChange={e=>setDraftPower(Number(e.target.value))}>{IW40_TX_POWERS.map(power=><option key={power} value={power}>{power} dBm</option>)}</select></label>
        <label>RSSI at 3 m (estimated)<output>{signalAt(3,{...result.settings,txPower:selected.txPower}).toFixed(1)} dBm</output></label>
        {/*
        <label>Outside concrete wall (estimated)<output>{selected.outsideConcreteRssi?.toFixed(1)} dBm</output></label>
        <label>Outside open door (estimated)<output>{selected.outsideDoorRssi?.toFixed(1)} dBm</output></label>
        */}
        <label>Advertising interval (ms)<input type="number" min="1" step="1" value={draftInterval} onChange={e=>setDraftInterval(e.target.value)}/></label>
        <button type="submit" disabled={!Number.isFinite(Number(draftInterval))||Number(draftInterval)<=0}>Save beacon configuration</button>
      </form>
      {/* {selected.safetyAdjustedFrom!==undefined&&<small role="status">TX reduced to {selected.txPower} dBm to meet the boundary limit.</small>} */}
      {/*
      <small>Scenario: {ROOM_PROPAGATION.concreteLossDb} dB concrete loss, open door {ROOM_PROPAGATION.openDoorLossDb} dB loss; reception {ROOM_PROPAGATION.outsideDistance} m outside. {selected.doorKnown?'Door position supplied.':'Door position unknown: showing a worst-case opening, not a mapped door.'}</small>
      {selected.powerReducedFrom!==undefined&&<p role="status">Automatic TX reduced from {selected.powerReducedFrom} to {selected.txPower} dBm.</p>}
      {selected.outsideLimitExceeded?<p role="status" style={{color:'#b91c1c'}}>Outside signal may be −80 dBm or stronger. {selected.manual?'Manual power is retained. Return to automatic for a coverage-preserving adjustment.':selected.txPower===-14?'Minimum supported power reached; containment is unresolved.':'Lower power would leave indoor gaps; containment is unresolved.'}</p>:<p role="status">Outside estimate is below −80 dBm in this scenario. Verify on site.</p>}
      {selectedRoom.uncovered>0&&<p role="status">Indoor sampled coverage: {selectedRoom.coverage.toFixed(1)}%. Maximum 3 beacons per room; coverage gaps remain.</p>}
      */}
      <button type="button" className="secondary" onClick={()=>setSelection?.(null)}>Close</button>
    </section>:<small>{project.roomSignalSettings?.enabled?'Select a beacon on the map to view its details.':'Generate a heatmap, then select a beacon.'}</small>}
    {/*
    {!selected&&result?.rooms?.filter(r=>r.warning||r.uncovered>0).map(r=><p role="status" key={r.id}>{r.name}: {r.warning||`Indoor sampled coverage ${r.coverage.toFixed(1)}%; the outside limit prevents full coverage.`}</p>)}
    {!selected&&result?.rooms?.some(r=>r.outsideLimitExceeded)&&<p role="status">Some rooms may receive −80 dBm or stronger outside. Select a beacon to inspect the wall and door estimates.</p>}
    */}
    {(selected||!!Object.keys(project.roomSignalOverrides||{}).length)&&<details><summary>Beacon actions</summary>
      {selected&&<>
        {/* <small>Select the beacon, then drag it on the map, or enter its position below.</small> */}
        <form onSubmit={e=>{e.preventDefault();saveBeacon({position:{x:Number(draftX),y:Number(draftY)}});}} onKeyDown={e=>e.stopPropagation()}>
          <label>Position X (m)<input type="number" step=".1" value={draftX} onChange={e=>setDraftX(e.target.value)}/></label>
          <label>Position Y (m)<input type="number" step=".1" value={draftY} onChange={e=>setDraftY(e.target.value)}/></label>
          <button type="submit" disabled={draftX===''||draftY===''||!Number.isFinite(Number(draftX))||!Number.isFinite(Number(draftY))}>Move beacon</button>
        </form>
        <button type="button" className="secondary" onClick={()=>saveBeacon({remove:true})}>Delete beacon</button>
        <button type="button" className="secondary" disabled={!selected.manual} onClick={()=>saveBeacon(null)}>Return this beacon to automatic</button>
      </>}
      {!!Object.keys(project.roomSignalOverrides||{}).length&&<button type="button" className="secondary" onClick={()=>{update({...project,roomSignalOverrides:{}});setError('');}}>Reset all classroom beacon edits</button>}
    </details>}
    {(error||result?.error)&&<p role="alert">{error||result.error}</p>}
  </section>;
}
