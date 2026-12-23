import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface SystemFontSource {
  bytes: Uint8Array;
  faceIndex: number;
}

interface InstalledFont {
  family: string;
  filePath: string;
  faceIndex: number;
}

interface NameRecord {
  nameID: number;
  text: string;
  score: number;
}

interface ParsedFace {
  family: string;
  subfamily: string;
}

const FONT_FILE_PATTERN = /\.(ttf|ttc|otf)$/i;

function decodeUtf16Be(bytes: Buffer): string {
  const evenLength = bytes.length - (bytes.length % 2);
  if (evenLength <= 0) {
    return '';
  }
  const copy = Buffer.from(bytes.subarray(0, evenLength));
  copy.swap16();
  return copy.toString('utf16le');
}

function decodeNameString(platformID: number, bytes: Buffer): string {
  if (platformID === 0 || platformID === 3) {
    return decodeUtf16Be(bytes);
  }
  return bytes.toString('latin1');
}

/** Reads a range from an open file without loading the full font into memory. */
async function readRange(
  handle: Awaited<ReturnType<typeof fs.open>>,
  position: number,
  length: number,
): Promise<Buffer> {
  const buffer = Buffer.alloc(Math.max(0, length));
  let offset = 0;
  while (offset < length) {
    const result = await handle.read(buffer, offset, length - offset, position + offset);
    if (result.bytesRead <= 0) {
      break;
    }
    offset += result.bytesRead;
  }
  return offset === length ? buffer : buffer.subarray(0, offset);
}

function parseNameTable(bytes: Buffer): ParsedFace | null {
  if (bytes.length < 6) {
    return null;
  }
  const count = bytes.readUInt16BE(2);
  const stringOffset = bytes.readUInt16BE(4);
  const names = new Map<number, NameRecord>();
  for (let index = 0; index < count; index += 1) {
    const recordOffset = 6 + index * 12;
    if (recordOffset + 12 > bytes.length) {
      break;
    }
    const platformID = bytes.readUInt16BE(recordOffset);
    const encodingID = bytes.readUInt16BE(recordOffset + 2);
    const languageID = bytes.readUInt16BE(recordOffset + 4);
    const nameID = bytes.readUInt16BE(recordOffset + 6);
    if (nameID !== 1 && nameID !== 2 && nameID !== 16 && nameID !== 17) {
      continue;
    }
    const length = bytes.readUInt16BE(recordOffset + 8);
    const offset = bytes.readUInt16BE(recordOffset + 10);
    const start = stringOffset + offset;
    const end = start + length;
    if (end > bytes.length) {
      continue;
    }
    const decoded = decodeNameString(platformID, bytes.subarray(start, end))
      .replace(/\u0000/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!decoded) {
      continue;
    }
    let score = 10;
    if (platformID === 3 && languageID === 0x0409 && (encodingID === 1 || encodingID === 10)) {
      score = 0;
    } else if (platformID === 0 && languageID === 0) {
      score = 1;
    } else if (platformID === 1 && languageID === 0) {
      score = 2;
    } else if (platformID === 3 && languageID === 0x0409) {
      score = 3;
    } else if (platformID === 3 && (languageID & 0x03ff) === 0x0009) {
      score = 4;
    }
    const previous = names.get(nameID);
    if (!previous || score < previous.score) {
      names.set(nameID, { nameID, text: decoded, score });
    }
  }
  const family = names.get(16)?.text || names.get(1)?.text;
  const subfamily = names.get(17)?.text || names.get(2)?.text || '';
  if (!family) {
    return null;
  }
  return { family, subfamily };
}

async function faceOffsets(handle: Awaited<ReturnType<typeof fs.open>>): Promise<number[]> {
  const header = await readRange(handle, 0, 12);
  if (header.length < 12) {
    return [];
  }
  const tag = header.toString('ascii', 0, 4);
  if (tag === 'ttcf') {
    const count = header.readUInt32BE(8);
    const safeCount = Math.min(count, 512);
    const offsets = await readRange(handle, 12, safeCount * 4);
    const result: number[] = [];
    for (let index = 0; index < Math.floor(offsets.length / 4); index += 1) {
      result.push(offsets.readUInt32BE(index * 4));
    }
    return result;
  }
  if (tag === 'wOFF' || tag === 'wOF2') {
    return [];
  }
  return [0];
}

async function readFace(handle: Awaited<ReturnType<typeof fs.open>>, offset: number): Promise<ParsedFace | null> {
  const header = await readRange(handle, offset, 12);
  if (header.length < 12) {
    return null;
  }
  const numTables = header.readUInt16BE(4);
  if (numTables <= 0 || numTables > 512) {
    return null;
  }
  const directory = await readRange(handle, offset + 12, numTables * 16);
  for (let index = 0; index + 16 <= directory.length; index += 16) {
    if (directory.toString('ascii', index, index + 4) !== 'name') {
      continue;
    }
    const tableOffset = directory.readUInt32BE(index + 8);
    const tableLength = directory.readUInt32BE(index + 12);
    if (tableLength <= 0 || tableLength > 2_000_000) {
      return null;
    }
    const nameBytes = await readRange(handle, tableOffset, tableLength);
    return parseNameTable(nameBytes);
  }
  return null;
}

function isRegularStyle(subfamily: string): boolean {
  return /regular|normal|book|roman|plain|standard|常规|標準|标准/i.test(subfamily);
}

async function discoverFontFile(filePath: string): Promise<Array<{ family: string; faceIndex: number; subfamily: string }>> {
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
  try {
    handle = await fs.open(filePath, 'r');
    const offsets = await faceOffsets(handle);
    const result: Array<{ family: string; faceIndex: number; subfamily: string }> = [];
    for (let index = 0; index < offsets.length; index += 1) {
      const parsed = await readFace(handle, offsets[index]!);
      if (parsed) {
        result.push({ family: parsed.family, faceIndex: index, subfamily: parsed.subfamily });
      }
    }
    return result;
  } catch {
    return [];
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

async function listFontFiles(directory: string, recursive: boolean): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory() && recursive) {
      files.push(...(await listFontFiles(fullPath, true)));
    } else if (entry.isFile() && FONT_FILE_PATTERN.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function loadCatalog(): Promise<InstalledFont[]> {
  if (!cachedCatalog) {
    cachedCatalog = discoverFonts().catch(() => []);
  }
  return cachedCatalog;
}

let cachedCatalog: Promise<InstalledFont[]> | null = null;

async function discoverFonts(): Promise<InstalledFont[]> {
  const directories: Array<{ path: string; recursive: boolean }> = [];
  if (process.platform === 'win32') {
    const windowsDir = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
    directories.push({ path: path.join(windowsDir, 'Fonts'), recursive: false });
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      directories.push({
        path: path.join(localAppData, 'Microsoft', 'Windows', 'Fonts'),
        recursive: true,
      });
    }
  } else if (process.platform === 'darwin') {
    directories.push(
      { path: '/System/Library/Fonts', recursive: true },
      { path: '/System/Library/Fonts/Supplemental', recursive: true },
      { path: '/Library/Fonts', recursive: true },
      { path: path.join(os.homedir(), 'Library', 'Fonts'), recursive: true },
    );
  } else {
    directories.push(
      { path: '/usr/share/fonts', recursive: true },
      { path: '/usr/local/share/fonts', recursive: true },
      { path: path.join(os.homedir(), '.fonts'), recursive: true },
      { path: path.join(os.homedir(), '.local', 'share', 'fonts'), recursive: true },
    );
  }
  const fileSet = new Set<string>();
  for (const directory of directories) {
    for (const file of await listFontFiles(directory.path, directory.recursive)) {
      fileSet.add(file);
    }
  }
  const byFamily = new Map<string, Array<{ filePath: string; faceIndex: number; subfamily: string }>>();
  for (const filePath of [...fileSet].sort()) {
    for (const face of await discoverFontFile(filePath)) {
      const family = face.family.trim();
      if (!family || family.length > 80 || /[\u0000-\u001f]/.test(family)) {
        continue;
      }
      const list = byFamily.get(family) ?? [];
      list.push({ filePath, faceIndex: face.faceIndex, subfamily: face.subfamily });
      byFamily.set(family, list);
    }
  }
  const installed: InstalledFont[] = [];
  for (const [family, faces] of byFamily) {
    const regular = faces.find((face) => isRegularStyle(face.subfamily)) ?? faces[0];
    if (regular) {
      installed.push({ family, filePath: regular.filePath, faceIndex: regular.faceIndex });
    }
  }
  installed.sort((a, b) => a.family.localeCompare(b.family, undefined, { sensitivity: 'base' }));
  return installed;
}

/** Installed system font families available in the editing font picker. */
export async function listSystemFonts(): Promise<string[]> {
  return (await loadCatalog()).map((font) => font.family);
}

/** Reads the font file for a family reported by listSystemFonts. */
export async function loadSystemFont(family: string): Promise<SystemFontSource | null> {
  const installed = (await loadCatalog()).find((font) => font.family === family);
  if (!installed) {
    return null;
  }
  try {
    const bytes = await fs.readFile(installed.filePath);
    return { bytes: new Uint8Array(bytes), faceIndex: installed.faceIndex };
  } catch {
    return null;
  }
}
