import { useEffect, useState, type FormEvent } from 'react';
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
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import { FormGrid } from '../../shared/components/FormGrid';
import { SecretField } from '../../shared/components/SecretField';
import {
  MicIcon,
  SpeakerIcon,
  StopIcon,
} from '../../shared/components/Icons';
import { errorMessage } from '../../shared/lib/errorMessage';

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
        errorMessage(err, 'Failed to save voice settings.');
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
        errorMessage(err, 'Could not load ElevenLabs voices. Save your API key first.');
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
            <FormGrid>
              <FormField htmlFor="voice-tts-provider" label="TTS Provider">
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
              </FormField>

              {ttsProvider === 'browser' && (
                <FormField htmlFor="voice-browser-voice" label="Browser Voice">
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
                </FormField>
              )}

              {ttsProvider === 'elevenlabs' && (
                <>
                  <SecretField
                    id="voice-el-key"
                    label={
                      <>
                        ElevenLabs API Key{' '}
                        <span className="meta-text">
                          ({voiceConfig?.hasTtsApiKey ? 'Configured · encrypted' : 'Required'})
                        </span>
                      </>
                    }
                    value={ttsApiKey}
                    onChange={setTtsApiKey}
                    inputClassName="mono-num voice-settings-input"
                    placeholder={
                      voiceConfig?.hasTtsApiKey
                        ? '•••••••• (enter new key to replace)'
                        : 'xi-api-key'
                    }
                    autoComplete="off"
                    toggleAriaLabel="TTS API key"
                    actionsClassName="avatar-actions"
                    clearAction={
                      voiceConfig?.hasTtsApiKey
                        ? {
                            onClick: () =>
                              void saveSettings(undefined, { clearTtsApiKey: true }),
                            disabled: saving,
                          }
                        : undefined
                    }
                  />

                  <FormField htmlFor="voice-el-model" label="Model">
                    <input
                      id="voice-el-model"
                      type="text"
                      className="input mono-num voice-settings-input"
                      value={ttsModel}
                      onChange={(e) => setTtsModel(e.target.value)}
                      placeholder="eleven_turbo_v2_5"
                    />
                  </FormField>

                  <FormField
                    htmlFor="voice-el-voice"
                    label="Voice ID"
                    action={
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={loadingElVoices || !hasSavedElevenLabsKey}
                        onClick={() => void handleFetchElevenLabsVoices()}
                      >
                        {loadingElVoices ? 'Fetching…' : 'Fetch Voices'}
                      </button>
                    }
                  >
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
                  </FormField>
                </>
              )}

              {ttsProvider === 'openai_compatible' && (
                <>
                  <FormField
                    htmlFor="voice-tts-base-url"
                    label="Base URL"
                  >
                    <input
                      id="voice-tts-base-url"
                      type="url"
                      className="input mono-num voice-settings-input"
                      value={ttsBaseUrl}
                      onChange={(e) => setTtsBaseUrl(e.target.value)}
                      placeholder="https://api.openai.com/v1 or http://localhost:8880/v1"
                    />
                  </FormField>

                  <SecretField
                    id="voice-tts-key"
                    label={
                      <>
                        API Key{' '}
                        <span className="meta-text">
                          ({voiceConfig?.hasTtsApiKey ? 'Configured · encrypted' : 'Optional for local'})
                        </span>
                      </>
                    }
                    value={ttsApiKey}
                    onChange={setTtsApiKey}
                    inputClassName="mono-num voice-settings-input"
                    placeholder={
                      voiceConfig?.hasTtsApiKey
                        ? '•••••••• (enter new key to replace)'
                        : 'Optional API key'
                    }
                    autoComplete="off"
                    toggleAriaLabel="TTS API key"
                    actionsClassName="avatar-actions"
                    clearAction={
                      voiceConfig?.hasTtsApiKey
                        ? {
                            onClick: () =>
                              void saveSettings(undefined, { clearTtsApiKey: true }),
                            disabled: saving,
                          }
                        : undefined
                    }
                  />

                  <FormField htmlFor="voice-tts-model" label="Model">
                    <input
                      id="voice-tts-model"
                      type="text"
                      className="input mono-num voice-settings-input"
                      value={ttsModel}
                      onChange={(e) => setTtsModel(e.target.value)}
                      placeholder="tts-1 or kokoro"
                    />
                  </FormField>

                  <FormField htmlFor="voice-tts-voice" label="Voice">
                    <input
                      id="voice-tts-voice"
                      type="text"
                      className="input mono-num voice-settings-input"
                      value={ttsVoice}
                      onChange={(e) => setTtsVoice(e.target.value)}
                      placeholder="alloy"
                    />
                  </FormField>
                </>
              )}
            </FormGrid>
          )}

          {usingOwnerConfig && previewVoiceConfig.ttsProvider === 'browser' && (
            <FormField
              htmlFor="voice-browser-voice-shared"
              label="Browser Voice"
            >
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
            </FormField>
          )}

          <div className="voice-test-row">
            <FormField
              htmlFor="voice-tts-rate"
              className="voice-rate-field"
              label={
                <>
                  Speech Speed: <strong className="mono-num">{ttsRate.toFixed(2)}x</strong>
                </>
              }
            >
              <input
                id="voice-tts-rate"
                type="range"
                min={0.5}
                max={2.0}
                step={0.05}
                value={ttsRate}
                onChange={(e) => setTtsRate(Number(e.target.value))}
              />
            </FormField>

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
              {voice.ttsLoadingId === 'settings-test' ? (
                'Loading…'
              ) : voice.speakingId === 'settings-test' ? (
                <>
                  <StopIcon width={13} height={13} />
                  Stop Test
                </>
              ) : (
                <>
                  <SpeakerIcon width={13} height={13} />
                  Test Voice
                </>
              )}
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
            <FormGrid>
              <FormField htmlFor="voice-stt-provider" label="STT Provider">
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
              </FormField>

              {sttProvider === 'openai_compatible' && (
                <>
                  <FormField
                    htmlFor="voice-stt-base-url"
                    label="Base URL"
                  >
                    <input
                      id="voice-stt-base-url"
                      type="url"
                      className="input mono-num voice-settings-input"
                      value={sttBaseUrl}
                      onChange={(e) => setSttBaseUrl(e.target.value)}
                      placeholder="https://api.openai.com/v1 or http://localhost:8000/v1"
                    />
                  </FormField>

                  <SecretField
                    id="voice-stt-key"
                    label={
                      <>
                        API Key{' '}
                        <span className="meta-text">
                          ({voiceConfig?.hasSttApiKey ? 'Configured · encrypted' : 'Optional for local'})
                        </span>
                      </>
                    }
                    value={sttApiKey}
                    onChange={setSttApiKey}
                    inputClassName="mono-num voice-settings-input"
                    placeholder={
                      voiceConfig?.hasSttApiKey
                        ? '•••••••• (enter new key to replace)'
                        : 'Optional API key'
                    }
                    autoComplete="off"
                    toggleAriaLabel="STT API key"
                    actionsClassName="avatar-actions"
                    clearAction={
                      voiceConfig?.hasSttApiKey
                        ? {
                            onClick: () =>
                              void saveSettings(undefined, { clearSttApiKey: true }),
                            disabled: saving,
                          }
                        : undefined
                    }
                  />

                  <FormField htmlFor="voice-stt-model" label="Model">
                    <input
                      id="voice-stt-model"
                      type="text"
                      className="input mono-num voice-settings-input"
                      value={sttModel}
                      onChange={(e) => setSttModel(e.target.value)}
                      placeholder="whisper-1 or whisper-large-v3-turbo"
                    />
                  </FormField>
                </>
              )}
            </FormGrid>
          )}

          <div className="voice-test-row">
            <FormField
              htmlFor="voice-stt-language"
              className="voice-rate-field"
              label="Language Hint (optional, blank = auto)"
            >
              <input
                id="voice-stt-language"
                type="text"
                className="input mono-num voice-settings-input"
                value={sttLanguage}
                onChange={(e) => setSttLanguage(e.target.value)}
                placeholder="en, hu, de…"
                maxLength={24}
              />
            </FormField>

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
              {voice.sttBusy ? (
                'Transcribing…'
              ) : voice.isListening ? (
                <>
                  <StopIcon width={13} height={13} />
                  Stop Mic
                </>
              ) : (
                <>
                  <MicIcon width={13} height={13} />
                  Test Mic
                </>
              )}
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

        <FormFooter
          hint="API keys are encrypted at rest and proxied through the Atrium server."
          submitId="account-save-voice-btn"
          saving={saving}
          savingLabel="Saving…"
          submitLabel="Save Voice Settings"
        />
      </form>
    </section>
  );
}
