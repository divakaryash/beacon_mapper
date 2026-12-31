import React, { useEffect, useState } from "react";

let deferredPrompt = null;

window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;

    console.log("[PWA] Install prompt available");

    window.dispatchEvent(new Event("pwa-install-ready"));
});

window.addEventListener("appinstalled", () => {
    deferredPrompt = null;

    window.dispatchEvent(new Event("pwa-install-ready"));

    console.log("[PWA] App installed successfully");
});

export default function InstallAppButton() {
    const [available, setAvailable] = useState(
        Boolean(deferredPrompt)
    );

    useEffect(() => {
        const update = () => {
            setAvailable(Boolean(deferredPrompt));
        };

        window.addEventListener("pwa-install-ready", update);

        update();

        return () => {
            window.removeEventListener(
                "pwa-install-ready",
                update
            );
        };
    }, []);

    const installApp = async () => {
        const prompt = deferredPrompt;

        if (!prompt) return;

        deferredPrompt = null;
        setAvailable(false);

        try {
            await prompt.prompt();

            const { outcome } = await prompt.userChoice;

            console.log("[PWA] Installation:", outcome);
        } catch (error) {
            console.error("[PWA] Installation failed:", error);
        } finally {
            window.dispatchEvent(
                new Event("pwa-install-ready")
            );
        }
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