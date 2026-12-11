import { useState, useRef, useEffect } from 'react';
import { streamChat, sendFeedback, resetSession } from './api';
import { API_BASE, INITIAL_CHAT_LOGS, TONE_GUIDELINES } from './constants';
import type {
  AssistantMessage,
  ChatLogItem,
  ChatMessage,
  ChatWindowState,
  CitationItem,
  ErrorDetails,
  GuidedJourney,
  LanguageCode,
  LocalizedContent,
  NetworkMode,
  PortalView,
  UserMessage,
  WidgetPlacement,
} from './types';
import { detectSensitiveData, redactForAuditLog } from './utils/sensitive';
import { createSessionId, detectLanguage, mapBackendSources } from './utils/text';
import { useAdmin } from './hooks/useAdmin';
import { useVoice } from './hooks/useVoice';
import { Header } from './components/Header';
import { Storefront } from './components/Storefront';
import { AdminConsole } from './components/admin/AdminConsole';
import { ChatWidget } from './components/chat/ChatWidget';

export default function App() {
  const [activePortal, setActivePortal] = useState<PortalView>('customer');
  const [activeSegment, setActiveSegment] = useState('Personal');
  const [headerSearch, setHeaderSearch] = useState('');
  const [sessionId, setSessionId] = useState<string>(createSessionId);

  const [configDrawerOpen, setConfigDrawerOpen] = useState(false);
  const [widgetPlacement, setWidgetPlacement] = useState<WidgetPlacement>('bottom-right');
  const [brandPrimary, setBrandPrimary] = useState('#4B1C71');
  const [brandAccent, setBrandAccent] = useState('#F37021');
  const [networkMode, setNetworkMode] = useState<NetworkMode>('online');

  const [chatState, setChatState] = useState<ChatWindowState>('open');
  const [language, setLanguage] = useState<LanguageCode>('EN');
  const [autoDetectedBadge, setAutoDetectedBadge] = useState(false);
  const [largeText, setLargeText] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [showPrivacyNote, setShowPrivacyNote] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [consecutiveMisses, setConsecutiveMisses] = useState(0);
  const [activeJourney, setActiveJourney] = useState<GuidedJourney | null>(null);
  const [journeyStepIdx, setJourneyStepIdx] = useState(0);
  const [journeySelection, setJourneySelection] = useState('');
  const [expandedCitationsMap, setExpandedCitationsMap] = useState<Record<string, boolean>>({});
  const [feedbackMap, setFeedbackMap] = useState<Record<string, 'up' | 'down'>>({});
  const [feedbackErrorMap, setFeedbackErrorMap] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showClosingSurvey, setShowClosingSurvey] = useState(false);
  const [surveyRating, setSurveyRating] = useState<string | null>(null);
  const [chatLogs, setChatLogs] = useState<ChatLogItem[]>(INITIAL_CHAT_LOGS);

  const chatEpochRef = useRef(0);
  // Aborts the in-flight chat stream (New chat, unmount) so the server stops work for it.
  const streamAbortRef = useRef<AbortController | null>(null);
  const admin = useAdmin();
  const voice = useVoice(language, chatEpochRef);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
    };
  }, []);

  const startJourney = (journey: GuidedJourney) => {
    setChatState('open');
    setActiveJourney(journey);
    setJourneyStepIdx(0);
    setJourneySelection('');
  };

  const handleRequestClose = () => {
    if (messages.length > 0 && !surveyRating) {
      setChatState('open');
      setShowClosingSurvey(true);
    } else {
      setChatState('closed');
      setShowClosingSurvey(false);
    }
  };

  const handleNewChat = async () => {
    chatEpochRef.current += 1;
    const oldSessionId = sessionId;

    // Stop the in-flight request before clearing server history, so the old request
    // is not still producing a turn for the session we are about to reset.
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;

    voice.resetVoice();
    setIsStreaming(false);
    setStreamingText('');
    setSessionId(createSessionId());
    setMessages([]);
    setActiveJourney(null);
    setJourneyStepIdx(0);
    setJourneySelection('');
    setConsecutiveMisses(0);
    setInputText('');
    setShowClosingSurvey(false);
    setSurveyRating(null);
    setFeedbackErrorMap({});
    setSessionNotice('');

    try {
      await resetSession(API_BASE, oldSessionId);
    } catch {
      setSessionNotice('Started a fresh session. Previous server session could not be cleared automatically.');
    }
  };

  const handleSendMessage = async (overrideQuery: string | null = null) => {
    const rawText = (overrideQuery !== null ? overrideQuery : inputText).trim();
    if (!rawText || isStreaming) return;
    if (detectSensitiveData(rawText)) return;

    const requestEpoch = chatEpochRef.current;
    const requestSessionId = sessionId;
    setSessionNotice('');

    const detected = detectLanguage(rawText, language);
    if (detected !== language) {
      setLanguage(detected);
      setAutoDetectedBadge(true);
      setTimeout(() => setAutoDetectedBadge(false), 3000);
    }

    const userMsg: UserMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: rawText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (overrideQuery === null) setInputText('');
    setActiveJourney(null);
    setJourneySelection('');

    if (networkMode !== 'online') {
      const errorConfigs: Record<Exclude<NetworkMode, 'online'>, ErrorDetails> = {
        offline: {
          title: 'You appear to be offline',
          body: 'I cannot reach AU Bank knowledge search while offline. Please check your connection and retry.',
          retryQuery: rawText,
        },
        timeout: {
          title: 'Search took longer than expected',
          body: 'Our retrieval service timed out before verifying sources. Please try again.',
          retryQuery: rawText,
        },
        ratelimit: {
          title: 'Too many requests right now',
          body: 'You have reached the temporary question limit. Please wait a moment and click Retry.',
          retryQuery: rawText,
        },
      };
      const err = errorConfigs[networkMode];
      const errMsg: AssistantMessage = {
        id: `a-${Date.now() + 1}`,
        role: 'assistant',
        lang: detected,
        isError: true,
        errorDetails: err,
        contentByLang: {
          EN: { standard: `${err.title}: ${err.body}`, simple: err.body, followUps: [] },
          [detected]: { standard: `${err.title}: ${err.body}`, simple: err.body, followUps: [] },
        },
        citations: [
          {
            id: 1,
            title: 'AU Small Finance Bank Official Support',
            url: TONE_GUIDELINES.officialLinks.support,
            lastUpdated: 'au.bank.in',
            type: 'HTML',
          },
        ],
      };
      setMessages((prev) => [...prev, errMsg]);
      return;
    }

    setIsStreaming(true);
    setStreamingText('');

    const startedAt = performance.now();
    let fullText = '';
    let backendMessageId = '';
    let status = 'answered';
    let serverFailed = false;
    let mappedSources: CitationItem[] = [];
    let followUps: string[] = [];

    const controller = new AbortController();
    streamAbortRef.current = controller;

    try {
      await streamChat(API_BASE, rawText, requestSessionId, {
        onMeta: (meta) => {
          if (chatEpochRef.current !== requestEpoch) return;
          if (meta.message_id) backendMessageId = meta.message_id;
          if (meta.status) status = meta.status;
        },
        onToken: (chunk) => {
          if (chatEpochRef.current !== requestEpoch) return;
          fullText += chunk;
          setStreamingText(fullText);
        },
        onSources: (sources) => {
          if (chatEpochRef.current !== requestEpoch) return;
          mappedSources = mapBackendSources(sources);
        },
        onFollowups: (items) => {
          if (chatEpochRef.current !== requestEpoch) return;
          followUps = items;
        },
        onDone: (doneData) => {
          if (chatEpochRef.current !== requestEpoch) return;
          if (doneData.message_id) backendMessageId = doneData.message_id;
          if (doneData.status) status = doneData.status;
          if (typeof doneData.answer === 'string' && doneData.answer.trim()) {
            fullText = doneData.answer;
          }
          // If `done` carries an array, it is the final value, even when empty:
          // an empty array clears what was streamed earlier. Absent means "keep".
          if (Array.isArray(doneData.sources)) {
            mappedSources = mapBackendSources(doneData.sources);
          }
          if (Array.isArray(doneData.followups)) {
            followUps = doneData.followups;
          }
        },
      }, controller.signal);

      if (chatEpochRef.current !== requestEpoch) return;

      // The server reports failures as status "error" (including the fallback `done`
      // it sends after a mid-stream failure). Never commit partial text as an answer.
      if (status === 'error') {
        serverFailed = true;
        throw new Error('Something went wrong while generating the answer. Please click Retry.');
      }

      const isNotFound = status === 'not_found';
      const nextMisses = isNotFound ? consecutiveMisses + 1 : 0;
      setConsecutiveMisses(nextMisses);

      const finalAnswer = fullText || 'No response returned from the assistant.';
      const content: LocalizedContent = {
        standard: finalAnswer,
        simple: finalAnswer,
        followUps,
      };

      const assistantMsg: AssistantMessage = {
        id: backendMessageId || `a-${Date.now()}`,
        backendMessageId: backendMessageId || undefined,
        role: 'assistant',
        lang: detected,
        isEscalation: status === 'redirect',
        isFallback: isNotFound,
        fallbackStep: isNotFound ? (nextMisses >= 2 ? 2 : 1) : 0,
        contentByLang: { EN: content, [detected]: content },
        citations: mappedSources,
      };

      const elapsedMs = Math.round(performance.now() - startedAt);
      setChatLogs((prev) => [
        {
          id: backendMessageId ? backendMessageId.slice(0, 8).toUpperCase() : `LOG-${Date.now().toString().slice(-4)}`,
          time: 'Just now',
          lang: detected,
          query: redactForAuditLog(rawText),
          rerankScore: null,
          latency: `${elapsedMs}ms`,
          verified: !isNotFound,
          feedback: null,
          flagged: isNotFound,
          flagReason: isNotFound ? 'No matching source above confidence threshold' : undefined,
        },
        ...prev,
      ]);

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: unknown) {
      if (chatEpochRef.current !== requestEpoch) return;

      const httpErr = err as { status?: number; message?: string };
      const isRateLimit = httpErr?.status === 429;
      const bodyText = isRateLimit
        ? 'Too many requests. Please wait a moment and click Retry.'
        : httpErr?.message || 'Could not reach the AU Bank assistant API. Please try again.';

      const errContent: LocalizedContent = {
        standard: bodyText,
        simple: bodyText,
        followUps: [],
      };

      const errMsg: AssistantMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        lang: detected,
        isError: true,
        errorDetails: {
          title: isRateLimit ? 'Too many requests' : serverFailed ? 'Something went wrong' : 'Connection error',
          body: bodyText,
          retryQuery: rawText,
        },
        contentByLang: { EN: errContent, [detected]: errContent },
        citations: [],
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      if (streamAbortRef.current === controller) streamAbortRef.current = null;
      if (chatEpochRef.current === requestEpoch) {
        setStreamingText('');
        setIsStreaming(false);
      }
    }
  };

  const handleFeedback = async (msg: AssistantMessage, rating: 'up' | 'down') => {
    setFeedbackErrorMap((prev) => {
      const next = { ...prev };
      delete next[msg.id];
      return next;
    });

    if (!msg.backendMessageId || !/^[a-f0-9]+$/i.test(msg.backendMessageId)) {
      setFeedbackErrorMap((prev) => ({
        ...prev,
        [msg.id]: 'Feedback could not be submitted for this message.',
      }));
      return;
    }

    try {
      await sendFeedback(API_BASE, msg.backendMessageId, rating);
      setFeedbackMap((prev) => ({ ...prev, [msg.id]: rating }));
    } catch {
      setFeedbackErrorMap((prev) => ({
        ...prev,
        [msg.id]: 'Could not submit feedback. Please try again.',
      }));
    }
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    if (!navigator.clipboard?.writeText) return;
    const cleanText = text.replace(/\*\*/g, '');
    try {
      await navigator.clipboard.writeText(cleanText);
      setCopiedId(msgId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-slate-800 flex flex-col font-sans antialiased">
      <Header
        brandPrimary={brandPrimary}
        activePortal={activePortal}
        setActivePortal={setActivePortal}
        activeSegment={activeSegment}
        setActiveSegment={setActiveSegment}
        language={language}
        setLanguage={setLanguage}
        configDrawerOpen={configDrawerOpen}
        setConfigDrawerOpen={setConfigDrawerOpen}
        networkMode={networkMode}
        hasAdminSession={Boolean(admin.adminSession)}
        headerSearch={headerSearch}
        setHeaderSearch={setHeaderSearch}
        onAskQuestion={(query) => {
          setChatState('open');
          handleSendMessage(query);
        }}
        onStartVoiceSearch={() => {
          setChatState('open');
          voice.startVoiceInput();
        }}
      />

      {activePortal === 'customer' && (
        <Storefront
          brandPrimary={brandPrimary}
          setBrandPrimary={setBrandPrimary}
          brandAccent={brandAccent}
          setBrandAccent={setBrandAccent}
          configDrawerOpen={configDrawerOpen}
          setConfigDrawerOpen={setConfigDrawerOpen}
          widgetPlacement={widgetPlacement}
          setWidgetPlacement={setWidgetPlacement}
          networkMode={networkMode}
          setNetworkMode={setNetworkMode}
          onAskQuestion={(query) => {
            setChatState('open');
            handleSendMessage(query);
          }}
          onStartJourney={startJourney}
        />
      )}

      {activePortal === 'admin' && (
        <AdminConsole
          brandPrimary={brandPrimary}
          brandAccent={brandAccent}
          admin={admin}
          chatLogs={chatLogs}
        />
      )}

      <ChatWidget
        chatState={chatState}
        setChatState={setChatState}
        widgetPlacement={widgetPlacement}
        brandPrimary={brandPrimary}
        brandAccent={brandAccent}
        language={language}
        setLanguage={setLanguage}
        autoDetectedBadge={autoDetectedBadge}
        largeText={largeText}
        setLargeText={setLargeText}
        reducedMotion={reducedMotion}
        setReducedMotion={setReducedMotion}
        showPrivacyNote={showPrivacyNote}
        setShowPrivacyNote={setShowPrivacyNote}
        sessionNotice={sessionNotice}
        setSessionNotice={setSessionNotice}
        showClosingSurvey={showClosingSurvey}
        setShowClosingSurvey={setShowClosingSurvey}
        surveyRating={surveyRating}
        setSurveyRating={setSurveyRating}
        messages={messages}
        inputText={inputText}
        setInputText={setInputText}
        isStreaming={isStreaming}
        streamingText={streamingText}
        activeJourney={activeJourney}
        setActiveJourney={setActiveJourney}
        journeyStepIdx={journeyStepIdx}
        setJourneyStepIdx={setJourneyStepIdx}
        journeySelection={journeySelection}
        setJourneySelection={setJourneySelection}
        expandedCitationsMap={expandedCitationsMap}
        onToggleCitations={(msgId) =>
          setExpandedCitationsMap((prev) => ({ ...prev, [msgId]: !prev[msgId] }))
        }
        feedbackMap={feedbackMap}
        feedbackErrorMap={feedbackErrorMap}
        copiedId={copiedId}
        voice={voice}
        onRequestClose={handleRequestClose}
        onNewChat={handleNewChat}
        onSendMessage={handleSendMessage}
        onStartJourney={startJourney}
        onFeedback={handleFeedback}
        onCopyMessage={handleCopyMessage}
        onRetryMessage={(query) => {
          setNetworkMode('online');
          handleSendMessage(query);
        }}
      />
    </div>
  );
}
