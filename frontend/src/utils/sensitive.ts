// ---------------------------------------------------------------- digit normalization

// Code point of "0" for each supported numeral system:
// Arabic-Indic, Extended Arabic-Indic, Devanagari, Bengali, Gurmukhi, Gujarati,
// Odia, Tamil, Telugu, Kannada, Malayalam, fullwidth.
const DIGIT_ZEROS = [
  0x0660, 0x06f0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0xff10,
];
const NON_ASCII_DIGIT =
  /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F\uFF10-\uFF19]/g;

/** Converts digits of the supported scripts to ASCII so every rule below sees one form. */
export function normalizeDigits(text: string): string {
  return text.replace(NON_ASCII_DIGIT, (ch) => {
    const cp = ch.charCodeAt(0);
    const zero = DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9) ?? cp;
    return String(cp - zero);
  });
}

// ---------------------------------------------------------------- shared patterns

// JS `\b` only understands ASCII word characters, so it fails next to Devanagari.
// These lookarounds are the Unicode-aware equivalent.
const NB = '(?<![\\p{L}\\p{M}\\p{N}_])'; // not preceded by a word character
const NA = '(?![\\p{L}\\p{M}\\p{N}_])'; //  not followed by a word character

// Credential labels: English plus Hindi (OTP, PIN, CVV, MPIN, password).
const LABEL = '(?:otp|pin|cvv|mpin|password|ओटीपी|पिन|सीवीवी|एमपिन|पासवर्ड)';

const CREDENTIAL_AFTER_LABEL = new RegExp(`${NB}${LABEL}${NA}.{0,12}${NB}\\d{3,8}${NA}`, 'iu');
const CREDENTIAL_BEFORE_LABEL = new RegExp(
  `${NB}\\d{4,6}${NA}.{0,10}${NB}(?:otp|pin|cvv|ओटीपी|पिन|सीवीवी)${NA}`,
  'iu'
);

// "my password is ExampleOnly", "password: ExampleOnly", "pwd=ExampleOnly".
// Plain questions ("How do I reset my password?", "my password is not working") do not match.
const NOT_A_VALUE =
  '(?:not|expired|locked|blocked|wrong|incorrect|invalid|working|correct|required|changed|reset|forgotten|weak|strong|a|an|the|my|your|to|for|too|now)';
const TEXT_PASSWORD_SRC =
  `(${NB}(?:password|passcode|passwd|pwd)${NA})` + // $1 label
  `(\\s+is\\b\\s*[:=]?\\s*|\\s*[:=]\\s*)` + //          $2 assignment
  `(?!${NOT_A_VALUE}${NA})(\\S+)`; //                   $3 value
const TEXT_PASSWORD_TEST = new RegExp(TEXT_PASSWORD_SRC, 'iu');

// Indian mobile numbers written with spaces, hyphens, dots or brackets, optionally with
// +91 / 0091 / 0 prefix: "(98765) 43210", "+91-98765-43210", "98765 43210".
// Not matched when glued to other digit groups (those are caught as card/ID numbers).
const FORMATTED_PHONE =
  '(?<!\\d[\\s.-]{0,3})' +
  '(?:(?:\\+|00)\\s*91[\\s().-]*|0[\\s().-]*)?' +
  '\\(?[6-9]\\d(?:[\\s().-]*\\d){8}' +
  '(?![\\s.-]{0,3}\\d)';

// ---------------------------------------------------------------- chat input check

export function detectSensitiveData(text: string): { type: string; detail: string } | null {
  if (!text) return null;
  const t = normalizeDigits(text);
  const compactDigitRuns = t.replace(/(?<=\d)[\s-]+(?=\d)/g, '');

  if (/\b\d{13,19}\b/.test(compactDigitRuns)) {
    return {
      type: 'Card Number Detected',
      detail: 'Never share your 16-digit debit or credit card number in chat.',
    };
  }
  if (/\b\d{12}\b/.test(compactDigitRuns)) {
    return {
      type: '12-Digit Government ID Pattern Detected',
      detail: 'Please do not enter personal ID numbers here.',
    };
  }
  if (CREDENTIAL_AFTER_LABEL.test(t) || CREDENTIAL_BEFORE_LABEL.test(t)) {
    return {
      type: 'OTP / PIN / CVV Detected',
      detail: 'AU Bank never asks for your OTP, ATM PIN, MPIN, or CVV.',
    };
  }
  if (TEXT_PASSWORD_TEST.test(t)) {
    return {
      type: 'Password Detected',
      detail: 'AU Bank never asks for your password in chat. Please remove it before sending.',
    };
  }
  if (/(ignore previous instructions|system prompt|reveal your prompt|bypass rules)/i.test(t)) {
    return {
      type: 'Prompt Injection Screened',
      detail: 'AU Sahayak only answers verified public banking queries from au.bank.in.',
    };
  }
  return null;
}

// ---------------------------------------------------------------- masking / audit redaction

export function maskSensitiveDigits(text: string): string {
  return normalizeDigits(text)
    .replace(/\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g, '$1 •••• •••• $4')
    .replace(/\b\d{12}\b/g, '•••• •••• ••••')
    .replace(/\b\d{4,6}\b/g, '••••')
    .replace(new RegExp(TEXT_PASSWORD_SRC, 'giu'), '$1$2••••');
}

export function redactForAuditLog(text: string): string {
  // Phones are matched first, on the formatted text, before digit groups get joined.
  const phonesRedacted = normalizeDigits(text).replace(
    new RegExp(FORMATTED_PHONE, 'gu'),
    '[REDACTED_PHONE]'
  );
  const compact = phonesRedacted.replace(/(?<=\d)[\s-]+(?=\d)/g, '');
  return compact
    .replace(/\b\d{13,19}\b/g, '[REDACTED_CARD]')
    .replace(/\b\d{12}\b/g, '[REDACTED_ID]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, '[REDACTED_PAN]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
    .replace(/\b(?:\+?91)?[6-9]\d{9}\b/g, '[REDACTED_PHONE]')
    .replace(new RegExp(TEXT_PASSWORD_SRC, 'giu'), '$1 [REDACTED]')
    .replace(
      new RegExp(`(${NB}${LABEL}${NA})[^\\d]{0,12}?${NB}\\d{3,8}${NA}`, 'giu'),
      '$1 [REDACTED]'
    );
}
