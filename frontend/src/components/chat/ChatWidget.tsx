import { useEffect, useRef } from 'react';
import {
  ArrowRight,
  ChevronRight,
  Eye,
  Globe,
  Mic,
  MicOff,
  Minus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  GUIDED_JOURNEYS,
  MAX_CHARS,
  SUGGESTED_QUESTIONS,
  TONE_GUIDELINES,
} from '../../constants';
import type { useVoice } from '../../hooks/useVoice';
import type {
  AssistantMessage,
  ChatMessage,
  ChatWindowState,
  GuidedJourney,
  LanguageCode,
  WidgetPlacement,
} from '../../types';
import { detectSensitiveData, maskSensitiveDigits } from '../../utils/sensitive';
import { AssistantMessageCard } from './AssistantMessageCard';
import { MessageContent } from './MessageContent';

type VoiceController = ReturnType<typeof useVoice>;

interface ChatWidgetProps {
  chatState: ChatWindowState;
  setChatState: (state: ChatWindowState) => void;
  widgetPlacement: WidgetPlacement;
  brandPrimary: string;
  brandAccent: string;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  autoDetectedBadge: boolean;
  largeText: boolean;
  setLargeText: (val: boolean) => void;
  reducedMotion: boolean;
  setReducedMotion: (val: boolean) => void;
  showPrivacyNote: boolean;
  setShowPrivacyNote: (val: boolean) => void;
  sessionNotice: string;
  setSessionNotice: (val: string) => void;
  showClosingSurvey: boolean;
  setShowClosingSurvey: (val: boolean) => void;
  surveyRating: string | null;
  setSurveyRating: (val: string | null) => void;
  messages: ChatMessage[];
  inputText: string;
  setInputText: (val: string) => void;
  isStreaming: boolean;
  streamingText: string;
  activeJourney: GuidedJourney | null;
  setActiveJourney: (journey: GuidedJourney | null) => void;
  journeyStepIdx: number;
  setJourneyStepIdx: (idx: number) => void;
  journeySelection: string;
  setJourneySelection: (val: string) => void;
  expandedCitationsMap: Record<string, boolean>;
  onToggleCitations: (msgId: string) => void;
  feedbackMap: Record<string, 'up' | 'down'>;
  feedbackErrorMap: Record<string, string>;
  copiedId: string | null;
  voice: VoiceController;
  onRequestClose: () => void;
  onNewChat: () => void;
  onSendMessage: (overrideQuery?: string | null) => void;
  onStartJourney: (journey: GuidedJourney) => void;
  onFeedback: (msg: AssistantMessage, rating: 'up' | 'down') => void;
  onCopyMessage: (msgId: string, text: string) => void;
  onRetryMessage: (query: string) => void;
}

export function ChatWidget({
  chatState,
  setChatState,
  widgetPlacement,
  brandPrimary,
  brandAccent,
  language,
  setLanguage,
  autoDetectedBadge,
  largeText,
  setLargeText,
  reducedMotion,
  setReducedMotion,
  showPrivacyNote,
  setShowPrivacyNote,
  sessionNotice,
  setSessionNotice,
  showClosingSurvey,
  setShowClosingSurvey,
  surveyRating,
  setSurveyRating,
  messages,
  inputText,
  setInputText,
  isStreaming,
  streamingText,
  activeJourney,
  setActiveJourney,
  journeyStepIdx,
  setJourneyStepIdx,
  journeySelection,
  setJourneySelection,
  expandedCitationsMap,
  onToggleCitations,
  feedbackMap,
  feedbackErrorMap,
  copiedId,
  voice,
  onRequestClose,
  onNewChat,
  onSendMessage,
  onStartJourney,
  onFeedback,
  onCopyMessage,
  onRetryMessage,
}: ChatWidgetProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const piiWarning = detectSensitiveData(inputText);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [messages, streamingText, isStreaming, activeJourney, reducedMotion]);

  useEffect(() => {
    if (chatState === 'open') {
      const currentActive = document.activeElement as HTMLElement | null;
      if (currentActive && !panelRef.current?.contains(currentActive)) {
        previousFocusRef.current = currentActive;
      }
      window.requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
        } else {
          panelRef.current?.focus();
        }
      });
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [chatState]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (chatState !== 'open') return;
      if (e.key === 'Escape') {
        if (messages.length > 0 && !surveyRating) {
          setShowClosingSurvey(true);
        } else {
          setChatState('closed');
          setShowClosingSurvey(false);
        }
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const activeInside = panelRef.current.contains(document.activeElement);
        if (!activeInside) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [chatState, messages.length, surveyRating, setChatState, setShowClosingSurvey]);

  return (
    <div
      className={`fixed z-50 ${
        chatState === 'open'
          ? `inset-0 sm:inset-auto sm:bottom-5 ${widgetPlacement === 'bottom-left' ? 'sm:left-5' : 'sm:right-5'}`
          : `bottom-5 ${widgetPlacement === 'bottom-left' ? 'left-5' : 'right-5'}`
      }`}
    >
      {chatState === 'closed' && (
        <button
          type="button"
          onClick={() => setChatState('open')}
          aria-label="Open AU Sahayak Banking Assistant"
          style={{ backgroundColor: brandPrimary }}
          className="group flex items-center gap-3 px-4 py-3 rounded-full text-white shadow-lg hover:opacity-95 transition-all min-h-[52px]"
        >
          <div
            style={{ backgroundColor: brandAccent }}
            className="w-8 h-8 rounded-full flex items-center justify-center text-white font-bold text-xs"
          >
            AU
          </div>
          <div className="text-left pr-1">
            <div className="text-sm font-semibold leading-tight">Ask AU Sahayak</div>
            <div className="text-[11px] text-white/80 leading-tight">EN • हिंदी • Hinglish</div>
          </div>
        </button>
      )}

      {chatState === 'minimized' && (
        <div
          style={{ borderColor: brandPrimary }}
          className="bg-white border-2 rounded-2xl shadow-lg px-4 py-2.5 flex items-center justify-between gap-4 min-w-[270px]"
        >
          <button
            type="button"
            onClick={() => setChatState('open')}
            className="flex items-center gap-2.5 text-left min-h-[40px]"
          >
            <span
              style={{ backgroundColor: brandPrimary }}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs font-bold"
            >
              AU
            </span>
            <div>
              <p className="text-xs font-bold text-slate-900">{TONE_GUIDELINES.personaName}</p>
              <p className="text-[11px] text-slate-500">Click to resume chat</p>
            </div>
          </button>
          <button
            type="button"
            onClick={onRequestClose}
            aria-label="Close chat"
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {chatState === 'open' && (
        <section
          ref={panelRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label="AU Sahayak Banking Assistant"
          className={`w-full h-[100dvh] sm:w-[420px] sm:h-[680px] sm:max-h-[calc(100vh-2.5rem)] bg-white sm:rounded-2xl border border-slate-200 shadow-xl flex flex-col overflow-hidden focus:outline-none ${
            largeText ? 'text-[15px]' : 'text-[13.5px]'
          }`}
        >
          <div
            style={{ backgroundColor: brandPrimary }}
            className="px-4 py-3 text-white flex items-center justify-between gap-2 shrink-0"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                style={{ backgroundColor: brandAccent }}
                className="w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0"
              >
                AU
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="font-bold text-sm truncate">{TONE_GUIDELINES.personaName}</h2>
                  <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-medium">
                    Verified
                  </span>
                </div>
                <p className="text-[11px] text-white/80 truncate">{TONE_GUIDELINES.tagline}</p>
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setLargeText(!largeText)}
                title="Toggle larger text (A+)"
                aria-label="Toggle larger text"
                className={`p-2 rounded-lg text-xs font-bold min-w-[36px] min-h-[36px] flex items-center justify-center ${
                  largeText ? 'bg-white text-slate-900' : 'text-white/85 hover:bg-white/15'
                }`}
              >
                A+
              </button>
              <button
                type="button"
                onClick={() => setReducedMotion(!reducedMotion)}
                title={reducedMotion ? 'Enable animations' : 'Reduce motion'}
                aria-label="Toggle reduced motion"
                className={`p-2 rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center ${
                  reducedMotion ? 'bg-white text-slate-900' : 'text-white/85 hover:bg-white/15'
                }`}
              >
                <Eye className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onNewChat}
                title="New chat & clear history"
                aria-label="New chat and clear history"
                className="p-2 rounded-lg text-white/85 hover:bg-white/15 min-w-[36px] min-h-[36px] flex items-center justify-center"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setChatState('minimized')}
                title="Minimize"
                aria-label="Minimize chat"
                className="p-2 rounded-lg text-white/85 hover:bg-white/15 min-w-[36px] min-h-[36px] flex items-center justify-center"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onRequestClose}
                title="Close"
                aria-label="Close chat"
                className="p-2 rounded-lg text-white/85 hover:bg-white/15 min-w-[36px] min-h-[36px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1" role="group" aria-label="Select Language">
              <Globe className="w-3.5 h-3.5 text-slate-500 mr-1" />
              {(
                [
                  { id: 'EN', label: 'EN' },
                  { id: 'HI', label: 'हिंदी' },
                  { id: 'Hinglish', label: 'Hinglish' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLanguage(opt.id)}
                  style={language === opt.id ? { backgroundColor: brandPrimary, color: '#fff' } : undefined}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors min-h-[28px] ${
                    language === opt.id ? '' : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              {autoDetectedBadge && (
                <span className="ml-1 text-[10px] font-medium text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                  Auto-detected
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowPrivacyNote(!showPrivacyNote)}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-800 underline"
            >
              Privacy
            </button>
          </div>

          {showPrivacyNote && (
            <div className="px-4 py-2.5 bg-purple-50/70 border-b border-purple-100 text-[11px] text-slate-700 flex items-start justify-between gap-2 shrink-0">
              <span>
                Your session never accesses personal account balances. Use <strong>Reset</strong> anytime to clear
                history.
              </span>
              <button
                type="button"
                onClick={() => setShowPrivacyNote(false)}
                className="text-slate-500 hover:text-slate-800 font-bold"
              >
                ×
              </button>
            </div>
          )}

          {sessionNotice && (
            <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900 flex items-center justify-between gap-2 shrink-0">
              <span>{sessionNotice}</span>
              <button
                type="button"
                onClick={() => setSessionNotice('')}
                className="text-amber-800 hover:text-amber-950 font-bold"
              >
                ×
              </button>
            </div>
          )}

          {showClosingSurvey && (
            <div className="p-5 bg-amber-50/90 border-b border-amber-200 shrink-0">
              <p className="text-xs font-bold text-slate-900">Before you go—how helpful was AU Sahayak?</p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Your 1-tap rating helps improve our verified answers.
              </p>
              <div className="mt-3 flex gap-2">
                {[
                  { id: 'helpful', label: '👍 Helpful' },
                  { id: 'okay', label: '😐 Okay' },
                  { id: 'not_helpful', label: '👎 Needs Work' },
                ].map((rate) => (
                  <button
                    key={rate.id}
                    type="button"
                    onClick={() => {
                      setSurveyRating(rate.id);
                      setTimeout(() => {
                        setShowClosingSurvey(false);
                        setChatState('closed');
                      }, 350);
                    }}
                    className="flex-1 py-2 px-2 rounded-xl bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-50 min-h-[40px]"
                  >
                    {rate.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowClosingSurvey(false);
                  setChatState('closed');
                }}
                className="mt-2.5 text-[11px] text-slate-500 hover:text-slate-800 underline"
              >
                Skip and close
              </button>
            </div>
          )}

          <div
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            className="flex-[1_1_auto] min-h-0 overflow-y-auto px-3 py-3 space-y-3 bg-[#FAFBFD]"
          >
            {messages.length === 0 && (
              <div className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <p className="font-semibold text-slate-900">
                    {language === 'HI'
                      ? 'नमस्ते! मैं AU सहायक हूँ।'
                      : language === 'Hinglish'
                      ? 'Namaste! Main AU Sahayak hoon.'
                      : 'Namaste. I am AU Sahayak.'}
                  </p>
                  <p className="text-slate-600 mt-1 leading-relaxed">
                    {language === 'HI'
                      ? 'मैं AU स्मॉल फाइनेंस बैंक की आधिकारिक वेबसाइट से ब्याज दरों, खाता खोलने और शुल्कों की सटीक जानकारी देता हूँ।'
                      : language === 'Hinglish'
                      ? 'Main AU Small Finance Bank ki official website se FD rates, savings account aur charges ki verified jaankari deta hoon.'
                      : 'Ask me about AU Fixed Deposit rates, savings account documents, or schedule of charges. Every answer cites its official au.bank.in source.'}
                  </p>

                  <div className="mt-3 p-2.5 rounded-xl bg-amber-50/80 border border-amber-200/80 text-[11px] text-amber-950 flex items-start gap-2">
                    <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>{TONE_GUIDELINES.disclaimer}</span>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Suggested Questions
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {SUGGESTED_QUESTIONS[language].map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => onSendMessage(q)}
                        className="text-left px-3 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-400 text-xs font-medium text-slate-700 transition-colors min-h-[38px]"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Step-by-Step Guided Journeys
                  </p>
                  <div className="space-y-2">
                    {Object.values(GUIDED_JOURNEYS).map((journey) => (
                      <button
                        key={journey.id}
                        type="button"
                        onClick={() => onStartJourney(journey)}
                        className="w-full p-3 rounded-xl bg-white border border-slate-200 hover:border-slate-400 text-left flex items-center justify-between gap-2 transition-colors min-h-[46px]"
                      >
                        <div>
                          <p className="text-xs font-semibold text-slate-900">{journey.title}</p>
                          <p className="text-[11px] text-slate-500">{journey.subtitle}</p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeJourney && (
              <div className="bg-white border-2 rounded-2xl p-4" style={{ borderColor: `${brandPrimary}40` }}>
                <div className="flex items-center justify-between mb-2">
                  <span
                    style={{ backgroundColor: `${brandPrimary}15`, color: brandPrimary }}
                    className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded"
                  >
                    Guided Journey • Step {journeyStepIdx + 1} of {activeJourney.steps.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveJourney(null);
                      setJourneySelection('');
                    }}
                    className="text-xs text-slate-400 hover:text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
                <p className="text-xs font-semibold text-slate-900 mb-3">
                  {activeJourney.steps[journeyStepIdx].question}
                </p>
                <div className="space-y-2">
                  {activeJourney.steps[journeyStepIdx].options.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        if (opt.buildQuery) {
                          onSendMessage(opt.buildQuery(journeySelection));
                        } else if (opt.triggerQuery) {
                          onSendMessage(opt.triggerQuery);
                        } else if (typeof opt.nextStep === 'number') {
                          setJourneySelection(opt.label);
                          setJourneyStepIdx(opt.nextStep);
                        }
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-left text-xs font-medium text-slate-800 flex items-center justify-between min-h-[42px]"
                    >
                      <span>{opt.label}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div
                      style={{ backgroundColor: brandPrimary }}
                      className="max-w-[84%] rounded-2xl rounded-br-sm px-3.5 py-2.5 text-white shadow-2xs"
                    >
                      <p className="leading-relaxed">{msg.text}</p>
                      <p className="text-[10px] text-white/70 text-right mt-1">{msg.timestamp}</p>
                    </div>
                  </div>
                );
              }

              return (
                <AssistantMessageCard
                  key={msg.id}
                  msg={msg}
                  language={language}
                  brandPrimary={brandPrimary}
                  brandAccent={brandAccent}
                  citationsExpanded={!!expandedCitationsMap[msg.id]}
                  onToggleCitations={() => onToggleCitations(msg.id)}
                  feedback={feedbackMap[msg.id]}
                  feedbackError={feedbackErrorMap[msg.id]}
                  onFeedback={(rating) => onFeedback(msg, rating)}
                  isCopied={copiedId === msg.id}
                  onCopy={(text) => onCopyMessage(msg.id, text)}
                  isSpeaking={voice.speakingMsgId === msg.id}
                  onToggleReadAloud={(text) => voice.toggleReadAloud(msg.id, text, language)}
                  onRetry={onRetryMessage}
                  onSelectFollowUp={(chip) => onSendMessage(chip)}
                />
              );
            })}

            {isStreaming && (
              <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-3.5 py-3 shadow-2xs">
                <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 mb-1.5">
                  <span
                    style={{ backgroundColor: brandAccent }}
                    className="w-2 h-2 rounded-full animate-pulse"
                  />
                  <span>Verifying figures against au.bank.in sources...</span>
                </div>
                <div className="text-slate-700 leading-relaxed">
                  <MessageContent text={streamingText} brandAccent={brandAccent} />
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {piiWarning && (
            <div
              role="alert"
              className="px-3.5 py-2.5 bg-red-50 border-t border-red-200 text-red-900 shrink-0"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold">{piiWarning.type}</p>
                    <p className="text-[11px] text-red-700">{piiWarning.detail}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInputText(maskSensitiveDigits(inputText))}
                  className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 shrink-0 min-h-[32px]"
                >
                  Mask Digits Safely
                </button>
              </div>
            </div>
          )}

          {(voice.voiceState !== 'idle' || voice.voiceTranscript) && (
            <div className="px-3.5 py-2.5 bg-purple-50 border-t border-purple-200 shrink-0">
              {voice.voiceState === 'listening' && (
                <div className="flex items-center justify-between text-xs text-purple-900 font-semibold">
                  <span className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
                    Listening ({language === 'HI' ? 'हिंदी' : 'EN / Hinglish'})...
                  </span>
                  <button
                    type="button"
                    onClick={voice.stopVoiceInput}
                    className="px-2.5 py-1 rounded-lg bg-white border border-purple-300 text-xs"
                  >
                    Stop
                  </button>
                </div>
              )}

              {voice.voiceState === 'processing' && (
                <p className="text-xs text-purple-900 font-medium">Transcribing speech...</p>
              )}

              {voice.voiceState === 'error' && (
                <div className="flex items-center justify-between text-xs text-red-700">
                  <span>{voice.voiceErrorMsg}</span>
                  <button
                    type="button"
                    onClick={() => voice.setVoiceState('idle')}
                    className="underline ml-2"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {voice.voiceTranscript && voice.voiceState === 'idle' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-purple-900">
                    <span>Review & edit voice transcript before sending:</span>
                    <button
                      type="button"
                      onClick={() => voice.setVoiceTranscript('')}
                      className="text-slate-500 hover:text-slate-800"
                    >
                      Discard
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={voice.voiceTranscript}
                      onChange={(e) => voice.setVoiceTranscript(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-purple-300 text-xs text-slate-900 min-h-[36px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const toSend = voice.voiceTranscript;
                        voice.setVoiceTranscript('');
                        onSendMessage(toSend);
                      }}
                      style={{ backgroundColor: brandPrimary }}
                      className="px-3 py-1.5 rounded-lg text-white text-xs font-semibold min-h-[36px]"
                    >
                      Send
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSendMessage();
            }}
            className="p-3 bg-white border-t border-slate-200 shrink-0"
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={voice.voiceState === 'listening' ? voice.stopVoiceInput : voice.startVoiceInput}
                aria-label="Voice input"
                title="Speak your question"
                className={`p-2.5 rounded-xl border transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 ${
                  voice.voiceState === 'listening'
                    ? 'bg-red-50 border-red-300 text-red-600'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {voice.voiceState === 'listening' ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>

              <div className="flex-1 relative">
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={MAX_CHARS}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={
                    language === 'HI'
                      ? 'AU बैंक उत्पादों के बारे में पूछें...'
                      : language === 'Hinglish'
                      ? 'FD rates, charges ya documents poochein...'
                      : 'Ask about FD rates, documents, charges...'
                  }
                  aria-label="Type your banking question"
                  className="w-full pl-3.5 pr-12 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-600/25 focus:border-purple-700 min-h-[44px]"
                />
                <span className="absolute right-2.5 bottom-1.5 text-[10px] text-slate-400 pointer-events-none">
                  {inputText.length}/{MAX_CHARS}
                </span>
              </div>

              <button
                type="submit"
                disabled={!inputText.trim() || !!piiWarning || isStreaming}
                aria-label="Send message"
                style={{
                  backgroundColor: !inputText.trim() || !!piiWarning || isStreaming ? '#CBD5E1' : brandPrimary,
                }}
                className="p-2.5 rounded-xl text-white transition-opacity min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 disabled:cursor-not-allowed"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
