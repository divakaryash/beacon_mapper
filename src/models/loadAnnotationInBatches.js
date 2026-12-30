import { annotationPayloadBatches } from './annotationImportBatches.js';

export function loadAnnotationInBatches(options, signal) {
    return new Promise((resolve, reject) => {
        let worker;
        let timer;
        const { payload, routePayload = null, ...settings } = options;
        const messages = (function* () {
            yield* annotationPayloadBatches(payload, 'annotations');
            yield* annotationPayloadBatches(routePayload, 'routes');
            yield { type: 'finish' };
        })();
        const cleanup = () => { clearTimeout(timer); worker?.terminate(); signal?.removeEventListener('abort', abort); };
        const fail = error => { cleanup(); reject(error); };
        const abort = () => fail(new DOMException('Floor import cancelled.', 'AbortError'));
        const send = () => {
            try {
                const next = messages.next();
                if (!next.done) worker.postMessage(next.value);
            } catch (error) { fail(error); }
        };
        if (signal?.aborted) { abort(); return; }
        try {
            worker = new Worker(new URL('../engines/annotationImportWorker.js', import.meta.url), { type: 'module' });
            signal?.addEventListener('abort', abort, { once: true });
            worker.onmessage = ({ data }) => {
                if (data.error) { fail(new Error(data.error)); return; }
                if (data.ready) { timer = setTimeout(send, 0); return; }
                cleanup();
                resolve({ ...data.output, ...(data.output.project ? { project: { ...data.output.project, annotationData: payload, waypointData: routePayload } } : {}) });
            };
            worker.onerror = () => fail(new Error('Floor import worker failed. Try loading the floor again.'));
            worker.postMessage({ type: 'start', options: settings });
            timer = setTimeout(send, 0);
        } catch (error) { fail(error); }
    });
}
