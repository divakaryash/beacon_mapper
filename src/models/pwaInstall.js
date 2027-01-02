// Keep the browser's one-use install event outside React so early events are retained.
export function createPwaInstallController(win) {
    const media = win.matchMedia('(display-mode: standalone)');
    let deferredPrompt = null;
    let installed = false;
    const listeners = new Set();
    const isStandalone = () => media.matches || win.navigator.standalone === true;
    const available = () => !!deferredPrompt && !installed && !isStandalone();
    const publish = () => { for (const listener of listeners) listener(); };
    const refresh = () => {
        if (isStandalone()) deferredPrompt = null;
        publish();
    };
    const beforeInstall = event => {
        if (installed || isStandalone()) return;
        event.preventDefault();
        deferredPrompt = event;
        publish();
    };
    const appInstalled = () => {
        installed = true;
        deferredPrompt = null;
        publish();
    };
    win.addEventListener('beforeinstallprompt', beforeInstall);
    win.addEventListener('appinstalled', appInstalled);
    win.addEventListener('pageshow', refresh);
    win.document.addEventListener('visibilitychange', refresh);
    if (media.addEventListener) media.addEventListener('change', refresh);
    else media.addListener(refresh); // Older Safari.

    return {
        available,
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        async install() {
            if (!available()) return;
            const prompt = deferredPrompt;
            deferredPrompt = null;
            publish();
            // prompt() must run directly from the user gesture, before any await.
            try {
                await prompt.prompt();
                return (await prompt.userChoice)?.outcome;
            } finally { publish(); }
        },
        destroy() {
            win.removeEventListener('beforeinstallprompt', beforeInstall);
            win.removeEventListener('appinstalled', appInstalled);
            win.removeEventListener('pageshow', refresh);
            win.document.removeEventListener('visibilitychange', refresh);
            if (media.removeEventListener) media.removeEventListener('change', refresh);
            else media.removeListener(refresh);
            listeners.clear();
        },
    };
}
