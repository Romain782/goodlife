
/**
 * Good Life — UI Shell helpers
 * File: /src/ui/shell.js
 *
 * - Provide stable DOM refs for app.js
 * - Provide small helpers (loading, fullscreen, network pill)
 */

export function getShellRefs(root = document) {
  const q = (sel) =>
    (root instanceof Document ? root.querySelector(sel) : root.querySelector(sel));

  return {
    app: q(".app") || q("#app"),
    stage: q(".stage"),
    orbitMap: q("#orbitMap"),
    loading: q("#loading"),

    btnReset: q("#btnReset"),
    btnFullscreen: q("#btnFullscreen"),

    netDot: q("#netDot"),
    netText: q("#netText"),

    panel: q(".panel"),
    cards: q("#cards"),
    details: q("#details")
  };
}

export function setNetworkPill(refs, online) {
  if (!refs?.netDot || !refs?.netText) return;
  refs.netDot.style.background = online ? "var(--good)" : "var(--danger)";
  refs.netDot.style.boxShadow = online
    ? "0 0 0 4px rgba(43,255,136,.12)"
    : "0 0 0 4px rgba(255,77,109,.12)";
  refs.netText.textContent = online ? "En ligne" : "Hors-ligne";
}

export function setLoading(refs, visible) {
  if (!refs?.loading) return;
  if (visible) {
    refs.loading.style.display = "flex";
    requestAnimationFrame(() => refs.loading.classList.remove("hidden"));
  } else {
    refs.loading.classList.add("hidden");
    setTimeout(() => (refs.loading.style.display = "none"), 280);
  }
}

export function bindShellActions(refs, { onReset } = {}) {
  if (refs?.btnReset) {
    refs.btnReset.addEventListener("click", () => onReset?.(), { passive: true });
  }

  if (refs?.btnFullscreen) {
    refs.btnFullscreen.addEventListener(
      "click",
      async () => {
        const root = document.documentElement;
        try {
          if (!document.fullscreenElement) await root.requestFullscreen();
          else await document.exitFullscreen();
        } catch {
          // ignore
        }
      },
      { passive: true }
    );
  }

  const update = () => setNetworkPill(refs, navigator.onLine);
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  update();
}
