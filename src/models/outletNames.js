export function outletNamesByFeature(features){
  const stores=features.filter(f=>['Store','Outlet'].includes(f.properties?.type));
  const key=f=>JSON.stringify([String(f.properties.floor??f.properties.level??0),String(f.properties.name||'').trim().toUpperCase()]);
  const direct=f=>typeof f.properties.outletRef?.name==='string'?f.properties.outletRef.name.trim():'';
  const units=new Map();
  for(const feature of stores){
    const name=direct(feature);
    if(!name||!String(feature.properties.name||'').trim())continue;
    const unit=key(feature);
    if(!units.has(unit))units.set(unit,new Set());
    units.get(unit).add(name);
  }
  const names=new Map();
  for(const feature of stores){
    const matches=units.get(key(feature));
    const name=direct(feature)||(matches?.size===1?[...matches][0]:'');
    if(name)names.set(String(feature.id??feature._id),name);
  }
  return names;
}
