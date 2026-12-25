// Open /bench/graph.html under Vite. No game files or Steam access required.
// Keep the browser viewport at least 1400 x 960 and use the same machine and
// build when comparing results. Label-off runs suppress SVG text painting.
import React from 'react';
import { createRoot } from 'react-dom/client';
import type { DependencyGraphResponse } from '#shared';
import { GraphCanvas } from '../src/components/modals/GraphCanvas';
import { api } from '../src/api';
import { computeLayers, fitView, layoutRadial } from '../src/utils/dependencyGraphView';
import '../src/index.css';

const fixture = document.querySelector<HTMLElement>('#fixture')!;
const output = document.querySelector<HTMLElement>('#result')!;
const root = createRoot(fixture);
const graph: DependencyGraphResponse = { nodes: [], edges: [], missing: [], cycles: [] };
const count = 960;
const base = 12;
for (let i = 0; i < count; i++) {
  const id = 'mod' + i;
  graph.nodes.push({ id, name: 'Sample mod ' + i, active: i % 4 !== 0, modKey: id });
  if (i < base) continue;
  const parent = i % base;
  graph.edges.push({ from: id, to: 'mod' + parent, source: 'aboutXml', kind: 'dependency' });
  if (i % 5) graph.edges.push({
    from: id, to: 'mod' + ((parent + 1) % base), source: 'rimSortDb', kind: 'dependency',
  });
}
const ids = new Set(graph.nodes.map(n => n.id));
const layout = layoutRadial(ids, computeLayers(graph, ids), graph.edges);
const hidden = new Set<number>();
const noop = () => {};
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const frame = () => new Promise<number>(resolve => requestAnimationFrame(() => resolve(performance.now())));

// Keep the camera over the lower band, where artwork and labels are dense.
const zoomScale = 0.88;
const target = { x: 0, y: layout.height * 0.32 };

// Use the production thumbnail queue with local, deterministic image data.
api.previewUrl = key => {
  const index = Number(key.slice(3));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">
    <rect width="128" height="128" fill="hsl(${index % 360},55%,40%)"/>
    <path d="M0 128 L64 20 L128 128" fill="white"/></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
};

async function measure(input: (i: number) => void) {
  const samples: number[] = [];
  let last = await frame();
  for (let i = 0; i < 60; i++) {
    input(i);
    const now = await frame();
    if (i >= 10) samples.push(now - last);
    last = now;
  }
  samples.sort((a, b) => a - b);
  return [0.5, 0.95].map(q => Number(samples[Math.floor(q * samples.length)].toFixed(2)));
}

async function run(art: boolean, labels: boolean, overview = false, edges = true) {
  fixture.classList.toggle('hide-labels', !labels);
  const data = { ...graph, edges: edges ? graph.edges : [], nodes: graph.nodes.map(n => ({ ...n, hasPreview: art })) };
  root.render(<GraphCanvas key={String([art, labels, overview, edges])} graph={data} visibleIds={ids}
    layout={layout} hidden={hidden} matches={null} onInspect={noop} onClose={noop} onRevealTier={noop} />);
  await wait(300);
  const el = fixture.querySelector<HTMLElement>('.graph-canvas')!;
  const svg = el.querySelector('svg')!;
  const rect = svg.getBoundingClientRect();
  const clientX = rect.left + rect.width / 2;
  const clientY = rect.top + rect.height / 2;
  const wheel = (deltaY: number, x = clientX, y = clientY) => svg.dispatchEvent(new WheelEvent('wheel', {
    deltaY, clientX: x, clientY: y, cancelable: true, bubbles: true,
  }));
  const start = fitView(layout, el.clientWidth, el.clientHeight);
  const shift = start.scale / (1 - start.scale / zoomScale);
  if (!overview) wheel(-Math.log(zoomScale / start.scale) / 0.0016,
    clientX + target.x * shift, clientY + target.y * shift);
  await wait(1200);
  const nodes = svg.querySelectorAll('title').length;
  const images = svg.querySelectorAll('image').length;
  const zoom = await measure(i => wheel(i % 12 < 6 ? -12 : 12));
  await wait(250);
  // Synthetic pointer events do not establish native capture.
  el.setPointerCapture = noop;
  const pointer = (type: string, dx: number) => el.dispatchEvent(new PointerEvent(type, {
    isPrimary: true, clientX: clientX + dx, clientY, button: 0, bubbles: true,
  }));
  pointer('pointerdown', 0);
  const pan = await measure(i => pointer('pointermove', 100 * Math.sin(i / 5)));
  pointer('pointerup', 0);
  await wait(100);
  return { art, labels, overview, edges, nodes, images, zoom, pan };
}

async function main() {
  const rows = [await run(false, false, true)];
  for (const art of [false, true]) {
    for (const labels of [false, true]) rows.push(await run(art, labels));
  }
  rows.push(await run(true, true, false, false));
  output.textContent = 'Frame ms [median, p95] · ' + count + ' mods / ' + graph.edges.length + ' edges\n' +
    rows.map(row => JSON.stringify(row)).join('\n');
  console.log('GRAPH_BENCH', JSON.stringify(rows));
}

main().catch(error => {
  output.textContent = String(error);
  console.error('GRAPH_ERROR', error);
});
