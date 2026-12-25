import { describe, expect, it } from 'vitest';
import { GRAPH_OVERSCAN, moveCamera, settledCamera } from './graphCamera';
import { zoomAtPoint } from './dependencyGraphView';

const size = { width: 1400, height: 900 };
const view = { tx: 700, ty: 450, scale: 0.5 };
const camera = settledCamera(view);

describe('graph gesture layer', () => {
  it('uses the original layer for successive pointer-anchored zooms', () => {
    const zoom = zoomAtPoint(view, 100, 200, 0.5625);
    const first = moveCamera(camera, zoom, size);
    expect(first.layer).toBe(view);
    expect(first.transform).toBe('translate3d(-12.5px,-25px,0) scale(1.125)');
    const second = moveCamera(first, zoomAtPoint(zoom, 100, 200, 0.625), size);
    expect(second.layer).toBe(view);
    expect(second.transform).toBe('translate3d(-25px,-50px,0) scale(1.25)');
    expect(second.moving).toBe(true);
    expect(settledCamera(second.view)).toEqual({
      layer: second.view, view: second.view, transform: 'none', moving: false,
    });
  });

  it.each(['tx', 'ty'] as const)('rebuilds before a pan along %s exposes a blank edge', axis => {
    for (const sign of [-1, 1]) {
      const pan = { ...view, [axis]: view[axis] + sign * GRAPH_OVERSCAN };
      const lastCovered = moveCamera(camera, pan, size);
      expect(lastCovered.layer).toBe(view);
      const next = { ...pan, [axis]: pan[axis] + sign };
      expect(moveCamera(lastCovered, next, size).layer).toBe(next);
    }
  });

  it('refreshes for zoom far beyond the original resolution or outside its margins', () => {
    const close = zoomAtPoint(view, 700, 450, 0.7);
    expect(moveCamera(camera, close, size).layer).toBe(close);
    const wide = zoomAtPoint(view, 0, 0, 0.45);
    expect(moveCamera(camera, wide, size).layer).toBe(wide);
  });
});
