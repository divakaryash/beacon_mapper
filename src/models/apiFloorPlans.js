import { IWAY_ENVIRONMENTS } from './iwayApi.js';

export function normalizeFloorConfigs(payload, buildingId) {
    const rows = Array.isArray(payload) ? payload : payload?.data;

    if (!Array.isArray(rows) || rows.length > 10000) {
        throw new Error('Invalid floor-config response.');
    }

    return rows
        .filter(r => String(r?.buildingId ?? r?.building_ID) === String(buildingId))
        .map(r => {
            const floor = r.floorNumber ?? r.level;

            if (
                floor === null ||
                floor === undefined ||
                String(floor).trim() === '' ||
                !Number.isFinite(Number(floor))
            ) {
                throw new Error('Floor configuration has an invalid level.');
            }

            if (
                r.floorNumber != null &&
                r.level != null &&
                Number(r.floorNumber) !== Number(r.level)
            ) {
                throw new Error('Floor configuration has conflicting levels.');
            }

            return {
                floorNumber: Number(floor),
                floorName: String(r.floorName || ''),
                floorplan: typeof r.floorplan === 'string' ? r.floorplan : '',
                breadth: r.breadth,
                length: r.length,
                coordinates: r.coordinates,
            };
        })
        .sort((a, b) => a.floorNumber - b.floorNumber);
}

export function preferredFloor(floors, configs = []) {
    return (
        floors.find(f => Number(f) === 0) ??
        floors.find(f =>
            configs.some(c =>
                String(c.floorNumber) === String(f) &&
                /^(ground|g|gf|ground floor)$/i.test(c.floorName.trim())
            )
        ) ??
        floors[0]
    );
}

export function floorLabel(floor, configs = []) {
    const name = configs.find(c => String(c.floorNumber) === String(floor))?.floorName;

    return name ? `${name} · Floor ${floor}` : `Floor ${floor}`;
}

export function apiFloorImage(project) {
    const context = project.apiMapContext;
    const config = context?.floorConfigs?.find(
        c => String(c.floorNumber) === String(project.annotationFloor)
    );

    if (!config?.floorplan) {
        return null;
    }

    const origin = IWAY_ENVIRONMENTS[context.environment]?.origin;

    if (!origin) {
        return null;
    }

    let url;

    if (/^https?:\/\//i.test(config.floorplan)) {
        url = new URL(config.floorplan);
    } else {
        if (
            config.floorplan.includes('/') ||
            config.floorplan.includes('\\') ||
            ['.', '..'].includes(config.floorplan)
        ) {
            throw new Error('Invalid floor-plan filename.');
        }

        url = new URL('/uploads/' + encodeURIComponent(config.floorplan), origin);
    }

    if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password
    ) {
        throw new Error('Invalid floor-plan image URL.');
    }

    const fallback = {
        url: url.href,
        width: project.drawingWidthPixels,
        height: project.drawingHeightPixels,
        transform: null,
        aligned: false,
        bounds: {
            x: 0,
            y: 0,
            width: project.drawingWidthPixels,
            height: project.drawingHeightPixels,
        },
    };

    const width = Number(config.breadth);
    const height = Number(config.length);
    const a = project.annotationAlignment;

    if (!(width > 0 && height > 0) || !a || config.coordinates?.length !== 4) {
        return fallback;
    }

    const refs = config.coordinates.map(c => c.globalRef);

    if (
        refs.some(p =>
            !p ||
            ![p.lat, p.lng].every(Number.isFinite) ||
            Math.abs(p.lat) > 90 ||
            Math.abs(p.lng) > 180
        )
    ) {
        return fallback;
    }

    const points = refs.map(p => {
        const dx = p.lng - a.origin[0];
        const dy = p.lat - a.origin[1];
        const m = a.geoToNormalizedPdf;

        return {
            x: (dx * m[0][0] + dy * m[1][0] + m[2][0]) * project.drawingWidthPixels,
            y: (dx * m[0][1] + dy * m[1][1] + m[2][1]) * project.drawingHeightPixels,
        };
    });

    const [p, q, r, s] = points;
    const ux = q.x - p.x;
    const uy = q.y - p.y;
    const vx = s.x - p.x;
    const vy = s.y - p.y;
    const u = Math.hypot(ux, uy);
    const v = Math.hypot(vx, vy);

    // API corner order is bottom-left, bottom-right, top-right, top-left; SVG image Y runs downward.
    if (
        ![u, v].every(n => Number.isFinite(n) && n > 0) ||
        Math.abs(ux * vy - uy * vx) < 1e-8 ||
        Math.hypot(r.x - q.x - s.x + p.x, r.y - q.y - s.y + p.y) > Math.max(u, v) * 0.02 ||
        Math.abs((u / v) / (width / height) - 1) > 0.1
    ) {
        return fallback;
    }

    return {
        url: url.href,
        width,
        height,
        aligned: true,
        matrix: [ux / width, uy / width, -vx / height, -vy / height, s.x, s.y],
        bounds: {
            x: Math.min(...points.map(p => p.x)),
            y: Math.min(...points.map(p => p.y)),
            width: Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x)),
            height: Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y)),
        },
        transform: `matrix(${ux / width} ${uy / width} ${-vx / height} ${-vy / height} ${s.x} ${s.y})`,
    };
}

export function fitApiFloorImage(image, naturalWidth, naturalHeight) {
    if (
        !image?.url ||
        ![naturalWidth, naturalHeight].every(n => Number.isFinite(n) && n > 0)
    ) {
        throw new Error('Invalid floor image dimensions.');
    }

    const box = image.bounds;
    const center = {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
    };
    const original = image.matrix;

    let a, b, c, d;
    let aligned = false;

    if (image.aligned && original) {
        const [ux, uy, vx, vy] = original;
        const u = Math.hypot(ux, uy) * image.width;
        const v = Math.hypot(vx, vy) * image.height;
        const matches = Math.abs((naturalWidth / naturalHeight) / (u / v) - 1) <= 0.02;
        const perpendicular =
            Math.abs(ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy)) <= 0.02;

        if (matches && perpendicular && ux * vy - uy * vx > 0) {
            const scale = Math.min(u / naturalWidth, v / naturalHeight);
            const length = Math.hypot(ux, uy);

            a = scale * ux / length;
            b = scale * uy / length;
            c = -b;
            d = a;
            aligned = true;
        }
    }

    if (!aligned) {
        a = d = Math.min(box.width / naturalWidth, box.height / naturalHeight);
        b = c = 0;
    }

    const x = center.x - (a * naturalWidth + c * naturalHeight) / 2;
    const y = center.y - (b * naturalWidth + d * naturalHeight) / 2;
    const corners = [
        [0, 0],
        [naturalWidth, 0],
        [naturalWidth, naturalHeight],
        [0, naturalHeight],
    ].map(([u, v]) => ({
        x: a * u + c * v + x,
        y: b * u + d * v + y,
    }));
    const left = Math.min(...corners.map(p => p.x));
    const top = Math.min(...corners.map(p => p.y));

    return {
        ...image,
        width: naturalWidth,
        height: naturalHeight,
        aligned,
        matrix: [a, b, c, d, x, y],
        transform: `matrix(${a} ${b} ${c} ${d} ${x} ${y})`,
        bounds: {
            x: left,
            y: top,
            width: Math.max(...corners.map(p => p.x)) - left,
            height: Math.max(...corners.map(p => p.y)) - top,
        },
    };
}

export function alignApiFloorImage(image, naturalWidth, naturalHeight) {
    if (!image?.aligned || !image.matrix) {
        return null;
    }

    if (![naturalWidth, naturalHeight].every(n => Number.isFinite(n) && n > 0)) {
        throw new Error('Invalid floor image dimensions.');
    }

    const [a, b, c, d, x, y] = image.matrix;
    const u = {
        x: a * image.width,
        y: b * image.width,
    };
    const v = {
        x: c * image.height,
        y: d * image.height,
    };
    const ratio = Math.hypot(u.x, u.y) / Math.hypot(v.x, v.y);
    const native = naturalWidth / naturalHeight;
    const quarterTurn = Math.abs(native * ratio - 1) < Math.abs(native / ratio - 1);
    const aspectError = Math.abs(native / (quarterTurn ? 1 / ratio : ratio) - 1);

    if (aspectError > 0.1) {
        return null;
    }

    // API corner calibration takes precedence over raster sizing, including quarter-turned uploads.
    const ux = quarterTurn ? -v.x : u.x;
    const uy = quarterTurn ? -v.y : u.y;
    const vx = quarterTurn ? u.x : v.x;
    const vy = quarterTurn ? u.y : v.y;
    const tx = quarterTurn ? x + v.x : x;
    const ty = quarterTurn ? y + v.y : y;
    const matrix = [
        ux / naturalWidth,
        uy / naturalWidth,
        vx / naturalHeight,
        vy / naturalHeight,
        tx,
        ty,
    ];

    return {
        ...image,
        width: naturalWidth,
        height: naturalHeight,
        matrix,
        transform: `matrix(${matrix.join(' ')})`,
        quarterTurn,
        aspectError,
    };
}
