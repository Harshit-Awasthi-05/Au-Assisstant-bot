import { useState, useEffect, useRef, type FormEvent } from 'react';
import {
  fetchAdminStatus,
  fetchHealth,
  triggerAdminRefresh,
  type AdminStatusResponse,
} from '../api';
import { API_BASE, DEMO_ADMIN_KEY } from '../constants';
import type { AdminSession, AdminTab, StalePageItem } from '../types';

export function useAdmin() {
  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);
  const [loginEmail, setLoginEmail] = useState('admin@aubank.in');
  const [loginKey, setLoginKey] = useState('');
  const [loginRole, setLoginRole] = useState('RAG Ops Engineer');
  const [loginError, setLoginError] = useState('');
  const [adminActionError, setAdminActionError] = useState('');

  const [adminSubTab, setAdminSubTab] = useState<AdminTab>('crawl');
  // Backend's running state (last value the server reported).
  const [isCrawling, setIsCrawling] = useState(false);
  // Separate from isCrawling: true when polling gave up, so the UI is no longer
  // tracking a crawl that may still be running on the server.
  const [statusTrackingLost, setStatusTrackingLost] = useState(false);
  const [lastCrawlTime, setLastCrawlTime] = useState('Not loaded yet');
  const [indexedPages, setIndexedPages] = useState(0);
  const [indexedChunks, setIndexedChunks] = useState(0);
  const [crawlLogTail, setCrawlLogTail] = useState('');
  const [stalePages, setStalePages] = useState<StalePageItem[]>([]);
  const [logFilter, setLogFilter] = useState<'all' | 'flagged'>('all');

  const pollTimerRef = useRef<number | null>(null);
  const pollActiveRef = useRef(false);
  const pollFailureCountRef = useRef(0);

  const stopCrawlPolling = () => {
    pollActiveRef.current = false;
    pollFailureCountRef.current = 0;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopCrawlPolling();
    };
  }, []);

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
    if (typeof healthData?.index?.chunks === 'number') {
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

  const scheduleCrawlPoll = (apiKey: string) => {
    if (pollActiveRef.current) return;
    pollActiveRef.current = true;
    pollFailureCountRef.current = 0;
    setStatusTrackingLost(false);

    const runPoll = async () => {
      if (!pollActiveRef.current) return;
      try {
        const data = await loadAdminData(apiKey);
        pollFailureCountRef.current = 0;
        setAdminActionError('');
        if (!data.running) {
          stopCrawlPolling();
          return;
        }
      } catch (err: unknown) {
        pollFailureCountRef.current += 1;
        const error = err as { message?: string };
        if (pollFailureCountRef.current >= 5) {
          // Stop polling but do NOT touch isCrawling: the server may still be running.
          // The UI offers "Retry status check" via statusTrackingLost / retryCrawlStatus.
          setAdminActionError(
            error?.message || 'Lost connection while tracking crawl status. Click Retry status check to try again.'
          );
          stopCrawlPolling();
          setStatusTrackingLost(true);
          return;
        }
        setAdminActionError('Temporary status check error—retrying crawl progress...');
      }

      if (pollActiveRef.current) {
        pollTimerRef.current = window.setTimeout(runPoll, 3000);
      }
    };

    pollTimerRef.current = window.setTimeout(runPoll, 3000);
  };

  const handleAdminSignIn = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoginError('');
    setAdminActionError('');
    if (!loginEmail.trim().includes('@')) {
      setLoginError('Please enter a valid AU Bank staff email address.');
      return;
    }
    const key = loginKey.trim();
    try {
      const statusData = await loadAdminData(key);
      setAdminSession({
        email: loginEmail.trim(),
        role: loginRole,
        apiKey: key,
        signedInAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
      setStatusTrackingLost(false);
      if (statusData.running) {
        scheduleCrawlPoll(key);
      }
    } catch (err: unknown) {
      const error = err as { message?: string };
      setLoginError(error?.message || 'Authentication failed.');
    }
  };

  const handleOneClickDemoLogin = async () => {
    if (!DEMO_ADMIN_KEY) return;
    setLoginError('');
    setAdminActionError('');
    try {
      const statusData = await loadAdminData(DEMO_ADMIN_KEY);
      setAdminSession({
        email: 'judge.panel@aubank.in',
        role: 'Hackathon Judge',
        apiKey: DEMO_ADMIN_KEY,
        signedInAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
      setStatusTrackingLost(false);
      if (statusData.running) {
        scheduleCrawlPoll(DEMO_ADMIN_KEY);
      }
    } catch (err: unknown) {
      const error = err as { message?: string };
      setLoginError(error?.message || 'Demo login key did not match the backend ADMIN_API_KEY.');
    }
  };

  const handleAdminSignOut = () => {
    stopCrawlPolling();
    setStatusTrackingLost(false);
    setAdminActionError('');
    setAdminSession(null);
    setLoginKey('');
  };

  const triggerOnDemandCrawl = async () => {
    if (isCrawling || !adminSession?.apiKey) return;
    setAdminActionError('');
    setStatusTrackingLost(false);
    setIsCrawling(true);
    try {
      await triggerAdminRefresh(API_BASE, adminSession.apiKey, false);
      scheduleCrawlPoll(adminSession.apiKey);
    } catch (err: unknown) {
      const error = err as { message?: string };
      setIsCrawling(false);
      setAdminActionError(error?.message || 'Could not start crawl refresh.');
    }
  };

  // Re-check the backend after polling gave up. Refreshes isCrawling from the server
  // and resumes polling only if the crawl is still running.
  const retryCrawlStatus = async () => {
    const key = adminSession?.apiKey;
    if (!key) return;
    setAdminActionError('');
    try {
      const data = await loadAdminData(key);
      setStatusTrackingLost(false);
      if (data.running) {
        scheduleCrawlPoll(key);
      }
    } catch (err: unknown) {
      const error = err as { message?: string };
      setAdminActionError(error?.message || 'Could not reach the crawl status endpoint. Please try again.');
    }
  };

  const resolveStalePage = (id: string) => {
    setStalePages((prev) => prev.filter((item) => item.id !== id));
  };

  return {
    adminSession,
    loginEmail,
    setLoginEmail,
    loginKey,
    setLoginKey,
    loginRole,
    setLoginRole,
    loginError,
    adminActionError,
    setAdminActionError,
    adminSubTab,
    setAdminSubTab,
    isCrawling,
    statusTrackingLost,
    lastCrawlTime,
    indexedPages,
    indexedChunks,
    crawlLogTail,
    stalePages,
    logFilter,
    setLogFilter,
    handleAdminSignIn,
    handleOneClickDemoLogin,
    handleAdminSignOut,
    triggerOnDemandCrawl,
    retryCrawlStatus,
    resolveStalePage,
  };
}