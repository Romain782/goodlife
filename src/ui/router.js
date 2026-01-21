
/**
 * Good Life — UI Router (hash-based)
 * File: /src/ui/router.js
 */

export function createRouter({
  routes,
  defaultRoute = "overview",
  onRoute,
  transitionRoot,
  hashPrefix = "#/"
} = {}) {
  if (!onRoute) throw new Error("[router] onRoute callback is required.");

  const allowed = normalizeRoutes(routes);
  const state = {
    current: null,
    started: false,
    defaultRoute,
    hashPrefix,
    onRoute,
    transitionRoot: transitionRoot || null
  };

  function start() {
    if (state.started) return;
    state.started = true;

    const id = getRouteFromHash(state.hashPrefix) || state.defaultRoute;
    navigate(id, { replace: true, skipTransition: true });

    window.addEventListener("hashchange", handleHashChange);
  }

  function stop() {
    if (!state.started) return;
    state.started = false;
    window.removeEventListener("hashchange", handleHashChange);
  }

  function handleHashChange() {
    const id = getRouteFromHash(state.hashPrefix) || state.defaultRoute;
    navigate(id, { fromHashChange: true });
  }

  function navigate(id, opts = {}) {
    const options = {
      replace: false,
      fromHashChange: false,
      skipTransition: false,
      force: false,
      ...opts
    };

    const next = sanitizeRoute(id, allowed, state.defaultRoute);

    if (!options.fromHashChange) {
      const newHash = `${state.hashPrefix}${next}`;
      if (options.replace) window.location.replace(newHash);
      else window.location.hash = newHash;
      // We render immediately to keep kiosk UX snappy.
    }

    if (state.current === next && !options.force) return;

    const doRender = () => {
      state.current = next;
      state.onRoute(next);
    };

    if (options.skipTransition || prefersReducedMotion()) {
      doRender();
      return;
    }

    if (document.startViewTransition) {
      try {
        document.startViewTransition(() => doRender());
      } catch {
        animateSwap(state.transitionRoot, doRender);
      }
    } else {
      animateSwap(state.transitionRoot, doRender);
    }
  }

  function getCurrent() {
    return state.current;
  }

  return { start, stop, navigate, getCurrent, allowedRoutes: allowed };
}

/* ---------------- helpers ---------------- */

function normalizeRoutes(routes) {
  if (!routes) return null;
  if (routes instanceof Set) return routes;
  if (Array.isArray(routes)) return new Set(routes);
  if (typeof routes === "object") return new Set(Object.keys(routes));
  return null;
}

function sanitizeRoute(id, allowed, fallback) {
  const clean = String(id ?? "").trim().replace(/^\/+/, "");
  if (!clean) return fallback;
  if (allowed && !allowed.has(clean)) return fallback;
  return clean;
}

function getRouteFromHash(prefix = "#/") {
  const h = window.location.hash || "";
  if (!h.startsWith(prefix)) return null;
  const route = h.slice(prefix.length).split("?")[0].split("#")[0];
  return route || null;
}

function prefersReducedMotion() {
  try {
    return (
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}

function animateSwap(root, renderFn) {
  if (!root) {
    renderFn();
    return;
  }
  root.classList.add("vt-swap");
  root.classList.remove("vt-in");
  root.classList.add("vt-out");

  const exitMs = 220;
  window.setTimeout(() => {
    renderFn();
    root.classList.remove("vt-out");
    root.classList.add("vt-in");
  }, exitMs);
}
