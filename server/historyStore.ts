import fs from 'fs';
import path from 'path';
import type { UnifiedAnalysisResponse } from '../src/types';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const HISTORY_FILE = path.resolve(DATA_DIR, 'history.json');
const MAX_HISTORY_ITEMS = 40;

function ensureSafePath(filePath: string): void {
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
}

export function loadHistory(): UnifiedAnalysisResponse[] {
  try {
    ensureSafePath(HISTORY_FILE);
    if (!fs.existsSync(HISTORY_FILE)) return [];
    const content = fs.readFileSync(HISTORY_FILE, 'utf-8');
    const parsed = JSON.parse(content);
    return Array.isArray(parsed) ? (parsed as UnifiedAnalysisResponse[]) : [];
  } catch {
    return [];
  }
}

export function saveHistoryEntry(entry: UnifiedAnalysisResponse): void {
  try {
    ensureSafePath(HISTORY_FILE);
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const existing = loadHistory().filter((h) => h.id !== entry.id);
    const updated = [entry, ...existing].slice(0, MAX_HISTORY_ITEMS);
    const tmpFile = path.resolve(DATA_DIR, `history.${process.pid}.tmp`);
    ensureSafePath(tmpFile);
    fs.writeFileSync(tmpFile, JSON.stringify(updated, null, 2), 'utf-8');
    fs.renameSync(tmpFile, HISTORY_FILE);
  } catch {
    // Non-fatal persistence error
  }
}

export function deleteHistoryEntry(id: string): boolean {
  try {
    ensureSafePath(HISTORY_FILE);
    const existing = loadHistory();
    const filtered = existing.filter((h) => h.id !== id);
    if (filtered.length === existing.length) return false;
    const tmpFile = path.resolve(DATA_DIR, `history.${process.pid}.tmp`);
    ensureSafePath(tmpFile);
    fs.writeFileSync(tmpFile, JSON.stringify(filtered, null, 2), 'utf-8');
    fs.renameSync(tmpFile, HISTORY_FILE);
    return true;
  } catch {
    return false;
  }
}
