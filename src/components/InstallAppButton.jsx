import React, { useSyncExternalStore } from "react";
import { createPwaInstallController } from "../models/pwaInstall.js";

const installation = createPwaInstallController(window);
if (import.meta.hot) import.meta.hot.dispose(() => installation.destroy());

export default function InstallAppButton() {
    const available = useSyncExternalStore(installation.subscribe, installation.available, () => false);
    const installApp = async () => {
        try { await installation.install(); }
        catch (error) { console.warn('[PWA] Installation prompt failed:', error.message); }
    };
    if (!available) return null;

    return (
        <button
            type="button"
            className="pwa-install-button"
            onClick={installApp}
            aria-label="Install Beacon Mapper"
        >
            <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path d="M12 3v12" />
                <path d="m7 10 5 5 5-5" />
                <path d="M5 16v4h14v-4" />
            </svg>

            <span>Install App</span>
        </button>
    );
}