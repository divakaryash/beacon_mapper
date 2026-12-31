import React, {useId,useState} from 'react';

export default function VenueSearch({venues,value,disabled,onChange}){
  const id=useId();
  const [query,setQuery]=useState(''),[open,setOpen]=useState(false),[active,setActive]=useState(-1);
  const matches=venues.filter(name=>name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const expanded=open&&!disabled;
  function choose(name){onChange(name);setQuery('');setOpen(false);setActive(-1);}
  return <div className="venue-search" onBlur={event=>{
    if(!event.currentTarget.contains(event.relatedTarget)){setOpen(false);setQuery('');setActive(-1);}
  }}>
    <label htmlFor={id}>Venue</label>
    <input id={id} role="combobox" autoComplete="off" disabled={disabled}
      placeholder="Select venue" value={expanded?query:value}
      aria-autocomplete="list" aria-expanded={expanded} aria-controls={`${id}-options`}
      aria-activedescendant={expanded&&active>=0?`${id}-option-${active}`:undefined}
      onFocus={()=>{setQuery('');setOpen(true);setActive(-1);}}
      onClick={()=>{if(!open){setQuery('');setOpen(true);setActive(-1);}}}
      onChange={event=>{setQuery(event.target.value);setOpen(true);setActive(-1);}}
      onKeyDown={event=>{
        if(event.key==='ArrowDown'||event.key==='ArrowUp'){
          event.preventDefault();setOpen(true);
          setActive(index=>matches.length?(event.key==='ArrowDown'?(index+1)%matches.length:(index<=0?matches.length-1:index-1)):-1);
        }else if(event.key==='Enter'&&expanded){
          event.preventDefault();if(active>=0&&matches[active])choose(matches[active]);else if(matches.length===1)choose(matches[0]);
        }else if(event.key==='Escape'){setOpen(false);setQuery('');setActive(-1);}
      }}/>
    {expanded&&<ul id={`${id}-options`} role="listbox" aria-label="Venues" className="venue-search-options">
      {matches.map((name,index)=><li key={name} id={`${id}-option-${index}`} role="option"
        aria-selected={value===name} className={active===index?'is-active':''}
        onMouseDown={event=>event.preventDefault()} onMouseEnter={()=>setActive(index)} onClick={()=>choose(name)}>{name}</li>)}
      {!matches.length&&<li role="presentation">No venues found</li>}
    </ul>}
  </div>;
}
