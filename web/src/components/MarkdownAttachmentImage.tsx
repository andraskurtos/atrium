import { useEffect, useMemo, useState } from 'react';
import {
  downloadAttachment,
  fetchAttachmentObjectUrl,
} from '../lib/attachmentsClient';
import {
  downloadChatAttachment,
  fetchChatAttachmentObjectUrl,
} from '../lib/chatClient';
import { extractInternalAttachmentId } from '../lib/learningHelpers';
import { sanitizeMarkdownUrl } from '../lib/markdownUtils';
import type { ChatAttachment } from '../types/atrium';

export function ChatAttachmentThumb({
  attachment,
}: {
  attachment: ChatAttachment;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let url: string | null = null;
    void fetchChatAttachmentObjectUrl(attachment.id)
      .then((objectUrl) => {
        if (!active) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        url = objectUrl;
        setSrc(objectUrl);
      })
      .catch(() => undefined);

    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [attachment.id]);

  if (!src) {
    return (
      <span className="chat-attachment-chip">
        <span aria-hidden="true">🖼️</span>
        <span>{attachment.fileName}</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      className="chat-attachment-thumb-btn"
      onClick={() => void downloadChatAttachment(attachment.id, attachment.fileName)}
      title={`Download ${attachment.fileName}`}
    >
      <img
        src={src}
        alt={attachment.fileName}
        className="chat-attachment-thumb"
      />
    </button>
  );
}

export interface MarkdownAttachmentImageProps {
  src?: string;
  alt?: string;
}

export function MarkdownAttachmentImage({
  src,
  alt,
}: MarkdownAttachmentImageProps) {
  const attachmentId = useMemo(() => extractInternalAttachmentId(src), [src]);
  const safeExternalUrl = useMemo(() => {
    if (attachmentId || !src) return null;
    return sanitizeMarkdownUrl(src, 'image');
  }, [attachmentId, src]);

  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!attachmentId) {
      setObjectUrl(null);
      setFailed(false);
      return;
    }

    let active = true;
    setObjectUrl(null);
    setFailed(false);

    void fetchAttachmentObjectUrl(attachmentId)
      .then((url) => {
        if (!active) return;
        setObjectUrl(url);
      })
      .catch(() => {
        if (!active) return;
        setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [attachmentId, src]);

  const altLabel = alt?.trim() ?? '';

  if (attachmentId) {
    if (failed) {
      return (
        <span className="cm-md-image-fallback">
          {altLabel ? `Plot failed to load: ${altLabel}` : 'Plot failed to load'}
        </span>
      );
    }

    if (!objectUrl) {
      return (
        <span className="chat-plot-card is-loading" role="status">
          <span className="chat-plot-loading">
            <span
              className="status-dot"
              data-state="checking"
              aria-hidden="true"
            />
            <span>{altLabel ? `Loading ${altLabel}…` : 'Loading plot…'}</span>
          </span>
        </span>
      );
    }

    return (
      <span className="chat-plot-card">
        <span className="chat-plot-toolbar">
          <span className="chat-plot-label">
            {altLabel || 'Generated figure'}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-xs chat-plot-download-btn"
            onClick={() =>
              void downloadAttachment(attachmentId, altLabel || 'plot')
            }
            title="Download figure"
          >
            Download
          </button>
        </span>
        <span className="chat-plot-canvas">
          <img
            src={objectUrl}
            alt={alt ?? ''}
            loading="lazy"
            decoding="async"
            className="chat-plot-img"
            onError={() => setFailed(true)}
          />
        </span>
      </span>
    );
  }

  if (!safeExternalUrl || failed) {
    return (
      <span className="cm-md-image-fallback">
        {!safeExternalUrl
          ? altLabel
            ? `Blocked or invalid image (${altLabel})`
            : 'Blocked or invalid image'
          : altLabel
            ? `Image failed to load: ${altLabel}`
            : 'Image failed to load'}
      </span>
    );
  }

  return (
    <span className="chat-plot-card">
      <span className="chat-plot-canvas">
        <img
          src={safeExternalUrl}
          alt={alt ?? ''}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="chat-plot-img"
          onError={() => setFailed(true)}
        />
      </span>
      {altLabel && <span className="chat-plot-caption">{altLabel}</span>}
    </span>
  );
}
