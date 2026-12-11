import type { BackendSource } from '../api';
import { OFFICIAL_CITATION_HOSTS } from '../constants';
import type { CitationItem, LanguageCode } from '../types';

export function detectLanguage(text: string, currentLang: LanguageCode): LanguageCode {
  if (/[\u0900-\u097F]/.test(text)) return 'HI';
  if (/\b(kya|hai|hain|kaise|chahiye|karo|mera|meri|kitna|ke liye|batao|khata|byaj)\b/i.test(text)) {
    return 'Hinglish';
  }
  return currentLang;
}

export function createSessionId(): string {
  return `sess_${Math.random().toString(36).slice(2, 12)}`;
}

export function normalizeMessageText(text: string, hasCitations: boolean): string {
  let cleaned = text.replace(/\r\n/g, '\n');

  if (hasCitations) {
    cleaned = cleaned.replace(/\n+\s*(?:\*\*)?(?:Sources|References)(?:\*\*)?\s*:[\s\S]*$/i, '');
  }

  return cleaned
    .replace(/[ \t]*\[\s*\d+(?:\s*,\s*\d+)*\s*\]/g, '')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function cleanCitationTitle(title: string): string {
  return title
    .replace(/\s+/g, ' ')
    .replace(/^\s*(?:\[\d+\]|\d+[.)])\s*/, '')
    .trim();
}

/** True only for https URLs on an official AU Bank host (exact match or subdomain). */
export function isOfficialUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    return OFFICIAL_CITATION_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export function mapBackendSources(sources: BackendSource[]): CitationItem[] {
  // Never trust the backend for link destinations: prefer citation_url, fall back to url,
  // and drop the source entirely if neither is an official AU Bank URL.
  return sources.flatMap((s, idx) => {
    const url = [s.citation_url, s.url].find(isOfficialUrl);
    if (!url) return [];
    return [
      {
        id: s.id ?? idx + 1,
        title: cleanCitationTitle(s.title || s.url),
        url,
        lastUpdated: (s.section || 'au.bank.in').trim(),
        type: s.page ? `PDF #page=${s.page}` : 'HTML',
      },
    ];
  });
}
