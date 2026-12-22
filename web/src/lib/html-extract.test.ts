import { describe, expect, it } from 'vitest';
import { hrefsFor, readableText } from './html-extract';

// The crawler's own selectors (src/inngest/crawler.ts).
const LISTING_SELECTORS = [
  'div.post.clearfix h2 a',
  'article h2 a',
  'article h3 a',
  'h2.entry-title a',
  'h3.entry-title a',
  '.post-title a',
  '.td-module-title a',
  'article a[rel="bookmark"]',
];
const REMOVE = ['script', 'style', 'noscript', 'nav', 'footer', 'header', 'aside', 'form'];
const PREFER = ['div.entry', 'article', 'main', 'body'];

const LISTING = `<html><body>
<div class="post clearfix"><h2><a href="/2026/01/a-scholarship/">A</a></h2></div>
<article><h2><a href="https://example.org/b/">B</a></h2><h3><a href="/category/x/">cat</a></h3></article>
<h2 class="entry-title"><a href="https://other.com/c">C</a></h2>
<article><a rel="bookmark" href="/d?x=1&amp;y=2">D &amp; E</a></article>
<div class="td-module-title"><a href="/e/">Ünïcode ✓</a></div></body></html>`;

describe('hrefsFor', () => {
  // Expected values are what cheerio 1.2 returned for the same input.
  it('matches the crawler selectors exactly as cheerio did', () => {
    expect(hrefsFor(LISTING, LISTING_SELECTORS)).toEqual([
      '/2026/01/a-scholarship/',
      'https://example.org/b/',
      '/category/x/',
      'https://other.com/c',
      '/e/',
      '/d?x=1&y=2',
    ]);
  });

  it('needs every class, the right ancestors and the exact attribute value', () => {
    const html = `<div class="post"><h2><a href="/only-post">x</a></h2></div>
      <div class="clearfix post extra"><p><h2><a href="/both">y</a></h2></p></div>
      <h2><a href="/no-article">z</a></h2>
      <article><a rel="nofollow" href="/wrong-rel">w</a><span><a rel="bookmark" href="/nested-rel">v</a></span></article>
      <a href="/bare">bare</a>`;
    expect(hrefsFor(html, LISTING_SELECTORS)).toEqual(['/both', '/nested-rel']);
  });

  it('skips matches without an href and keeps document order per selector', () => {
    const html = `<article><h2><a>no href</a></h2><h2><a href="/1">1</a></h2></article><article><h2><a href="/2">2</a></h2></article>`;
    expect(hrefsFor(html, ['article h2 a'])).toEqual(['/1', '/2']);
  });

  it('rejects selectors it does not support instead of guessing', () => {
    expect(() => hrefsFor('<a></a>', ['div > a'])).toThrow(/Unsupported selector/);
  });
});

describe('readableText', () => {
  it('drops chrome and prefers the entry, as cheerio did', () => {
    const page = `<html><head><script>x()</script><style>a{}</style></head><body><header>H</header><nav>N</nav><main><div class="entry"> Body   text <b>bold</b>\n more </div></main><footer>F</footer><form>f</form></body></html>`;
    expect(readableText(page, REMOVE, PREFER).replace(/\s+/g, ' ').trim()).toBe('Body text bold more');
  });

  it('falls back to article, then main, then body when the earlier ones are empty', () => {
    expect(readableText('<div class="entry"></div><article>Art</article><main>M</main>', REMOVE, PREFER)).toBe('Art');
    expect(readableText('<main>M<nav>skip</nav></main>', REMOVE, PREFER)).toBe('M');
    expect(readableText('<p>Only body</p><aside>no</aside>', REMOVE, PREFER)).toBe('Only body');
  });

  it('joins the text of every matching entry and decodes entities', () => {
    expect(readableText('<div class="entry">a &amp; b</div><div class="entry"> c</div>', REMOVE, PREFER)).toBe('a & b c');
  });

  it('handles broken markup like a browser', () => {
    expect(readableText('<p>unclosed <a href="/x">x<td>bad', REMOVE, PREFER)).toBe('unclosed xbad');
  });
});

describe('hostile input', () => {
  it('copes with very deep nesting without overflowing the stack', () => {
    const depth = 50_000;
    const deep = '<div>'.repeat(depth) + '<h2><a href="/deep">deep</a></h2>' + '</div>'.repeat(depth);
    expect(hrefsFor(`<article>${deep}</article>`, ['article h2 a'])).toEqual(['/deep']);
    expect(readableText(deep, REMOVE, PREFER)).toBe('deep');
  });

  it('copes with very wide documents', () => {
    const wide = '<article>' + '<h2><a href="/w">w</a></h2>'.repeat(20_000) + '</article>';
    expect(hrefsFor(wide, ['article h2 a'])).toHaveLength(20_000);
  });
});
