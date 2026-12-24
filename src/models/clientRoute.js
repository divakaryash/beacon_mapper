import {IWAY_ENVIRONMENTS} from './iwayApi.js';
export function clientRoute(pathname){
  if(pathname.includes('//'))return {error:'This page could not be found.'};
  const parts=pathname.replace(/\/+$/,'').split('/').filter(Boolean);
  if(parts[0]!=='beacon-mapper')return {error:'This page could not be found.'};
  if(parts.length===2&&parts[1]==='all')return {mode:'all'};
  if(parts.length!==3||!Object.hasOwn(IWAY_ENVIRONMENTS,parts[1]))return {error:'This page could not be found.'};
  let venueName;
  try{venueName=decodeURIComponent(parts[2]).trim();}catch{return {error:'This page could not be found.'};}
  if(!venueName||/[\x00-\x1f\x7f]/.test(venueName))return {error:'This page could not be found.'};
  return {mode:'client',environment:parts[1],venueName};
}
export function venueBuildings(buildings,venueName){
  return buildings.filter(b=>b.venueName.trim().toLowerCase()===venueName.trim().toLowerCase());
}
