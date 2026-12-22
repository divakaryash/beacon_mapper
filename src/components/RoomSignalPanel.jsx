import React,{useEffect,useMemo,useRef,useState} from 'react';
import {IW40_TX_POWERS,configureRoomBeacon,planRoomSignal,signalAt} from '../engines/roomSignal.js';
export default function RoomSignalPanel({project,update,selection,setSelection}) {
  const result=useMemo(()=>{if(!project.roomSignalSettings?.enabled)return null;try{return planRoomSignal({...project,roomSignalSettings:{...project.roomSignalSettings,autoTxPower:true}});}catch(e){return {error:e.message};}},[project.objects,project.widthMeters,project.drawingWidthPixels,project.floorAnalysis,project.roomSignalSettings,project.graph,project.annotationData,project.annotationFloor,project.roomSignalOverrides]);
  const selectedRoom=result?.rooms?.find(r=>r.id===selection?.roomId);
  const selectedIndex=selection?.id ? selectedRoom?.beacons.findIndex(b=>b.id===selection.id) : selection?.index;
  const selected=selectedRoom?.beacons[selectedIndex];
  const [draftPower,setDraftPower]=useState(-8),[draftInterval,setDraftInterval]=useState('800'),[draftX,setDraftX]=useState(''),[draftY,setDraftY]=useState(''),[error,setError]=useState('');
  const editorRef=useRef(null);
  useEffect(()=>{if(selected){setDraftPower(selected.txPower);setDraftInterval(String(selected.interval));setDraftX(selected.x.toFixed(2));setDraftY(selected.y.toFixed(2));}setError('');},[selection?.roomId,selection?.id,selection?.index,selected?.txPower,selected?.interval,selected?.x,selected?.y]);
  useEffect(()=>{if(selected) editorRef.current?.scrollIntoView({block:'nearest',behavior:'smooth'});},[selection?.roomId,selection?.id,selection?.index]);
  function saveBeacon(config){try{update(configureRoomBeacon(project,selectedRoom,selectedIndex,config));setError('');if(config?.remove)setSelection?.(null);}catch(e){setError(e.message);}}
  return <section className="panel-section" aria-label="Classroom beacon details">
    <h2>Beacon details</h2>
    {selected?<section ref={editorRef} aria-label="Selected classroom beacon configuration">
      <h3>{selectedRoom.name} · beacon {selectedIndex+1}</h3>
      <form onSubmit={e=>{e.preventDefault();saveBeacon({txPower:draftPower,interval:Number(draftInterval)});}} onKeyDown={e=>e.stopPropagation()}>
        <label>TX power (dBm)<select value={draftPower} onChange={e=>setDraftPower(Number(e.target.value))}>{IW40_TX_POWERS.map(power=><option key={power} value={power}>{power} dBm</option>)}</select></label>
        <label>RSSI at 3 m (estimated)<output>{signalAt(3,{...result.settings,txPower:selected.txPower}).toFixed(1)} dBm</output></label>
        <label>Advertising interval (ms)<input type="number" min="1" step="1" value={draftInterval} onChange={e=>setDraftInterval(e.target.value)}/></label>
        <button type="submit" disabled={!Number.isFinite(Number(draftInterval))||Number(draftInterval)<=0}>Save beacon configuration</button>
      </form>
      <button type="button" className="secondary" onClick={()=>setSelection?.(null)}>Close</button>
    </section>:<small>{project.roomSignalSettings?.enabled?'Select a beacon on the map to view its details.':'Generate a heatmap, then select a beacon.'}</small>}
    {(selected||!!Object.keys(project.roomSignalOverrides||{}).length)&&<details><summary>Beacon actions</summary>
      {selected&&<>
        <small>Select the beacon, then drag it on the map, or enter its position below.</small>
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
