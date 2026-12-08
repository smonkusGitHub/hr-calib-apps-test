// jsdom has no layout observers; actual pointer/drag geometry is checked in a browser.
globalThis.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
globalThis.IntersectionObserver ||= class {
  root = null; rootMargin = ""; thresholds = [];
  observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
};
window.matchMedia ||= query => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true });
Element.prototype.scrollIntoView ||= function () {};
