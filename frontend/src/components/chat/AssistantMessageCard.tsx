import {
  Check,
  Copy,
  ExternalLink,
  FileCheck2,
  MapPin,
  Phone,
  RefreshCw,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SHOW_SOURCES, TONE_GUIDELINES } from '../../constants';
import type { AssistantMessage, LanguageCode } from '../../types';
import { cleanCitationTitle, isOfficialUrl, normalizeMessageText } from '../../utils/text';
import { MessageContent } from './MessageContent';

interface AssistantMessageCardProps {
  msg: AssistantMessage;
  language: LanguageCode;
  brandPrimary: string;
  brandAccent: string;
  citationsExpanded: boolean;
  onToggleCitations: () => void;
  feedback?: 'up' | 'down';
  feedbackError?: string;
  onFeedback: (rating: 'up' | 'down') => void;
  isCopied: boolean;
  onCopy: (text: string) => void;
  isSpeaking: boolean;
  onToggleReadAloud: (text: string) => void;
  onRetry: (query: string) => void;
  onSelectFollowUp: (chip: string) => void;
}

export function AssistantMessageCard({
  msg,
  language,
  brandPrimary,
  brandAccent,
  citationsExpanded,
  onToggleCitations,
  feedback,
  feedbackError,
  onFeedback,
  isCopied,
  onCopy,
  isSpeaking,
  onToggleReadAloud,
  onRetry,
  onSelectFollowUp,
}: AssistantMessageCardProps) {
  const activeLangContent =
    msg.contentByLang[language] || msg.contentByLang[msg.lang] || msg.contentByLang.EN;
  // Defense in depth: only ever render links to official AU Bank origins.
  const citations = (msg.citations ?? []).filter((c) => isOfficialUrl(c.url));
  const displayBody = normalizeMessageText(activeLangContent.standard, citations.length > 0);

  return (
    <div className="space-y-2">
      <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-3.5 py-3 shadow-2xs">
        {!msg.isError && (
          <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100">
            <span className="text-[11px] font-semibold text-slate-500">AU Sahayak</span>
            <button
              type="button"
              onClick={() => onToggleReadAloud(displayBody)}
              aria-label={isSpeaking ? 'Stop reading aloud' : 'Read answer aloud'}
              className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 min-w-[28px] min-h-[28px] flex items-center justify-center"
            >
              {isSpeaking ? (
                <VolumeX className="w-4 h-4 text-orange-600" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
          </div>
        )}

        <div className="text-slate-700 leading-relaxed">
          <MessageContent
            text={activeLangContent.standard}
            hasCitations={citations.length > 0}
            brandAccent={brandAccent}
          />
        </div>

        {msg.isEscalation && (
          <div className="mt-3 p-3 rounded-xl bg-orange-50/80 border border-orange-200 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-orange-900">
              <ShieldAlert className="w-4 h-4 text-orange-600" />
              <span>Official AU Support & Secure Channels</span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 text-xs">
              <a
                href={`tel:${TONE_GUIDELINES.helpline.replace(/\s/g, '')}`}
                style={{ backgroundColor: brandPrimary }}
                className="py-2 px-3 rounded-lg text-white font-semibold flex items-center justify-between min-h-[38px]"
              >
                <span className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5" />
                  <span>24x7 Toll-Free: {TONE_GUIDELINES.helpline}</span>
                </span>
                <span className="text-[10px] uppercase">Call Now</span>
              </a>
              <a
                href={TONE_GUIDELINES.officialLinks.login}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-3 rounded-lg bg-white border border-slate-200 text-slate-800 font-medium flex items-center justify-between hover:bg-slate-50 min-h-[38px]"
              >
                <span>AU 0101 NetBanking / Card Control</span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </a>
              <div className="grid grid-cols-2 gap-1.5">
                <a
                  href={TONE_GUIDELINES.officialLinks.branch}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2 px-2.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium flex items-center justify-center gap-1 hover:bg-slate-50 min-h-[36px]"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Branch Locator</span>
                </a>
                <a
                  href={TONE_GUIDELINES.officialLinks.complaint}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2 px-2.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium flex items-center justify-center gap-1 hover:bg-slate-50 min-h-[36px]"
                >
                  <span>Raise Complaint</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        )}

        {msg.isFallback && msg.fallbackStep === 2 && (
          <div className="mt-3">
            <a
              href={`tel:${TONE_GUIDELINES.helpline.replace(/\s/g, '')}`}
              style={{ backgroundColor: brandAccent }}
              className="w-full py-2 px-3 rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-2 min-h-[40px]"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Talk to Support ({TONE_GUIDELINES.helpline})</span>
            </a>
          </div>
        )}

        {msg.isError && msg.errorDetails?.retryQuery && (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => onRetry(msg.errorDetails!.retryQuery)}
              style={{ backgroundColor: brandPrimary }}
              className="py-2 px-3.5 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5 min-h-[38px]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reconnect & Retry</span>
            </button>
          </div>
        )}

        {SHOW_SOURCES && citations.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-slate-100">
            <button
              type="button"
              onClick={onToggleCitations}
              className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-600 hover:text-slate-900 min-h-[26px]"
            >
              <span className="flex items-center gap-1.5">
                <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>Verified Sources</span>
              </span>
              <span>{citationsExpanded ? 'Hide URLs' : 'View URLs'}</span>
            </button>

            <div className="mt-1.5 space-y-1.5">
              {citations.map((cite) => {
                const cleanedTitle = cleanCitationTitle(cite.title || cite.url);
                return (
                  <a
                    key={`${cite.id}-${cite.url}`}
                    href={cite.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block px-2.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-slate-200/80 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-800 leading-snug break-words">
                        {cleanedTitle}
                      </span>
                      <ExternalLink className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
                    </div>
                    {citationsExpanded && (
                      <p className="text-[10px] font-mono text-slate-500 truncate mt-1">{cite.url}</p>
                    )}
                    <div className="flex items-center justify-between mt-1 text-[10px] text-slate-500">
                      <span className="truncate">{cite.lastUpdated}</span>
                      <span className="font-semibold text-slate-600 shrink-0 ml-2">{cite.type}</span>
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-2.5 pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span>Was this helpful?</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Thumbs up"
              onClick={() => onFeedback('up')}
              className={`p-1.5 rounded-lg min-w-[32px] min-h-[32px] flex items-center justify-center ${
                feedback === 'up'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'hover:bg-slate-100 text-slate-500'
              }`}
            >
              <ThumbsUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Thumbs down"
              onClick={() => onFeedback('down')}
              className={`p-1.5 rounded-lg min-w-[32px] min-h-[32px] flex items-center justify-center ${
                feedback === 'down'
                  ? 'bg-red-50 text-red-700'
                  : 'hover:bg-slate-100 text-slate-500'
              }`}
            >
              <ThumbsDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Copy answer"
              onClick={() => onCopy(displayBody)}
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 min-w-[32px] min-h-[32px] flex items-center justify-center"
            >
              {isCopied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
        {feedbackError && <p className="mt-1 text-[10px] text-red-600">{feedbackError}</p>}
      </div>

      {activeLangContent.followUps && activeLangContent.followUps.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pl-1">
          {activeLangContent.followUps.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => onSelectFollowUp(chip)}
              className="px-2.5 py-1.5 rounded-full bg-white border border-slate-200 hover:border-slate-400 text-[11px] font-medium text-slate-700 transition-colors min-h-[32px]"
            >
              {chip}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
