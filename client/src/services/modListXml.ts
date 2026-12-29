import { MAX_XML_SIZE, safeXml } from '#shared';

export interface XmlListDraft {
  name: string;
  xml: string;
}

export async function readModListXml(files: FileList): Promise<XmlListDraft> {
  if (files.length !== 1) throw new Error('Choose one XML mod list at a time.');
  const file = files[0];
  if (!/\.xml$/i.test(file.name)) throw new Error('Choose a mod list with the .xml extension.');
  if (file.size > MAX_XML_SIZE) throw new Error('Choose an XML file of at most 4 MiB.');

  const xml = safeXml(await file.text());
  if (!xml.trim()) throw new Error('The selected XML file is empty.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (doc.querySelector('parsererror') || !['ModsConfigData', 'modsconfigdata'].includes(root.tagName)
    || !root.querySelector(':scope > activeMods')) {
    throw new Error('Choose a valid ModsConfig.xml or RimSort XML mod list.');
  }
  // Keep the original text, including Workshop ID comments, for review and import.
  return { name: file.name.slice(0, -4).trim(), xml };
}
