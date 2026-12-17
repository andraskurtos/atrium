import {
  useCallback,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type RefObject,
} from 'react';
import type { ChatAttachment } from '../../types/atrium';
import { uploadChatAttachment } from './chatClient';
import { errorMessage } from '../../shared/lib/errorMessage';

export const MAX_CHAT_ATTACHMENTS = 5;
export const MAX_CHAT_ATTACHMENTS_ERROR =
  'Maximum 5 attachments per message.';

export interface UseChatAttachmentsResult {
  pendingAttachments: ChatAttachment[];
  uploadingFiles: boolean;
  uploadError: string | null;
  isDragOver: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  handleUploadFiles: (fileList: FileList | File[]) => Promise<void>;
  handleFileInputChange: (e: ChangeEvent<HTMLInputElement>) => void;
  handlePaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  handleDragOver: (e: DragEvent<HTMLElement>) => void;
  handleDragLeave: (e: DragEvent<HTMLElement>) => void;
  handleDrop: (e: DragEvent<HTMLElement>) => void;
  removeAttachment: (id: string) => void;
  appendAttachment: (attachment: ChatAttachment) => void;
  clearAttachments: () => void;
  clearUploadError: () => void;
  openFilePicker: () => void;
}

export function useChatAttachments(): UseChatAttachmentsResult {
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleUploadFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const remainingSlots = MAX_CHAT_ATTACHMENTS - pendingAttachments.length;
    if (remainingSlots <= 0) {
      setUploadError(MAX_CHAT_ATTACHMENTS_ERROR);
      return;
    }

    const toUpload = files.slice(0, remainingSlots);
    setUploadError(null);
    setUploadingFiles(true);
    try {
      const uploaded: ChatAttachment[] = [];
      for (const file of toUpload) {
        const dto = await uploadChatAttachment(file);
        uploaded.push(dto);
      }
      setPendingAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setUploadError(errorMessage(err, 'File upload failed.'));
    } finally {
      setUploadingFiles(false);
    }
  }

  function handleFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files) {
      void handleUploadFiles(e.target.files);
    }
    e.target.value = '';
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].kind === 'file') {
        const f = items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void handleUploadFiles(files);
    }
  }

  function handleDragOver(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  }

  function handleDragLeave(e: DragEvent<HTMLElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  }

  function handleDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void handleUploadFiles(e.dataTransfer.files);
    }
  }

  const removeAttachment = useCallback((id: string) => {
    setPendingAttachments((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const appendAttachment = useCallback((attachment: ChatAttachment) => {
    setPendingAttachments((prev) => [...prev, attachment]);
  }, []);

  const clearAttachments = useCallback(() => {
    setPendingAttachments([]);
  }, []);

  const clearUploadError = useCallback(() => {
    setUploadError(null);
  }, []);

  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  return {
    pendingAttachments,
    uploadingFiles,
    uploadError,
    isDragOver,
    fileInputRef,
    handleUploadFiles,
    handleFileInputChange,
    handlePaste,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    removeAttachment,
    appendAttachment,
    clearAttachments,
    clearUploadError,
    openFilePicker,
  };
}
