import { lazy } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ModalBoundary, SaveConfigModal } from '../lazyModals';

it('keeps a dismissible dialog visible during a delayed tool import', () => {
  const Pending = lazy(() => new Promise<never>(() => {}));
  const html = renderToStaticMarkup(
    <ModalBoundary onClose={vi.fn()}><Pending /></ModalBoundary>
  );
  expect(html).toContain('role="status"');
  expect(html).toContain('aria-label="Close dialog"');
});

it('keeps the save action ready without waiting for any deferred module', () => {
  const html = renderToStaticMarkup(
    <ModalBoundary onClose={vi.fn()}>
      <SaveConfigModal activeIds={[]} savedConfig={{ version: '1.6', activeMods: [], knownExpansions: [] }} catalogById={{}}
        onConfirmSave={vi.fn()} onRestored={vi.fn()} onClose={vi.fn()} />
    </ModalBoundary>
  );
  expect(html).not.toContain('role="status"');
  expect(html).toContain('Save');
});
