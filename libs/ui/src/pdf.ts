/**
 * A tiny PDF writer for scanned pages, and its reader. Each page is one JPEG drawn full-bleed on an A4-shaped page,
 * so the file opens everywhere, prints at the right size, and stays small. No library: a PDF of images is a few
 * objects and a cross-reference table.
 */

export interface JpegPage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

const enc = new TextEncoder();

/** Builds a PDF with one page per JPEG, sized to A4 width (595 pt) and the image's own aspect. */
export function makePdf(pages: JpegPage[], title = 'Prescription'): Blob {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (part: string | Uint8Array) => {
    const b = typeof part === 'string' ? enc.encode(part) : part;
    chunks.push(b);
    size += b.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
    body();
    push('\nendobj\n');
  };

  // 1 catalog, 2 pages, 3 info, then per page: page, content, image.
  const pageObjs = pages.map((_, i) => 4 + i * 3);
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${pageObjs.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`));
  obj(3, () => push(`<< /Title (${title.replace(/[()\\]/g, '')}) /Producer (BarakaBari scanner) >>`));
  pages.forEach((p, i) => {
    const pageN = 4 + i * 3;
    const w = 595;
    const h = Math.round((595 * p.height) / p.width);
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im${i} Do Q`;
    obj(pageN, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im${i} ${pageN + 2} 0 R >> >> /Contents ${pageN + 1} 0 R >>`));
    obj(pageN + 1, () => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    obj(pageN + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
      push(p.bytes);
      push('\nendstream');
    });
  });
  const count = 4 + pages.length * 3;
  const xref = size;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

/**
 * The JPEG pages inside a PDF made by makePdf (or any PDF whose pages are plain DCT images), as object URLs.
 * Phones and the Android app cannot show a PDF inline, but they can show these. Returns [] for other PDFs.
 */
export function pdfJpegPages(bytes: Uint8Array): Blob[] {
  const text = new TextDecoder('latin1').decode(bytes);
  const out: Blob[] = [];
  const re = /\/Filter\s*\/DCTDecode[^>]*?\/Length\s+(\d+)[^>]*>>\s*stream\r?\n/g;
  const re2 = /\/Length\s+(\d+)[^>]*?\/Filter\s*\/DCTDecode[^>]*>>\s*stream\r?\n/g;
  for (const r of [re, re2]) {
    let m: RegExpExecArray | null;
    while ((m = r.exec(text))) {
      const start = m.index + m[0].length;
      const len = Number(m[1]);
      if (bytes[start] === 0xff && bytes[start + 1] === 0xd8 && start + len <= bytes.length) out.push(new Blob([bytes.slice(start, start + len)], { type: 'image/jpeg' }));
    }
    if (out.length) break;
  }
  return out;
}
