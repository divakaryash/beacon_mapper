import { SnackbarNotice } from "./Snackbar.jsx";
import {floorLabel} from '../models/apiFloorPlans.js';
import React from 'react';
import {IWAY_ENVIRONMENTS} from '../models/iwayApi.js';
import VenueSearch from './VenueSearch.jsx';
export default function ApiAnnotationImport({disabled,source,floors,floor,floorConfigs=[],onFloorChange}){
  const {environment,buildings,venue,building,busy,error,apiKeyAvailable,client}=source;
  return <section aria-label={client?'Building selection':'API floor plan import'} aria-busy={busy}>
    <h3 className="api-import-title">{client?'Select building':'1. Load from iway API'}</h3>
    <p className="phone-location-help">{client?'Choose a building to load its map.':'Choose a server and load venues to start your search.'}</p>
    {!client&&<>
      <label>Environment<select disabled={disabled} value={environment} onChange={e=>source.selectEnvironment(e.target.value)}>
        {Object.entries(IWAY_ENVIRONMENTS).map(([id,config])=><option key={id} value={id}>{config.label}</option>)}
      </select></label>
      <button type="button" disabled={disabled||busy||!apiKeyAvailable} onClick={()=>source.load()}>{busy?'Loading…':'Load / refresh venues'}</button>
      <VenueSearch disabled={disabled||busy||!buildings.length} value={venue}
        venues={[...new Set(buildings.map(b=>b.venueName))].sort()} onChange={source.selectVenue}/>
    </>}
    <label>Building<select disabled={disabled||busy||!venue||!buildings.length} value={building} onChange={e=>source.selectBuilding(e.target.value)}>
      <option value="" disabled={client}>Select building</option>
      {buildings.filter(b=>client||b.venueName===venue).map(b=><option key={b._id} value={b._id}>{b.buildingName}</option>)}
    </select></label>
    {/* <label>Floor / level<select disabled={disabled||busy||!floors.length} value={floor} onChange={e=>onFloorChange(e.target.value)}>
      {!floors.length&&<option value="">Load annotations to select floor</option>}
      {floors.map(value=><option key={value} value={value}>{floorLabel(value,floorConfigs)}</option>)}
    </select></label> */}
    {!client&&<button type="button" disabled={disabled||busy||!apiKeyAvailable||!building} onClick={()=>source.load(building)}>Load annotations</button>}
    {client&&busy&&<p role="status">Loading building…</p>}
    {error&&<SnackbarNotice>{error}</SnackbarNotice>}
    {client&&error&&<button type="button" disabled={disabled||busy||!apiKeyAvailable} onClick={()=>source.load()}>Retry</button>}
    {!client&&!apiKeyAvailable&&<SnackbarNotice>API key missing for {IWAY_ENVIRONMENTS[environment].label}. Configure this environment and restart the app.</SnackbarNotice>}
  </section>;
}
