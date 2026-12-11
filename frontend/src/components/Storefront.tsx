import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  CreditCard,
  FileCheck2,
  FileText,
  Globe,
  Landmark,
  MessageSquare,
  Percent,
  ShieldCheck,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { GUIDED_JOURNEYS } from '../constants';
import type { GuidedJourney, NetworkMode, WidgetPlacement } from '../types';

interface StorefrontProps {
  brandPrimary: string;
  setBrandPrimary: (color: string) => void;
  brandAccent: string;
  setBrandAccent: (color: string) => void;
  configDrawerOpen: boolean;
  setConfigDrawerOpen: (open: boolean) => void;
  widgetPlacement: WidgetPlacement;
  setWidgetPlacement: (placement: WidgetPlacement) => void;
  networkMode: NetworkMode;
  setNetworkMode: (mode: NetworkMode) => void;
  onAskQuestion: (query: string) => void;
  onStartJourney: (journey: GuidedJourney) => void;
}

const SAFEGUARDS = [
  {
    icon: FileCheck2,
    title: 'Official Source Citations',
    desc: 'Direct links to au.bank.in product pages & PDF rate cards',
  },
  {
    icon: Globe,
    title: 'Multilingual Understanding',
    desc: 'Seamless English, हिंदी & Hinglish auto-detection',
  },
  {
    icon: ShieldCheck,
    title: 'Client-Side PII Shield',
    desc: 'Masks card numbers, 12-digit IDs & OTPs before send',
  },
];

const FEATURED_PRODUCTS = [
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
];

export function Storefront({
  brandPrimary,
  setBrandPrimary,
  brandAccent,
  setBrandAccent,
  configDrawerOpen,
  setConfigDrawerOpen,
  widgetPlacement,
  setWidgetPlacement,
  networkMode,
  setNetworkMode,
  onAskQuestion,
  onStartJourney,
}: StorefrontProps) {
  const quickActions = [
    {
      label: 'Open Savings',
      sublabel: 'Account',
      icon: Landmark,
      action: () => onStartJourney(GUIDED_JOURNEYS.open_account),
    },
    {
      label: 'Make EMI',
      sublabel: 'Payments',
      icon: FileText,
      action: () => onAskQuestion('Schedule of charges for Savings Account'),
    },
    {
      label: 'Get Credit',
      sublabel: 'Card',
      icon: CreditCard,
      action: () => onAskQuestion('Compare AU Royale vs Digital Savings'),
    },
    {
      label: 'Raise a',
      sublabel: 'Complaint',
      icon: AlertTriangle,
      action: () => onStartJourney(GUIDED_JOURNEYS.something_wrong),
    },
  ];

  return (
    <main className="flex-1 max-w-[1550px] w-full mx-auto px-4 sm:px-6 py-8">
      {configDrawerOpen && (
        <div className="mb-6 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4" style={{ color: brandPrimary }} />
              <span className="text-xs sm:text-sm font-semibold text-slate-800">
                Widget Configurator & Embed Sandbox
              </span>
            </div>
            <button
              type="button"
              onClick={() => setConfigDrawerOpen(false)}
              aria-label="Close sandbox configurator"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-5 py-4 grid grid-cols-1 md:grid-cols-3 gap-5">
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
        </div>
      )}

      <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 mb-8 relative overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7">
            <div
              style={{ backgroundColor: `${brandPrimary}10`, color: brandPrimary }}
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold mb-4"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Badlaav Humse Hai • Retail Banking Discovery</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-tight">
              Banking clarity in English, हिंदी & Hinglish, backed by verified sources.
            </h1>
            <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
              Explore AU Fixed Deposit rates, Savings Account tariffs, Video KYC onboarding, and card privileges. Every
              figure answered by <strong className="text-slate-900">AU Sahayak</strong> is grounded in official{' '}
              <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">au.bank.in</span> pages and PDF
              rate cards.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onAskQuestion('Senior citizen FD interest rates?')}
                style={{ backgroundColor: brandPrimary }}
                className="px-4 py-2.5 rounded-xl text-white text-sm font-medium hover:opacity-95 transition-opacity flex items-center gap-2 min-h-[44px]"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Ask About Senior Citizen FD Rates</span>
              </button>
              <button
                type="button"
                onClick={() => onStartJourney(GUIDED_JOURNEYS.open_account)}
                className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors flex items-center gap-2 min-h-[44px]"
              >
                <span>Start Account Opening Guide</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-[#FAF8FC] border border-slate-200/90 p-5 space-y-3.5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200/80">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Verified Banking Safeguards
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Live RAG
                </span>
              </div>

              {SAFEGUARDS.map((feat) => {
                const Icon = feat.icon;
                return (
                  <div key={feat.title} className="flex items-start gap-3">
                    <div
                      style={{ backgroundColor: `${brandPrimary}12`, color: brandPrimary }}
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{feat.title}</p>
                      <p className="text-[11px] text-slate-600 leading-snug mt-0.5">{feat.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section aria-label="Quick Actions" className="mb-8">
        <div className="flex flex-wrap items-start justify-center gap-6 sm:gap-12 py-2">
          {quickActions.map((item) => {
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
        {FEATURED_PRODUCTS.map((card, i) => {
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
                onClick={() => onAskQuestion(card.query)}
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
  );
}
