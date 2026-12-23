/* The campaign's novella as something to read and keep: HTML for the page, a
 * text file, or an EPUB for Books, Kindle and other readers. Pure functions
 * except drawCover, so the tests can run them in node.
 *
 * An EPUB is a zip of small XHTML pages. The zip here only stores (no
 * compression), which the format allows and which needs no library.
 */

import { esc } from './render.js';

export const NARRATOR = 'narrator';

/* One voice's chapters with what the title page needs. */
export const bookOf = ({ campaign, actors, chapters, voice }) => {
  const pcs = Object.values(actors || {}).filter((a) => a.kind === 'pc' && !a.arriving);
  const teller = pcs.find((a) => a.id === voice);
  const list = pcs.map((a) => a.name);
  const party = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] || '';
  return {
    id: `lorekeeper-${campaign?.id || 'x'}-${voice}`,
    title: campaign?.name || 'Untitled',
    subtitle: teller ? `As told by ${teller.name}` : party ? `The adventures of ${party}` : '',
    author: teller ? teller.name : 'Lorekeeper',
    chapters: (chapters || []).filter((c) => c.voice === voice).sort((a, b) => a.n - b.n),
  };
};

/* Has the DM narrated anything the book does not have yet? */
export const behind = (chapters, events) => {
  const to = chapters.length ? chapters[chapters.length - 1].toSeq : 0;
  return events.some((e) => e.type === 'narration' && e.data?.model && e.seq > to);
};

const parts = (text) => String(text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

export const proseHtml = (text) =>
  parts(text).map((p) => (p === '***' ? '<p class="break">* * *</p>' : `<p>${esc(p)}</p>`)).join('\n');

export const fileName = (b, ext) =>
  `${b.title.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'novella'}.${ext}`;

export const bookText = (b) =>
  [b.title, b.subtitle, '', ...b.chapters.flatMap((c) => ['', `${c.n}. ${c.title}`, '', parts(c.text).join('\n\n'), ''])].join('\n').trim() + '\n';

// ── Zip ───────────────────────────────────────────────────────────────────

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/* files: [[name, string or bytes], ...] → the zip's bytes. */
export const zip = (files) => {
  const enc = new TextEncoder();
  const out = [];
  const dir = [];
  let at = 0;
  const record = (sig, fields) => {
    const v = new DataView(new ArrayBuffer(4 + fields.reduce((n, [size]) => n + size, 0)));
    v.setUint32(0, sig, true);
    let o = 4;
    for (const [size, val] of fields) { if (size === 2) v.setUint16(o, val, true); else v.setUint32(o, val, true); o += size; }
    return new Uint8Array(v.buffer);
  };
  for (const [name, content] of files) {
    const n = enc.encode(name);
    const data = typeof content === 'string' ? enc.encode(content) : content;
    // Version, flags (UTF-8 names only where needed), stored, 1 Jan 2026.
    const common = [[2, 20], [2, /[^\x20-\x7e]/.test(name) ? 0x800 : 0], [2, 0], [2, 0], [2, ((2026 - 1980) << 9) | (1 << 5) | 1], [4, crc32(data)], [4, data.length], [4, data.length], [2, n.length], [2, 0]];
    dir.push(record(0x02014b50, [[2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), n);
    const head = record(0x04034b50, common);
    out.push(head, n, data);
    at += head.length + n.length + data.length;
  }
  const dirSize = dir.reduce((s, b) => s + b.length, 0);
  const all = [...out, ...dir, record(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, dirSize], [4, at], [2, 0]])];
  const bytes = new Uint8Array(all.reduce((s, b) => s + b.length, 0));
  let o = 0;
  for (const b of all) { bytes.set(b, o); o += b.length; }
  return bytes;
};

// ── EPUB 3 ────────────────────────────────────────────────────────────────

const CSS = `body { font-family: serif; line-height: 1.5; margin: 0 5%; }
h1 { text-align: center; margin: 3em 0 .3em; font-size: 1.6em; }
.num { text-align: center; text-indent: 0; letter-spacing: .15em; margin: 0 0 2.5em; }
p { margin: 0; text-indent: 1.4em; }
h1 + p, .num + p, .break + p { text-indent: 0; }
.break { text-align: center; text-indent: 0; margin: 1.2em 0; }
.title { text-align: center; margin-top: 30%; }
.title p { text-indent: 0; font-style: italic; }
.cover { margin: 0; text-align: center; }
.cover img { max-width: 100%; max-height: 100%; }`;

// Control characters are not allowed in XML at all, even escaped.
const x = (s) => esc(String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''));

const page = (title, body, attrs = '') => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head><title>${x(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body${attrs}>
${body}
</body>
</html>`;

/* cover: JPEG bytes, optional. */
export const bookEpub = (b, { cover = null, now = new Date() } = {}) => {
  const ch = b.chapters.map((c) => ({ ...c, id: `ch${c.n}` }));
  const items = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="css" href="style.css" media-type="text/css"/>',
    ...(cover ? ['<item id="cover-image" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>', '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>'] : []),
    '<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>',
    ...ch.map((c) => `<item id="${c.id}" href="${c.id}.xhtml" media-type="application/xhtml+xml"/>`),
  ];
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">${x(b.id)}</dc:identifier>
<dc:title>${x(b.title)}</dc:title>
<dc:creator>${x(b.author)}</dc:creator>
<dc:language>en</dc:language>
<meta property="dcterms:modified">${now.toISOString().slice(0, 19)}Z</meta>
${cover ? '<meta name="cover" content="cover-image"/>' : ''}
</metadata>
<manifest>
${items.join('\n')}
</manifest>
<spine>
${[...(cover ? ['cover'] : []), 'title', ...ch.map((c) => c.id)].map((id) => `<itemref idref="${id}"/>`).join('\n')}
</spine>
</package>`;
  return zip([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['book/content.opf', opf],
    ['book/nav.xhtml', page('Contents', `<nav epub:type="toc"><h1>Contents</h1><ol>\n${ch.map((c) => `<li><a href="${c.id}.xhtml">${x(c.title)}</a></li>`).join('\n')}\n</ol></nav>`)],
    ['book/style.css', CSS],
    ...(cover ? [['book/cover.jpg', cover], ['book/cover.xhtml', page(b.title, `<div class="cover"><img src="cover.jpg" alt="${x(b.title)}"/></div>`)]] : []),
    ['book/title.xhtml', page(b.title, `<div class="title"><h1>${x(b.title)}</h1><p>${x(b.subtitle)}</p></div>`)],
    ...ch.map((c) => [`book/${c.id}.xhtml`, page(c.title, `<h1>${x(c.title)}</h1>\n<p class="num">${c.n}</p>\n${parts(c.text).map((p) => (p === '***' ? '<p class="break">* * *</p>' : `<p>${x(p)}</p>`)).join('\n')}`)]),
  ]);
};

/* A plain cover in the app's colours, so the book has a face on the shelf. */
export const drawCover = async (b) => {
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 1800;
  const g = c.getContext('2d');
  const bg = g.createRadialGradient(600, 500, 100, 600, 900, 1300);
  bg.addColorStop(0, '#3d2f1a'); bg.addColorStop(1, '#120e09');
  g.fillStyle = bg; g.fillRect(0, 0, 1200, 1800);
  g.strokeStyle = '#d9a646'; g.lineWidth = 6; g.strokeRect(60, 60, 1080, 1680);
  g.lineWidth = 2; g.strokeRect(80, 80, 1040, 1640);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const lines = (text, font, max) => {
    g.font = font;
    const out = [];
    for (const w of text.split(/\s+/)) {
      const t = out.length ? `${out[out.length - 1]} ${w}` : w;
      if (out.length && g.measureText(t).width <= max) out[out.length - 1] = t; else out.push(w);
    }
    return out;
  };
  const serif = '"Cormorant Garamond", Georgia, serif';
  let size = 150;
  let title;
  do { size -= 10; title = lines(b.title, `700 ${size}px ${serif}`, 900); } while (size > 60 && (title.length > 5 || title.some((l) => g.measureText(l).width > 900)));
  g.fillStyle = '#f0c870';
  let y = 760 - ((title.length - 1) * size * 1.1) / 2;
  for (const l of title) { g.fillText(l, 600, y); y += size * 1.1; }
  g.fillRect(500, y + 10, 200, 3);
  g.fillStyle = '#efe6d6';
  y += 90;
  for (const l of lines(b.subtitle, `500 52px ${serif}`, 860).slice(0, 4)) { g.fillText(l, 600, y); y += 66; }
  g.fillStyle = '#a89a84'; g.font = `500 40px ${serif}`; g.fillText('Lorekeeper', 600, 1640);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
};
