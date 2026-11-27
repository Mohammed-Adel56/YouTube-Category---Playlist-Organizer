/**
 * Content-script entry point: loads initial state, observes YouTube SPA navigation
 * and DOM mutations, and handles live background state broadcasts.
 */

(() => {
  if (window.__ytcatInjected) return;
  window.__ytcatInjected = true;

  const ns = globalThis.YTCat;
  if (!ns?.injector || !ns?.picker) return;

  let lastUrl = location.href;

  async function bootstrap() {
    const res = await ns.sendMsg(ns.MSG.GET_STATE);
    if (res.ok) {
      ns.setState(res.state);
    }

    ns.injector.refreshAllInjectedButtons();
    setTimeout(ns.injector.scheduleScan, 600);
    setTimeout(ns.injector.scheduleScan, 1600);

    const observer = new MutationObserver(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        ns.picker.closePicker();
      }
      ns.injector.scheduleScan();
    });
    observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true
    });

    window.addEventListener("yt-navigate-finish", () => {
      ns.picker.closePicker();
      ns.injector.scheduleScan();
      setTimeout(ns.injector.scheduleScan, 400);
      setTimeout(ns.injector.scheduleScan, 1200);
    });

    window.addEventListener("yt-page-data-updated", ns.injector.scheduleScan);

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && ns.picker.isPickerOpen()) {
        ns.picker.closePicker();
      }
    });

    const api = ns.getApi();
    api?.runtime?.onMessage?.addListener((message) => {
      if (message?.type === ns.MSG.STATE_UPDATED && message.state) {
        ns.setState(message.state);
        ns.injector.refreshAllInjectedButtons();
        ns.picker.refreshIfOpen();
      }
    });
  }

  bootstrap();
})();
