export type LanguageCode = 'EN' | 'HI' | 'Hinglish';
export type PortalView = 'customer' | 'admin';
export type ChatWindowState = 'closed' | 'minimized' | 'open';
export type NetworkMode = 'online' | 'offline' | 'timeout' | 'ratelimit';
export type WidgetPlacement = 'bottom-left' | 'bottom-right';
export type VoiceState = 'idle' | 'listening' | 'processing' | 'error';
export type AdminTab = 'crawl' | 'benchmark' | 'analytics';

export interface CitationItem {
  id: number;
  title: string;
  url: string;
  lastUpdated: string;
  type: string;
}

export interface LocalizedContent {
  standard: string;
  simple: string;
  followUps: string[];
}

export interface ErrorDetails {
  title: string;
  body: string;
  retryQuery: string;
}

export interface UserMessage {
  id: string;
  role: 'user';
  text: string;
  timestamp: string;
}

export interface AssistantMessage {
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

export type ChatMessage = UserMessage | AssistantMessage;

export interface JourneyOption {
  label: string;
  nextStep?: number;
  triggerQuery?: string;
  buildQuery?: (selection: string) => string;
}

export interface JourneyStep {
  question: string;
  options: JourneyOption[];
}

export interface GuidedJourney {
  id: string;
  title: string;
  subtitle: string;
  steps: JourneyStep[];
}

export interface AdminSession {
  email: string;
  role: string;
  apiKey: string;
  signedInAt: string;
}

export interface StalePageItem {
  id: string;
  title: string;
  url: string;
  issue: string;
  lastCrawled: string;
  status: string;
}

export interface ChatLogItem {
  id: string;
  time: string;
  lang: LanguageCode;
  query: string;
  rerankScore: number | null;
  latency: string;
  verified: boolean;
  feedback: 'up' | 'down' | null;
  flagged: boolean;
  flagReason?: string;
  note?: string;
}

export interface BrowserSpeechRecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

export interface BrowserSpeechRecognition {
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
