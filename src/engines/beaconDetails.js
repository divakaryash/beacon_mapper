export function dismissBeaconDetails(event, popupBounds) {
    if (event.target?.closest?.('[data-beacon-pin-editing="true"], .map-floating-controls, [data-beacon-id], [data-room-beacon-id], [data-beacon-details], [data-beacon-popup], .mobile-settings-button')) return false;
    // The map tooltip ignores pointer events, so its visible bounds also count as inside.
    if (popupBounds && event.clientX >= popupBounds.left && event.clientX <= popupBounds.right &&
        event.clientY >= popupBounds.top && event.clientY <= popupBounds.bottom) return false;
    return true;
}
