import {createSessionCache} from '../models/sessionCache.js';
const heatmapCache = createSessionCache({limit:8});
const sameInputs = (a,b) => Object.keys(a).every(key => a[key] === b[key]);
const inputKeys = [];
function cacheKey(inputs) {
  let key = inputKeys.find(key => sameInputs(key, inputs));
  if (!key) { key = inputs; inputKeys.push(key); if (inputKeys.length > 8) inputKeys.shift(); }
  return key;
}
import {nameRoomBeacons} from '../models/beaconNames.js';
import {useEffect,useMemo,useState} from 'react';
export function useRoomSignal(project){
  const inputs=useMemo(()=>project?.roomSignalSettings?.enabled?{
    objects:project.objects,graph:project.graph,widthMeters:project.widthMeters,
    drawingWidthPixels:project.drawingWidthPixels,drawingHeightPixels:project.drawingHeightPixels,
    floorAnalysis:project.floorAnalysis,annotationData:project.annotationData,
    annotationFloor:project.annotationFloor,annotationAlignment:project.annotationAlignment,
    roomSignalSettings:project.roomSignalSettings,roomSignalOverrides:project.roomSignalOverrides
  }:null,[project?.objects,project?.graph,project?.widthMeters,project?.drawingWidthPixels,project?.drawingHeightPixels,project?.floorAnalysis,project?.annotationData,project?.annotationFloor,project?.annotationAlignment,project?.roomSignalSettings,project?.roomSignalOverrides]);
  const key = useMemo(() => inputs ? cacheKey(inputs) : null, [inputs]);
  const cached = key && heatmapCache.get(key);
  const [completed,setCompleted]=useState(null);
  useEffect(()=>{
    if(!inputs || heatmapCache.get(key))return;
    let worker,active=true;
    try{
      worker=new Worker(new URL('../engines/roomSignalWorker.js',import.meta.url),{type:'module'});
      worker.onmessage=({data})=>{if(active){const completed={inputs,...data};if(!data.error)heatmapCache.set(key,completed);setCompleted(completed);}worker.terminate();};
      worker.onerror=()=>{if(active)setCompleted({inputs,error:'Heatmap computation failed. Generate the heatmap again to retry.'});worker.terminate();};
      worker.postMessage(inputs);
    }catch(error){setCompleted({inputs,error:error.message});worker?.terminate();}
    return ()=>{active=false;worker?.terminate();};
  },[inputs,key]);
  const current=cached || (inputs&&completed?.inputs===inputs?completed:null);
  const result=useMemo(()=>current?.error?{error:current.error}:current?.result?nameRoomBeacons(current.result,project):null,[current?.result,current?.error,project?.beaconPlan,project?.annotationFloor]);
  return {busy:!!inputs&&!current,result,grids:current?.grids??{}};
}
