import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import RoomSignalPanel from './RoomSignalPanel.jsx';

export default function ResponsiveRoomBeaconDetails(props){
  const [phone,setPhone]=useState(()=>window.matchMedia('(max-width: 600px)').matches);
  const dialog=useRef(null);
  useEffect(()=>{
    const media=window.matchMedia('(max-width: 600px)');
    const change=()=>setPhone(media.matches);
    media.addEventListener('change',change);
    return ()=>media.removeEventListener('change',change);
  },[]);
  const open=phone&&!!props.selection&&!props.moving;
  useEffect(()=>{
    if(open&&!dialog.current?.open)dialog.current?.showModal();
  },[open]);
  if(!phone)return <RoomSignalPanel {...props}/>;
  if(!open)return null;
  const close=()=>props.setSelection(null);
  return createPortal(<dialog ref={dialog} className="room-beacon-mobile-dialog" aria-labelledby="room-beacon-dialog-title"
    data-beacon-details="true" onCancel={event=>{event.preventDefault();close();}}
    onClick={event=>{
      if(event.target!==event.currentTarget)return;
      const rect=event.currentTarget.getBoundingClientRect();
      if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close();
    }}>
    <header className="room-beacon-dialog-header"><div><span>HEATMAP BEACON</span><h2 id="room-beacon-dialog-title">Configure beacon</h2></div><button type="button" autoFocus aria-label="Close beacon configuration" onClick={close}>×</button></header>
    <p className="room-beacon-dialog-hint">Adjust signal power and advertising interval for this beacon.</p>
    <div className="room-beacon-dialog-body">
      {props.busy?<p role="status">Updating heatmap…</p>:<RoomSignalPanel {...props}/>}
    </div>
  </dialog>,document.body);
}
