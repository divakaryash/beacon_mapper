import React, { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    roomAnnotationShapes,
    clusterRoomAnnotations,
    roomClusterExpansion,
    roomLabelText,
} from '../engines/roomAnnotationClusters.js';

const RoomLabel = memo(function RoomLabel({ room, prefix, scale }) {
    const clip = `${prefix}-room-${room.index}`;

    return (
        <g data-annotation-room-id={room.id}>
            <defs>
                <clipPath id={clip}>
                    <path d={room.path} clipRule="evenodd" />
                </clipPath>
            </defs>
            <path d={room.path} fill="transparent" fillRule="evenodd" stroke="#0284c7" strokeWidth={scale}>
                <title>{room.name}</title>
            </path>
            <text
                clipPath={`url(#${clip})`}
                x={room.point.x}
                y={room.point.y}
                dominantBaseline="middle"
                textAnchor="middle"
                fontSize={12 * scale}
                fill="#17324d"
                stroke="white"
                strokeWidth={3 * scale}
                paintOrder="stroke"
            >
                {roomLabelText(room.name, room.bounds.width / scale)}
            </text>
        </g>
    );
});

const RoomCluster = memo(function RoomCluster({ cluster, scale, onExpand }) {
    const radius = !cluster.isCluster ? 5 : cluster.count >= 1000 ? 25 : cluster.count >= 100 ? 21 : 17;
    const description = cluster.isCluster ? `${cluster.count} rooms` : cluster.name;

    return (
        <g
            data-room-cluster={cluster.count}
            data-cluster-id={cluster.id}
            role="button"
            tabIndex="0"
            pointerEvents="all"
            aria-label={`Zoom into ${description}`}
            style={{ cursor: 'zoom-in' }}
            onClick={event => {
                event.stopPropagation();
                onExpand(cluster);
            }}
            onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    event.stopPropagation();
                    onExpand(cluster);
                }
            }}
        >
            <circle cx={cluster.x} cy={cluster.y} r={radius * scale} fill="#0369a1" stroke="white" strokeWidth={2 * scale} />
            {cluster.isCluster && <text
                x={cluster.x}
                y={cluster.y}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={13 * scale}
                fontWeight="700"
                fill="white"
                pointerEvents="none"
            >
                {cluster.label}
            </text>}
            <title>{description} · click to zoom in</title>
        </g>
    );
});

export default memo(function RoomAnnotationLabels({ rooms, viewUpdater, onZoomCluster, opacity = 1 }) {
    const group = useRef(null);
    const prefix = useId();
    const [layout, setLayout] = useState(null);
    const lastLayout = useRef(null);
    const viewport = useRef(null);
    const shapes = useMemo(() => roomAnnotationShapes(rooms), [rooms]);

    useLayoutEffect(() => {
        const update = (view, pixelWidth) => {
            viewport.current = { view, pixelWidth };
            const next = clusterRoomAnnotations(shapes, view, pixelWidth);
            const previous = lastLayout.current;
            if (previous && previous.scale === next.scale &&
                previous.polygons.length === next.polygons.length &&
                previous.clusters.length === next.clusters.length &&
                previous.polygons.every((room, index) => room === next.polygons[index]) &&
                previous.clusters.every((cluster, index) => cluster === next.clusters[index])) return;

            lastLayout.current = next;
            setLayout(next);
        };

        viewUpdater.current = update;
        const svg = group.current.ownerSVGElement;
        const view = svg.viewBox.baseVal;
        if (viewport.current) update(viewport.current.view, viewport.current.pixelWidth);
        else update(
            { x: view.x, y: view.y, width: view.width, height: view.height },
            svg.getBoundingClientRect().width
        );

        return () => {
            if (viewUpdater.current === update) viewUpdater.current = null;
        };
    }, [viewUpdater, shapes]);

    const expand = useCallback(cluster => {
        onZoomCluster(roomClusterExpansion(shapes, cluster, viewport.current.pixelWidth));
    }, [shapes, onZoomCluster]);

    return (
        <g
            ref={group}
            data-annotation-room-labels="true"
            opacity={opacity}
            visibility={opacity === 0 ? 'hidden' : 'visible'}
            pointerEvents="none"
        >
            {layout?.polygons.map(room => (
                <RoomLabel key={room.id} room={room} prefix={prefix} scale={layout.scale} />
            ))}
            {layout?.clusters.map(cluster => (
                <RoomCluster key={cluster.id} cluster={cluster} scale={layout.scale} onExpand={expand} />
            ))}
        </g>
    );
});
