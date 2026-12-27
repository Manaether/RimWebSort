import { expect, it } from 'vitest';
import { browserCommand } from '../../services/browser.js';

const url = 'http://127.0.0.1:4173/#launch=' + 'a'.repeat(64);

it('passes private links to the Windows default handler or clipboard on stdin only', () => {
  const open = browserCommand(url, false, 'win32');
  expect(open.file).toMatch(/powershell\.exe$/i);
  expect(open.args.join(' ')).toContain('Start-Process');
  expect(open.args.join(' ')).not.toContain(url);
  expect(open.input).toBe(url);
  const copy = browserCommand(url, true, 'win32');
  expect(copy.file).toMatch(/clip\.exe$/i);
  expect(copy.args).toEqual([]);
  expect(copy.input).toBe(url);
});

it('limits the handler to app-generated loopback links', () => {
  for (const bad of [url + '&x', url.replace('4173','98765'), url.replace('127.0.0.1','example.org'), 'file:///foo']) {
    expect(() => browserCommand(bad, false, 'win32')).toThrow();
  }
  expect(browserCommand(url, false, 'darwin').args).toEqual([url]);
});
