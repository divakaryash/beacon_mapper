import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placementScreenshotName, screenshotRoomLabels } from '../models/placementScreenshot.js';

test('placement image names identify the building and floor', () => {
    assert.equal(placementScreenshotName({apiMapContext:{buildingName:'AC-01'},annotationFloor:'0'}), 'AC01_GF.png');
    assert.equal(placementScreenshotName({apiMapContext:{buildingName:'AC-04'},annotationFloor:'3'}), 'AC04_3Floor.png');
});

test('export labels include only rooms with placed beacons, including rooms with nonnumeric names', () => {
    const rooms = Array.from({length:100}, (_,i) => ({id:String(i),type:'room',name:`AC-01-LR-${i+100}`,x:i*20,y:0,width:18,height:15}));
    const labels = screenshotRoomLabels([...rooms,{id:'seminar',type:'room',name:'Seminar room',x:0,y:20,width:100,height:10}],5,{
        roomIds:['99'],beacons:[{x:5,y:5},{x:5,y:25}],
    });
    assert.deepEqual(labels.map(r=>r.name),['AC-01-LR-100','AC-01-LR-199','Seminar room']);
    assert.ok(labels.every(r=>Number.isFinite(r.fontSize)&&r.fontSize>0));
    assert.deepEqual(screenshotRoomLabels(rooms,5),[]);
});
