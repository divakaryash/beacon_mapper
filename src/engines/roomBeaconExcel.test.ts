import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roomBeaconExcel} from '../models/roomBeaconExcel.js';

async function entries(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer()), view = new DataView(bytes.buffer), files = new Map<string,string>();
  let offset = 0;
  while (view.getUint32(offset,true) === 0x04034b50) {
    const size = view.getUint32(offset+18,true), nameSize = view.getUint16(offset+26,true), extra = view.getUint16(offset+28,true);
    const start = offset+30+nameSize+extra;
    files.set(new TextDecoder().decode(bytes.slice(offset+30,offset+30+nameSize)), new TextDecoder().decode(bytes.slice(start,start+size)));
    offset = start+size;
  }
  assert.equal(view.getUint32(offset,true),0x02014b50);
  return files;
}

test('Excel report groups current classroom beacons, preserving room names and listing TX powers without beacon IDs',async()=>{
  const blob = roomBeaconExcel({rooms:[
    {name:'Class A & B',floorId:'floor-1',beacons:[{name:'0001',txPower:-14},{name:'0002',txPower:8},{name:'0003',txPower:-14}]},
    {name:'=SUM(1,2)',floorId:'floor-2',beacons:[{name:'1001',txPower:-8}]},
  ]});
  const files = await entries(blob), sheet = files.get('xl/worksheets/sheet1.xml')!;
  assert.equal(files.size,6);
  assert.match(blob.type,/spreadsheetml/);
  assert.match(sheet,/Class location/);
  assert.match(sheet,/Total beacons/);
  assert.match(sheet,/Class A &amp; B/);
  assert.doesNotMatch(sheet,/floor-1|floor-2/);
  assert.match(sheet,/<t xml:space="preserve">1<\/t><\/is><\/c><c><v>3<\/v>/);
  assert.match(sheet,/<t xml:space="preserve">2<\/t><\/is><\/c><c><v>1<\/v>/);
  assert.match(sheet,/<c><v>3<\/v><\/c>/);
  assert.match(sheet,/TX powers \(dBm\)/);
  assert.match(sheet,/<t xml:space="preserve">-14, 8, -14<\/t>/);
  assert.doesNotMatch(sheet,/0001|0002|0003|1001|Beacon 1/);
  assert.match(sheet,/<t xml:space="preserve">=SUM\(1,2\)<\/t>/);
  assert.doesNotMatch(sheet,/<f>/);
});

test('Excel report rejects missing heatmaps and missing power, with settings fallback',async()=>{
  for(const result of [null,{rooms:[]},{rooms:[{}],error:'Failed'}]) assert.throws(()=>roomBeaconExcel(result),/Generate a room heatmap/);
  const rooms=[{name:'Class A',beacons:[{id:'a'}]}];
  assert.throws(()=>roomBeaconExcel({rooms}),/TX power is missing/);
  const sheet=(await entries(roomBeaconExcel({rooms,settings:{txPower:-8}}))).get('xl/worksheets/sheet1.xml')!;
  assert.match(sheet,/<t xml:space="preserve">-8<\/t>/);
});

 test('Excel report skips zero-beacon rooms on every floor and retains rooms with beacons',async()=>{
  const rooms=['floor-1','floor-2'].flatMap(floorId=>[
    {name:`Empty ${floorId}`,floorId,beacons:[]},
    {name:`Occupied ${floorId}`,floorId,beacons:[{name:`${floorId}-beacon`,txPower:-8}]},
  ]);
  const sheet=(await entries(roomBeaconExcel({rooms}))).get('xl/worksheets/sheet1.xml')!;
  assert.doesNotMatch(sheet,/Empty/);
  for(const floor of ['floor-1','floor-2']) assert.ok(sheet.includes(`Occupied ${floor}`));
  assert.equal((sheet.match(/<row /g)||[]).length,3);
  const emptySheet=(await entries(roomBeaconExcel({rooms:rooms.filter(room=>!room.beacons.length)}))).get('xl/worksheets/sheet1.xml')!;
  assert.equal((emptySheet.match(/<row /g)||[]).length,1);
  assert.doesNotMatch(emptySheet,/Empty/);
 });
