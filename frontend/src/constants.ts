import type { ChatLogItem, GuidedJourney, LanguageCode } from './types';

export const API_BASE = '';
export const SHOW_SOURCES = true;
export const MAX_CHARS = 500;
// Demo-only admin key. Vite inlines VITE_* values into the client bundle, so it is only
// read in dev (`vite`); production builds get '' (the dead branch is removed by the
// minifier). The deployed backend's ADMIN_API_KEY must never be set as VITE_DEMO_ADMIN_KEY.
export const DEMO_ADMIN_KEY: string = import.meta.env.DEV
  ? (import.meta.env.VITE_DEMO_ADMIN_KEY ?? '')
  : '';

// Citation links must point at official AU Bank origins (exact host or a subdomain).
// Extend this list only with domains you control; check crawler/urls.py for the crawl scope.
export const OFFICIAL_CITATION_HOSTS = ['au.bank.in'];

export const TONE_GUIDELINES = {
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

export const SUGGESTED_QUESTIONS: Record<LanguageCode, string[]> = {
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

export const GUIDED_JOURNEYS: Record<string, GuidedJourney> = {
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
          {
            label: 'Instant Video KYC (From Home)',
            buildQuery: (account) =>
              `What are the documents and eligibility to open ${account || 'an AU Savings Account'} via Instant Video KYC?`,
          },
          {
            label: 'Visit Nearest AU Bank Branch',
            buildQuery: (account) =>
              `What are the documents and eligibility to open ${account || 'an AU Savings Account'} at an AU Bank branch?`,
          },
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
          {
            label: 'Minimum Balance (AMB) Rules',
            triggerQuery: 'What are the Minimum Balance (AMB) rules and non-maintenance charges for AU Savings Accounts?',
          },
          {
            label: 'ATM & Debit Card Annual Fees',
            triggerQuery: 'What are the ATM transaction limits and debit card annual fees for AU Savings Accounts?',
          },
          {
            label: 'NEFT / RTGS / IMPS Transfer Fees',
            triggerQuery: 'What are the NEFT, RTGS, and IMPS transfer charges for AU Savings Accounts?',
          },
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
          {
            label: 'Block Lost / Stolen Debit Card',
            triggerQuery: 'My debit card is lost or stolen—how do I block it immediately?',
          },
          {
            label: 'Failed UPI / ATM Transaction',
            triggerQuery: 'My UPI or ATM transaction failed and money was debited—what should I do?',
          },
          {
            label: 'Raise a Formal Complaint',
            triggerQuery: 'How do I raise a formal complaint or grievance with AU Bank?',
          },
        ],
      },
    ],
  },
};

export const INITIAL_CHAT_LOGS: ChatLogItem[] = [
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

export const BENCHMARK_METRICS = {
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
