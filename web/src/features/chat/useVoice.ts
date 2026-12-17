import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceConfig } from '../../types/atrium';
import { fetchSpeechAudioBlob, transcribeAudioBlob } from './voiceClient';
import {
  chunkTextForSpeech,
  isBrowserSpeechRecognitionSupported,
  isBrowserSpeechSynthesisSupported,
  prepareTextForSpeech,
} from './voiceHelpers';

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: BrowserSpeechRecognitionResult;
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  readonly error: string;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition;

export interface UseVoiceResult {
  speak: (markdownOrText: string, itemId: string, onDone?: () => void) => void;
  stopSpeaking: () => void;
  speakingId: string | null;
  ttsLoadingId: string | null;
  ttsError: string | null;
  startListening: (onFinalText: (text: string) => void) => void;
  stopListening: () => void;
  cancelListening: () => void;
  isListening: boolean;
  interimText: string;
  sttBusy: boolean;
  sttError: string | null;
  clearErrors: () => void;
}

const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  ttsProvider: 'browser',
  ttsBaseUrl: null,
  hasTtsApiKey: false,
  ttsModel: null,
  ttsVoice: null,
  ttsRate: 1.0,
  sttProvider: 'browser',
  sttBaseUrl: null,
  hasSttApiKey: false,
  sttModel: null,
  sttLanguage: null,
  usingOwnerConfig: false,
};

function getSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionCtor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function pickRecorderMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const candidate of [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg',
  ]) {
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(candidate)
    ) {
      return candidate;
    }
  }
  return null;
}

function clampRate(rate: number | null | undefined): number {
  const num = typeof rate === 'number' && Number.isFinite(rate) ? rate : 1.0;
  return Math.min(2, Math.max(0.5, num));
}

export function useVoice(voiceConfig: VoiceConfig | null): UseVoiceResult {
  const config = voiceConfig ?? DEFAULT_VOICE_CONFIG;
  const configRef = useRef<VoiceConfig>(config);
  configRef.current = config;

  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);

  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [sttBusy, setSttBusy] = useState(false);
  const [sttError, setSttError] = useState<string | null>(null);

  // TTS refs
  const speakSessionRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  // STT refs
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const sttCallbackRef = useRef<((text: string) => void) | null>(null);
  const sttSessionRef = useRef(0);
  const sttAbortControllerRef = useRef<AbortController | null>(null);

  const revokeActiveAudioUrl = useCallback(() => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    speakSessionRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    activeUtteranceRef.current = null;
    revokeActiveAudioUrl();
    if (isBrowserSpeechSynthesisSupported()) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
    setTtsLoadingId(null);
  }, [revokeActiveAudioUrl]);

  const stopMediaTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  }, []);

  const cancelListening = useCallback(() => {
    sttSessionRef.current += 1;
    sttCallbackRef.current = null;
    if (sttAbortControllerRef.current) {
      sttAbortControllerRef.current.abort();
      sttAbortControllerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore if already stopped
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current) {
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore
        }
      }
    }
    recordedChunksRef.current = [];
    stopMediaTracks();
    setIsListening(false);
    setInterimText('');
    setSttBusy(false);
  }, [stopMediaTracks]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore if already stopped
      }
      return;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        stopMediaTracks();
        setIsListening(false);
      }
      return;
    }

    stopMediaTracks();
    setIsListening(false);
    setInterimText('');
  }, [stopMediaTracks]);

  const speak = useCallback(
    (markdownOrText: string, itemId: string, onDone?: () => void) => {
      stopSpeaking();
      setTtsError(null);

      const cleaned = prepareTextForSpeech(markdownOrText);
      if (!cleaned) {
        onDone?.();
        return;
      }

      const activeConfig = configRef.current;
      const sessionId = speakSessionRef.current;
      const rate = clampRate(activeConfig.ttsRate);

      if (activeConfig.ttsProvider === 'browser') {
        if (!isBrowserSpeechSynthesisSupported()) {
          setTtsError(
            'Browser speech synthesis is unavailable. Configure ElevenLabs or an OpenAI-compatible TTS endpoint in Account → AI & Voice.',
          );
          return;
        }

        const chunks = chunkTextForSpeech(cleaned, 220);
        if (chunks.length === 0) {
          onDone?.();
          return;
        }

        const voices = window.speechSynthesis.getVoices();
        const selectedVoice = activeConfig.ttsVoice
          ? voices.find(
              (v) =>
                v.voiceURI === activeConfig.ttsVoice ||
                v.name === activeConfig.ttsVoice,
            ) ?? null
          : null;

        setSpeakingId(itemId);

        const playIndex = (idx: number) => {
          if (speakSessionRef.current !== sessionId) return;
          if (idx >= chunks.length) {
            activeUtteranceRef.current = null;
            setSpeakingId(null);
            onDone?.();
            return;
          }

          const utter = new SpeechSynthesisUtterance(chunks[idx]);
          activeUtteranceRef.current = utter;
          utter.rate = rate;
          if (selectedVoice) {
            utter.voice = selectedVoice;
          }

          utter.onend = () => {
            if (speakSessionRef.current !== sessionId) return;
            playIndex(idx + 1);
          };

          utter.onerror = (ev) => {
            if (speakSessionRef.current !== sessionId) return;
            activeUtteranceRef.current = null;
            if (ev.error !== 'canceled' && ev.error !== 'interrupted') {
              setTtsError(`Browser speech error: ${ev.error}`);
            }
            setSpeakingId(null);
          };

          window.speechSynthesis.speak(utter);
        };

        playIndex(0);
        return;
      }

      // API-backed TTS (ElevenLabs or OpenAI-compatible)
      const chunks = chunkTextForSpeech(cleaned, 1200);
      if (chunks.length === 0) {
        onDone?.();
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setTtsLoadingId(itemId);

      const voiceOverride = activeConfig.ttsVoice?.trim() || null;

      void (async () => {
        try {
          let nextBlobPromise: Promise<Blob> | null = fetchSpeechAudioBlob(
            { text: chunks[0], voiceOverride, rateOverride: rate },
            controller.signal,
          );
          nextBlobPromise.catch(() => undefined);

          for (let i = 0; i < chunks.length; i += 1) {
            if (speakSessionRef.current !== sessionId || controller.signal.aborted) {
              return;
            }
            const blob = await nextBlobPromise!;
            if (speakSessionRef.current !== sessionId || controller.signal.aborted) {
              return;
            }

            // Prefetch next chunk while current chunk plays
            nextBlobPromise =
              i + 1 < chunks.length
                ? fetchSpeechAudioBlob(
                    { text: chunks[i + 1], voiceOverride, rateOverride: rate },
                    controller.signal,
                  )
                : null;
            nextBlobPromise?.catch(() => undefined);

            const objectUrl = URL.createObjectURL(blob);
            revokeActiveAudioUrl();
            activeObjectUrlRef.current = objectUrl;

            const audio = new Audio(objectUrl);
            if (activeConfig.ttsProvider === 'elevenlabs') {
              audio.playbackRate = rate;
            }
            audioRef.current = audio;
            setTtsLoadingId(null);
            setSpeakingId(itemId);

            await new Promise<void>((resolve, reject) => {
              const cleanup = () => {
                audio.onended = null;
                audio.onerror = null;
                controller.signal.removeEventListener('abort', onAbort);
              };
              const onAbort = () => {
                cleanup();
                audio.pause();
                resolve();
              };
              if (controller.signal.aborted) {
                onAbort();
                return;
              }
              controller.signal.addEventListener('abort', onAbort, { once: true });
              audio.onended = () => {
                cleanup();
                resolve();
              };
              audio.onerror = () => {
                cleanup();
                reject(new Error('Audio playback failed.'));
              };
              void audio.play().catch((err) => {
                cleanup();
                if (controller.signal.aborted) {
                  resolve();
                } else {
                  reject(err instanceof Error ? err : new Error(String(err)));
                }
              });
            });

            revokeActiveAudioUrl();
            audioRef.current = null;
          }

          if (speakSessionRef.current === sessionId && !controller.signal.aborted) {
            setSpeakingId(null);
            setTtsLoadingId(null);
            onDone?.();
          }
        } catch (err) {
          controller.abort();
          if (speakSessionRef.current !== sessionId) return;
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          const message =
            err instanceof Error ? err.message : 'Failed to synthesize speech.';
          setTtsError(message);
          setSpeakingId(null);
          setTtsLoadingId(null);
        } finally {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
        }
      })();
    },
    [revokeActiveAudioUrl, stopSpeaking],
  );

  const startListening = useCallback(
    (onFinalText: (text: string) => void) => {
      stopSpeaking();
      cancelListening();
      setSttError(null);
      setInterimText('');
      sttCallbackRef.current = onFinalText;

      const activeConfig = configRef.current;

      if (activeConfig.sttProvider === 'browser') {
        if (!isBrowserSpeechRecognitionSupported()) {
          setSttError(
            'Browser dictation is not supported in this browser. Configure an OpenAI-compatible Whisper endpoint in Account → AI & Voice.',
          );
          return;
        }

        const Ctor = getSpeechRecognitionCtor();
        if (!Ctor) return;

        const sessionId = ++sttSessionRef.current;
        const recognition = new Ctor();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang =
          activeConfig.sttLanguage?.trim() ||
          (typeof navigator !== 'undefined' ? navigator.language : 'en-US');

        let committedFinal = '';

        recognition.onresult = (ev) => {
          if (sttSessionRef.current !== sessionId) return;
          let interim = '';
          for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
            const result = ev.results[i];
            const piece = result[0]?.transcript ?? '';
            if (result.isFinal) {
              committedFinal = committedFinal
                ? `${committedFinal} ${piece.trim()}`
                : piece.trim();
            } else {
              interim += piece;
            }
          }
          setInterimText(interim.trim() || committedFinal);
        };

        recognition.onerror = (ev) => {
          if (sttSessionRef.current !== sessionId) return;
          if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
            setSttError(`Dictation error: ${ev.error}`);
          }
          setIsListening(false);
          setInterimText('');
          recognitionRef.current = null;
        };

        recognition.onend = () => {
          if (sttSessionRef.current !== sessionId) return;
          recognitionRef.current = null;
          setIsListening(false);
          setInterimText('');
          const finalText = committedFinal.trim();
          if (finalText) {
            sttCallbackRef.current?.(finalText);
          }
        };

        recognitionRef.current = recognition;
        setIsListening(true);
        try {
          recognition.start();
        } catch (err) {
          recognitionRef.current = null;
          setIsListening(false);
          setSttError(
            err instanceof Error ? err.message : 'Could not start microphone.',
          );
        }
        return;
      }

      // OpenAI-compatible STT via MediaRecorder -> /api/voice/transcribe
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        setSttError('Audio recording is not available in this browser.');
        return;
      }

      const sessionId = ++sttSessionRef.current;
      recordedChunksRef.current = [];

      void (async () => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (sttSessionRef.current !== sessionId) {
            for (const t of stream.getTracks()) t.stop();
            return;
          }

          mediaStreamRef.current = stream;
          const mimeType = pickRecorderMimeType();
          const recorder = mimeType
            ? new MediaRecorder(stream, { mimeType })
            : new MediaRecorder(stream);
          mediaRecorderRef.current = recorder;

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              recordedChunksRef.current.push(ev.data);
            }
          };

          recorder.onstop = () => {
            stopMediaTracks();
            mediaRecorderRef.current = null;
            setIsListening(false);

            const chunks = recordedChunksRef.current;
            recordedChunksRef.current = [];
            if (chunks.length === 0 || sttSessionRef.current !== sessionId) {
              return;
            }

            const resolvedType =
              (recorder.mimeType || mimeType || 'audio/webm').split(';')[0] ||
              'audio/webm';
            const blob = new Blob(chunks, { type: resolvedType });

            const sttController = new AbortController();
            sttAbortControllerRef.current = sttController;
            setSttBusy(true);

            void transcribeAudioBlob(
              blob,
              configRef.current.sttLanguage,
              sttController.signal,
            )
              .then((res) => {
                if (sttSessionRef.current !== sessionId) return;
                const text = res.text?.trim() ?? '';
                if (text) {
                  sttCallbackRef.current?.(text);
                }
              })
              .catch((err) => {
                if (sttSessionRef.current !== sessionId) return;
                if (err instanceof DOMException && err.name === 'AbortError') {
                  return;
                }
                setSttError(
                  err instanceof Error ? err.message : 'Audio transcription failed.',
                );
              })
              .finally(() => {
                if (sttAbortControllerRef.current === sttController) {
                  sttAbortControllerRef.current = null;
                }
                if (sttSessionRef.current === sessionId) {
                  setSttBusy(false);
                }
              });
          };

          recorder.start();
          setIsListening(true);
        } catch (err) {
          stopMediaTracks();
          setIsListening(false);
          setSttError(
            err instanceof Error
              ? err.message
              : 'Microphone access was denied.',
          );
        }
      })();
    },
    [cancelListening, stopMediaTracks, stopSpeaking],
  );

  const clearErrors = useCallback(() => {
    setTtsError(null);
    setSttError(null);
  }, []);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      speakSessionRef.current += 1;
      sttSessionRef.current += 1;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (sttAbortControllerRef.current) {
        sttAbortControllerRef.current.abort();
      }
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
      activeUtteranceRef.current = null;
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
      if (isBrowserSpeechSynthesisSupported()) {
        window.speechSynthesis.cancel();
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore
        }
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
      if (mediaStreamRef.current) {
        for (const track of mediaStreamRef.current.getTracks()) {
          track.stop();
        }
      }
    };
  }, []);

  return {
    speak,
    stopSpeaking,
    speakingId,
    ttsLoadingId,
    ttsError,
    startListening,
    stopListening,
    cancelListening,
    isListening,
    interimText,
    sttBusy,
    sttError,
    clearErrors,
  };
}
