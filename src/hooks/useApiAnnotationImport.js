import {useEffect,useRef,useState} from 'react';
import {IWAY_ENVIRONMENTS,iwayRequest} from '../models/iwayApi.js';
import {venueBuildings} from '../models/clientRoute.js';
const API_KEYS={dev:import.meta.env.VITE_IWAY_DEV_API_KEY||'',maps:import.meta.env.VITE_IWAY_MAPS_API_KEY||''};
export function useApiAnnotationImport({scope,onLoad}){
  const [environment,setEnvironment]=useState(scope?.environment||'dev');
  const [buildings,setBuildings]=useState([]),[venue,setVenue]=useState(scope?.venueName||'');
  const [building,setBuilding]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const request=useRef(null),callback=useRef(onLoad);callback.current=onLoad;
  const apiKey=API_KEYS[environment].trim();
  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>{if(scope)load();},[scope?.environment,scope?.venueName]);
  function reset(){request.current?.abort();request.current=null;setBuildings([]);setVenue(scope?.venueName||'');setBuilding('');setError('');setBusy(false);}
  async function load(id){
    if(!apiKey){setError(scope?'Building service is unavailable. Please contact the person who shared this link.':`API key missing for ${IWAY_ENVIRONMENTS[environment].label}. Configure ${environment==='maps'?'Maps_Api_Key':'Dev_Api_Key'} in .env and restart the app.`);return;}
    if(scope&&id!==undefined&&!venueBuildings(buildings,scope.venueName).some(b=>b._id===id)){setError('Select a building from this venue.');return;}
    request.current?.abort();const controller=new AbortController();request.current=controller;
    setBusy(true);setError('');
    try{
      const payload=await iwayRequest(environment,apiKey,id,controller.signal);
      if(controller.signal.aborted)return;
      if(id===undefined){
        const available=scope?venueBuildings(payload,scope.venueName):payload;
        setBuildings(available);setVenue(scope?(available[0]?.venueName||scope.venueName):'');setBuilding('');
        if(!available.length){setError(scope?'No buildings found for this venue. Check the shared link.':'No buildings found in this environment.');return;}
        if(scope){
          setBuilding(available[0]._id);
          const annotations=await iwayRequest(environment,apiKey,available[0]._id,controller.signal);
          if(!controller.signal.aborted)await callback.current(annotations);
        }
      }else await callback.current(payload);
    }catch(e){if(!controller.signal.aborted)setError(e.message);}
    finally{if(request.current===controller)setBusy(false);}
  }
  function selectBuilding(id){setBuilding(id);setError('');if(scope&&id)load(id);}
  return {environment,buildings,venue,building,busy,error,apiKeyAvailable:!!apiKey,client:!!scope,
    load,selectBuilding,selectVenue:value=>{setVenue(value);setBuilding('');setError('');},
    selectEnvironment:value=>{reset();setEnvironment(value);}};
}
