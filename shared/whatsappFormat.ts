export type FormatToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; children: FormatToken[] }
  | { type: 'italic'; children: FormatToken[] }
  | { type: 'strike'; children: FormatToken[] }
  | { type: 'code'; value: string }
  | { type: 'url'; value: string }
  | { type: 'phone'; value: string }
  | { type: 'linebreak' };

export interface VariableContext {
  protocolo?: string;
  nome?: string;
  telefone?: string;
  data?: string;
  hora?: string;
}

export function isSafeHttpUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function generateProtocolNumber(date: Date = new Date(), seedSuffix?: string): string {
  const year = date.getFullYear().toString();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const suffix = seedSuffix
    ? seedSuffix.replace(/\D/g, '').slice(-4).padStart(4, '0')
    : String(Math.floor(1000 + Math.random() * 9000));
  return `${year}${month}${day}${hours}${suffix}`;
}

export function formatClockTime(isoOrDate?: string | Date): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return '12:00';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function interpolateVariables(text: string, ctx: VariableContext): string {
  if (!text) return '';
  const now = new Date();
  const dateStr = ctx.data ?? now.toLocaleDateString('pt-BR');
  const timeStr = ctx.hora ?? formatClockTime(now);
  const replacements: Record<string, string> = {
    protocolo: ctx.protocolo ?? '20261222140021',
    nome: ctx.nome ?? 'Cliente',
    telefone: ctx.telefone ?? '5562993059765',
    data: dateStr,
    hora: timeStr,
  };
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const lower = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(replacements, lower)
      ? replacements[lower]
      : match;
  });
}

function parseInlineSegment(line: string, depth = 0): FormatToken[] {
  if (depth > 4) {
    return [{ type: 'text', value: line }];
  }

  const inlineRegex =
    /(https?:\/\/[^\s<>()]+)|(\b\d{10,13}\b)|(\*(?!\s)([^*\n]+?)(?<!\s)\*)|((?<![\p{L}\p{N}_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\p{L}\p{N}_]))|(~(?!\s)([^~\n]+?)(?<!\s)~)|(`([^`\n]+)`)/gu;

  const tokens: FormatToken[] = [];
  let lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = inlineRegex.exec(line)) !== null) {
    if (match[0].length === 0) {
      inlineRegex.lastIndex += 1;
      continue;
    }
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: line.slice(lastIndex, match.index) });
    }

    const urlMatch = match[1];
    const phoneMatch = match[2];
    const boldInner = match[4];
    const italicInner = match[6];
    const strikeInner = match[8];
    const codeInner = match[10];

    if (urlMatch && isSafeHttpUrl(urlMatch)) {
      tokens.push({ type: 'url', value: urlMatch });
    } else if (phoneMatch) {
      tokens.push({ type: 'phone', value: phoneMatch });
    } else if (boldInner !== undefined) {
      tokens.push({ type: 'bold', children: parseInlineSegment(boldInner, depth + 1) });
    } else if (italicInner !== undefined) {
      tokens.push({ type: 'italic', children: parseInlineSegment(italicInner, depth + 1) });
    } else if (strikeInner !== undefined) {
      tokens.push({ type: 'strike', children: parseInlineSegment(strikeInner, depth + 1) });
    } else if (codeInner !== undefined) {
      tokens.push({ type: 'code', value: codeInner });
    } else {
      tokens.push({ type: 'text', value: match[0] });
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < line.length) {
    tokens.push({ type: 'text', value: line.slice(lastIndex) });
  }

  return tokens;
}

export function parseWhatsAppText(input: string): FormatToken[] {
  if (!input) return [];
  const lines = input.replace(/\r\n/g, '\n').split('\n');
  const tokens: FormatToken[] = [];
  lines.forEach((line, idx) => {
    if (idx > 0) {
      tokens.push({ type: 'linebreak' });
    }
    if (line.length > 0) {
      tokens.push(...parseInlineSegment(line));
    }
  });
  return tokens;
}

export function stripFormattingPreview(input: string, maxLength = 72): string {
  const clean = input
    .replace(/\r\n/g, ' ')
    .replace(/\n+/g, ' ')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 3).trimEnd()}...`;
}
