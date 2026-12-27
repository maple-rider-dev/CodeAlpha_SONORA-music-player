/**
 * Embedded tag reader, written from the format specifications.
 *
 * Supports ID3v1 / ID3v2.2-2.4 (MP3, WAV, AAC), Vorbis comments (FLAC, Ogg Vorbis, Opus),
 * iTunes atoms (M4A/MP4) and RIFF INFO (WAV).
 *
 * Only the byte ranges that contain tags are read through Blob.slice(), so a 500 MB file
 * costs no more memory than a small one. Parsers never throw on damaged tags: they return
 * whatever was readable and the caller falls back to the filename.
 */

const MAX_TAG_BYTES = 32 * 1024 * 1024;
const latin1 = new TextDecoder('windows-1252');
const utf8 = new TextDecoder('utf-8');

const readBytes = async (blob, start, length) =>
  new Uint8Array(await blob.slice(start, Math.min(blob.size, start + length)).arrayBuffer());

const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const ascii = (bytes, start, length) => String.fromCharCode(...bytes.subarray(start, start + length));
const cleanText = (text) => text.replace(/\0+$/g, '').replace(/\0/g, ' / ').trim();

/** "3/12" -> 3 */
const leadingInt = (text) => {
  const value = parseInt(text, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
};
const yearOf = (text) => Number(/\d{4}/.exec(text ?? '')?.[0]) || null;

/* ------------------------------------------------------------------------ ID3 */

const ID3V1_GENRES = 'Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|Alternative Rock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock'.split('|');

/** ID3 genres may be "Ambient", "(26)", "26" or "(26)Ambient". */
function genreName(text) {
  const match = /^\(?(\d{1,3})\)?(.*)$/.exec(text);
  if (!match) return text;
  return match[2].trim() || ID3V1_GENRES[Number(match[1])] || '';
}

const syncsafe = (b, o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];

function removeUnsync(bytes) {
  const out = new Uint8Array(bytes.length);
  let length = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    out[length] = bytes[i];
    length += 1;
    if (bytes[i] === 0xff && bytes[i + 1] === 0) i += 1;
  }
  return out.subarray(0, length);
}

function decodeId3Text(encoding, bytes) {
  if (encoding === 0) return latin1.decode(bytes);
  if (encoding === 3) return utf8.decode(bytes);
  let label = encoding === 2 ? 'utf-16be' : 'utf-16le';
  if (encoding === 1 && bytes[0] === 0xfe && bytes[1] === 0xff) label = 'utf-16be';
  return new TextDecoder(label).decode(bytes); // the decoder drops a matching BOM
}

/** Index just past the string terminator (one byte, or two aligned bytes for UTF-16). */
function afterTerminator(bytes, start, encoding) {
  if (encoding === 0 || encoding === 3) {
    const end = bytes.indexOf(0, start);
    return end < 0 ? bytes.length : end + 1;
  }
  for (let i = start; i + 1 < bytes.length; i += 2) if (!bytes[i] && !bytes[i + 1]) return i + 2;
  return bytes.length;
}

function parseId3Picture(data, version) {
  const encoding = data[0];
  let mime;
  let offset;
  if (version === 2) {
    mime = ascii(data, 1, 3).toUpperCase() === 'PNG' ? 'image/png' : 'image/jpeg';
    offset = 4;
  } else {
    offset = afterTerminator(data, 1, 0);
    mime = latin1.decode(data.subarray(1, offset - 1)).toLowerCase();
    if (!mime.includes('/')) mime = `image/${mime === 'jpg' ? 'jpeg' : mime || 'jpeg'}`;
  }
  const type = data[offset];
  const start = afterTerminator(data, offset + 1, encoding);
  return { type, mime, bytes: data.slice(start) };
}

const ID3_FIELDS = {
  TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TPE2: 'albumArtist', TP2: 'albumArtist',
  TALB: 'album', TAL: 'album', TRCK: 'trackNo', TRK: 'trackNo', TPOS: 'discNo', TPA: 'discNo',
  TDRC: 'year', TYER: 'year', TYE: 'year', TCON: 'genre', TCO: 'genre',
};

export function parseId3v2(tag) {
  const result = {};
  const version = tag[3];
  if (version < 2 || version > 4) return result;
  const flags = tag[5];
  let body = tag.subarray(10, 10 + syncsafe(tag, 6));
  if (flags & 0x80 && version < 4) body = removeUnsync(body);

  let offset = 0;
  if (flags & 0x40 && version > 2) {
    offset = version === 4 ? syncsafe(body, 0) : viewOf(body).getUint32(0) + 4;
  }
  const headerSize = version === 2 ? 6 : 10;
  while (offset + headerSize < body.length && body[offset] !== 0) {
    const id = ascii(body, offset, version === 2 ? 3 : 4);
    let size;
    if (version === 2) size = (body[offset + 3] << 16) | (body[offset + 4] << 8) | body[offset + 5];
    else if (version === 4) size = syncsafe(body, offset + 4);
    else size = viewOf(body).getUint32(offset + 4);
    if (size <= 0 || offset + headerSize + size > body.length) break;

    let data = body.subarray(offset + headerSize, offset + headerSize + size);
    if (version === 4) {
      const frameFlags = body[offset + 9];
      if (frameFlags & 0x01) data = data.subarray(4); // data length indicator
      if (frameFlags & 0x02) data = removeUnsync(data);
    }
    const field = ID3_FIELDS[id];
    if (field && data.length > 1) {
      const text = cleanText(decodeId3Text(data[0], data.subarray(1)));
      if (text && !result[field]) result[field] = text;
    } else if ((id === 'APIC' || id === 'PIC') && data.length > 16) {
      const picture = parseId3Picture(data, version);
      if (!result.picture || picture.type === 3) result.picture = picture;
    }
    offset += headerSize + size;
  }
  if (result.genre) result.genre = genreName(result.genre);
  return result;
}

function parseId3v1(bytes) {
  if (bytes.length < 128 || ascii(bytes, 0, 3) !== 'TAG') return {};
  const text = (start, length) => cleanText(latin1.decode(bytes.subarray(start, start + length)).split('\0')[0]);
  return {
    title: text(3, 30),
    artist: text(33, 30),
    album: text(63, 30),
    year: text(93, 4),
    trackNo: bytes[125] === 0 && bytes[126] ? String(bytes[126]) : '',
    genre: ID3V1_GENRES[bytes[127]] ?? '',
  };
}

async function readId3(blob, start = 0) {
  const header = await readBytes(blob, start, 10);
  if (header.length < 10 || ascii(header, 0, 3) !== 'ID3') return {};
  const size = syncsafe(header, 6) + 10;
  if (size > MAX_TAG_BYTES) return {};
  return parseId3v2(await readBytes(blob, start, size));
}

/* ------------------------------------------------ Vorbis comments, FLAC and Ogg */

const VORBIS_FIELDS = {
  TITLE: 'title', ARTIST: 'artist', ALBUM: 'album', ALBUMARTIST: 'albumArtist', 'ALBUM ARTIST': 'albumArtist',
  TRACKNUMBER: 'trackNo', DISCNUMBER: 'discNo', DATE: 'year', YEAR: 'year', GENRE: 'genre',
};

function parseFlacPicture(bytes) {
  const view = viewOf(bytes);
  const type = view.getUint32(0);
  const mimeLength = view.getUint32(4);
  const mime = ascii(bytes, 8, mimeLength);
  let offset = 8 + mimeLength;
  offset += 4 + view.getUint32(offset) + 16;
  const length = view.getUint32(offset);
  return { type, mime: mime || 'image/jpeg', bytes: bytes.slice(offset + 4, offset + 4 + length) };
}

export function parseVorbisComment(bytes) {
  const result = {};
  const view = viewOf(bytes);
  let offset = 4 + view.getUint32(0, true);
  const count = view.getUint32(offset, true);
  offset += 4;
  for (let i = 0; i < count && offset + 4 <= bytes.length; i += 1) {
    const length = view.getUint32(offset, true);
    offset += 4;
    if (offset + length > bytes.length) break;
    const entry = utf8.decode(bytes.subarray(offset, offset + length));
    offset += length;
    const split = entry.indexOf('=');
    const key = entry.slice(0, split).toUpperCase();
    const value = entry.slice(split + 1).trim();
    if (key === 'METADATA_BLOCK_PICTURE' && !result.picture) {
      try {
        result.picture = parseFlacPicture(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)));
      } catch { /* damaged picture block: keep the text tags */ }
    } else if (VORBIS_FIELDS[key] && value) {
      const field = VORBIS_FIELDS[key];
      result[field] = result[field] && field === 'artist' ? `${result[field]}, ${value}` : result[field] ?? value;
    }
  }
  return result;
}

async function readFlac(blob, start) {
  const result = {};
  let offset = start + 4;
  for (let i = 0; i < 128; i += 1) {
    const header = await readBytes(blob, offset, 4);
    if (header.length < 4) break;
    const type = header[0] & 0x7f;
    const size = (header[1] << 16) | (header[2] << 8) | header[3];
    if (type === 0) {
      const info = await readBytes(blob, offset + 4, 18);
      result.sampleRate = (info[10] << 12) | (info[11] << 4) | (info[12] >> 4);
    } else if (type === 4) {
      Object.assign(result, parseVorbisComment(await readBytes(blob, offset + 4, size)));
    } else if (type === 6) {
      const picture = parseFlacPicture(await readBytes(blob, offset + 4, size));
      if (!result.picture || picture.type === 3) result.picture = picture;
    }
    if (header[0] & 0x80) break;
    offset += 4 + size;
  }
  return result;
}

/** Reassemble the first Ogg packets; the second one carries the comments. */
async function readOgg(blob) {
  const bytes = await readBytes(blob, 0, Math.min(blob.size, 4 * 1024 * 1024));
  const packets = [];
  let parts = [];
  let offset = 0;
  while (packets.length < 2 && offset + 27 <= bytes.length && ascii(bytes, offset, 4) === 'OggS') {
    const segments = bytes[offset + 26];
    let data = offset + 27 + segments;
    for (let i = 0; i < segments && packets.length < 2; i += 1) {
      const lace = bytes[offset + 27 + i];
      parts.push(bytes.subarray(data, data + lace));
      data += lace;
      if (lace < 255) {
        const packet = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
        let at = 0;
        for (const part of parts) { packet.set(part, at); at += part.length; }
        packets.push(packet);
        parts = [];
      }
    }
    if (packets.length < 2) offset = data;
  }
  const [head, comment] = packets;
  if (!comment) return {};
  if (ascii(comment, 0, 8) === 'OpusTags') return { ...parseVorbisComment(comment.subarray(8)), format: 'Opus' };
  if (ascii(comment, 1, 6) === 'vorbis') {
    return { ...parseVorbisComment(comment.subarray(7)), format: 'Ogg Vorbis', sampleRate: viewOf(head).getUint32(12, true) };
  }
  return {};
}

/* ------------------------------------------------------------------- MP4 / M4A */

const MP4_FIELDS = { '\u00a9nam': 'title', '\u00a9ART': 'artist', aART: 'albumArtist', '\u00a9alb': 'album', '\u00a9day': 'year', '\u00a9gen': 'genre' };

function* atoms(bytes, start, end) {
  const view = viewOf(bytes);
  let offset = start;
  while (offset + 8 <= end) {
    const size = view.getUint32(offset) || end - offset;
    if (size < 8 || offset + size > end) return;
    yield { type: ascii(bytes, offset + 4, 4), start: offset + 8, end: offset + size };
    offset += size;
  }
}

const childAtom = (bytes, parent, type, skip = 0) =>
  [...atoms(bytes, parent.start + skip, parent.end)].find((atom) => atom.type === type);

async function readMp4(blob) {
  // Walk top-level atoms by header only until the metadata atom (moov) is found.
  let offset = 0;
  let moov;
  while (offset + 8 <= blob.size) {
    const header = await readBytes(blob, offset, 16);
    const view = viewOf(header);
    let size = view.getUint32(0);
    if (size === 1 && header.length === 16) size = Number(view.getBigUint64(8));
    if (size === 0) size = blob.size - offset;
    if (size < 8) return {};
    if (ascii(header, 4, 4) === 'moov') {
      if (size > MAX_TAG_BYTES) return {};
      moov = await readBytes(blob, offset, size);
      break;
    }
    offset += size;
  }
  if (!moov) return {};

  const root = { start: 8, end: moov.length };
  const udta = childAtom(moov, root, 'udta');
  const meta = udta && childAtom(moov, udta, 'meta');
  const list = meta && childAtom(moov, meta, 'ilst', 4);
  const result = { format: latin1.decode(moov).includes('alac') ? 'ALAC' : 'AAC' };
  if (!list) return result;

  for (const item of atoms(moov, list.start, list.end)) {
    const data = childAtom(moov, item, 'data');
    if (!data) continue;
    const payload = moov.subarray(data.start + 8, data.end);
    if (MP4_FIELDS[item.type]) result[MP4_FIELDS[item.type]] = cleanText(utf8.decode(payload));
    else if (item.type === 'trkn' && payload.length >= 4) result.trackNo = String((payload[2] << 8) | payload[3]);
    else if (item.type === 'disk' && payload.length >= 4) result.discNo = String((payload[2] << 8) | payload[3]);
    else if (item.type === 'covr' && !result.picture) {
      const isPng = viewOf(moov).getUint32(data.start) === 14;
      result.picture = { type: 3, mime: isPng ? 'image/png' : 'image/jpeg', bytes: payload.slice() };
    }
  }
  return result;
}

/* ------------------------------------------------------------------------ WAV */

const RIFF_FIELDS = { INAM: 'title', IART: 'artist', IPRD: 'album', ICRD: 'year', IGNR: 'genre', ITRK: 'trackNo', IPRT: 'trackNo' };

async function readWav(blob) {
  let result = {};
  let offset = 12;
  for (let i = 0; i < 64 && offset + 8 <= blob.size; i += 1) {
    const header = await readBytes(blob, offset, 8);
    if (header.length < 8) break;
    const id = ascii(header, 0, 4);
    const size = viewOf(header).getUint32(4, true);
    if (id === 'fmt ') {
      result.sampleRate = viewOf(await readBytes(blob, offset + 8, 16)).getUint32(4, true);
    } else if (id === 'LIST' && size < MAX_TAG_BYTES) {
      const chunk = await readBytes(blob, offset + 8, size);
      if (ascii(chunk, 0, 4) === 'INFO') {
        let at = 4;
        while (at + 8 <= chunk.length) {
          const length = viewOf(chunk).getUint32(at + 4, true);
          const field = RIFF_FIELDS[ascii(chunk, at, 4)];
          if (field) result[field] ??= cleanText(utf8.decode(chunk.subarray(at + 8, at + 8 + length)));
          at += 8 + length + (length % 2);
        }
      }
    } else if (id.toLowerCase() === 'id3 ') {
      result = { ...result, ...(await readId3(blob, offset + 8)) };
    }
    offset += 8 + size + (size % 2);
  }
  return result;
}

/* ----------------------------------------------------------------- Public API */

const EXTENSION_FORMATS = {
  mp3: 'MP3', wav: 'WAV', wave: 'WAV', ogg: 'Ogg', oga: 'Ogg', opus: 'Opus',
  m4a: 'M4A', mp4: 'M4A', aac: 'AAC', flac: 'FLAC', webm: 'WebM', weba: 'WebM',
};

/** Derive a title, and sometimes a track number and artist, from "03 - Artist - Title.mp3". */
export function parseFilename(fileName) {
  let base = fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  // "03 Song" is a track number, "99 Problems" is a title: a bare space only counts after a zero.
  const numbered = /^(\d{1,3}(?=\s*[.\-)])|0\d(?=\s))[\s.\-)]*(?=\D)(.+)$/.exec(base);
  const trackNo = numbered ? Number(numbered[1]) || null : null;
  if (numbered) base = numbered[2].trim();
  const split = base.split(/\s+[-\u2013]\s+/);
  if (split.length === 2) return { artist: split[0], title: split[1], trackNo };
  return { artist: '', title: base || fileName, trackNo };
}

/**
 * Read tags from an audio file.
 * @param {Blob} blob
 * @param {string} fileName
 */
export async function readMetadata(blob, fileName) {
  const extension = fileName.split('.').pop().toLowerCase();
  let tags = {};
  try {
    const head = await readBytes(blob, 0, 12);
    const magic = ascii(head, 0, 4);
    if (magic.startsWith('ID3')) {
      tags = await readId3(blob);
      const afterTag = syncsafe(await readBytes(blob, 0, 10), 6) + 10;
      const next = await readBytes(blob, afterTag, 4);
      if (ascii(next, 0, 4) === 'fLaC') tags = { ...tags, ...(await readFlac(blob, afterTag)) };
    } else if (magic === 'fLaC') tags = await readFlac(blob, 0);
    else if (magic === 'OggS') tags = await readOgg(blob);
    else if (magic === 'RIFF' && ascii(head, 8, 4) === 'WAVE') tags = await readWav(blob);
    else if (ascii(head, 4, 4) === 'ftyp') tags = await readMp4(blob);

    if (extension === 'mp3' && !tags.title && blob.size > 128) {
      const legacy = parseId3v1(await readBytes(blob, blob.size - 128, 128));
      for (const [key, value] of Object.entries(legacy)) if (value) tags[key] ??= value;
    }
  } catch (error) {
    console.warn(`Tags in "${fileName}" could not be read; using the filename.`, error);
  }

  const guess = parseFilename(fileName);
  return {
    title: tags.title || guess.title,
    artist: tags.artist || (tags.title ? '' : guess.artist),
    albumArtist: tags.albumArtist || '',
    album: tags.album || '',
    trackNo: leadingInt(tags.trackNo) ?? guess.trackNo,
    discNo: leadingInt(tags.discNo),
    year: yearOf(tags.year),
    genre: tags.genre || '',
    format: tags.format || EXTENSION_FORMATS[extension] || extension.toUpperCase(),
    sampleRate: tags.sampleRate || null,
    picture: tags.picture?.bytes?.length ? tags.picture : null,
  };
}
