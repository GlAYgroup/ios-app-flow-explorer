import { XMLParser } from 'fast-xml-parser';
import type { AppiumDriver } from './driver';
import type { Bounds, UiElement } from '../model/types';

type XmlNode = Record<string, unknown>;

const ATTR_PREFIX = '@_';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: ATTR_PREFIX,
  allowBooleanAttributes: true,
  parseAttributeValue: false,
  ignoreDeclaration: true,
  trimValues: true,
});

/** 現在画面の page source (accessibility tree, XML) を取得する。 */
export async function getPageSource(driver: AppiumDriver): Promise<string> {
  return driver.getPageSource();
}

/** XML 文字列をパースして UiElement のフラットな配列にする。 */
export function parseSource(xml: string): UiElement[] {
  let root: unknown;
  try {
    root = parser.parse(xml);
  } catch {
    return [];
  }
  if (!root || typeof root !== 'object') return [];
  const elements: UiElement[] = [];
  walk(root as XmlNode, 0, '', [], elements);
  return elements;
}

function attr(node: XmlNode, key: string): string {
  const v = node[`${ATTR_PREFIX}${key}`];
  return v === undefined || v === null ? '' : String(v);
}

function numAttr(node: XmlNode, key: string): number {
  const n = Number(attr(node, key));
  return Number.isFinite(n) ? n : 0;
}

function boolAttr(node: XmlNode, key: string, fallback: boolean): boolean {
  const v = attr(node, key);
  if (v === '') return fallback;
  return v === 'true' || v === '1' || v === 'YES';
}

function walk(
  node: XmlNode,
  depth: number,
  indexPath: string,
  ancestorTypes: string[],
  out: UiElement[]
): void {
  for (const key of Object.keys(node)) {
    if (key.startsWith(ATTR_PREFIX) || key === '#text') continue;
    const child = node[key];
    const children = Array.isArray(child) ? child : [child];
    children.forEach((rawChild, idx) => {
      if (!rawChild || typeof rawChild !== 'object') return;
      const childNode = rawChild as XmlNode;
      const type = attr(childNode, 'type') || key;
      const childPath = indexPath ? `${indexPath}/${idx}` : `${idx}`;
      const isWrapper = type === 'AppiumAUT';

      if (!isWrapper) {
        const bounds: Bounds = {
          x: numAttr(childNode, 'x'),
          y: numAttr(childNode, 'y'),
          width: numAttr(childNode, 'width'),
          height: numAttr(childNode, 'height'),
        };
        out.push({
          type,
          name: attr(childNode, 'name'),
          label: attr(childNode, 'label'),
          value: attr(childNode, 'value'),
          enabled: boolAttr(childNode, 'enabled', true),
          visible: boolAttr(childNode, 'visible', true),
          accessible: boolAttr(childNode, 'accessible', false),
          bounds,
          depth,
          indexPath: childPath,
          ancestorTypes: [...ancestorTypes],
        });
      }

      walk(
        childNode,
        depth + 1,
        childPath,
        isWrapper ? ancestorTypes : [...ancestorTypes, type],
        out
      );
    });
  }
}
