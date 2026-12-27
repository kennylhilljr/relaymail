import { describe, expect, it } from 'vitest';
import { cleanMailHtml, frameDocument, quotableHtml } from './mail-html';

const PICTURE = 'data:image/png;base64,AA==';

function clean(html: string, showRemote = false) {
  return cleanMailHtml(html, { showRemote, inlineImages: new Map([['logo@mail', PICTURE]]) });
}

describe('a message from a stranger', () => {
  it.each([
    ['a script', '<script>steal()</script>'],
    ['an event handler', `<img src="${PICTURE}" onerror="steal()">`],
    ['a link that runs a script', '<a href="javascript:steal()">Click</a>'],
    ['a frame', '<iframe srcdoc="<script>steal()</script>"></iframe>'],
    ['a form', '<form action="https://evil.example"><input name="password"></form>'],
    ['a plugin', '<object data="https://evil.example/steal"></object>'],
    ['a script inside a drawing', '<svg><script>steal()</script></svg>'],
    ['a new base address', '<base href="https://evil.example/">'],
    ['a redirect', '<meta http-equiv="refresh" content="0;url=https://evil.example/">'],
    ['a style sheet', '<link rel="stylesheet" href="https://evil.example/style.css">'],
  ])('loses %s', (_what, html) => {
    const { styles, body } = clean(`<p>Hello</p>${html}`);
    expect(body).toContain('Hello');
    expect(styles + body).not.toMatch(/steal|evil|password/);
  });

  it('shows remote pictures only after the user allows them', () => {
    const html = '<img src="https://shop.example/banner.png" width="600" height="200">';
    expect(clean(html).hasRemote).toBe(true);
    expect(clean(html).body).not.toContain('shop.example');
    expect(clean(html, true).body).toContain('https://shop.example/banner.png');
  });

  it('never loads tracking pixels', () => {
    const pixel = clean('<p>Hi</p><img src="https://track.example/open" width="1" height="1">', true);
    expect(pixel).toMatchObject({ trackers: 1, hasRemote: false });
    expect(pixel.body).not.toContain('track.example');
  });

  it('is framed by a policy that blocks everything but its own styles and pictures', () => {
    const page = (showRemote: boolean) => frameDocument(clean('<p>Hi</p>'), { dark: false, showRemote });
    expect(page(false)).toContain("default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:\"");
    expect(page(true)).toContain("img-src data: blob: 'self' https:\"");
  });

  it('says where a link goes, whatever its text claims', () => {
    const { body } = clean('<a href="https://evil.example/login">https://bank.example</a>');
    expect(body).toContain('title="https://evil.example/login"');
    expect(body).toContain('rel="noopener noreferrer"');
  });

  // A busy computer can interrupt a run, so each gets three tries.
  it.each([
    ['blanks in its styles', `<style>p{background:url(${' '.repeat(100_000)}x)}</style><p>Hi</p>`],
    ['tags that never end', `${Array.from({ length: 600 }, (_, index) => `<p><b a${index}>`).join('')}Hi`],
    ['tags inside each other', `${'<div>'.repeat(50_000)}Hi`],
    ['comments', `${'<!--x-->'.repeat(50_000)}Hi`],
    ['attributes', `<p ${Array.from({ length: 50_000 }, (_, index) => `a${index}`).join(' ')}>Hi</p>`],
  ])('cannot stop the app with %s', { retry: 2 }, (_what, html) => {
    const startedAt = performance.now();
    expect(clean(html).body).toContain('Hi');
    expect(quotableHtml(html)).toContain('Hi');
    expect(performance.now() - startedAt).toBeLessThan(2000);
  });

  it('cannot make its frame grow forever', () => {
    const { styles, body } = clean('<style>div{height:100vh}</style><div style="min-height:50dvh">Hi</div>');
    expect(styles + body).not.toMatch(/\dd?vh/);
  });
});

it('keeps the design of a long table', () => {
  const rows = '<tr><td style="color:red">1</td><td><b>Name</b></td><td>12.00</td></tr>'.repeat(5000);
  expect(clean(`<table>${rows}</table>`).body).toContain('color:red');
});

it('shows pictures that came with the message, also when their name is badly encoded', () => {
  expect(clean('<img src="cid:logo%40mail">').body).toContain(PICTURE);
  expect(clean('<p>Hi</p><img src="cid:100%">').body).toContain('Hi');
});

it('folds the history under a reply, but not a message that is nothing else', () => {
  expect(clean('<p>Yes!</p><div class="gmail_quote">Shall we?</div>').body).toContain('<summary>');
  expect(clean('<div class="gmail_quote">Shall we?</div>').body).not.toContain('<summary>');
});

it('folds the history also when a signature follows it', () => {
  const signature = '<style>i{color:red}</style><div>-- <br><i>Sam</i></div>';
  expect(clean(`<p>Yes!</p><div class="gmail_quote">Shall we?</div>${signature}`).body).toContain(
    '<summary>',
  );
});

it.each([
  [
    'Gmail',
    '<p>See below.</p><div class="gmail_quote">Ana wrote:<blockquote class="gmail_quote">Friday?</blockquote><p>Yes.</p></div>',
  ],
  ['Apple Mail', '<p>See below.</p><blockquote type="cite">Friday?</blockquote><p>Yes.</p>'],
  [
    'a program that indents them',
    '<p>See below.</p><blockquote type="cite">Friday?</blockquote><blockquote style="margin-left: 40px">Yes.</blockquote>',
  ],
])('does not hide answers that %s puts between the quotes', (_program, html) => {
  expect(clean(html).body).not.toContain('<summary>');
});

it('shows a forwarded message without a click', () => {
  const html =
    '<p>For you.</p><div class="gmail_quote">---------- Forwarded message ---------<p>Shall we?</p></div>';
  const { body } = cleanMailHtml(html, { showRemote: false, inlineImages: new Map(), isForward: true });
  expect(body).not.toContain('<summary>');
});

it('quotes a message without its styles, attached pictures and tracking pixels', () => {
  const pictures = '<img src="cid:logo@mail"><img src="https://track.example/open" width="1" height="1">';
  expect(quotableHtml(`<style>p{color:red}</style><p>Hi</p>${pictures}`)).toBe('<p>Hi</p>');
});
