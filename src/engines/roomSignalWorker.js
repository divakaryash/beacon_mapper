import {planRoomSignal,roomSignalGrid} from './roomSignal.js';
export function computeRoomSignal(project){
  const result=planRoomSignal({...project,roomSignalSettings:{...project.roomSignalSettings,autoTxPower:true,containOutside:true}});
  const grids=Object.fromEntries([...new Set(result.rooms.map(r=>r.floorId))].map(floor=>[floor,roomSignalGrid(result,floor)]));
  return {result,grids};
}
if(typeof self!=='undefined') self.onmessage=({data})=>{
  try{self.postMessage(computeRoomSignal(data));}
  catch(error){self.postMessage({error:error.message});}
};
