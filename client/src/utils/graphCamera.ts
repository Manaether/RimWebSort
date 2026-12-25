import type { ViewTransform } from './dependencyGraphView';

// Overscan is in screen pixels and only applies during a gesture. A fixed
// backing surface keeps memory bounded even at the highest zoom level.
export const GRAPH_OVERSCAN = 128;

export function settledCamera(view: ViewTransform) {
  return { view, layer: view, moving: false, transform: 'none' };
}

/** Reuse the current SVG as a composited layer while it covers the viewport.
 * Convert the new world-to-screen transform to a layer-to-screen transform. */
export function moveCamera(
  camera: ReturnType<typeof settledCamera>,
  view: ViewTransform,
  size: { width: number; height: number }
) {
  const { layer } = camera;
  const scale = view.scale / layer.scale;
  const dx = view.tx - layer.tx * scale;
  const dy = view.ty - layer.ty * scale;
  const margin = GRAPH_OVERSCAN * scale;
  const covered = dx <= margin && dy <= margin &&
    dx + (size.width + GRAPH_OVERSCAN) * scale >= size.width &&
    dy + (size.height + GRAPH_OVERSCAN) * scale >= size.height;
  if (!covered || scale > 1.25 || scale < 0.8) {
    return { ...settledCamera(view), moving: true };
  }
  return {
    view, layer, moving: true,
    transform: `translate3d(${dx}px,${dy}px,0) scale(${scale})`,
  };
}
