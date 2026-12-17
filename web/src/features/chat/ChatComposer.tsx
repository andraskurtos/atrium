import type {
  FormEvent,
  KeyboardEvent,
  ReactNode,
  RefObject,
} from 'react';
import {
  CloseIcon,
  ImageIcon,
  MicIcon,
  PaperclipIcon,
  StopIcon,
} from '../../shared/components/Icons';
import type { UseChatAttachmentsResult } from './useChatAttachments';
import type { UseVoiceResult } from './useVoice';

export type ChatComposerVariant = 'chat' | 'learn';

export interface ChatComposerProps {
  variant?: ChatComposerVariant;
  attachments: UseChatAttachmentsResult;
  voice: UseVoiceResult;
  voiceHeardBanner: string | null;
  onVoiceTranscript: (text: string) => void;
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  streaming: boolean;
  disabled?: boolean;
  onStop: () => void;
  accept: string;
  placeholder: string;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  isConfigured?: boolean;
  loadingThread?: boolean;
  hint?: ReactNode;
  children?: ReactNode;
}

export function ChatComposer({
  variant = 'chat',
  attachments,
  voice,
  voiceHeardBanner,
  onVoiceTranscript,
  draft,
  onDraftChange,
  onSubmit,
  streaming,
  disabled = false,
  onStop,
  accept,
  placeholder,
  textareaRef,
  isConfigured = true,
  loadingThread = false,
  hint,
  children,
}: ChatComposerProps) {
  const isLearn = variant === 'learn';
  const resolvedMaxTextareaHeight = isLearn ? 120 : 140;
  const textareaDisabled = isLearn
    ? streaming || disabled
    : !isConfigured || streaming || loadingThread || disabled;
  const micDisabled = isLearn
    ? streaming || disabled || voice.sttBusy
    : !isConfigured || streaming || loadingThread || disabled || voice.sttBusy;
  const sendDisabled =
    attachments.uploadingFiles ||
    (!draft.trim() && attachments.pendingAttachments.length === 0) ||
    (!isLearn && (!isConfigured || loadingThread));

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (disabled) return;
    onSubmit();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (disabled) return;
      onSubmit();
    }
  }

  const fileInput = (
    <input
      ref={attachments.fileInputRef}
      type="file"
      multiple
      hidden
      accept={accept}
      onChange={attachments.handleFileInputChange}
    />
  );

  const pendingStrip =
    attachments.pendingAttachments.length > 0 && (
      <div className="chat-pending-attachments">
        {attachments.pendingAttachments.map((att) =>
          isLearn ? (
            <span key={att.id} className="chat-pending-chip">
              <span>
                {att.kind === 'image' ? (
                  <ImageIcon width={13} height={13} />
                ) : (
                  <PaperclipIcon width={13} height={13} />
                )}
              </span>
              <span className="chat-pending-name">{att.fileName}</span>
              <button
                type="button"
                className="chat-pending-remove"
                onClick={() => attachments.removeAttachment(att.id)}
                aria-label={`Remove ${att.fileName}`}
              >
                <CloseIcon />
              </button>
            </span>
          ) : (
            <span key={att.id} className="chat-attachment-chip is-pending">
              <span aria-hidden="true">
                {att.kind === 'image'
                  ? '🖼️'
                  : att.kind === 'ics'
                    ? '📅'
                    : '📎'}
              </span>
              <span className="chat-attachment-name">{att.fileName}</span>
              <button
                type="button"
                className="chat-attachment-remove"
                onClick={() => attachments.removeAttachment(att.id)}
                aria-label={`Remove ${att.fileName}`}
              >
                ×
              </button>
            </span>
          ),
        )}
      </div>
    );

  const uploadErrorBanner = attachments.uploadError && (
    isLearn ? (
      <div className="chat-upload-error">{attachments.uploadError}</div>
    ) : (
      <p className="field-error chat-upload-error" role="alert">
        {attachments.uploadError}
      </p>
    )
  );

  const voiceErrorBanner = (voice.ttsError || voice.sttError) && (
    isLearn ? (
      <div className="chat-upload-error" role="alert">
        {voice.ttsError || voice.sttError}
      </div>
    ) : (
      <p className="field-error chat-upload-error" role="alert">
        {voice.ttsError || voice.sttError}
      </p>
    )
  );

  const voiceLiveBanner = (voice.isListening ||
    voice.sttBusy ||
    voiceHeardBanner) && (
    <div className="voice-live-banner" aria-live="polite">
      {voice.sttBusy ? (
        <span>Transcribing speech…</span>
      ) : voice.isListening ? (
        <span>
          <span className="voice-live-dot" aria-hidden="true" />{' '}
          {voice.interimText || 'Listening…'}
        </span>
      ) : (
        <span>Heard: &ldquo;{voiceHeardBanner}&rdquo;</span>
      )}
    </div>
  );

  const micButton = (
    <button
      type="button"
      className={`btn btn-ghost ${isLearn ? 'btn-xs' : 'btn-icon-sm'} voice-dictate-btn ${
        voice.isListening ? 'is-recording voice-recording-pulse' : ''
      }`}
      disabled={micDisabled}
      aria-pressed={voice.isListening}
      aria-label={
        voice.isListening
          ? 'Stop dictation'
          : isLearn
            ? 'Dictate question'
            : 'Dictate message'
      }
      title={voice.isListening ? 'Stop dictation' : 'Dictate with microphone'}
      onClick={() => {
        if (voice.isListening) {
          voice.stopListening();
        } else {
          voice.stopSpeaking();
          voice.startListening((t) => onVoiceTranscript(t));
        }
      }}
    >
      {voice.sttBusy ? (
        '…'
      ) : voice.isListening ? (
        isLearn ? (
          <StopIcon width={13} height={13} />
        ) : (
          '■'
        )
      ) : isLearn ? (
        <MicIcon width={13} height={13} />
      ) : (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0" />
          <line x1="12" y1="17" x2="12" y2="21" />
        </svg>
      )}
    </button>
  );

  const textarea = (
    <textarea
      ref={textareaRef}
      className={
        isLearn ? 'chat-composer-input learn-chat-input' : 'chat-composer-input'
      }
      rows={1}
      value={draft}
      disabled={textareaDisabled}
      onChange={(e) => {
        if (voice.speakingId || voice.ttsLoadingId) {
          voice.stopSpeaking();
        }
        onDraftChange(e.target.value);
        const el = e.currentTarget;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, resolvedMaxTextareaHeight)}px`;
      }}
      onKeyDown={handleKeyDown}
      onPaste={attachments.handlePaste}
      placeholder={placeholder}
    />
  );

  const sendOrStop = streaming ? (
    <button
      type="button"
      className={`btn ${isLearn ? 'btn-danger' : 'btn-secondary'} btn-xs`}
      onClick={onStop}
    >
      Stop
    </button>
  ) : (
    <button
      type="submit"
      className="chat-composer-send-btn"
      aria-label="Send message"
      title={isLearn ? undefined : 'Send (Enter)'}
      disabled={disabled || sendDisabled}
    >
      ↑
    </button>
  );

  const footer = (
    <div className="chat-composer-footer">
      <div className="chat-composer-tools">
        {isLearn ? (
          <>
            {children}
            {micButton}
          </>
        ) : (
          <>
            {micButton}
            {children}
          </>
        )}
      </div>
      {sendOrStop}
    </div>
  );

  if (isLearn) {
    return (
      <>
        {uploadErrorBanner}
        {voiceErrorBanner}
        {voiceLiveBanner}
        {pendingStrip}
        <form
          className="learn-chat-composer chat-composer-pill"
          onSubmit={handleSubmit}
        >
          {fileInput}
          {textarea}
          {footer}
        </form>
      </>
    );
  }

  return (
    <form className="chat-sidebar-composer" onSubmit={handleSubmit}>
      <div className="chat-composer-inner">
        {fileInput}
        {pendingStrip}
        {uploadErrorBanner}
        {voiceErrorBanner}
        {voiceLiveBanner}
        {hint}
        <div className="chat-composer-pill">
          {textarea}
          {footer}
        </div>
      </div>
    </form>
  );
}
