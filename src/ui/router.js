
/**
 * Good Life — UI Router (Hash-based + premium transitions)
 * File: /src/ui/router.js
 *
 * Goals:
 * - Hash routing for kiosk-friendly SPA navigation (#/restaurants, #/map3d, etc.)
 * - Smooth transitions between views:
 *   1) Prefer View Transitions API when available (document.startViewTransition). 【1-44e195】【2-c706e2】
 *   2) Fallback to CSS class-based transitions when not available.
 * - Respect prefers-reduced-motion: disable transitions for users who requested reduced motion. 【3-72a009】【4-656fb7】
 *
 * Integration:
 *   import { createRouter } from "./ui/router.js";
 *   const router = createRouter({
 *     routes: new Set(["overview","restaurants","services","sports","hotels","building","map3d"]),
 *     defaultRoute: "overview",
 *     onRoute: (id) => activate(id),
 *     transitionRoot: document.querySelector("#details") // or a wrapper node
 *   });
 *   router.start();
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

    // Handle current route immediately
    const id = getRouteFromHash(state.hashPrefix) || state.defaultRoute;
    navigate(id, { replace: true, skipTransition: true });

    // Listen to URL hash changes (hash routing pattern). 【5-c667e3】
    window.addEventListener("hashchange", handleHashChange);
  }

  function stop() {
    if (!state.started) return;
    state.started = false;
    window.removeEventListener("hashchange", handleHashChange);
  }

  function handleHashChange() {
    const id = getRouteFromHash(state.hashPrefix) || state.defaultRoute;
    // navigation triggered by user/back/forward
    navigate(id, { fromHashChange: true });
  }

  function navigate(id, opts = {}) {
    const options = {
      replace: false,
      fromHashChange: false,
      skipTransition: false,
      ...opts
    };

    const next = sanitizeRoute(id, allowed, state.defaultRoute);

    // Update URL (unless the change originated from hashchange)
    if (!options.fromHashChange) {
      const newHash = `${state.hashPrefix}${next}`;
      if (options.replace) {
        // Replace hash without adding history entry
        // (hash routing commonly uses location.replace / assign) 【5-c667e3】
        window.location.replace(newHash);
      } else {
        window.location.hash = newHash;
      }
      // hashchange handler will call navigate again; avoid double-run:
      // we short-circuit here and let handleHashChange do the render.
      // However, kiosk UIs often want immediate response; we can render now if desired.
      // We'll render now and ignore the subsequent same-route hashchange.
    }

    // No-op if same route
    if (state.current === next && !options.force) return;

    // Render with transition
    const doRender = () => {
      state.current = next;
      state.onRoute(next);
    };

    if (options.skipTransition || prefersReducedMotion()) {
      doRender();
      return;
    }

    // Prefer View Transitions API for SPA continuity when available. 【1-44e195】【2-c706e2】
    if (document.startViewTransition) {
      try {
        document.startViewTransition(() => doRender());
      } catch {
        // Fallback in case of runtime issues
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

/* ----------------------------- Helpers ----------------------------- */

function normalizeRoutes(routes) {
  if (!routes) return null;
  if (routes instanceof Set) return routes;
  if (Array.isArray(routes)) return new Set(routes);
  if (typeof routes === "object") return new Set(Object.keys(routes));
  return null;
}

function sanitizeRoute(id, allowed, fallback) {
  const clean = String(id || "").trim().replace(/^\/+/, "");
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

/**
 * prefers-reduced-motion detects whether the user asked to reduce non-essential motion. 【3-72a009】【4-656fb7】
 */
function prefersReducedMotion() {
  try {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Fallback transition:
 * - Adds CSS classes to a transition root to animate out/in
 * - Works even without View Transitions API
 *
 * You need CSS for these classes (recommended to add to assets/app.css):
 *
 * .vt-swap { position: relative; }
 * .vt-out { opacity: 0; transform: translateY(6px); transition: opacity 220ms ease, transform 220ms ease; }
 * .vt-in  { opacity: 1; transform: translateY(0);  transition: opacity 220ms ease, transform 220ms ease; }
 *
 * Router will toggle these classes.
 */
function animateSwap(root, renderFn) {
  // If no root provided, just render
  if (!root) {
    renderFn();
    return;
  }

  // Ensure base class
  root.classList.add("vt-swap");

  // Start exit
  root.classList.remove("vt-in");
  root.classList.add("vt-out");

  const exitMs = 220;

  window.setTimeout(() => {
    // Swap content
    renderFn();

    // Enter
    root.classList.remove("vt-out");
    root.classList.add("vt-in");
  }, exitMs);
}

/* ------------------------- Optional CSS injection -------------------------
 * If you prefer "zero manual CSS edits", you can call injectRouterCSS()
 * once in app.js. Leaving it off by default to keep styling centralized.
 * ------------------------------------------------------------------------ */

export function injectRouterCSS() {
  if (document.getElementById("gl-router-css")) return;

  const style = document.createElement("style");
  style.id = "gl-router-css";
  style.textContent = `
    .vt-swap { position: relative; }
    .vt-out  { opacity: 0; transform: translateY(6px); transition: opacity 220ms ease, transform 220ms ease; }
    .vt-in   { opacity: 1; transform: translateY(0);  transition: opacity 220ms ease, transform 220ms ease; }

    /* Respect reduced motion preference: disable transitions */
    @media (prefers-reduced-motion: reduce) {
      .vt-out, .vt-in { transition: none !important; transform: none !important; }
    }
  `;
  document.head.appendChild(style);
}
