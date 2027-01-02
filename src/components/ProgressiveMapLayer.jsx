import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MAP_BATCH_SIZE, mapDetailWindow, overviewBounds, overviewSvg, retainMapDetails, mapLayerReady } from '../engines/progressiveRendering.js';

const MapDetail = memo(function MapDetail({ record, render }) {
    return render(record.item);
});

export default memo(function ProgressiveMapLayer({ items, getBounds, renderItem, views, selected, onCommit, onReady, onSettled, renderAll = false, overviewElement, overviewRevision }) {
    const group = useRef(null);
    const batch = useRef(null);
    const committedBatch = useRef(null);
    const canvas = useRef(null);
    const renderer = useRef(renderItem);
    renderer.current = renderItem;
    const [view, setView] = useState(null);
    const [loaded, setLoaded] = useState([]);
    const loadedRef = useRef([]);
    const previousDesired = useRef(null);
    const [previewBatch, setPreviewBatch] = useState([]);
    const [overview, setOverview] = useState(null);
    const vectorOverview = !!overviewElement;
    const records = useMemo(() => items.map((item, key) => ({ key, item, bounds: getBounds(item) })), [items, getBounds]);
    const pinned = useMemo(() => records.filter(record => selected?.(record.item)), [records, selected]);
    const bounds = useMemo(() => overviewBounds(records), [records]);
    const desired = useMemo(() => {
        const next = renderAll ? { records, overview: false } : mapDetailWindow(records, view, selected);
        const previous = previousDesired.current;
        if (previous && previous.overview === next.overview && previous.records.length === next.records.length &&
            previous.records.every((record, index) => record === next.records[index])) return previous;
        previousDesired.current = next;
        return next;
    }, [records, view, selected, renderAll]);

    useLayoutEffect(() => {
        let timer;
        let previous;
        const update = next => {
            if (previous && ['x', 'y', 'width', 'height', 'scaleWidth'].every(key => previous[key] === next[key])) return;
            previous = next;
            clearTimeout(timer);
            // Wait for a short pause so a pinch does not repeatedly restart detail loading.
            timer = setTimeout(() => setView(next), 80);
        };
        views.current.add(update);
        return () => { clearTimeout(timer); views.current.delete(update); };
    }, [views]);

    useEffect(() => {
        let active = true;
        let timer;
        const retained = retainMapDetails(loadedRef.current, desired.records);
        const existing = new Set(retained);
        const missing = desired.records.filter(record => !existing.has(record));
        let count = 0;
        const load = () => {
            if (!active) return;
            count = renderAll ? missing.length : Math.min(count + MAP_BATCH_SIZE, missing.length);
            const next = [...retained, ...missing.slice(0, count)];
            loadedRef.current = next;
            setLoaded(next);
            if (count < missing.length) timer = setTimeout(load, 16);
        };
        timer = setTimeout(load, 0);
        return () => { active = false; clearTimeout(timer); };
    }, [desired.records, renderAll]);

    useEffect(() => {
        if (vectorOverview) return;
        let active = true;
        let timer;
        let url;
        let image;
        const surface = canvas.current;
        const ratio = Math.min(1, 1024 / Math.max(bounds.width, bounds.height));
        surface.width = Math.max(1, Math.ceil(bounds.width * ratio));
        surface.height = Math.max(1, Math.ceil(bounds.height * ratio));
        const context = surface.getContext('2d');
        if (!context) return;
        setOverview(null);
        let offset = 0;
        const styles = [...document.styleSheets].map(sheet => {
            try { return [...sheet.cssRules].map(rule => rule.cssText).join('\n'); }
            catch { return ''; }
        }).join('\n');
        const classes = group.current.closest('.studio-canvas')?.className || 'studio-canvas';
        const graphClass = group.current.closest('.navigation-graph') ? ' navigation-graph' : '';

        const next = () => {
            if (!active) return;
            if (offset >= records.length) {
                setPreviewBatch([]);
                try { setOverview({ records, revision: overviewRevision, href: surface.toDataURL('image/png') }); }
                catch { setOverview({ records, revision: overviewRevision, error: true }); }
                return;
            }
            setPreviewBatch(records.slice(offset, offset + MAP_BATCH_SIZE));
        };
        // React commits at most one small batch before it is rasterized and discarded.
        const rasterize = () => {
            if (!active) return;
            if (committedBatch.current?.[0] !== records[offset]) { timer = setTimeout(rasterize, 16); return; }
            const clone = batch.current.cloneNode(true);
            clone.removeAttribute('visibility');
            const markup = new XMLSerializer().serializeToString(clone);
            const svg = overviewSvg(markup, styles, `${classes}${graphClass}`, bounds, surface.width, surface.height);
            url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
            image = new Image();
            image.onload = () => {
                if (!active) return;
                context.drawImage(image, 0, 0, surface.width, surface.height);
                URL.revokeObjectURL(url);
                url = null;
                offset += MAP_BATCH_SIZE;
                setPreviewBatch([]);
                timer = setTimeout(() => { next(); if (offset < records.length) timer = setTimeout(rasterize, 32); }, 16);
            };
            image.onerror = () => {
                if (!active) return;
                URL.revokeObjectURL(url);
                url = null;
                setPreviewBatch([]);
                setOverview({ records, revision: overviewRevision, error: true });
            };
            image.src = url;
        };
        next();
        if (records.length) timer = setTimeout(rasterize, 32);
        return () => {
            active = false;
            clearTimeout(timer);
            if (image) image.onload = image.onerror = null;
            if (url) URL.revokeObjectURL(url);
        };
    }, [records, bounds, vectorOverview, overviewRevision]);

    const visible = renderAll ? records : [...new Set([...pinned, ...retainMapDetails(loaded, desired.records)])];
    const showOverview = desired.overview || (visible.length === 0 && desired.records.length > 0);
    const ready = mapLayerReady(records, overview, view, desired, visible);
    const settled = records.length === 0 || !!(view && (desired.overview
        ? vectorOverview || (overview?.records === records && overview.revision === overviewRevision)
        : visible.length === desired.records.length));
    useEffect(() => { if (settled) onSettled?.(); }, [settled, onSettled]);
    useEffect(() => { if (ready) onReady?.(); }, [ready, onReady]);
    useLayoutEffect(() => { onCommit?.(); }, [visible.length, previewBatch, onCommit]);
    useLayoutEffect(() => { committedBatch.current = previewBatch; }, [previewBatch]);

    return <g ref={group} data-progressive-map-layer="true" aria-busy={showOverview && !vectorOverview && !overview}
        aria-label={desired.overview ? 'Map overview. Zoom in to load individual elements.' : 'Map details'}>
        {showOverview && (overviewElement || (overview?.records === records ? overview.error ? <text x={bounds.x} y={bounds.y} fontSize={bounds.width / 40}>Zoom in to load map details</text> : <image data-map-overview="true" href={overview.href} {...bounds} pointerEvents="none" /> :
            <foreignObject {...bounds} pointerEvents="none"><canvas ref={canvas} style={{ width: '100%', height: '100%' }} /></foreignObject>))}
        {!vectorOverview && !showOverview && <foreignObject width="0" height="0" visibility="hidden"><canvas ref={canvas} /></foreignObject>}
        {!vectorOverview && showOverview && overview?.records === records && <foreignObject width="0" height="0" visibility="hidden"><canvas ref={canvas} /></foreignObject>}
        <g data-map-live="true">{visible.map(record => <MapDetail key={record.key} record={record} render={renderer.current} />)}</g>
        <g ref={batch} data-overview-batch="true" visibility="hidden" pointerEvents="none">
            {previewBatch.map(record => <MapDetail key={record.key} record={record} render={renderer.current} />)}
        </g>
    </g>;
});
