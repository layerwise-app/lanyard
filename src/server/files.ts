import { OrgError } from '~/org/types';

export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';

/** Reads the type from the bytes. The name and the header can say anything. */
export function imageType(bytes: Uint8Array): ImageType | null {
  const at = (offset: number, ...values: number[]) => values.every((value, i) => bytes[offset + i] === value);
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return null;
}

const join = (parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const name = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** Takes out everything that isn't the picture: camera data, location, text,
 * and whatever trails the file. The browser already does this by redrawing the
 * crop; the server doesn't rely on that. */
export function stripMetadata(bytes: Uint8Array): { type: ImageType; bytes: Uint8Array<ArrayBuffer> } {
  const type = imageType(bytes);
  if (!type) throw new OrgError('photo', 'Choose a JPEG, PNG, or WebP picture.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const broken = () => new OrgError('photo', 'This picture is damaged. Try another one.');
  const parts: Uint8Array[] = [];
  if (type === 'image/jpeg') {
    parts.push(bytes.subarray(0, 2));
    let at = 2;
    for (;;) {
      if (at + 4 > bytes.length || bytes[at] !== 0xff) throw broken();
      const marker = bytes[at + 1]!;
      if (marker === 0xff) {
        at++;
        continue;
      }
      if (marker === 0xda) break;
      const size = view.getUint16(at + 2) + 2;
      if (size < 4 || at + size > bytes.length) throw broken();
      // Keep the picture's own tables and Adobe's color note, not APPn or text.
      if ((marker < 0xe0 || marker > 0xef || marker === 0xee) && marker !== 0xfe)
        parts.push(bytes.subarray(at, at + size));
      at += size;
    }
    let end = bytes.length;
    for (let i = at; i + 1 < bytes.length; i++)
      if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) end = i + 2;
      else if (bytes[i] === 0xff && bytes[i + 1] === 0xe1) throw broken();
    parts.push(bytes.subarray(at, end));
  } else if (type === 'image/png') {
    parts.push(bytes.subarray(0, 8));
    let at = 8;
    while (at + 12 <= bytes.length) {
      const size = view.getUint32(at) + 12;
      if (at + size > bytes.length) throw broken();
      const chunk = name(bytes, at + 4);
      if (['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'sRGB', 'cHRM'].includes(chunk))
        parts.push(bytes.subarray(at, at + size));
      at += size;
      if (chunk === 'IEND') break;
    }
  } else {
    let at = 12;
    const body: Uint8Array[] = [];
    while (at + 8 <= bytes.length) {
      const size = view.getUint32(at + 4, true);
      const whole = 8 + size + (size % 2);
      if (at + 8 + size > bytes.length) throw broken();
      const chunk = name(bytes, at);
      if (['VP8 ', 'VP8L', 'VP8X', 'ALPH'].includes(chunk)) {
        const part = bytes.slice(at, at + whole);
        // VP8X lists what follows: camera data, XMP, and a color profile are gone.
        if (chunk === 'VP8X') part[8]! &= ~(0x04 | 0x08 | 0x20);
        body.push(part);
      }
      at += whole;
    }
    const inner = join(body);
    if (!inner.length) throw broken();
    const head = new Uint8Array(12);
    head.set(bytes.subarray(0, 12));
    new DataView(head.buffer).setUint32(4, inner.length + 4, true);
    parts.push(head, inner);
  }
  return { type, bytes: join(parts) };
}
