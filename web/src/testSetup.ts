// jsdom has no layout, so nothing ever changes its size.
globalThis.ResizeObserver = class {
  observe(): void { /* nothing to see */ }
  unobserve(): void { /* nothing to see */ }
  disconnect(): void { /* nothing to see */ }
};
