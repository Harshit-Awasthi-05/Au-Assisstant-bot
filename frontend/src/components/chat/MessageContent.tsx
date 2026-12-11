import { normalizeMessageText } from '../../utils/text';

interface MessageContentProps {
  text: string;
  hasCitations?: boolean;
  brandAccent: string;
}

function renderInlineTokens(line: string) {
  const parts = line.split(/(\*\*.*?\*\*)/g);
  return parts.map((part, pIdx) => {
    if (!part) return null;
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={pIdx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={pIdx}>{part}</span>;
  });
}

export function MessageContent({
  text,
  hasCitations = false,
  brandAccent,
}: MessageContentProps) {
  const normalized = normalizeMessageText(text, hasCitations);
  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return (
    <>
      {lines.map((line, lIdx) => {
        const isBullet = /^[-*•]\s+/.test(line);
        if (isBullet) {
          const bulletText = line.replace(/^[-*•]\s+/, '');
          return (
            <div key={lIdx} className={`flex items-start gap-2 ${lIdx > 0 ? 'mt-1.5' : ''}`}>
              <span style={{ color: brandAccent }} className="font-bold leading-relaxed shrink-0">
                •
              </span>
              <span className="flex-1">{renderInlineTokens(bulletText)}</span>
            </div>
          );
        }
        return (
          <p key={lIdx} className={lIdx > 0 ? 'mt-1.5 mb-0' : 'mb-0'}>
            {renderInlineTokens(line)}
          </p>
        );
      })}
    </>
  );
}
