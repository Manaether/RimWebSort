import { XMLParser } from 'fast-xml-parser';

// Ordered nodes preserve repeated Def types, nested patch operations and
// attributes. Do not execute XPath, resolve external references or coerce IDs.
const parser = new XMLParser({
  preserveOrder: true, ignoreDeclaration: true, ignoreAttributes: false,
  parseTagValue: false, maxNestedTags: 96, processEntities: false,
});
type Element = Record<string, unknown> & { ':@'?: Record<string, string>; '#text'?: string };
const tag = (node: Element) => Object.keys(node)[0];
const children = (node: Element): Element[] => {
  const value = node[tag(node)];
  return Array.isArray(value) ? value : [];
};
const text = (node: Element) => children(node).map(child => child['#text'] || '').join('').trim();

export function parseContentXml(xml: string, root: 'Defs' | 'Patch' | 'loadFolders'): Element[] {
  if (/<!DOCTYPE/i.test(xml)) throw new Error('Unsupported document type');
  const nodes: Element[] = parser.parse(xml, true);
  if (nodes.length !== 1 || tag(nodes[0]).toLowerCase() !== root.toLowerCase()) {
    throw new Error('Unexpected root');
  }
  return children(nodes[0]);
}

// Only compare these names with enumerated directories. Never resolve a
// filesystem path from a value supplied by LoadFolders.xml.
export function configuredFolders(nodes: Element[], version: string, active: Set<string>) {
  const section = nodes.find(node => tag(node).toLowerCase() === 'v' + version);
  if (!section) return undefined;
  const roots = new Set<string>();
  for (const item of children(section)) {
    if (tag(item) !== 'li') throw new Error('Unsupported folder declaration');
    const conditions = Object.entries(item[':@'] ?? {});
    if (conditions.some(([name, value]) => !['@_IfModActive', '@_IfModNotActive'].includes(name)
        || !value || /[,;]/.test(value))) throw new Error('Unsupported folder condition');
    if (!conditions.every(([name, value]) =>
      active.has(value.trim().toLowerCase()) === (name === '@_IfModActive'))) continue;
    const raw = text(item);
    if (!raw || raw.length > 1024 || roots.size >= 1024) throw new Error('Unsupported folder list');
    const relative = raw.replaceAll('\\', '/').replace(/^\/+|\/+$/g, '').toLowerCase();
    const parts = relative.split('/');
    if (parts.length > 24 || parts.some(part => part === '..' || part === '.' || part.includes(':'))) {
      throw new Error('Invalid folder');
    }
    roots.add(relative);
  }
  return roots;
}

function enabled(node: Element, active: Set<string>) {
  const attr = node[':@'];
  const ids = (list: string) => list.split(',').map(id => active.has(id.trim().toLowerCase()));
  return (!attr?.['@_MayRequire'] || ids(attr['@_MayRequire']).every(Boolean)) &&
    (!attr?.['@_MayRequireAnyOf'] || ids(attr['@_MayRequireAnyOf']).some(Boolean));
}

export function* definitionKeys(nodes: Element[], active: Set<string>) {
  for (const def of nodes) {
    if (def[':@']?.['@_Abstract']?.toLowerCase() === 'true' || !enabled(def, active)) continue;
    const name = children(def).find(child => tag(child) === 'defName');
    const id = name && text(name);
    if (id) yield tag(def) + ':' + id;
  }
}

export function* patchTargets(nodes: Element[], active: Set<string>): Generator<{ key: string; destructive: boolean }> {
  for (const node of nodes) {
    // A replacement's payload can itself contain an unrelated xpath field.
    if (tag(node) === 'value' || !enabled(node, active)) continue;
    const operation = node[':@']?.['@_Class'] ?? '';
    for (const child of children(node)) {
      if (tag(child) !== 'xpath') continue;
      const xpath = text(child);
      // Normalize equivalent quote styles without changing literal contents.
      const key = xpath.includes("'") ? xpath : xpath.replaceAll('"', "'");
      if (key) yield { key, destructive: /PatchOperation(?:Replace|Remove)$/.test(operation) };
    }
    yield* patchTargets(children(node), active);
  }
}
