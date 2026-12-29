import { boundsOf } from './geometry.js';

export function mapObjectBounds(object) {
    const bounds = boundsOf(object);
    const angle = (object.rotation || 0) * Math.PI / 180;
    const width = Math.abs(bounds.width * Math.cos(angle)) + Math.abs(bounds.height * Math.sin(angle));
    const height = Math.abs(bounds.width * Math.sin(angle)) + Math.abs(bounds.height * Math.cos(angle));

    return {
        x: bounds.x + (bounds.width - width) / 2,
        y: bounds.y + (bounds.height - height) / 2,
        width,
        height,
    };
}

export function containsViewport(bounds, view) {
    return bounds && view.x >= bounds.x && view.y >= bounds.y &&
        view.x + view.width <= bounds.x + bounds.width &&
        view.y + view.height <= bounds.y + bounds.height;
}

export function paddedViewport(view) {
    return {
        x: view.x - view.width / 2,
        y: view.y - view.height / 2,
        width: view.width * 2,
        height: view.height * 2,
    };
}

export function intersectsViewport(bounds, view) {
    return bounds.x <= view.x + view.width && bounds.y <= view.y + view.height &&
        bounds.x + bounds.width >= view.x && bounds.y + bounds.height >= view.y;
}

export function scheduleMapPaint(paint) {
    let frame = null;

    const cancel = () => {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
    };
    const flush = () => {
        cancel();
        paint();
    };

    return {
        request() {
            if (frame === null) frame = requestAnimationFrame(flush);
        },
        flush,
        cancel,
    };
}
