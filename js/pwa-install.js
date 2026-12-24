/**
 * PWA installation, updates and offline notice.
 * Install buttons (.btn-install-pwa) stay hidden until installing is possible.
 */
export class PWAInstaller {
  constructor(ui) {
    this.ui = ui;
    this.deferredPrompt = null;
    // iPads identify themselves as Macs, but Macs have no touch screen.
    this.isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    this.isStandalone = window.navigator.standalone === true
      || ['standalone', 'window-controls-overlay', 'minimal-ui'].some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches);
  }

  init() {
    this.registerServiceWorker();
    this.setupInstall();
    this.setupNetworkMonitor();
  }

  async registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
      const registration = await navigator.serviceWorker.register('./sw.js');
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) this.notifyUpdateAvailable();
        });
      });
    } catch (err) {
      console.warn('[PWA] Service Worker registration failed:', err);
    }
  }

  setupInstall() {
    const buttons = document.querySelectorAll('.btn-install-pwa');
    const setAvailable = (available) => buttons.forEach((btn) => btn.classList.toggle('d-none', !available));

    setAvailable(this.isIOS && !this.isStandalone);
    if (this.isStandalone) return;

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e;
      setAvailable(true);
    });
    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      setAvailable(false);
    });
    buttons.forEach((btn) => btn.addEventListener('click', async () => {
      if (!this.deferredPrompt) {
        document.getElementById('iosInstallHelp')?.classList.toggle('d-none');
        return;
      }
      const prompt = this.deferredPrompt;
      this.deferredPrompt = null; // The browser allows each prompt only once.
      setAvailable(false);
      prompt.prompt();
      await prompt.userChoice;
    }));
  }

  setupNetworkMonitor() {
    const update = () => document.getElementById('offlineBanner')?.classList.toggle('d-none', navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
  }

  notifyUpdateAvailable() {
    this.ui.showToast('A new version is ready', 'primary', {
      sticky: true,
      action: { label: 'Update', onClick: () => window.location.reload() },
    });
  }
}
