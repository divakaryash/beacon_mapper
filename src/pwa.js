export function registerPwa() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;

    const register = () => {
        navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
            scope: import.meta.env.BASE_URL,
            updateViaCache: 'none',
        }).catch(error => console.warn('App installation support could not start:', error.message));
    };
    const start = () => {
        if ('requestIdleCallback' in window) window.requestIdleCallback(register, { timeout: 5000 });
        else window.setTimeout(register, 0);
    };

    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
}
