export interface BackendSource {
  id: number;
  title: string;
  section?: string;
  url: string;
  citation_url?: string;
  page?: number | null;
}

export interface StreamEventPayload {
  type?: string;
  message_id?: string;
  status?: string;
  intent?: string;
  language?: string;
  text?: string;
  token?: string;
  delta?: string;
  content?: string;
  answer?: string;
  sources?: BackendSource[];
  followups?: string[];
  timings?: Record<string, number>;
}

export interface StreamCallbacks {
  onMeta?: (data: StreamEventPayload) => void;
  onToken?: (text: string) => void;
  onSources?: (sources: BackendSource[]) => void;
  onFollowups?: (followups: string[]) => void;
  onDone?: (data: StreamEventPayload) => void;
}

export interface HealthResponse {
  status: string;
  index?: {
    model: string;
    dims: number;
    chunks: number;
    updated_at: string;
  };
}

export interface AdminFailure {
  url: string;
  error: string;
}

export interface AdminStatusResponse {
  running: boolean;
  last_full: boolean;
  last_exit_code: number | null;
  report: {
    pages_crawled?: number;
    finished_at?: string;
    [key: string]: unknown;
  };
  failures: AdminFailure[];
  log_tail: string;
}

export interface AdminRefreshResponse {
  started: boolean;
  message: string;
}

interface HttpError extends Error {
  status?: number;
}

function dispatchSseFrame(frame: string, callbacks: StreamCallbacks) {
  const lines = frame.split(/\r?\n/);
  let eventType = '';
  let dataStr = '';

  for (const line of lines) {
    if (line.startsWith('event:')) {
      eventType = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataStr += line.slice(5).trim();
    }
  }

  if (!dataStr) return;

  const payload: StreamEventPayload = JSON.parse(dataStr);
  const type = eventType || payload.type;

  if (type === 'meta') {
    callbacks.onMeta?.(payload);
  } else if (type === 'token') {
    const chunk = payload.text ?? payload.token ?? payload.delta ?? payload.content ?? '';
    if (chunk) {
      callbacks.onToken?.(chunk);
    }
  } else if (type === 'sources') {
    callbacks.onSources?.(payload.sources ?? []);
  } else if (type === 'followups') {
    callbacks.onFollowups?.(payload.followups ?? []);
  } else if (type === 'done') {
    callbacks.onDone?.(payload);
  }
}

export async function streamChat(
  baseUrl: string,
  message: string,
  sessionId: string,
  callbacks: StreamCallbacks
): Promise<void> {
  const response = await fetch(`${baseUrl}/v1/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, session_id: sessionId }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    const error: HttpError = new Error(errorText || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Streaming is not supported by this browser.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      dispatchSseFrame(frame, callbacks);
    }
  }

  if (buffer.trim()) {
    dispatchSseFrame(buffer, callbacks);
  }
}

export async function sendFeedback(
  baseUrl: string,
  messageId: string,
  rating: 'up' | 'down',
  comment?: string
): Promise<{ ok: boolean }> {
  const response = await fetch(`${baseUrl}/v1/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message_id: messageId, rating, comment }),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

export async function resetSession(
  baseUrl: string,
  sessionId: string
): Promise<{ ok: boolean }> {
  const response = await fetch(`${baseUrl}/v1/session/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: sessionId }),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

export async function fetchHealth(baseUrl: string): Promise<HealthResponse> {
  const response = await fetch(`${baseUrl}/health`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

export async function fetchAdminStatus(
  baseUrl: string,
  adminKey: string
): Promise<AdminStatusResponse> {
  const response = await fetch(`${baseUrl}/admin/status`, {
    headers: { 'X-Admin-Key': adminKey },
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: `HTTP ${response.status}` }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function triggerAdminRefresh(
  baseUrl: string,
  adminKey: string,
  full = false
): Promise<AdminRefreshResponse> {
  const response = await fetch(`${baseUrl}/admin/refresh`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Key': adminKey,
    },
    body: JSON.stringify({ full }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: `HTTP ${response.status}` }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}