import type {
  NoteSketch,
  TranscribeHandwritingResponse,
} from '../../types/atrium';
import { apiFetch } from '../account/authClient';

export async function createNoteSketch(input: {
  noteId?: string | null;
  learnSessionId?: string | null;
  title?: string | null;
  strokeJson: string;
  previewPngBase64?: string | null;
  pageCount?: number;
}): Promise<NoteSketch> {
  return apiFetch<NoteSketch>('/api/notes/sketches', {
    method: 'POST',
    body: JSON.stringify({
      noteId: input.noteId ?? null,
      learnSessionId: input.learnSessionId ?? null,
      title: input.title ?? null,
      strokeJson: input.strokeJson,
      previewPngBase64: input.previewPngBase64 ?? null,
      pageCount: input.pageCount ?? 1,
    }),
  });
}

export async function getNoteSketch(id: string): Promise<NoteSketch> {
  return apiFetch<NoteSketch>(
    `/api/notes/sketches/${encodeURIComponent(id)}`,
    { method: 'GET' },
  );
}

export async function updateNoteSketch(
  id: string,
  input: {
    title?: string | null;
    strokeJson: string;
    previewPngBase64?: string | null;
    pageCount?: number;
  },
): Promise<NoteSketch> {
  return apiFetch<NoteSketch>(
    `/api/notes/sketches/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        title: input.title ?? null,
        strokeJson: input.strokeJson,
        previewPngBase64: input.previewPngBase64 ?? null,
        pageCount: input.pageCount ?? 1,
      }),
    },
  );
}

export async function deleteNoteSketch(id: string): Promise<void> {
  await apiFetch<void>(`/api/notes/sketches/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function getLearnScratchpad(
  sessionId: string,
): Promise<NoteSketch | null> {
  const result = await apiFetch<NoteSketch | undefined>(
    `/api/learn/sessions/${encodeURIComponent(sessionId)}/scratchpad`,
    { method: 'GET' },
  );
  return result ?? null;
}

export async function saveLearnScratchpad(
  sessionId: string,
  input: {
    title?: string | null;
    strokeJson: string;
    previewPngBase64?: string | null;
    pageCount?: number;
  },
): Promise<NoteSketch> {
  return apiFetch<NoteSketch>(
    `/api/learn/sessions/${encodeURIComponent(sessionId)}/scratchpad`,
    {
      method: 'PUT',
      body: JSON.stringify({
        title: input.title ?? null,
        strokeJson: input.strokeJson,
        previewPngBase64: input.previewPngBase64 ?? null,
        pageCount: input.pageCount ?? 1,
      }),
    },
  );
}

export async function transcribeHandwriting(input: {
  sketchId?: string;
  pageIndex?: number;
  imageBase64?: string;
}): Promise<TranscribeHandwritingResponse> {
  return apiFetch<TranscribeHandwritingResponse>(
    '/api/ai/transcribe-handwriting',
    {
      method: 'POST',
      body: JSON.stringify({
        sketchId: input.sketchId ?? null,
        pageIndex: input.pageIndex ?? null,
        imageBase64: input.imageBase64 ?? null,
      }),
    },
  );
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Failed to read image blob.'));
        return;
      }
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('Failed to read image blob.'));
    };
    reader.readAsDataURL(blob);
  });
}
