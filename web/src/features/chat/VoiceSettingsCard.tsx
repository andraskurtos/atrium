import { useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '../account/authClient';
import { useVoice } from './useVoice';
import {
  listElevenLabsVoices,
  updateVoiceConfig,
} from './voiceClient';
import { isBrowserSpeechSynthesisSupported } from './voiceHelpers';
import type {
  ElevenLabsVoice,
  SttProviderKind,
  TtsProviderKind,
  VoiceConfig,
} from '../../types/atrium';
import { EyeIcon, EyeOffIcon } from '../../shared/components/Icons';

interface VoiceSettingsCardProps {
  voiceConfig: VoiceConfig | null;
  onVoiceConfigChange: (next: VoiceConfig) => void;
  onAnnounce: (message: string) => void;
}

export function VoiceSettingsCard({
  voiceConfig,
  onVoiceConfigChange,
  onAnnounce,
}: VoiceSettingsCardProps) {
  const usingOwnerConfig = Boolean(voiceConfig?.usingOwnerConfig);

  const [ttsProvider, setTtsProvider] = useState<TtsProviderKind>(
    voiceConfig?.ttsProvider ?? 'browser',
  );
  const [ttsBaseUrl, setTtsBaseUrl] = useState<string>(
    voiceConfig?.ttsBaseUrl ?? '',
  );
  const [ttsApiKey, setTtsApiKey] = useState<string>('');
  const [showTtsKey, setShowTtsKey] = useState<boolean>(false);
  const [ttsModel, setTtsModel] = useState<string>(voiceConfig?.ttsModel ?? '');
  const [ttsVoice, setTtsVoice] = useState<string>(voiceConfig?.ttsVoice ?? '');
  const [ttsRate, setTtsRate] = useState<number>(voiceConfig?.ttsRate ?? 1.0);

  const [sttProvider, setSttProvider] = useState<SttProviderKind>(
    voiceConfig?.sttProvider ?? 'browser',
  );
  const [sttBaseUrl, setSttBaseUrl] = useState<string>(
    voiceConfig?.sttBaseUrl ?? '',
  );
  const [sttApiKey, setSttApiKey] = useState<string>('');
  const [showSttKey, setShowSttKey] = useState<boolean>(false);
  const [sttModel, setSttModel] = useState<string>(voiceConfig?.sttModel ?? '');
  const [sttLanguage, setSttLanguage] = useState<string>(
    voiceConfig?.sttLanguage ?? '',
  );

  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [elevenLabsVoices, setElevenLabsVoices] = useState<ElevenLabsVoice[]>([]);
  const [loadingElVoices, setLoadingElVoices] = useState(false);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [micTestSnippet, setMicTestSnippet] = useState<string>('');

  useEffect(() => {
    if (!voiceConfig) return;
    setTtsProvider(voiceConfig.ttsProvider);
    setTtsBaseUrl(voiceConfig.ttsBaseUrl ?? '');
    setTtsModel(voiceConfig.ttsModel ?? '');
    setTtsVoice(voiceConfig.ttsVoice ?? '');
    setTtsRate(voiceConfig.ttsRate ?? 1.0);
    setSttProvider(voiceConfig.sttProvider);
    setSttBaseUrl(voiceConfig.sttBaseUrl ?? '');
    setSttModel(voiceConfig.sttModel ?? '');
    setSttLanguage(voiceConfig.sttLanguage ?? '');
  }, [voiceConfig]);

  useEffect(() => {
    if (!isBrowserSpeechSynthesisSupported()) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setBrowserVoices([...list].sort((a, b) => a.name.localeCompare(b.name)));
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, []);

  const savedTtsProvider = voiceConfig?.ttsProvider ?? 'browser';
  const savedSttProvider = voiceConfig?.sttProvider ?? 'browser';

  const ttsApiConfigDirty =
    !usingOwnerConfig &&
    ttsProvider !== 'browser' &&
    (ttsProvider !== savedTtsProvider ||
      ttsBaseUrl.trim() !== (voiceConfig?.ttsBaseUrl ?? '').trim() ||
      ttsApiKey.trim().length > 0 ||
      ttsModel.trim() !== (voiceConfig?.ttsModel ?? '').trim());

  const sttApiConfigDirty =
    !usingOwnerConfig &&
    sttProvider !== 'browser' &&
    (sttProvider !== savedSttProvider ||
      sttBaseUrl.trim() !== (voiceConfig?.sttBaseUrl ?? '').trim() ||
      sttApiKey.trim().length > 0 ||
      sttModel.trim() !== (voiceConfig?.sttModel ?? '').trim());

  const hasSavedElevenLabsKey =
    savedTtsProvider === 'elevenlabs' &&
    Boolean(voiceConfig?.hasTtsApiKey) &&
    ttsApiKey.trim().length === 0;

  function handleTtsProviderChange(nextProvider: TtsProviderKind) {
    setTtsProvider(nextProvider);
    if (nextProvider !== savedTtsProvider) {
      setTtsModel('');
      setTtsVoice('');
      setElevenLabsVoices([]);
    } else if (voiceConfig) {
      setTtsModel(voiceConfig.ttsModel ?? '');
      setTtsVoice(voiceConfig.ttsVoice ?? '');
    }
  }

  // Build an effective preview config so Test Voice / Test Mic reflect current saved/personal rate & voice
  const previewVoiceConfig: VoiceConfig = {
    ttsProvider: usingOwnerConfig
      ? (voiceConfig?.ttsProvider ?? 'browser')
      : ttsProvider,
    ttsBaseUrl: voiceConfig?.ttsBaseUrl ?? null,
    hasTtsApiKey: Boolean(voiceConfig?.hasTtsApiKey),
    ttsModel: ttsModel.trim() || voiceConfig?.ttsModel || null,
    ttsVoice: ttsVoice.trim() || voiceConfig?.ttsVoice || null,
    ttsRate,
    sttProvider: usingOwnerConfig
      ? (voiceConfig?.sttProvider ?? 'browser')
      : sttProvider,
    sttBaseUrl: voiceConfig?.sttBaseUrl ?? null,
    hasSttApiKey: Boolean(voiceConfig?.hasSttApiKey),
    sttModel: sttModel.trim() || voiceConfig?.sttModel || null,
    sttLanguage: sttLanguage.trim() || null,
    usingOwnerConfig,
  };

  const voice = useVoice(previewVoiceConfig);

  async function saveSettings(
    e?: FormEvent,
    options?: { clearTtsApiKey?: boolean; clearSttApiKey?: boolean },
  ) {
    e?.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await updateVoiceConfig({
        ttsProvider: usingOwnerConfig ? undefined : ttsProvider,
        ttsBaseUrl: usingOwnerConfig ? undefined : ttsBaseUrl.trim(),
        ttsApiKey: usingOwnerConfig
          ? undefined
          : options?.clearTtsApiKey
            ? null
            : ttsApiKey.trim() || null,
        clearTtsApiKey: Boolean(options?.clearTtsApiKey),
        ttsModel: usingOwnerConfig ? undefined : ttsModel.trim(),
        ttsVoice:
          usingOwnerConfig && previewVoiceConfig.ttsProvider !== 'browser'
            ? undefined
            : ttsVoice.trim(),
        ttsRate,
        sttProvider: usingOwnerConfig ? undefined : sttProvider,
        sttBaseUrl: usingOwnerConfig ? undefined : sttBaseUrl.trim(),
        sttApiKey: usingOwnerConfig
          ? undefined
          : options?.clearSttApiKey
            ? null
            : sttApiKey.trim() || null,
        clearSttApiKey: Boolean(options?.clearSttApiKey),
        sttModel: usingOwnerConfig ? undefined : sttModel.trim(),
        sttLanguage: sttLanguage.trim(),
      });
      onVoiceConfigChange(updated);
      setTtsApiKey('');
      setSttApiKey('');
      const msg = options?.clearTtsApiKey
        ? 'TTS API key cleared.'
        : options?.clearSttApiKey
          ? 'STT API key cleared.'
          : 'Voice settings saved.';
      setFeedback({ kind: 'success', text: msg });
      onAnnounce(msg);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Failed to save voice settings.';
      setFeedback({ kind: 'error', text: message });
    } finally {
      setSaving(false);
    }
  }

  async function handleFetchElevenLabsVoices() {
    setLoadingElVoices(true);
    setFeedback(null);
    try {
      const voices = await listElevenLabsVoices();
      setElevenLabsVoices(voices);
      if (voices.length > 0 && !ttsVoice) {
        setTtsVoice(voices[0].voiceId);
      }
      setFeedback({
        kind: 'success',
        text: `Loaded ${voices.length} ElevenLabs voices.`,
      });
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Could not load ElevenLabs voices. Save your API key first.';
      setFeedback({ kind: 'error', text: message });
    } finally {
      setLoadingElVoices(false);
    }
  }

  function handleTestVoice() {
    if (voice.speakingId === 'settings-test' || voice.ttsLoadingId === 'settings-test') {
      voice.stopSpeaking();
      return;
    }
    voice.speak(
      'Hello from Atrium. Your voice settings are ready.',
      'settings-test',
    );
  }

  function handleTestMic() {
    if (voice.isListening) {
      voice.stopListening();
      return;
    }
    setMicTestSnippet('');
    voice.startListening((text) => {
      setMicTestSnippet(text);
    });
  }

  return (
    <section className="card" aria-labelledby="voice-settings-heading">
      <div className="card-header">
        <div className="card-header-group">
          <h2 id="voice-settings-heading" className="card-title">
            Voice (Text-to-Speech &amp; Dictation)
          </h2>
          <span className="card-subtitle">
            Read Aloud (TTS) and Dictation (STT) across Learn, Chat, and Notes
          </span>
        </div>
      </div>

      {usingOwnerConfig && (
        <div className="voice-owner-banner" role="status">
          Using household owner&apos;s Voice API settings; speed and language are personal.
        </div>
      )}

      {feedback && (
        <div
          className={`inline-feedback ${feedback.kind === 'error' ? 'inline-feedback-error' : 'inline-feedback-success'}`}
          role="status"
        >
          {feedback.text}
        </div>
      )}

      {(voice.ttsError || voice.sttError) && (
        <div className="inline-feedback inline-feedback-error" role="alert">
          {voice.ttsError || voice.sttError}
        </div>
      )}

      <form className="settings-form" onSubmit={(e) => void saveSettings(e)}>
        <div className="voice-settings-group">
          <h3 className="voice-settings-subheading">Read Aloud (TTS)</h3>

          {!usingOwnerConfig && (
            <div className="form-grid-2">
              <div className="form-field">
                <label className="field-label" htmlFor="voice-tts-provider">
                  TTS Provider
                </label>
                <select
                  id="voice-tts-provider"
                  className="input voice-settings-select"
                  value={ttsProvider}
                  onChange={(e) =>
                    handleTtsProviderChange(e.target.value as TtsProviderKind)
                  }
                >
                  <option value="browser">
                    Free Browser Speech (No API Key)
                  </option>
                  <option value="elevenlabs">ElevenLabs</option>
                  <option value="openai_compatible">
                    OpenAI-Compatible (OpenAI / Kokoro / Piper)
                  </option>
                </select>
              </div>

              {ttsProvider === 'browser' && (
                <div className="form-field">
                  <label className="field-label" htmlFor="voice-browser-voice">
                    Browser Voice
                  </label>
                  <select
                    id="voice-browser-voice"
                    className="input voice-settings-select"
                    value={ttsVoice}
                    onChange={(e) => setTtsVoice(e.target.value)}
                  >
                    <option value="">System Default</option>
                    {browserVoices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {ttsProvider === 'elevenlabs' && (
                <>
                  <div className="form-field">
                    <div className="field-label-row">
                      <label className="field-label" htmlFor="voice-el-key">
                        ElevenLabs API Key{' '}
                        <span className="meta-text">
                          ({voiceConfig?.hasTtsApiKey ? 'Configured · encrypted' : 'Required'})
                        </span>
                      </label>
                      <div className="avatar-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => setShowTtsKey((p) => !p)}
                          aria-label={showTtsKey ? 'Hide TTS API key' : 'Show TTS API key'}
                        >
                          {showTtsKey ? <EyeOffIcon /> : <EyeIcon />}
                        </button>
                        {voiceConfig?.hasTtsApiKey && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            disabled={saving}
                            onClick={() => void saveSettings(undefined, { clearTtsApiKey: true })}
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      id="voice-el-key"
                      type={showTtsKey ? 'text' : 'password'}
                      className="input mono-num voice-settings-input"
                      value={ttsApiKey}
                      onChange={(e) => setTtsApiKey(e.target.value)}
                      placeholder={
                        voiceConfig?.hasTtsApiKey
                          ? '•••••••• (enter new key to replace)'
                          : 'xi-api-key'
                      }
                      autoComplete="off"
                    />
                  </div>

                  <div className="form-field">
                    <label className="field-label" htmlFor="voice-el-model">
                      Model
                    </label>
                    <input
                      id="voice-el-model"
                      type="text"
                      className="input mono-num voice-settings-input"
                      value={ttsModel}
                      onChange={(e) => setTtsModel(e.target.value)}
                      placeholder="eleven_turbo_v2_5"
                    />
                  </div>

                  <div className="form-field">
                    <div className="field-label-row">
                      <label className="field-label" htmlFor="voice-el-voice">
                        Voice ID
                      </label>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={loadingElVoices || !hasSavedElevenLabsKey}
                        onClick={() => void handleFetchElevenLabsVoices()}
                      >
                        {loadingElVoices ? 'Fetching…' : 'Fetch Voices'}
                      </button>
                    </div>
                    {!hasSavedElevenLabsKey && (
                      <p className="meta-text">
                        Save an ElevenLabs API key first to fetch available voices.
                      </p>
                    )}
                    {elevenLabsVoices.length > 0 ? (
                      <select
                        id="voice-el-voice"
                        className="input voice-settings-select"
                        value={ttsVoice}
                        onChange={(e) => setTtsVoice(e.target.value)}
                      >
                        <option value="">Select a voice…</option>
                        {elevenLabsVoices.map((v) => (
                          <option key={v.voiceId} value={v.voiceId}>
                            {v.name}
                            {v.category ? ` (${v.category})` : ''}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id="voice-el-voice"
                        type="text"
                        className="input mono-num voice-settings-input"
                        value={ttsVoice}
                        onChange={(e) => setTtsVoice(e.target.value)}
                        placeholder="e.g. 21m00Tcm4TlvDq8ikWAM"
                      />
                    )}
                  </div>
                </>
              )}

              {ttsProvider === 'openai_compatible' && (
                <>
                  <div className="form-field">
                    <label className="field-label" htmlFor="voice-tts-base-url">
                      Base URL
                    </label>
                    <input
                      id="voice-tts-base-url"
                      type="url"
                      className="input mono-num voice-settings-input"
                      value={ttsBaseUrl}
                      onChange={(e) => setTtsBaseUrl(e.target.value)}
                      placeholder="https://api.openai.com/v1 or http://localhost:8880/v1"
                    />
                  </div>

                  <div className="form-field">
                    <div className="field-label-row">
                      <label className="field-label" htmlFor="voice-tts-key">
                        API Key{' '}
                        <span className="meta-text">
                          ({voiceConfig?.hasTtsApiKey ? 'Configured · encrypted' : 'Optional for local'})
                        </span>
                      </label>
                      <div className="avatar-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => setShowTtsKey((p) => !p)}
                          aria-label={showTtsKey ? 'Hide TTS API key' : 'Show TTS API key'}
                        >
                          {showTtsKey ? <EyeOffIcon /> : <EyeIcon />}
                        </button>
                        {voiceConfig?.hasTtsApiKey && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            disabled={saving}
                            onClick={() => void saveSettings(undefined, { clearTtsApiKey: true })}
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      id="voice-tts-key"
                      type={showTtsKey ? 'text' : 'password'}
                      className="input mono-num voice-settings-input"
                      value={ttsApiKey}
                      onChange={(e) => setTtsApiKey(e.target.value)}
                      placeholder={
                        voiceConfig?.hasTtsApiKey
                          ? '•••••••• (enter new key to replace)'
                          : 'Optional API key'
                      }
                      autoComplete="off"
                    />
                  </div>

                  <div className="form-field">
                    <label className="field-label" htmlFor="voice-tts-model">
                      Model
                    </label>
                    <input
                      id="voice-tts-model"
                      type="text"
                      className="input mono-num voice-settings-input"
                      value={ttsModel}
                      onChange={(e) => setTtsModel(e.target.value)}
                      placeholder="tts-1 or kokoro"
                    />
                  </div>

                  <div className="form-field">
                    <label className="field-label" htmlFor="voice-tts-voice">
                      Voice
                    </label>
                    <input
                      id="voice-tts-voice"
                      type="text"
                      className="input mono-num voice-settings-input"
                      value={ttsVoice}
                      onChange={(e) => setTtsVoice(e.target.value)}
                      placeholder="alloy"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {usingOwnerConfig && previewVoiceConfig.ttsProvider === 'browser' && (
            <div className="form-field">
              <label className="field-label" htmlFor="voice-browser-voice-shared">
                Browser Voice
              </label>
              <select
                id="voice-browser-voice-shared"
                className="input voice-settings-select"
                value={ttsVoice}
                onChange={(e) => setTtsVoice(e.target.value)}
              >
                <option value="">System Default</option>
                {browserVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="voice-test-row">
            <div className="form-field voice-rate-field">
              <label className="field-label" htmlFor="voice-tts-rate">
                Speech Speed: <strong className="mono-num">{ttsRate.toFixed(2)}x</strong>
              </label>
              <input
                id="voice-tts-rate"
                type="range"
                min={0.5}
                max={2.0}
                step={0.05}
                value={ttsRate}
                onChange={(e) => setTtsRate(Number(e.target.value))}
              />
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              disabled={ttsApiConfigDirty}
              title={
                ttsApiConfigDirty
                  ? 'Save voice settings before testing an API TTS provider'
                  : 'Test current voice'
              }
              onClick={handleTestVoice}
            >
              {voice.ttsLoadingId === 'settings-test'
                ? 'Loading…'
                : voice.speakingId === 'settings-test'
                  ? '⏹ Stop Test'
                  : '🔊 Test Voice'}
            </button>
          </div>
          {ttsApiConfigDirty && (
            <p className="meta-text">
              Save settings before testing the API TTS provider.
            </p>
          )}
        </div>

        <div className="voice-settings-group">
          <h3 className="voice-settings-subheading">Dictation (STT)</h3>

          {!usingOwnerConfig && (
            <div className="form-grid-2">
              <div className="form-field">
                <label className="field-label" htmlFor="voice-stt-provider">
                  STT Provider
                </label>
                <select
                  id="voice-stt-provider"
                  className="input voice-settings-select"
                  value={sttProvider}
                  onChange={(e) =>
                    setSttProvider(e.target.value as SttProviderKind)
                  }
                >
                  <option value="browser">
                    Free Browser Dictation (No API Key)
                  </option>
                  <option value="openai_compatible">
                    OpenAI-Compatible Whisper (OpenAI / Groq / Local)
                  </option>
                </select>
              </div>

              {sttProvider === 'openai_compatible' && (
                <>
                  <div className="form-field">
                    <label className="field-label" htmlFor="voice-stt-base-url">
                      Base URL
                    </label>
                    <input
                      id="voice-stt-base-url"
                      type="url"
                      className="input mono-num voice-settings-input"
                      value={sttBaseUrl}
                      onChange={(e) => setSttBaseUrl(e.target.value)}
                      placeholder="https://api.openai.com/v1 or http://localhost:8000/v1"
                    />
                  </div>

                  <div className="form-field">
                    <div className="field-label-row">
                      <label className="field-label" htmlFor="voice-stt-key">
                        API Key{' '}
                        <span className="meta-text">
                          ({voiceConfig?.hasSttApiKey ? 'Configured · encrypted' : 'Optional for local'})
                        </span>
                      </label>
                      <div className="avatar-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => setShowSttKey((p) => !p)}
                          aria-label={showSttKey ? 'Hide STT API key' : 'Show STT API key'}
                        >
                          {showSttKey ? <EyeOffIcon /> : <EyeIcon />}
                        </button>
                        {voiceConfig?.hasSttApiKey && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            disabled={saving}
                            onClick={() => void saveSettings(undefined, { clearSttApiKey: true })}
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      id="voice-stt-key"
                      type={showSttKey ? 'text' : 'password'}
                      className="input mono-num voice-settings-input"
                      value={sttApiKey}
                      onChange={(e) => setSttApiKey(e.target.value)}
                      placeholder={
                        voiceConfig?.hasSttApiKey
                          ? '•••••••• (enter new key to replace)'
                          : 'Optional API key'
                      }
                      autoComplete="off"
                    />
                  </div>

                  <div className="form-field">
                    <label className="field-label" htmlFor="voice-stt-model">
                      Model
                    </label>
                    <input
                      id="voice-stt-model"
                      type="text"
                      className="input mono-num voice-settings-input"
                      value={sttModel}
                      onChange={(e) => setSttModel(e.target.value)}
                      placeholder="whisper-1 or whisper-large-v3-turbo"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          <div className="voice-test-row">
            <div className="form-field voice-rate-field">
              <label className="field-label" htmlFor="voice-stt-language">
                Language Hint (optional, blank = auto)
              </label>
              <input
                id="voice-stt-language"
                type="text"
                className="input mono-num voice-settings-input"
                value={sttLanguage}
                onChange={(e) => setSttLanguage(e.target.value)}
                placeholder="en, hu, de…"
                maxLength={24}
              />
            </div>

            <button
              type="button"
              className={`btn ${voice.isListening ? 'btn-danger voice-recording-pulse' : 'btn-secondary'}`}
              disabled={voice.sttBusy || sttApiConfigDirty}
              title={
                sttApiConfigDirty
                  ? 'Save voice settings before testing an API STT provider'
                  : 'Test microphone dictation'
              }
              onClick={handleTestMic}
            >
              {voice.sttBusy
                ? 'Transcribing…'
                : voice.isListening
                  ? '⏹ Stop Mic'
                  : '🎤 Test Mic'}
            </button>
          </div>
          {sttApiConfigDirty && (
            <p className="meta-text">
              Save settings before testing the API STT provider.
            </p>
          )}

          {(voice.interimText || micTestSnippet) && (
            <div className="voice-test-transcript" aria-live="polite">
              <span className="meta-text">Heard:</span>{' '}
              <strong>{voice.interimText || micTestSnippet}</strong>
            </div>
          )}
        </div>

        <div className="form-footer">
          <span className="meta-text">
            API keys are encrypted at rest and proxied through the Atrium server.
          </span>
          <button
            id="account-save-voice-btn"
            type="submit"
            className="btn btn-primary"
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Save Voice Settings'}
          </button>
        </div>
      </form>
    </section>
  );
}
