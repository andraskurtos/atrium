import { apiFetch, authenticatedRawFetch } from '../account/authClient';
import type {
  ElevenLabsVoice,
  UpdateVoiceConfigInput,
  VoiceConfig,
} from '../../types/atrium';

export async function getVoiceConfig(): Promise<VoiceConfig> {
  return apiFetch<VoiceConfig>('/api/voice/config', { method: 'GET' });
}

export async function updateVoiceConfig(
  input: UpdateVoiceConfigInput,
): Promise<VoiceConfig> {
  return apiFetch<VoiceConfig>('/api/voice/config', {
    method: 'PUT',
    body: JSON.stringify({
      ttsProvider: input.ttsProvider ?? null,
      ttsBaseUrl: input.ttsBaseUrl ?? null,
      ttsApiKey: input.ttsApiKey ?? null,
      clearTtsApiKey: Boolean(input.clearTtsApiKey),
      ttsModel: input.ttsModel ?? null,
      ttsVoice: input.ttsVoice ?? null,
      ttsRate: input.ttsRate ?? null,
      sttProvider: input.sttProvider ?? null,
      sttBaseUrl: input.sttBaseUrl ?? null,
      sttApiKey: input.sttApiKey ?? null,
      clearSttApiKey: Boolean(input.clearSttApiKey),
      sttModel: input.sttModel ?? null,
      sttLanguage: input.sttLanguage ?? null,
    }),
  });
}

export async function listElevenLabsVoices(): Promise<ElevenLabsVoice[]> {
  return apiFetch<ElevenLabsVoice[]>('/api/voice/elevenlabs/voices', {
    method: 'GET',
  });
}

export async function fetchSpeechAudioBlob(
  input: {
    text: string;
    voiceOverride?: string | null;
    rateOverride?: number | null;
  },
  signal?: AbortSignal,
): Promise<Blob> {
  const res = await authenticatedRawFetch('/api/voice/speak', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: input.text,
      voiceOverride: input.voiceOverride ?? null,
      rateOverride: input.rateOverride ?? null,
    }),
    signal,
  });

  return res.blob();
}

export async function transcribeAudioBlob(
  blob: Blob,
  language?: string | null,
  signal?: AbortSignal,
): Promise<{ text: string }> {
  const ext = blob.type.includes('mp4')
    ? 'mp4'
    : blob.type.includes('ogg')
      ? 'ogg'
      : 'webm';
  const form = new FormData();
  form.append('audio', blob, `dictation.${ext}`);
  if (language && language.trim()) {
    form.append('language', language.trim());
  }

  const res = await authenticatedRawFetch('/api/voice/transcribe', {
    method: 'POST',
    body: form,
    signal,
  });

  return (await res.json()) as { text: string };
}
