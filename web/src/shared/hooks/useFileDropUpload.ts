import { useRef, useState, type DragEvent } from 'react';
import { isFileDrag } from '../lib/fileDrop.ts';

export interface FileDropZoneOptions {
  /** Handles the accepted dropped files (already filtered). */
  onUpload: (files: File[]) => Promise<void> | void;
  /** Optional filter applied before `onUpload`; returning [] cancels the drop. */
  filterFiles?: (files: File[]) => File[];
  /** Optional gate for whether the current target can accept files. */
  canDrop?: () => boolean;
  /** Stop propagation on dragover/drop (nested drop zones). Default true. */
  stopPropagation?: boolean;
  /** Ignore dragleave events whose relatedTarget is still inside the zone. */
  ignoreNestedDragLeave?: boolean;
  /** Clear the active drag target even when the drop carries no files. */
  clearOnDrop?: boolean;
  /** Render the `data-file-drop` highlight attribute. Default true. */
  dataFileDrop?: boolean;
}

export interface FileDropZoneProps {
  'data-file-drop'?: 'true';
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: (event?: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
}

export interface UseFileDropUploadResult {
  activeKey: string | null;
  isDragging: (key: string) => boolean;
  getDropProps: (key: string, options: FileDropZoneOptions) => FileDropZoneProps;
}

/**
 * Shared drag detection and file-drop upload handling for drop targets.
 * Tracks which keyed zone is hovered and calls the zone's upload handler with
 * the dropped files.
 */
export function useFileDropUpload(): UseFileDropUploadResult {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const activeKeyRef = useRef<string | null>(null);

  const setActive = (key: string | null) => {
    if (activeKeyRef.current === key) return;
    activeKeyRef.current = key;
    setActiveKey(key);
  };

  const getDropProps = (
    key: string,
    {
      onUpload,
      filterFiles,
      canDrop,
      stopPropagation = true,
      ignoreNestedDragLeave = false,
      clearOnDrop = false,
      dataFileDrop = true,
    }: FileDropZoneOptions,
  ): FileDropZoneProps => ({
    'data-file-drop':
      dataFileDrop && activeKey === key ? 'true' : undefined,
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!isFileDrag(e.dataTransfer.types)) return;
      if (canDrop && !canDrop()) return;
      e.preventDefault();
      if (stopPropagation) e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      setActive(key);
    },
    onDragLeave: (e?: DragEvent<HTMLElement>) => {
      if (
        e &&
        ignoreNestedDragLeave &&
        e.currentTarget.contains(e.relatedTarget as Node | null)
      ) {
        return;
      }
      if (activeKeyRef.current === key) setActive(null);
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (clearOnDrop) setActive(null);
      if (e.dataTransfer.files.length === 0) return;
      if (canDrop && !canDrop()) return;
      e.preventDefault();
      if (stopPropagation) e.stopPropagation();
      if (!clearOnDrop) setActive(null);
      const allFiles = Array.from(e.dataTransfer.files);
      const files = filterFiles ? filterFiles(allFiles) : allFiles;
      if (files.length === 0) return;
      void onUpload(files);
    },
  });

  return {
    activeKey,
    isDragging: (key: string) => activeKey === key,
    getDropProps,
  };
}
