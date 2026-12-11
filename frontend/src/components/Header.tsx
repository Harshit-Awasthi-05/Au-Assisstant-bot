import {
  ChevronDown,
  Globe,
  Lock,
  Mic,
  Phone,
  Search,
  Sliders,
} from 'lucide-react';
import { TONE_GUIDELINES } from '../constants';
import type { LanguageCode, NetworkMode, PortalView } from '../types';

interface HeaderProps {
  brandPrimary: string;
  activePortal: PortalView;
  setActivePortal: (portal: PortalView) => void;
  activeSegment: string;
  setActiveSegment: (segment: string) => void;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  configDrawerOpen: boolean;
  setConfigDrawerOpen: (open: boolean) => void;
  networkMode: NetworkMode;
  hasAdminSession: boolean;
  headerSearch: string;
  setHeaderSearch: (value: string) => void;
  onAskQuestion: (query: string) => void;
  onStartVoiceSearch: () => void;
}

const NAV_ITEMS = [
  { label: 'Accounts', query: 'Documents to open a savings account?' },
  { label: 'AU 0101', query: 'Compare AU Royale vs Digital Savings' },
  { label: 'Cards', query: 'Schedule of charges for Savings Account' },
  { label: 'Loans', query: 'What is EBLR?' },
  { label: 'Investments', query: 'Senior citizen FD interest rates?' },
  { label: 'Insurance', query: 'AU Bank insurance products' },
  { label: 'Payments', query: 'NEFT RTGS IMPS charges' },
  { label: 'Offers', query: 'AU Royale benefits' },
  { label: 'Support', query: 'My debit card is blocked' },
];

export function Header({
  brandPrimary,
  activePortal,
  setActivePortal,
  activeSegment,
  setActiveSegment,
  language,
  setLanguage,
  configDrawerOpen,
  setConfigDrawerOpen,
  networkMode,
  hasAdminSession,
  headerSearch,
  setHeaderSearch,
  onAskQuestion,
  onStartVoiceSearch,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 shadow-xs">
      <div style={{ backgroundColor: brandPrimary }} className="text-white text-base">
        <div className="max-w-[1550px] mx-auto px-4 sm:px-6 h-12 flex items-center justify-between gap-4">
          <div className="flex items-center gap-1">
            {['Personal', 'Business', 'NRI', 'Premium'].map((seg) => (
              <button
                key={seg}
                type="button"
                onClick={() => {
                  setActiveSegment(seg);
                  setActivePortal('customer');
                }}
                className={`px-6 h-12 font-normal transition-colors ${
                  activeSegment === seg && activePortal === 'customer'
                    ? 'bg-white text-slate-900 font-medium'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                {seg}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden lg:flex items-center gap-8 text-white/85">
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

            {activePortal === 'customer' && (
              <button
                type="button"
                onClick={() => setConfigDrawerOpen(!configDrawerOpen)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-colors ${
                  configDrawerOpen
                    ? 'bg-white text-slate-900'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <Sliders className="w-3 h-3" />
                <span className="hidden sm:inline">Sandbox</span>
                {networkMode !== 'online' && <span className="w-1.5 h-1.5 rounded-full bg-amber-300" />}
              </button>
            )}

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
              {hasAdminSession && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white border-b border-slate-200">
        <div className="max-w-[1550px] mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <button
              type="button"
              onClick={() => setActivePortal('customer')}
              style={{ backgroundColor: brandPrimary }}
              className="px-3 py-2 rounded-lg flex items-center gap-2.5 text-white shrink-0"
            >
              <span className="w-9 h-9 rounded-full bg-[#C8501F] flex items-center justify-center font-bold text-sm">
                AU
              </span>
              <span className="text-[11px] leading-tight text-left font-semibold uppercase tracking-wide hidden sm:block">
                AU Small
                <br />
                Finance Bank
              </span>
            </button>

            <nav
              aria-label="Banking Products"
              className="hidden xl:flex items-center gap-5 2xl:gap-7 text-base font-normal text-slate-800"
            >
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setActivePortal('customer');
                    onAskQuestion(item.query);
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
                onAskQuestion(headerSearch.trim());
                setHeaderSearch('');
              }}
              className="hidden md:flex items-center bg-slate-100 rounded-xl px-4 py-3 w-56 xl:w-64 2xl:w-96"
            >
              <Search className="w-5 h-5 text-slate-400 mr-2.5 shrink-0" />
              <input
                type="text"
                value={headerSearch}
                onChange={(e) => setHeaderSearch(e.target.value)}
                placeholder="Search or ask AU Sahayak"
                className="bg-transparent text-base text-slate-800 placeholder:text-slate-400 focus:outline-none w-full"
              />
              <button
                type="button"
                onClick={onStartVoiceSearch}
                aria-label="Voice search"
                className="text-slate-500 hover:text-slate-800 ml-1"
              >
                <Mic className="w-4 h-4" />
              </button>
            </form>

            <a
              href={TONE_GUIDELINES.officialLinks.login}
              target="_blank"
              rel="noopener noreferrer"
              className="px-7 py-3 rounded-full bg-[#C8501F] hover:bg-[#b04419] text-white text-base font-semibold flex items-center gap-1.5 transition-colors"
            >
              <span>Login</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </header>
  );
}
