import { describe, expect, it, vi } from 'vitest';
import { attachResizeDrag } from '../components/modals/ModalShell';

function fakeTarget() {
  const listeners = new Map<string, Set<(ev: MouseEvent) => void>>();
  return {
    addEventListener(type: string, listener: (ev: MouseEvent) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: (ev: MouseEvent) => void) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type: string, ev: MouseEvent) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(ev);
    },
    count(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

const viewport = { innerWidth: 1200, innerHeight: 900 };

describe('attachResizeDrag', () => {
  it('grows width on mousemove and detaches listeners on mouseup', () => {
    const target = fakeTarget();
    const setSize = vi.fn();
    const onEnd = vi.fn();
    attachResizeDrag({ kind: 'e', x: 100, y: 100, w: 800, h: 600, target, setSize, onEnd, viewport });
    target.dispatch('mousemove', { clientX: 150, clientY: 100 } as MouseEvent);
    expect(setSize).toHaveBeenCalledWith({ w: 850 });
    target.dispatch('mouseup', {} as MouseEvent);
    expect(target.count('mousemove')).toBe(0);
    expect(target.count('mouseup')).toBe(0);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('clamps size to viewport minus margin and floors at minimum', () => {
    const target = fakeTarget();
    const setSize = vi.fn();
    attachResizeDrag({ kind: 'se', x: 0, y: 0, w: 800, h: 600, target, setSize, viewport });
    target.dispatch('mousemove', { clientX: 10000, clientY: 10000 } as MouseEvent);
    expect(setSize).toHaveBeenLastCalledWith({ w: 1160, h: 860 });
    target.dispatch('mousemove', { clientX: -10000, clientY: -10000 } as MouseEvent);
    expect(setSize).toHaveBeenLastCalledWith({ w: 480, h: 320 });
  });

  it('finish() removes listeners so an unmount mid-drag cannot leak them', () => {
    const target = fakeTarget();
    const setSize = vi.fn();
    const finish = attachResizeDrag({ kind: 's', x: 0, y: 0, w: 800, h: 600, target, setSize, viewport });
    finish();
    expect(target.count('mousemove')).toBe(0);
    expect(target.count('mouseup')).toBe(0);
    target.dispatch('mousemove', { clientX: 10, clientY: 10 } as MouseEvent);
    expect(setSize).not.toHaveBeenCalled();
  });

  it('finish is idempotent — onEnd fires at most once', () => {
    const target = fakeTarget();
    const onEnd = vi.fn();
    const finish = attachResizeDrag({ kind: 'e', x: 0, y: 0, w: 800, h: 600, target, setSize: vi.fn(), onEnd, viewport });
    target.dispatch('mouseup', {} as MouseEvent);
    finish();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});