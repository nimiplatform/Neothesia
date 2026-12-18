import '@testing-library/jest-dom/vitest';

if (typeof globalThis.ResizeObserver === 'undefined') {
  class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
}

if (typeof HTMLCanvasElement !== 'undefined') {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function getContextPatched(
    this: HTMLCanvasElement,
    contextId: string,
    ...rest: unknown[]
  ) {
    if (contextId === '2d') {
      const noop = () => undefined;
      const gradient = { addColorStop: noop };
      return {
        canvas: this,
        save: noop,
        restore: noop,
        scale: noop,
        translate: noop,
        clearRect: noop,
        fillRect: noop,
        strokeRect: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        quadraticCurveTo: noop,
        arc: noop,
        roundRect: noop,
        fill: noop,
        stroke: noop,
        fillText: noop,
        measureText: (text: string) => ({ width: text.length * 6 }),
        createLinearGradient: () => gradient,
        createRadialGradient: () => gradient,
        setLineDash: noop,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        shadowBlur: 0,
        shadowColor: 'transparent',
        globalAlpha: 1,
      } as unknown as CanvasRenderingContext2D;
    }
    return originalGetContext ? originalGetContext.apply(this, [contextId, ...rest] as never) : null;
  } as typeof HTMLCanvasElement.prototype.getContext;
}
