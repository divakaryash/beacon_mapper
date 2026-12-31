import React, { useEffect, useRef, useState } from 'react';

export default function MapFloatingControls({ floors, floor, onFloorChange, busy, planAvailable, showingPlan, onTogglePlan, placing, moving, onPlace, onPlaceRoom, onMove, onCancel }) {
    const root = useRef(null);
    const [menu, setMenu] = useState(null);
    useEffect(() => {
        const close = event => {
            if (event.type === 'keydown' ? event.key === 'Escape' : !root.current?.contains(event.target)) setMenu(null);
        };
        document.addEventListener('pointerdown', close);
        document.addEventListener('keydown', close);
        return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
    }, []);
    useEffect(() => setMenu(null), [floor]);
    const action = callback => { setMenu(null); callback(); };

    return <div ref={root} className="map-floating-controls">
        <div className="map-floor-fabs">
            <div className="map-add-fab">
                <button className="map-fab" type="button" aria-label={placing || moving ? 'Finish beacon editing' : 'Add or move beacons'}
                    aria-expanded={menu === 'add'} aria-controls="map-beacon-actions" disabled={busy}
                    onClick={() => placing || moving ? action(onCancel) : setMenu(menu === 'add' ? null : 'add')}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d={placing || moving ? 'M5 12l4 4L19 6' : 'M12 5v14M5 12h14'} />
                    </svg>
                </button>
                {menu === 'add' && (
    <div id="map-beacon-actions" className="map-fab-menu">
        <button type="button" onClick={() => action(onPlace)}>
            Place beacon
        </button>

        {onPlaceRoom && (
            <button
                type="button"
                onClick={() => {
                    console.log('[RoomBeacon] Button clicked');
                    console.log('[RoomBeacon] Callback:', onPlaceRoom);

                    action((...args) => {
                        console.log('[RoomBeacon] Callback executing', args);
                        return onPlaceRoom(...args);
                    });
                }}
            >
                Place room beacon
            </button>
        )}

        <button type="button" onClick={() => action(onMove)}>
            Move beacons
        </button>
    </div>
)}
                {(placing || moving) && <span className="map-edit-hint" role="status">{moving ? 'Drag a beacon to move it · ✓ to finish' : 'Tap the map to place a beacon · ✓ to finish'}</span>}
            </div>
            <button className="map-fab map-view-fab" type="button" disabled={!planAvailable} aria-label={showingPlan ? 'Show annotated map' : 'Show floor plan'}
                title={planAvailable ? 'Switch between floor plan and annotations' : 'A calibrated floor plan is not available'} aria-pressed={showingPlan} onClick={onTogglePlan}>
                <span className="map-view-text">{showingPlan ? 'Annotated' : 'Plan'}</span>
                <svg className="map-view-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                    {showingPlan ? <><path d="M3 7l6-3 6 3 6-3v16l-6 3-6-3-6 3z" transform="translate(0 -2)"/><path d="M9 2v16M15 5v16"/><circle cx="15" cy="10" r="2"/></> : <><path d="M4 3h16v18H4zM4 11h9V3M13 11v10M13 16h7"/></>}
                </svg>
            </button>
            <button className="map-fab map-floor-fab" type="button" disabled={busy || !floors.length} aria-label="Switch floor"
                aria-expanded={menu === 'floors'} aria-controls="map-floor-options" onClick={() => setMenu(menu === 'floors' ? null : 'floors')}>
                {floor}
            </button>
            {menu === 'floors' && <div id="map-floor-options" className="map-fab-menu" role="group" aria-label="Choose floor">
                {floors.map(value => <button key={value} type="button" aria-current={String(value) === String(floor) ? 'true' : undefined}
                    onClick={() => action(() => onFloorChange(value))}>{value}</button>)}
            </div>}
        </div>
    </div>;
}
