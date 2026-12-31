const STORAGE_KEY='inps-building-display-v1';
export function buildingDisplayKey(project){
  const context=project?.apiMapContext;
  return context?.buildingId?JSON.stringify([context.environment||'',context.venueName||'',String(context.buildingId)]):null;
}
export function applyBuildingDisplaySettings(project,settings){
  const key=buildingDisplayKey(project),saved=key&&settings[key];
  return saved?{...project,annotatedBeaconsOnly:saved.annotatedBeaconsOnly===true,beaconView:saved.beaconView==='both'?'both':'model'}:project;
}
export function readBuildingDisplaySettings(){
  try{
    const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}');
    return saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{};
  }catch{return {};}
}
export function saveBuildingDisplaySettings(settings){
  try{localStorage.setItem(STORAGE_KEY,JSON.stringify(settings));}catch{/* In-memory preferences still apply if storage is unavailable. */}
}
