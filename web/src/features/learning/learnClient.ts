import { ApiError, apiFetch, authenticatedRawFetch } from '../account/authClient';
import type {
  ChatCitation,
  ChatMutationEvent,
  CreateLearnSessionInput,
  LearnEventKind,
  LearnQuizReadyEvent,
  LearnSessionDetail,
  LearnSessionSummary,
} from '../../types/atrium';

export interface LearnStreamCallbacks {
  signal?: AbortSignal;
  onLearnState?: (session: LearnSessionDetail) => void;
  onQuizReady?: (quiz: LearnQuizReadyEvent) => void;
  onStatus?: (message: string) => void;
  onReasoning?: (text: string) => void;
  onDelta: (text: string) => void;
  onCitations?: (citations: ChatCitation[]) => void;
  onMutation?: (mutation: ChatMutationEvent) => void;
  onError?: (message: string) => void;
  onDone?: () => void;
}

export interface StreamLearnTurnOptions extends LearnStreamCallbacks {
  message: string;
  pageIndex?: number | null;
  eventKind?: LearnEventKind | null;
  modelId?: string | null;
  attachmentIds?: string[];
  enableWebSearch?: boolean;
  advanceToPageIndex?: number | null;
}

export interface StreamLearnQuizResultOptions extends LearnStreamCallbacks {
  quizId: string;
  attemptId: string;
  modelId?: string | null;
  enableWebSearch?: boolean;
}

type LearnSseEvent =
  | { type: 'learn_state'; session: LearnSessionDetail }
  | ({ type: 'learn_quiz_ready' } & LearnQuizReadyEvent)
  | { type: 'status'; message: string }
  | { type: 'reasoning'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'citations'; citations: ChatCitation[] }
  | ({ type: 'mutation' } & ChatMutationEvent)
  | { type: 'error'; message: string }
  | { type: 'done' };

export async function listLearnSessions(params?: {
  stage?: string;
  courseId?: string;
  activityItemId?: string;
  curriculumId?: string;
  topicId?: string;
}): Promise<LearnSessionSummary[]> {
  const search = new URLSearchParams();
  if (params?.stage) search.set('stage', params.stage);
  if (params?.courseId) search.set('courseId', params.courseId);
  if (params?.activityItemId) search.set('activityItemId', params.activityItemId);
  if (params?.curriculumId) search.set('curriculumId', params.curriculumId);
  if (params?.topicId) search.set('topicId', params.topicId);
  const query = search.toString();
  return apiFetch<LearnSessionSummary[]>(
    `/api/learn/sessions${query ? `?${query}` : ''}`,
    { method: 'GET' },
  );
}

export async function getLearnSession(id: string): Promise<LearnSessionDetail> {
  return apiFetch<LearnSessionDetail>(
    `/api/learn/sessions/${encodeURIComponent(id)}`,
    { method: 'GET' },
  );
}

export async function createLearnSession(
  input: CreateLearnSessionInput,
): Promise<LearnSessionDetail> {
  return apiFetch<LearnSessionDetail>('/api/learn/sessions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function setLearnSessionPage(
  id: string,
  pageIndex: number,
): Promise<LearnSessionDetail> {
  return apiFetch<LearnSessionDetail>(
    `/api/learn/sessions/${encodeURIComponent(id)}/page`,
    {
      method: 'PATCH',
      body: JSON.stringify({ pageIndex }),
    },
  );
}

export async function deleteLearnSession(
  id: string,
  options: { removeGraphLinks?: boolean } = {},
): Promise<void> {
  const query = options.removeGraphLinks ? '?removeGraphLinks=true' : '';
  await apiFetch<void>(
    `/api/learn/sessions/${encodeURIComponent(id)}${query}`,
    { method: 'DELETE' },
  );
}

async function consumeLearnSseStream(
  response: Response,
  callbacks: LearnStreamCallbacks,
): Promise<void> {
  if (!response.ok) {
    let message = `Learn request failed (${response.status}).`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // Ignore non-JSON error
    }
    throw new ApiError(response.status, message);
  }

  if (!response.body) {
    throw new ApiError(500, 'Streaming response body was unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;

        let evt: LearnSseEvent;
        try {
          evt = JSON.parse(payload) as LearnSseEvent;
        } catch {
          continue;
        }

        switch (evt.type) {
          case 'learn_state':
            callbacks.onLearnState?.(evt.session);
            break;
          case 'learn_quiz_ready':
            callbacks.onQuizReady?.({
              quizId: evt.quizId,
              purpose: evt.purpose,
              title: evt.title,
            });
            break;
          case 'status':
            callbacks.onStatus?.(evt.message);
            break;
          case 'reasoning':
            callbacks.onReasoning?.(evt.text);
            break;
          case 'delta':
            callbacks.onDelta(evt.text);
            break;
          case 'citations':
            callbacks.onCitations?.(evt.citations);
            break;
          case 'mutation':
            callbacks.onMutation?.({
              domain: evt.domain,
              id: evt.id,
              title: evt.title,
            });
            break;
          case 'error':
            callbacks.onError?.(evt.message);
            break;
          case 'done':
            callbacks.onDone?.();
            break;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function streamLearnTurn(
  sessionId: string,
  options: StreamLearnTurnOptions,
): Promise<void> {
  const response = await authenticatedRawFetch(
    `/api/learn/sessions/${encodeURIComponent(sessionId)}/stream`,
    {
      method: 'POST',
      body: JSON.stringify({
        message: options.message,
        pageIndex: options.pageIndex ?? null,
        eventKind: options.eventKind ?? null,
        modelId: options.modelId ?? null,
        attachmentIds:
          options.attachmentIds && options.attachmentIds.length > 0
            ? options.attachmentIds
            : null,
        enableWebSearch: options.enableWebSearch ?? true,
        advanceToPageIndex: options.advanceToPageIndex ?? null,
      }),
      signal: options.signal,
    },
  );

  await consumeLearnSseStream(response, options);
}

export async function streamLearnQuizResult(
  sessionId: string,
  options: StreamLearnQuizResultOptions,
): Promise<void> {
  const response = await authenticatedRawFetch(
    `/api/learn/sessions/${encodeURIComponent(sessionId)}/quiz-result`,
    {
      method: 'POST',
      body: JSON.stringify({
        quizId: options.quizId,
        attemptId: options.attemptId,
        modelId: options.modelId ?? null,
        enableWebSearch: options.enableWebSearch ?? true,
      }),
      signal: options.signal,
    },
  );

  await consumeLearnSseStream(response, options);
}
