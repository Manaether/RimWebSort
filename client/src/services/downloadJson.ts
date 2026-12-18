export function downloadJson(name: string, data: unknown, pretty = false) {
  const link = document.createElement('a');
  const json = JSON.stringify(data, null, pretty ? 2 : undefined);
  link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  link.download = 'rimwebsort-' + name.replace(/[^\p{L}\p{N}_-]+/gu, '-') + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
