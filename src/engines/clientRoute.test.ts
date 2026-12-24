import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clientRoute,venueBuildings} from '../models/clientRoute.js';
test('only the all URL opens the full workflow',()=>{
  for(const path of ['/beacon-mapper/all','/beacon-mapper/all/'])assert.deepEqual(clientRoute(path),{mode:'all'});
});
test('client URLs lock the supported environment and decode venue names',()=>{
  assert.deepEqual(clientRoute('/beacon-mapper/dev/Academic%20Campus'),{mode:'client',environment:'dev',venueName:'Academic Campus'});
  assert.deepEqual(clientRoute('/beacon-mapper/maps/A%26B%2FCampus/'),{mode:'client',environment:'maps',venueName:'A&B/Campus'});
});
test('invalid URLs fail closed rather than exposing the full selectors',()=>{
  for(const path of ['/','/beacon-mapper','/beacon-mapper/','/beacon-mapper//all','/other','/beacon-mapper/dev','/beacon-mapper/prod/Campus','/beacon-mapper/all/Campus','/beacon-mapper/dev/Campus/extra','/beacon-mapper/dev/%ZZ','/beacon-mapper/dev/%20','/beacon-mapper/dev/%00'])assert.ok(clientRoute(path).error,path);
});
test('client buildings are restricted to the entire venue name, ignoring case',()=>{
  const buildings=[{_id:'1',venueName:'Campus',buildingName:'A'},{_id:'2',venueName:'Campus Annex',buildingName:'B'},{_id:'3',venueName:' campus ',buildingName:'C'}];
  assert.deepEqual(venueBuildings(buildings,'CAMPUS').map(b=>b._id),['1','3']);
  assert.deepEqual(venueBuildings(buildings,'Unknown'),[]);
});
