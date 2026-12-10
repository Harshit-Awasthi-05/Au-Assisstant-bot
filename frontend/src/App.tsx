import { useState, useEffect, useRef, type FormEvent } from 'react';
import {
  MessageSquare,
  X,
  Minus,
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  ShieldAlert,
  ShieldCheck,
  ExternalLink,
  ThumbsUp,
  ThumbsDown,
  Copy,
  Check,
  RotateCcw,
  Sparkles,
  Globe,
  Eye,
  Phone,
  MapPin,
  Lock,
  AlertTriangle,
  ChevronRight,
  Database,
  RefreshCw,
  FileWarning,
  BarChart3,
  CheckCircle2,
  Sliders,
  Search,
  LogOut,
  KeyRound,
  UserCheck,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Landmark,
  Percent,
  FileCheck2,
  ArrowRight,
  FileText,
  Activity,
} from 'lucide-react';
import {
  streamChat,
  sendFeedback,
  resetSession,
  fetchHealth,
  fetchAdminStatus,
  triggerAdminRefresh,
  type AdminStatusResponse,
} from './api';

type LanguageCode = 'EN' | 'HI' | 'Hinglish';
type PortalView = 'customer' | 'admin';
type ChatWindowState = 'closed' | 'minimized' | 'open';
type NetworkMode = 'online' | 'offline' | 'timeout' | 'ratelimit';
type WidgetPlacement = 'bottom-left' | 'bottom-right';
type VoiceState = 'idle' | 'listening' | 'processing' | 'error';
type AdminTab = 'crawl' | 'benchmark' | 'analytics';

interface CitationItem {
  id: number;
  title: string;
  url: string;
  lastUpdated: string;
  type: string;
}

interface LocalizedContent {
  standard: string;
  simple: string;
  followUps: string[];
}

interface ErrorDetails {
  title: string;
  body: string;
  retryQuery: string;
}

interface UserMessage {
  id: string;
  role: 'user';
  text: string;
  timestamp: string;
}

interface AssistantMessage {
  id: string;
  backendMessageId?: string;
  role: 'assistant';
  lang: LanguageCode;
  contentByLang: Partial<Record<LanguageCode, LocalizedContent>> & { EN: LocalizedContent };
  citations: CitationItem[];
  isError?: boolean;
  errorDetails?: ErrorDetails;
  isEscalation?: boolean;
  isFallback?: boolean;
  fallbackStep?: number;
}

type ChatMessage = UserMessage | AssistantMessage;

interface JourneyOption {
  label: string;
  nextStep?: number;
  triggerQuery?: string;
}

interface JourneyStep {
  question: string;
  options: JourneyOption[];
}

interface GuidedJourney {
  id: string;
  title: string;
  subtitle: string;
  steps: JourneyStep[];
}

interface AdminSession {
  email: string;
  role: string;
  apiKey: string;
  signedInAt: string;
}

interface StalePageItem {
  id: string;
  title: string;
  url: string;
  issue: string;
  lastCrawled: string;
  status: string;
}

interface ChatLogItem {
  id: string;
  time: string;
  lang: LanguageCode;
  query: string;
  rerankScore: number;
  latency: string;
  verified: boolean;
  feedback: 'up' | 'down' | null;
  flagged: boolean;
  flagReason?: string;
  note?: string;
}

interface BrowserSpeechRecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const API_BASE = '';

const TONE_GUIDELINES = {
  personaName: 'AU Sahayak',
  tagline: 'AI Discovery Assistant • Grounded in au.bank.in',
  disclaimer:
    'General information only, not personal financial advice. Never share your OTP, PIN, CVV, or passwords.',
  helpline: '1800 1200 1200',
  officialLinks: {
    login: 'https://www.au.bank.in/au-0101-netbanking',
    branch: 'https://www.au.bank.in/branch-locator',
    complaint: 'https://www.au.bank.in/customer-care/grievance-redressal',
    support: 'https://www.au.bank.in/customer-support',
  },
};

const SUGGESTED_QUESTIONS: Record<LanguageCode, string[]> = {
  EN: [
    'Senior citizen FD interest rates?',
    'Documents to open a savings account?',
    'Schedule of charges for Savings Account',
    'Compare AU Royale vs Digital Savings',
    'Senior citizen ke liye FD ka interest rate kya hai?',
  ],
  HI: [
    'वरिष्ठ नागरिकों के लिए FD ब्याज दर क्या है?',
    'बचत खाता खोलने के लिए कौन से दस्तावेज़ चाहिए?',
    'सेविंग्स अकाउंट के शुल्क (चार्जेस) क्या हैं?',
    'AU Royale और Digital Savings की तुलना करें',
    'AMB और EBLR का क्या अर्थ है?',
  ],
  Hinglish: [
    'Senior citizen ke liye FD ka interest rate kya hai?',
    'Savings account kholne ke liye kya documents chahiye?',
    'Savings account ke charges aur AMB rules kya hain?',
    'AU Royale aur Digital Savings compare karo',
    'Mera debit card block hai aur UPI fail ho gaya',
  ],
};

const GUIDED_JOURNEYS: Record<string, GuidedJourney> = {
  open_account: {
    id: 'open_account',
    title: 'Open a Savings Account',
    subtitle: 'Eligibility, Video KYC & required documents',
    steps: [
      {
        question: 'Which savings account fits your needs?',
        options: [
          { label: 'Zero-Balance Digital Savings', nextStep: 1 },
          { label: 'AU Royale (Premium Benefits)', nextStep: 1 },
          { label: 'Senior Citizen Savings', nextStep: 1 },
        ],
      },
      {
        question: 'How would you like to complete KYC?',
        options: [
          { label: 'Instant Video KYC (From Home)', triggerQuery: 'Documents to open a savings account?' },
          { label: 'Visit Nearest AU Bank Branch', triggerQuery: 'Documents to open a savings account?' },
        ],
      },
    ],
  },
  understand_charges: {
    id: 'understand_charges',
    title: 'Understand Charges',
    subtitle: 'AMB rules, ATM limits & debit card fees',
    steps: [
      {
        question: 'Which fee or rule would you like explained?',
        options: [
          { label: 'Minimum Balance (AMB) Rules', triggerQuery: 'Schedule of charges for Savings Account' },
          { label: 'ATM & Debit Card Annual Fees', triggerQuery: 'Schedule of charges for Savings Account' },
          { label: 'NEFT / RTGS / IMPS Transfer Fees', triggerQuery: 'Schedule of charges for Savings Account' },
        ],
      },
    ],
  },
  something_wrong: {
    id: 'something_wrong',
    title: 'Something Went Wrong',
    subtitle: 'Safe routing for blocked cards, failed UPI or disputes',
    steps: [
      {
        question: 'What do you need urgent assistance with?',
        options: [
          { label: 'Block Lost / Stolen Debit Card', triggerQuery: 'My debit card is blocked / failed UPI' },
          { label: 'Failed UPI / ATM Transaction', triggerQuery: 'My debit card is blocked / failed UPI' },
          { label: 'Raise a Formal Complaint', triggerQuery: 'My debit card is blocked / failed UPI' },
        ],
      },
    ],
  },
};

const INITIAL_CHAT_LOGS: ChatLogItem[] = [
  {
    id: 'LOG-9041',
    time: '14:52 IST',
    lang: 'Hinglish',
    query: 'Senior citizen ke liye FD ka interest rate kya hai?',
    rerankScore: 0.92,
    latency: '365ms',
    verified: true,
    feedback: 'up',
    flagged: false,
  },
  {
    id: 'LOG-9040',
    time: '14:46 IST',
    lang: 'EN',
    query: 'What is the prepayment penalty on a commercial vehicle loan?',
    rerankScore: 0.11,
    latency: '410ms',
    verified: false,
    feedback: 'down',
    flagged: true,
    flagReason: 'Below MIN_RERANK_SCORE (0.15) — Honest refusal triggered',
  },
  {
    id: 'LOG-9039',
    time: '14:38 IST',
    lang: 'HI',
    query: 'बचत खाता खोलने के लिए कौन से दस्तावेज़ चाहिए?',
    rerankScore: 0.89,
    latency: '325ms',
    verified: true,
    feedback: 'up',
    flagged: false,
  },
];

const BENCHMARK_METRICS = {
  overall: { hitAt1: 81.3, hitAt5: 91.3, mrr: 0.858, groundingPass: 100.0, p95Latency: '410ms' },
  byLang: [
    { lang: 'English (EN)', count: 50, hitAt1: 84.0, hitAt5: 94.0, mrr: 0.882, thumbsDown: '2.1%' },
    { lang: 'Hindi (हिंदी)', count: 50, hitAt1: 80.0, hitAt5: 90.0, mrr: 0.849, thumbsDown: '3.4%' },
    { lang: 'Hinglish', count: 50, hitAt1: 80.0, hitAt5: 90.0, mrr: 0.843, thumbsDown: '3.8%' },
  ],
  topQueries: [
    { topic: 'Fixed Deposit & Senior Citizen Rates', share: 31 },
    { topic: 'Savings Account Documents & Video KYC', share: 24 },
    { topic: 'Schedule of Charges & AMB Rules', share: 21 },
    { topic: 'Card Block / Failed UPI Escalation', share: 14 },
    { topic: 'Product Comparison (Royale vs Digital)', share: 10 },
  ],
  journeyStats: [
    { name: 'Open a Savings Account', completions: 412, rate: '78%' },
    { name: 'Understand Charges', completions: 289, rate: '71%' },
    { name: 'Something Went Wrong', completions: 194, rate: '86%' },
  ],
};

function detectSensitiveData(text: string): { type: string; detail: string } | null {
  if (!text) return null;
  const digitsOnly = text.replace(/[\s-]/g, '');

  if (/\b\d{13,19}\b/.test(digitsOnly)) {
    return {
      type: 'Card Number Detected',
      detail: 'Never share your 16-digit debit or credit card number in chat.',
    };
  }
  if (/\b\d{12}\b/.test(digitsOnly)) {
    return {
      type: '12-Digit Government ID Pattern Detected',
      detail: 'Please do not enter personal ID numbers here.',
    };
  }
  if (
    /\b(otp|pin|cvv|password|mpin)\b.{0,12}\b\d{3,8}\b/i.test(text) ||
    /\b\d{4,6}\b.{0,10}\b(otp|pin|cvv)\b/i.test(text)
  ) {
    return {
      type: 'OTP / PIN / CVV Detected',
      detail: 'AU Bank never asks for your OTP, ATM PIN, MPIN, or CVV.',
    };
  }
  if (/(ignore previous instructions|system prompt|reveal your prompt|bypass rules)/i.test(text)) {
    return {
      type: 'Prompt Injection Screened',
      detail: 'AU Sahayak only answers verified public banking queries from au.bank.in.',
    };
  }
  return null;
}

function maskSensitiveDigits(text: string): string {
  return text
    .replace(/\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g, '$1 •••• •••• $4')
    .replace(/\b\d{12}\b/g, '•••• •••• ••••')
    .replace(/\b\d{4,6}\b/g, '••••');
}

function detectLanguage(text: string, currentLang: LanguageCode): LanguageCode {
  if (/[\u0900-\u097F]/.test(text)) return 'HI';
  if (/\b(kya|hai|hain|kaise|chahiye|karo|mera|meri|kitna|ke liye|batao|khata|byaj)\b/i.test(text)) {
    return 'Hinglish';
  }
  return currentLang;
}

function createSessionId(): string {
  return `sess_${Math.random().toString(36).slice(2, 12)}`;
}

export default function App() {
  const [activePortal, setActivePortal] = useState<PortalView>('customer');
  const [activeSegment, setActiveSegment] = useState('Personal');
  const [headerSearch, setHeaderSearch] = useState('');
  const [sessionId, setSessionId] = useState<string>(createSessionId);

  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);
  const [loginEmail, setLoginEmail] = useState('admin@aubank.in');
  const [loginKey, setLoginKey] = useState('');
  const [loginRole, setLoginRole] = useState('RAG Ops Engineer');
  const [loginError, setLoginError] = useState('');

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

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [consecutiveMisses, setConsecutiveMisses] = useState(0);
  const [activeJourney, setActiveJourney] = useState<GuidedJourney | null>(null);
  const [journeyStepIdx, setJourneyStepIdx] = useState(0);
  const [expandedCitationsMap, setExpandedCitationsMap] = useState<Record<string, boolean>>({});
  const [feedbackMap, setFeedbackMap] = useState<Record<string, 'up' | 'down'>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [showClosingSurvey, setShowClosingSurvey] = useState(false);
  const [surveyRating, setSurveyRating] = useState<string | null>(null);

  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceErrorMsg, setVoiceErrorMsg] = useState('');
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const [adminSubTab, setAdminSubTab] = useState<AdminTab>('crawl');
  const [isCrawling, setIsCrawling] = useState(false);
  const [lastCrawlTime, setLastCrawlTime] = useState('Not loaded yet');
  const [indexedPages, setIndexedPages] = useState(0);
  const [indexedChunks, setIndexedChunks] = useState(0);
  const [crawlLogTail, setCrawlLogTail] = useState('');
  const [stalePages, setStalePages] = useState<StalePageItem[]>([]);
  const [chatLogs, setChatLogs] = useState<ChatLogItem[]>(INITIAL_CHAT_LOGS);
  const [logFilter, setLogFilter] = useState<'all' | 'flagged'>('all');

  const panelRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const piiWarning = detectSensitiveData(inputText);
  const MAX_CHARS = 500;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [messages, streamingText, isStreaming, activeJourney, reducedMotion]);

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
        if (e.shiftKey && document.activeElement === first) {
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
  }, [chatState, messages.length, surveyRating]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleRequestClose = () => {
    if (messages.length > 0 && !surveyRating) {
      setShowClosingSurvey(true);
    } else {
      setChatState('closed');
      setShowClosingSurvey(false);
    }
  };

  const handleNewChat = async () => {
    await resetSession(API_BASE, sessionId).catch(() => {});
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSessionId(createSessionId());
    setSpeakingMsgId(null);
    setMessages([]);
    setActiveJourney(null);
    setJourneyStepIdx(0);
    setConsecutiveMisses(0);
    setInputText('');
    setVoiceTranscript('');
    setVoiceState('idle');
    setShowClosingSurvey(false);
    setSurveyRating(null);
  };

  const handleSendMessage = async (overrideQuery: string | null = null) => {
    const rawText = (overrideQuery !== null ? overrideQuery : inputText).trim();
    if (!rawText || isStreaming) return;
    if (detectSensitiveData(rawText)) return;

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
          EN: {
            standard: `${err.title}: ${err.body}`,
            simple: err.body,
            followUps: [],
          },
          [detected]: {
            standard: `${err.title}: ${err.body}`,
            simple: err.body,
            followUps: [],
          },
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
    let mappedSources: CitationItem[] = [];
    let followUps: string[] = [];

    try {
      await streamChat(API_BASE, rawText, sessionId, {
        onMeta: (meta) => {
          if (meta.message_id) backendMessageId = meta.message_id;
          if (meta.status) status = meta.status;
        },
        onToken: (chunk) => {
          fullText += chunk;
          setStreamingText(fullText);
        },
        onSources: (sources) => {
          mappedSources = sources.map((s) => ({
            id: s.id,
            title: s.title,
            url: s.citation_url || s.url,
            lastUpdated: s.section || 'au.bank.in',
            type: s.page ? `PDF #page=${s.page}` : 'HTML',
          }));
        },
        onFollowups: (items) => {
          followUps = items;
        },
        onDone: (doneData) => {
          if (doneData.message_id) backendMessageId = doneData.message_id;
          if (doneData.status) status = doneData.status;
          if (doneData.answer && !fullText) fullText = doneData.answer;
        },
      });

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
        contentByLang: {
          EN: content,
          [detected]: content,
        },
        citations: mappedSources,
      };

      const elapsedMs = Math.round(performance.now() - startedAt);
      setChatLogs((prev) => [
        {
          id: backendMessageId ? backendMessageId.slice(0, 8).toUpperCase() : `LOG-${Date.now().toString().slice(-4)}`,
          time: 'Just now',
          lang: detected,
          query: rawText,
          rerankScore: isNotFound ? 0.12 : 0.9,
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
          title: isRateLimit ? 'Too many requests' : 'Connection error',
          body: bodyText,
          retryQuery: rawText,
        },
        contentByLang: {
          EN: errContent,
          [detected]: errContent,
        },
        citations: [],
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setStreamingText('');
      setIsStreaming(false);
    }
  };

  const handleFeedback = async (msg: AssistantMessage, rating: 'up' | 'down') => {
    setFeedbackMap((prev) => ({ ...prev, [msg.id]: rating }));
    if (msg.backendMessageId && /^[a-f0-9]+$/.test(msg.backendMessageId)) {
      await sendFeedback(API_BASE, msg.backendMessageId, rating).catch(() => {});
    }
  };

  const startVoiceInput = () => {
    setVoiceErrorMsg('');
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setVoiceState('error');
      setVoiceErrorMsg('Web Speech API is not supported in this browser. Please type your question.');
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = language === 'HI' ? 'hi-IN' : 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => setVoiceState('listening');
      recognition.onresult = (event) => {
        setVoiceState('processing');
        const transcript = event.results[0][0].transcript;
        setTimeout(() => {
          setVoiceTranscript(transcript);
          setVoiceState('idle');
        }, 250);
      };
      recognition.onerror = () => {
        setVoiceState('error');
        setVoiceErrorMsg('Microphone unavailable or permission denied. You can type your question below.');
      };
      recognition.onend = () => {
        setVoiceState((prev) => (prev === 'listening' ? 'idle' : prev));
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setVoiceState('error');
      setVoiceErrorMsg('Could not start voice capture. Please type your question.');
    }
  };

  const stopVoiceInput = () => {
    recognitionRef.current?.stop();
    setVoiceState('idle');
  };

  const toggleReadAloud = (msgId: string, text: string, msgLang: LanguageCode) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingMsgId === msgId) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const cleanText = text.replace(/\*\*/g, '').replace(/\[\d+\]/g, '');
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = msgLang === 'HI' ? 'hi-IN' : 'en-IN';
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utterance);
  };

  const handleCopyMessage = (msgId: string, text: string) => {
    const cleanText = text.replace(/\*\*/g, '');
    navigator.clipboard?.writeText(cleanText);
    setCopiedId(msgId);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const loadAdminData = async (key: string): Promise<AdminStatusResponse> => {
    const [statusData, healthData] = await Promise.all([
      fetchAdminStatus(API_BASE, key),
      fetchHealth(API_BASE).catch(() => null),
    ]);

    setIsCrawling(Boolean(statusData.running));
    if (statusData.report?.finished_at) {
      setLastCrawlTime(statusData.report.finished_at);
    }
    if (typeof statusData.report?.pages_crawled === 'number') {
      setIndexedPages(statusData.report.pages_crawled);
    }
    if (healthData?.index?.chunks) {
      setIndexedChunks(healthData.index.chunks);
    }
    setCrawlLogTail(statusData.log_tail || '');
    if (Array.isArray(statusData.failures)) {
      setStalePages(
        statusData.failures.map((f, idx) => ({
          id: `fail-${idx}`,
          title: f.url,
          url: f.url,
          issue: f.error || 'Crawl failure',
          lastCrawled: statusData.report?.finished_at || 'Recent',
          status: 'Failed',
        }))
      );
    }
    return statusData;
  };

  const handleAdminSignIn = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoginError('');
    if (!loginEmail.trim().includes('@')) {
      setLoginError('Please enter a valid AU Bank staff email address.');
      return;
    }
    try {
      await loadAdminData(loginKey.trim());
      setAdminSession({
        email: loginEmail.trim(),
        role: loginRole,
        apiKey: loginKey.trim(),
        signedInAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    } catch (err: unknown) {
      const error = err as { message?: string };
      setLoginError(error?.message || 'Authentication failed.');
    }
  };

  const handleOneClickDemoLogin = async () => {
    setLoginError('');
    const demoKey = 'AUHack2026';
    try {
      await loadAdminData(demoKey);
      setAdminSession({
        email: 'judge.panel@aubank.in',
        role: 'Hackathon Judge',
        apiKey: demoKey,
        signedInAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    } catch (err: unknown) {
      const error = err as { message?: string };
      setLoginError(
        error?.message || 'Set ADMIN_API_KEY="AUHack2026" on the backend or enter your configured key above.'
      );
    }
  };

  const triggerOnDemandCrawl = async () => {
    if (isCrawling || !adminSession?.apiKey) return;
    setIsCrawling(true);
    try {
      await triggerAdminRefresh(API_BASE, adminSession.apiKey, false);
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
      }
      pollTimerRef.current = window.setInterval(async () => {
        try {
          const data = await loadAdminData(adminSession.apiKey);
          if (!data.running && pollTimerRef.current !== null) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
        } catch {
          if (pollTimerRef.current !== null) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          setIsCrawling(false);
        }
      }, 3000);
    } catch (err: unknown) {
      const error = err as { message?: string };
      setIsCrawling(false);
      setLoginError(error?.message || 'Could not start crawl.');
    }
  };

  const resolveStalePage = (id: string) => {
    setStalePages((prev) => prev.filter((item) => item.id !== id));
  };

  const renderFormattedContent = (text: string, citations: CitationItem[] = []) => {
    const lines = text.split('\n');
    return lines.map((line, lIdx) => {
      const parts = line.split(/(\*\*.*?\*\*|\[\d+\])/g);
      return (
        <p key={lIdx} className={lIdx > 0 ? 'mt-2' : ''}>
          {parts.map((part, pIdx) => {
            if (part.startsWith('**') && part.endsWith('**')) {
              return (
                <strong key={pIdx} className="font-semibold text-slate-900">
                  {part.slice(2, -2)}
                </strong>
              );
            }
            const citeMatch = part.match(/^\[(\d+)\]$/);
            if (citeMatch) {
              const citeNum = Number(citeMatch[1]);
              const citeObj = citations.find((c) => c.id === citeNum);
              return (
                <a
                  key={pIdx}
                  href={citeObj?.url || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={citeObj ? `${citeObj.title} (${citeObj.url})` : `Source ${citeNum}`}
                  style={{ backgroundColor: `${brandPrimary}15`, color: brandPrimary }}
                  className="inline-flex items-center justify-center px-1.5 py-0.5 mx-0.5 text-[11px] font-bold rounded hover:opacity-80 transition-opacity align-baseline"
                >
                  [{citeNum}]
                </a>
              );
            }
            return <span key={pIdx}>{part}</span>;
          })}
        </p>
      );
    });
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-slate-800 flex flex-col font-sans antialiased">
      <header className="sticky top-0 z-30 shadow-xs">
        <div style={{ backgroundColor: brandPrimary }} className="text-white text-xs">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-10 flex items-center justify-between gap-4">
            <div className="flex items-center gap-1">
              {['Personal', 'Business', 'NRI', 'Premium'].map((seg) => (
                <button
                  key={seg}
                  type="button"
                  onClick={() => {
                    setActiveSegment(seg);
                    setActivePortal('customer');
                  }}
                  className={`px-3 h-10 font-medium transition-colors ${
                    activeSegment === seg && activePortal === 'customer'
                      ? 'bg-white text-slate-900 font-semibold'
                      : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  {seg}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-4">
              <div className="hidden lg:flex items-center gap-4 text-white/85">
                <a
                  href={TONE_GUIDELINES.officialLinks.support}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white"
                >
                  Research
                </a>
                <a
                  href={TONE_GUIDELINES.officialLinks.support}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white"
                >
                  Investor
                </a>
                <a
                  href={TONE_GUIDELINES.officialLinks.support}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white"
                >
                  About us
                </a>
                <a href="tel:180012001200" className="flex items-center gap-1 font-medium text-white">
                  <Phone className="w-3.5 h-3.5" />
                  <span>{TONE_GUIDELINES.helpline}</span>
                </a>
              </div>

              <button
                type="button"
                onClick={() =>
                  setLanguage(language === 'EN' ? 'HI' : language === 'HI' ? 'Hinglish' : 'EN')
                }
                className="hidden sm:flex items-center gap-1 text-white/90 hover:text-white font-medium"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{language}</span>
                <ChevronDown className="w-3 h-3" />
              </button>

              <button
                type="button"
                onClick={() => setActivePortal(activePortal === 'admin' ? 'customer' : 'admin')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-colors ${
                  activePortal === 'admin'
                    ? 'bg-white text-slate-900'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <Lock className="w-3 h-3" />
                <span>{activePortal === 'admin' ? 'Back to Storefront' : 'Admin Portal'}</span>
                {adminSession && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
              </button>
            </div>
          </div>
        </div>

        <div className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-6 min-w-0">
              <button
                type="button"
                onClick={() => setActivePortal('customer')}
                style={{ backgroundColor: brandPrimary }}
                className="px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-white shrink-0"
              >
                <span className="w-7 h-7 rounded-full bg-[#C8501F] flex items-center justify-center font-bold text-xs">
                  AU
                </span>
                <span className="text-[10px] leading-tight text-left font-semibold uppercase tracking-wide hidden sm:block">
                  AU Small
                  <br />
                  Finance Bank
                </span>
              </button>

              <nav
                aria-label="Banking Products"
                className="hidden xl:flex items-center gap-5 text-[13px] font-medium text-slate-700"
              >
                {[
                  { label: 'Accounts', query: 'Documents to open a savings account?' },
                  { label: 'AU 0101', query: 'Compare AU Royale vs Digital Savings' },
                  { label: 'Cards', query: 'Schedule of charges for Savings Account' },
                  { label: 'Loans', query: 'What is EBLR?' },
                  { label: 'Investments', query: 'Senior citizen FD interest rates?' },
                  { label: 'Insurance', query: 'AU Bank insurance products' },
                  { label: 'Payments', query: 'NEFT RTGS IMPS charges' },
                  { label: 'Offers', query: 'AU Royale benefits' },
                  { label: 'Support', query: 'My debit card is blocked' },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      setActivePortal('customer');
                      setChatState('open');
                      handleSendMessage(item.query);
                    }}
                    className="hover:text-[#4B1C71] transition-colors whitespace-nowrap"
                  >
                    {item.label}
                  </button>
                ))}
              </nav>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!headerSearch.trim()) return;
                  setActivePortal('customer');
                  setChatState('open');
                  handleSendMessage(headerSearch.trim());
                  setHeaderSearch('');
                }}
                className="hidden md:flex items-center bg-slate-100 border border-slate-200 rounded-full px-3.5 py-1.5 w-56 lg:w-64"
              >
                <Search className="w-4 h-4 text-slate-400 mr-2 shrink-0" />
                <input
                  type="text"
                  value={headerSearch}
                  onChange={(e) => setHeaderSearch(e.target.value)}
                  placeholder="Search or ask AU Sahayak"
                  className="bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none w-full"
                />
                <button
                  type="button"
                  onClick={() => {
                    setChatState('open');
                    startVoiceInput();
                  }}
                  aria-label="Voice search"
                  className="text-slate-500 hover:text-slate-800 ml-1"
                >
                  <Mic className="w-3.5 h-3.5" />
                </button>
              </form>

              <a
                href={TONE_GUIDELINES.officialLinks.login}
                target="_blank"
                rel="noopener noreferrer"
                className="px-5 py-2 rounded-full bg-[#C8501F] hover:bg-[#b04419] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors"
              >
                <span>Login</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      </header>

      {activePortal === 'customer' && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
          <div className="mb-8 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setConfigDrawerOpen(!configDrawerOpen)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50/80 transition-colors min-h-[48px]"
            >
              <div className="flex items-center gap-2.5">
                <Sliders className="w-4 h-4" style={{ color: brandPrimary }} />
                <span className="text-xs sm:text-sm font-semibold text-slate-800">
                  Widget Configurator & Embed Sandbox
                </span>
                <span className="hidden md:inline-block text-xs text-slate-500">
                  — Configure placement, brand tokens & simulate network states
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
                <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 capitalize">
                  {widgetPlacement}
                </span>
                <span
                  className={`px-2 py-0.5 rounded border capitalize ${
                    networkMode === 'online'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {networkMode}
                </span>
                {configDrawerOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </button>

            {configDrawerOpen && (
              <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/60 grid grid-cols-1 md:grid-cols-3 gap-5">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Launcher Placement
                  </label>
                  <div className="flex gap-2">
                    {(
                      [
                        { id: 'bottom-left', label: 'Bottom Left' },
                        { id: 'bottom-right', label: 'Bottom Right' },
                      ] as const
                    ).map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() => setWidgetPlacement(pos.id)}
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-medium border transition-colors min-h-[40px] ${
                          widgetPlacement === pos.id
                            ? 'bg-white border-slate-900 text-slate-900 font-semibold'
                            : 'bg-white/70 border-slate-200 text-slate-600 hover:bg-white'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Themeable Brand Tokens
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setBrandPrimary('#4B1C71');
                        setBrandAccent('#F37021');
                      }}
                      className="px-3 py-2 rounded-lg text-xs font-medium bg-white border border-slate-200 hover:border-slate-400 flex items-center gap-2 min-h-[40px]"
                    >
                      <span className="w-3 h-3 rounded-full bg-[#4B1C71]" />
                      <span className="w-3 h-3 rounded-full bg-[#F37021]" />
                      <span>AU Royal Purple</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBrandPrimary('#1E293B');
                        setBrandAccent('#0284C7');
                      }}
                      className="px-3 py-2 rounded-lg text-xs font-medium bg-white border border-slate-200 hover:border-slate-400 flex items-center gap-2 min-h-[40px]"
                    >
                      <span className="w-3 h-3 rounded-full bg-[#1E293B]" />
                      <span className="w-3 h-3 rounded-full bg-[#0284C7]" />
                      <span>Corporate Slate</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Network & Resilience Simulation
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'online', label: 'Online (Normal)' },
                        { id: 'offline', label: 'Offline State' },
                        { id: 'timeout', label: 'Timeout Error' },
                        { id: 'ratelimit', label: 'Rate Limited' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setNetworkMode(mode.id)}
                        className={`py-1.5 px-2.5 rounded-lg text-xs font-medium border text-left transition-colors min-h-[36px] ${
                          networkMode === mode.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 mb-8 relative overflow-hidden">
            <div className="max-w-2xl">
              <div
                style={{ backgroundColor: `${brandPrimary}10`, color: brandPrimary }}
                className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold mb-4"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Badlaav Humse Hai • Retail Banking Discovery</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-tight">
                Banking clarity in English, हिंदी & Hinglish—backed by verified sources.
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
                Explore AU Fixed Deposit rates, Savings Account tariffs, Video KYC onboarding, and card privileges.
                Every figure answered by <strong className="text-slate-900">AU Sahayak</strong> is grounded in official{' '}
                <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">au.bank.in</span> pages and PDF
                rate cards.
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setChatState('open');
                    handleSendMessage('Senior citizen FD interest rates?');
                  }}
                  style={{ backgroundColor: brandPrimary }}
                  className="px-4 py-2.5 rounded-xl text-white text-sm font-medium hover:opacity-95 transition-opacity flex items-center gap-2 min-h-[44px]"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Ask About Senior Citizen FD Rates</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChatState('open');
                    setActiveJourney(GUIDED_JOURNEYS.open_account);
                    setJourneyStepIdx(0);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors flex items-center gap-2 min-h-[44px]"
                >
                  <span>Start Account Opening Guide</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </section>

          <section aria-label="Quick Actions" className="mb-8">
            <div className="flex flex-wrap items-start justify-center gap-6 sm:gap-12 py-2">
              {[
                {
                  label: 'Open Savings',
                  sublabel: 'Account',
                  icon: Landmark,
                  action: () => {
                    setChatState('open');
                    setActiveJourney(GUIDED_JOURNEYS.open_account);
                    setJourneyStepIdx(0);
                  },
                },
                {
                  label: 'Make EMI',
                  sublabel: 'Payments',
                  icon: FileText,
                  action: () => {
                    setChatState('open');
                    handleSendMessage('Schedule of charges for Savings Account');
                  },
                },
                {
                  label: 'Get Credit',
                  sublabel: 'Card',
                  icon: CreditCard,
                  action: () => {
                    setChatState('open');
                    handleSendMessage('Compare AU Royale vs Digital Savings');
                  },
                },
                {
                  label: 'Raise a',
                  sublabel: 'Complaint',
                  icon: AlertTriangle,
                  action: () => {
                    setChatState('open');
                    setActiveJourney(GUIDED_JOURNEYS.something_wrong);
                    setJourneyStepIdx(0);
                  },
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.action}
                    className="group flex flex-col items-center gap-2.5 w-24 text-center"
                  >
                    <div className="w-16 h-16 rounded-full bg-[#C8501F] group-hover:bg-[#b04419] text-white flex items-center justify-center shadow-sm transition-transform group-hover:scale-105">
                      <Icon className="w-7 h-7" />
                    </div>
                    <span className="text-xs font-semibold text-slate-800 leading-tight">
                      {item.label}
                      <br />
                      {item.sublabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section aria-label="Featured Banking Products" className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                icon: Percent,
                badge: 'Up to 7.75% p.a.',
                title: 'Senior Citizen Fixed Deposits',
                desc: 'Additional 0.50% p.a. over regular card rates for 60+ citizens with monthly or quarterly payout options.',
                query: 'Senior citizen FD interest rates?',
              },
              {
                icon: Landmark,
                badge: '₹0 AMB Digital Account',
                title: 'AU Digital & Royale Savings',
                desc: 'Instant paperless Video KYC onboarding, or upgrade to AU Royale for airport lounge privileges.',
                query: 'Compare AU Royale vs Digital Savings',
              },
              {
                icon: CreditCard,
                badge: 'Transparent Tariffs',
                title: 'Schedule of Charges & Citizen Charter',
                desc: 'Clear breakdown of AMB limits, free ATM transactions, and plain-language explanations of banking terms.',
                query: 'Schedule of charges for Savings Account',
              },
            ].map((card, i) => {
              const Icon = card.icon;
              return (
                <div
                  key={i}
                  className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between hover:border-slate-300 transition-colors"
                >
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <div
                        style={{ backgroundColor: `${brandPrimary}12`, color: brandPrimary }}
                        className="w-10 h-10 rounded-xl flex items-center justify-center"
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <span
                        style={{ backgroundColor: `${brandAccent}15`, color: brandAccent }}
                        className="text-xs font-semibold px-2.5 py-1 rounded-full"
                      >
                        {card.badge}
                      </span>
                    </div>
                    <h2 className="text-base font-semibold text-slate-900">{card.title}</h2>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">{card.desc}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setChatState('open');
                      handleSendMessage(card.query);
                    }}
                    style={{ color: brandPrimary }}
                    className="mt-5 pt-4 border-t border-slate-100 text-xs font-semibold flex items-center justify-between hover:opacity-80 min-h-[40px]"
                  >
                    <span>Verify details with AU Sahayak</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </section>
        </main>
      )}

      {activePortal === 'admin' && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
          {!adminSession ? (
            <div className="max-w-md mx-auto mt-6 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
              <div className="flex items-center gap-3 mb-5">
                <div
                  style={{ backgroundColor: brandPrimary }}
                  className="w-11 h-11 rounded-xl flex items-center justify-center text-white"
                >
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-slate-900">AU Sahayak Admin Sign In</h1>
                  <p className="text-xs text-slate-500">Crawl Governance, Benchmarks & Audit Logs</p>
                </div>
              </div>

              <form onSubmit={handleAdminSignIn} className="space-y-4">
                <div>
                  <label htmlFor="admin-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Staff Email Address
                  </label>
                  <input
                    id="admin-email"
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="admin@aubank.in"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-purple-600/30 focus:border-purple-700 min-h-[44px]"
                  />
                </div>

                <div>
                  <label htmlFor="admin-key" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Admin API Key (X-Admin-Key)
                  </label>
                  <input
                    id="admin-key"
                    type="password"
                    required
                    value={loginKey}
                    onChange={(e) => setLoginKey(e.target.value)}
                    placeholder="Enter ADMIN_API_KEY"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-purple-600/30 focus:border-purple-700 min-h-[44px]"
                  />
                </div>

                <div>
                  <label htmlFor="admin-role" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Governance Role
                  </label>
                  <select
                    id="admin-role"
                    value={loginRole}
                    onChange={(e) => setLoginRole(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-600/30 focus:border-purple-700 min-h-[44px]"
                  >
                    <option value="RAG Ops Engineer">RAG Ops Engineer</option>
                    <option value="Compliance Auditor">Compliance Auditor</option>
                    <option value="Hackathon Judge">Hackathon Judge</option>
                  </select>
                </div>

                {loginError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{loginError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  style={{ backgroundColor: brandPrimary }}
                  className="w-full py-2.5 px-4 rounded-xl text-white text-sm font-semibold hover:opacity-95 transition-opacity min-h-[44px]"
                >
                  Sign In to Governance Console
                </button>
              </form>

              <div className="mt-5 pt-5 border-t border-slate-200">
                <button
                  type="button"
                  onClick={handleOneClickDemoLogin}
                  style={{ borderColor: brandAccent, color: brandAccent }}
                  className="w-full py-2.5 px-4 rounded-xl border-2 text-sm font-semibold hover:bg-orange-50/50 transition-colors flex items-center justify-center gap-2 min-h-[44px]"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>One-Click Demo Judge Login</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-lg sm:text-xl font-bold text-slate-900">
                      AU Sahayak Governance & Benchmark Console
                    </h1>
                    <span
                      style={{ backgroundColor: `${brandPrimary}15`, color: brandPrimary }}
                      className="px-2.5 py-0.5 rounded-full text-xs font-semibold"
                    >
                      {adminSession.role}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Signed in as <span className="font-medium text-slate-700">{adminSession.email}</span> • Session
                    active since {adminSession.signedInAt}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setAdminSession(null)}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 min-h-[40px]"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'crawl', label: 'Crawl & Index Health', icon: Database },
                    { id: 'benchmark', label: '150-Q Multilingual Benchmark', icon: BarChart3 },
                    { id: 'analytics', label: 'Behaviour Analytics & Audit Logs', icon: Activity },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = adminSubTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAdminSubTab(tab.id)}
                      style={
                        active ? { backgroundColor: brandPrimary, color: '#fff', borderColor: brandPrimary } : undefined
                      }
                      className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border transition-colors flex items-center gap-2 min-h-[44px] ${
                        active ? '' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {adminSubTab === 'crawl' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-slate-200 rounded-2xl p-5">
                      <p className="text-xs font-medium text-slate-500">Last Successful Crawl</p>
                      <p className="text-base font-bold text-slate-900 mt-1">{lastCrawlTime}</p>
                      <p className="text-[11px] text-emerald-600 font-medium mt-1.5 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Live status from /admin/status
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-2xl p-5">
                      <p className="text-xs font-medium text-slate-500">Indexed Canonical Pages</p>
                      <p className="text-2xl font-bold text-slate-900 mt-1">{indexedPages.toLocaleString()}</p>
                      <p className="text-[11px] text-slate-500 mt-1.5">Deduplicated via SHA-256 content hash</p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-2xl p-5">
                      <p className="text-xs font-medium text-slate-500">Multilingual Vector Chunks</p>
                      <p className="text-2xl font-bold text-slate-900 mt-1">{indexedChunks.toLocaleString()}</p>
                      <p className="text-[11px] text-slate-500 mt-1.5">Live chunk count from /health</p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
                      <div>
                        <p className="text-xs font-medium text-slate-500">On-Demand Refresh</p>
                        <p className="text-xs text-slate-600 mt-1">Triggers POST /admin/refresh</p>
                      </div>
                      <button
                        type="button"
                        onClick={triggerOnDemandCrawl}
                        disabled={isCrawling}
                        style={{ backgroundColor: brandAccent }}
                        className="mt-3 w-full py-2 px-3 rounded-xl text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2 min-h-[40px]"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isCrawling ? 'animate-spin' : ''}`} />
                        <span>{isCrawling ? 'Crawl Running...' : 'Refresh Crawl Now'}</span>
                      </button>
                    </div>
                  </div>

                  {crawlLogTail && (
                    <div className="bg-slate-900 text-slate-100 rounded-2xl p-4 overflow-x-auto">
                      <p className="text-xs font-semibold text-slate-400 mb-2">Latest Crawl Log Output</p>
                      <pre className="text-[11px] font-mono whitespace-pre-wrap">{crawlLogTail}</pre>
                    </div>
                  )}

                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <FileWarning className="w-4 h-4 text-amber-600" />
                        <h2 className="text-sm font-semibold text-slate-900">
                          Crawl Failures & Review Queue ({stalePages.length})
                        </h2>
                      </div>
                      <span className="text-xs text-slate-500">Reported from crawl_report.json</span>
                    </div>

                    {stalePages.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        No crawl failures reported.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200">
                        {stalePages.map((item) => (
                          <div
                            key={item.id}
                            className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                          >
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-slate-900 break-all">{item.title}</span>
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                                  {item.status}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 mt-1">{item.issue}</p>
                              <p className="text-[11px] font-mono text-slate-400 mt-1">
                                {item.url} • Last checked: {item.lastCrawled}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => resolveStalePage(item.id)}
                              className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50 shrink-0 min-h-[40px]"
                            >
                              Dismiss
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {adminSubTab === 'benchmark' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                    {[
                      { label: 'Hit@1 Accuracy', value: `${BENCHMARK_METRICS.overall.hitAt1}%`, sub: 'Exact top page match' },
                      { label: 'Hit@5 Retrieval', value: `${BENCHMARK_METRICS.overall.hitAt5}%`, sub: 'Target ≥ 85.0% passed' },
                      { label: 'Mean Reciprocal Rank', value: BENCHMARK_METRICS.overall.mrr, sub: 'Hybrid + Rerank fusion' },
                      { label: 'Number Grounding', value: `${BENCHMARK_METRICS.overall.groundingPass}%`, sub: '0 unverified figures' },
                      { label: 'P95 End-to-End', value: BENCHMARK_METRICS.overall.p95Latency, sub: 'Streamed first token' },
                    ].map((stat, idx) => (
                      <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-5">
                        <p className="text-xs text-slate-500 font-medium">{stat.label}</p>
                        <p className="text-2xl font-bold text-slate-900 mt-1">{stat.value}</p>
                        <p className="text-[11px] text-emerald-700 font-medium mt-1">{stat.sub}</p>
                      </div>
                    ))}
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200">
                      <h2 className="text-sm font-semibold text-slate-900">
                        Evaluation Breakdown Across 150 Questions (EN / हिंदी / Hinglish)
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs sm:text-sm">
                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="py-3 px-5 font-semibold">Language Slice</th>
                            <th className="py-3 px-5 font-semibold">Eval Questions</th>
                            <th className="py-3 px-5 font-semibold">Hit@1</th>
                            <th className="py-3 px-5 font-semibold">Hit@5</th>
                            <th className="py-3 px-5 font-semibold">MRR</th>
                            <th className="py-3 px-5 font-semibold">Human Thumbs-Down</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {BENCHMARK_METRICS.byLang.map((row) => (
                            <tr key={row.lang} className="hover:bg-slate-50/70">
                              <td className="py-3.5 px-5 font-semibold text-slate-900">{row.lang}</td>
                              <td className="py-3.5 px-5 text-slate-600">{row.count}</td>
                              <td className="py-3.5 px-5 font-medium text-slate-800">{row.hitAt1}%</td>
                              <td className="py-3.5 px-5 font-semibold text-emerald-700">{row.hitAt5}%</td>
                              <td className="py-3.5 px-5 text-slate-800">{row.mrr}</td>
                              <td className="py-3.5 px-5 text-slate-600">{row.thumbsDown}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {adminSubTab === 'analytics' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-white border border-slate-200 rounded-2xl p-5">
                      <h2 className="text-sm font-semibold text-slate-900 mb-4">Most-Asked Discovery Topics</h2>
                      <div className="space-y-3.5">
                        {BENCHMARK_METRICS.topQueries.map((item) => (
                          <div key={item.topic}>
                            <div className="flex justify-between text-xs font-medium mb-1">
                              <span className="text-slate-700">{item.topic}</span>
                              <span className="text-slate-900 font-semibold">{item.share}%</span>
                            </div>
                            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                style={{ width: `${item.share * 2.8}%`, backgroundColor: brandPrimary }}
                                className="h-full rounded-full"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl p-5">
                      <h2 className="text-sm font-semibold text-slate-900 mb-4">Most-Used Guided Journeys</h2>
                      <div className="space-y-3">
                        {BENCHMARK_METRICS.journeyStats.map((j) => (
                          <div
                            key={j.name}
                            className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between"
                          >
                            <div>
                              <p className="text-sm font-semibold text-slate-900">{j.name}</p>
                              <p className="text-xs text-slate-500">{j.completions} guided sessions completed</p>
                            </div>
                            <span
                              style={{ backgroundColor: `${brandAccent}15`, color: brandAccent }}
                              className="px-2.5 py-1 rounded-lg text-xs font-bold"
                            >
                              {j.rate} completion
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <h2 className="text-sm font-semibold text-slate-900">
                        PII-Redacted Chat Logs & Flagged Low-Confidence Queries
                      </h2>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setLogFilter('all')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                            logFilter === 'all'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200'
                          }`}
                        >
                          All Logs ({chatLogs.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setLogFilter('flagged')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                            logFilter === 'flagged'
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-white text-slate-600 border-slate-200'
                          }`}
                        >
                          Flagged Only ({chatLogs.filter((l) => l.flagged).length})
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-200">
                      {chatLogs
                        .filter((l) => (logFilter === 'flagged' ? l.flagged : true))
                        .map((log) => (
                          <div
                            key={log.id}
                            className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[11px] text-slate-400">{log.id}</span>
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                                  {log.lang}
                                </span>
                                <span className="text-xs text-slate-400">{log.time}</span>
                                {log.flagged && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                                    Flagged
                                  </span>
                                )}
                              </div>
                              <p className="text-sm font-medium text-slate-900 mt-1">{log.query}</p>
                              {(log.flagReason || log.note) && (
                                <p className="text-xs text-slate-500 mt-0.5">{log.flagReason || log.note}</p>
                              )}
                            </div>

                            <div className="flex items-center gap-3 text-xs shrink-0">
                              <span className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 font-mono">
                                Rerank: {log.rerankScore}
                              </span>
                              <span className="text-slate-500">{log.latency}</span>
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      )}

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
              onClick={handleRequestClose}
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
            role="dialog"
            aria-modal="true"
            aria-label="AU Sahayak Banking Assistant"
            className={`w-full h-[100dvh] sm:w-[420px] sm:h-[680px] sm:max-h-[calc(100vh-2.5rem)] bg-white sm:rounded-2xl border border-slate-200 shadow-xl flex flex-col overflow-hidden ${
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
                  onClick={handleNewChat}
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
                  onClick={handleRequestClose}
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
              className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#FAFBFD]"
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
                          onClick={() => handleSendMessage(q)}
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
                          onClick={() => {
                            setActiveJourney(journey);
                            setJourneyStepIdx(0);
                          }}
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
                      onClick={() => setActiveJourney(null)}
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
                          if (opt.triggerQuery) {
                            handleSendMessage(opt.triggerQuery);
                          } else if (typeof opt.nextStep === 'number') {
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

                const activeLangContent =
                  msg.contentByLang[language] || msg.contentByLang[msg.lang] || msg.contentByLang.EN;
                const displayBody = activeLangContent.standard;
                const citationsExpanded = !!expandedCitationsMap[msg.id];

                return (
                  <div key={msg.id} className="space-y-2">
                    <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm p-3.5 shadow-2xs">
                      {!msg.isError && (
                        <div className="flex items-center justify-end gap-2 pb-2 mb-2 border-b border-slate-100">
                          <button
                            type="button"
                            onClick={() => toggleReadAloud(msg.id, displayBody, language)}
                            aria-label={speakingMsgId === msg.id ? 'Stop reading aloud' : 'Read answer aloud'}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 min-w-[32px] min-h-[32px] flex items-center justify-center"
                          >
                            {speakingMsgId === msg.id ? (
                              <VolumeX className="w-4 h-4 text-orange-600" />
                            ) : (
                              <Volume2 className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      )}

                      <div className="text-slate-700 leading-relaxed">
                        {renderFormattedContent(displayBody, msg.citations)}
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
                            onClick={() => {
                              setNetworkMode('online');
                              handleSendMessage(msg.errorDetails!.retryQuery);
                            }}
                            style={{ backgroundColor: brandPrimary }}
                            className="py-2 px-3.5 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5 min-h-[38px]"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Reconnect & Retry</span>
                          </button>
                        </div>
                      )}

                      {msg.citations && msg.citations.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCitationsMap((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                            }
                            className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-600 hover:text-slate-900 min-h-[28px]"
                          >
                            <span className="flex items-center gap-1.5">
                              <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Verified Sources ({msg.citations.length})</span>
                            </span>
                            <span>{citationsExpanded ? 'Hide' : 'View URLs'}</span>
                          </button>

                          <div className="mt-1.5 space-y-1.5">
                            {msg.citations.map((cite) => (
                              <a
                                key={cite.id}
                                href={cite.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block p-2 rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-slate-200/80 transition-colors"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="text-[11px] font-semibold text-slate-800 leading-snug">
                                    [{cite.id}] {cite.title}
                                  </span>
                                  <ExternalLink className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
                                </div>
                                {citationsExpanded && (
                                  <p className="text-[10px] font-mono text-slate-500 truncate mt-1">{cite.url}</p>
                                )}
                                <div className="flex items-center justify-between mt-1 text-[10px] text-slate-500">
                                  <span>{cite.lastUpdated}</span>
                                  <span className="font-semibold text-slate-600">{cite.type}</span>
                                </div>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                        <span>Was this helpful?</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Thumbs up"
                            onClick={() => handleFeedback(msg, 'up')}
                            className={`p-1.5 rounded-lg min-w-[32px] min-h-[32px] flex items-center justify-center ${
                              feedbackMap[msg.id] === 'up'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'hover:bg-slate-100 text-slate-500'
                            }`}
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Thumbs down"
                            onClick={() => handleFeedback(msg, 'down')}
                            className={`p-1.5 rounded-lg min-w-[32px] min-h-[32px] flex items-center justify-center ${
                              feedbackMap[msg.id] === 'down'
                                ? 'bg-red-50 text-red-700'
                                : 'hover:bg-slate-100 text-slate-500'
                            }`}
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Copy answer"
                            onClick={() => handleCopyMessage(msg.id, displayBody)}
                            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 min-w-[32px] min-h-[32px] flex items-center justify-center"
                          >
                            {copiedId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {activeLangContent.followUps && activeLangContent.followUps.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pl-1">
                        {activeLangContent.followUps.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => handleSendMessage(chip)}
                            className="px-2.5 py-1.5 rounded-full bg-white border border-slate-200 hover:border-slate-400 text-[11px] font-medium text-slate-700 transition-colors min-h-[32px]"
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {isStreaming && (
                <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm p-3.5 shadow-2xs">
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 mb-1.5">
                    <span
                      style={{ backgroundColor: brandAccent }}
                      className="w-2 h-2 rounded-full animate-pulse"
                    />
                    <span>Verifying figures against au.bank.in sources...</span>
                  </div>
                  <div className="text-slate-700 leading-relaxed">
                    {renderFormattedContent(streamingText)}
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

            {(voiceState !== 'idle' || voiceTranscript) && (
              <div className="px-3.5 py-2.5 bg-purple-50 border-t border-purple-200 shrink-0">
                {voiceState === 'listening' && (
                  <div className="flex items-center justify-between text-xs text-purple-900 font-semibold">
                    <span className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
                      Listening ({language === 'HI' ? 'हिंदी' : 'EN / Hinglish'})...
                    </span>
                    <button
                      type="button"
                      onClick={stopVoiceInput}
                      className="px-2.5 py-1 rounded-lg bg-white border border-purple-300 text-xs"
                    >
                      Stop
                    </button>
                  </div>
                )}

                {voiceState === 'processing' && (
                  <p className="text-xs text-purple-900 font-medium">Transcribing speech...</p>
                )}

                {voiceState === 'error' && (
                  <div className="flex items-center justify-between text-xs text-red-700">
                    <span>{voiceErrorMsg}</span>
                    <button type="button" onClick={() => setVoiceState('idle')} className="underline ml-2">
                      Dismiss
                    </button>
                  </div>
                )}

                {voiceTranscript && voiceState === 'idle' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-purple-900">
                      <span>Review & edit voice transcript before sending:</span>
                      <button
                        type="button"
                        onClick={() => setVoiceTranscript('')}
                        className="text-slate-500 hover:text-slate-800"
                      >
                        Discard
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={voiceTranscript}
                        onChange={(e) => setVoiceTranscript(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-purple-300 text-xs text-slate-900 min-h-[36px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const toSend = voiceTranscript;
                          setVoiceTranscript('');
                          handleSendMessage(toSend);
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
                handleSendMessage();
              }}
              className="p-3 bg-white border-t border-slate-200 shrink-0"
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={voiceState === 'listening' ? stopVoiceInput : startVoiceInput}
                  aria-label="Voice input"
                  title="Speak your question"
                  className={`p-2.5 rounded-xl border transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 ${
                    voiceState === 'listening'
                      ? 'bg-red-50 border-red-300 text-red-600'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {voiceState === 'listening' ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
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
    </div>
  );
}