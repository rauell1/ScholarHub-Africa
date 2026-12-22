/**
 * The two things the crawler needs from a fetched HTML page, built on parse5
 * (the HTML parser browsers' rules are written for) instead of cheerio.
 *
 * cheerio pulls in domutils, css-select and htmlparser2, which have open
 * denial-of-service advisories for deeply nested or very wide documents and
 * no release that cheerio can use. The crawler parses pages from other
 * sites, so that input is not ours. Only the handful of selectors the
 * crawler uses are supported here: descendant chains of a tag name, classes
 * and one attribute equality, such as `div.post.clearfix h2 a` or
 * `article a[rel="bookmark"]`. Tree walks are iterative, so deep nesting
 * cannot overflow the stack.
 */
import { parse } from 'parse5';

interface Node {
  nodeName: string;
  tagName?: string;
  value?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: Node[];
  content?: Node;
  parentNode?: Node | null;
}

interface SimpleSelector {
  tag?: string;
  classes: string[];
  attr?: { name: string; value: string };
}

/** Parses `tag.class1.class2[attr="value"]` chains joined by spaces. */
function parseSelector(selector: string): SimpleSelector[] {
  return selector.trim().split(/\s+/).map((part) => {
    const match = /^([a-z][a-z0-9-]*)?((?:\.[\w-]+)*)(?:\[([\w-]+)="([^"]*)"\])?$/i.exec(part);
    if (!match) throw new Error(`Unsupported selector: ${selector}`);
    return {
      tag: match[1]?.toLowerCase(),
      classes: match[2] ? match[2].slice(1).split('.') : [],
      attr: match[3] ? { name: match[3].toLowerCase(), value: match[4] } : undefined,
    };
  });
}

function attr(node: Node, name: string): string | undefined {
  return node.attrs?.find((a) => a.name === name)?.value;
}

function matchesSimple(node: Node, simple: SimpleSelector): boolean {
  if (!node.tagName) return false;
  if (simple.tag && node.tagName !== simple.tag) return false;
  if (simple.classes.length) {
    const classes = (attr(node, 'class') ?? '').split(/\s+/);
    if (!simple.classes.every((c) => classes.includes(c))) return false;
  }
  if (simple.attr && attr(node, simple.attr.name) !== simple.attr.value) return false;
  return true;
}

/** Descendant combinators only: the nearest matching ancestor is always a valid choice. */
function matches(node: Node, chain: SimpleSelector[]): boolean {
  if (!matchesSimple(node, chain[chain.length - 1])) return false;
  let current = node.parentNode;
  for (let i = chain.length - 2; i >= 0; i--) {
    while (current && !matchesSimple(current, chain[i])) current = current.parentNode;
    if (!current) return false;
    current = current.parentNode;
  }
  return true;
}

function children(node: Node): Node[] {
  if (node.nodeName === 'template' && node.content) return node.content.childNodes ?? [];
  return node.childNodes ?? [];
}

/** Elements in document order, without recursion. */
function elements(root: Node): Node[] {
  const out: Node[] = [];
  const stack: Node[] = [...children(root)].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    if (node.tagName) out.push(node);
    const kids = children(node);
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
  return out;
}

function select(root: Node, selector: string): Node[] {
  const chain = parseSelector(selector);
  return elements(root).filter((el) => matches(el, chain));
}

/** Concatenated text of a subtree, like cheerio's .text(). */
function textOf(node: Node): string {
  let text = '';
  const stack: Node[] = [node];
  while (stack.length) {
    const current = stack.pop()!;
    if (current.nodeName === '#text') text += current.value ?? '';
    const kids = children(current);
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
  return text;
}

function remove(node: Node): void {
  const siblings = node.parentNode?.childNodes;
  if (!siblings) return;
  const index = siblings.indexOf(node);
  if (index !== -1) siblings.splice(index, 1);
  node.parentNode = null;
}

/** For each selector in turn, the `href` of every matching element, in document order. */
export function hrefsFor(html: string, selectors: string[]): string[] {
  const doc = parse(html) as unknown as Node;
  const hrefs: string[] = [];
  for (const selector of selectors) {
    for (const el of select(doc, selector)) {
      const href = attr(el, 'href');
      if (href) hrefs.push(href);
    }
  }
  return hrefs;
}

/**
 * The page's readable text: drops `removeSelector` matches, then returns the
 * text of the first selector in `prefer` whose matches hold any text (all
 * matches of that selector, concatenated). Whitespace is left as found.
 */
export function readableText(html: string, removeSelectors: string[], prefer: string[]): string {
  const doc = parse(html) as unknown as Node;
  for (const selector of removeSelectors) {
    for (const el of select(doc, selector)) remove(el);
  }
  for (const selector of prefer) {
    const text = select(doc, selector).map(textOf).join('');
    if (text) return text;
  }
  return '';
}
