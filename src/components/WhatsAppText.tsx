import React from 'react';
import { isSafeHttpUrl, parseWhatsAppText, type FormatToken } from '../../shared/whatsappFormat';

function renderTokens(tokens: FormatToken[], keyPrefix: string): React.ReactNode[] {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case 'text':
        return <React.Fragment key={key}>{token.value}</React.Fragment>;
      case 'linebreak':
        return <br key={key} />;
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-[#111B21]">
            {renderTokens(token.children, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderTokens(token.children, key)}
          </em>
        );
      case 'strike':
        return (
          <span key={key} className="line-through opacity-80">
            {renderTokens(token.children, key)}
          </span>
        );
      case 'code':
        return (
          <code
            key={key}
            className="font-mono text-[12px] bg-[#111B21]/6 px-1 py-0.5 rounded tabular-nums"
          >
            {token.value}
          </code>
        );
      case 'phone':
        return (
          <span
            key={key}
            className="text-[#008069] underline decoration-[#008069] underline-offset-2 font-medium tabular-nums"
          >
            {token.value}
          </span>
        );
      case 'url':
        return isSafeHttpUrl(token.value) ? (
          <a
            key={key}
            href={token.value}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#027EB5] underline underline-offset-2 break-all"
          >
            {token.value}
          </a>
        ) : (
          <React.Fragment key={key}>{token.value}</React.Fragment>
        );
      default:
        return null;
    }
  });
}

interface WhatsAppTextProps {
  text: string;
  className?: string;
}

export function WhatsAppText({ text, className = '' }: WhatsAppTextProps) {
  const tokens = React.useMemo(() => parseWhatsAppText(text), [text]);
  return (
    <span className={`whitespace-pre-wrap break-words leading-[1.38] ${className}`}>
      {renderTokens(tokens, 'wa')}
    </span>
  );
}
