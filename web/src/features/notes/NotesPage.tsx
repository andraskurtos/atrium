import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  deleteAttachment,
  downloadAttachment,
  formatFileSize,
  getAttachmentMeta,
  invalidateSketchPreviewCache,
  isPdfAttachment,
  listAttachments,
  resolveAttachmentOwnerForNote,
  uploadAttachment,
  type UploadAttachmentOptions,
} from './attachmentsClient';
import { useFileDropUpload } from './useFileDropUpload';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { usePersistedBoolean } from './usePersistedBoolean';
import { useConfirmTarget } from '../../shared/hooks/useConfirmTarget';
import { InlineConfirm } from '../../shared/components/InlineConfirm';
import { createKeyedTaskQueue } from './keyedTaskQueue';
import {
  createEmptyInkDocument,
  exportInkPageToPngBlob,
  parseInkDocument,
  serializeInkDocument,
  type InkDocument,
} from './inkEngine';
import {
  blobToBase64,
  createNoteSketch,
  getNoteSketch,
  transcribeHandwriting,
  updateNoteSketch,
} from './sketchClient';
import {
  parseFrontmatter,
  stripFrontmatterForReading,
  updateFrontmatterTags,
  updateFrontmatterTitleIfPresent,
} from './frontmatter';
import {
  insertCallout,
  insertCodeBlock,
  insertHorizontalRule,
  insertImage,
  insertLink,
  insertMathBlock,
  insertWikilink,
  setHeading,
  toggleBlockquote,
  toggleBold,
  toggleItalic,
} from './markdownCommands';
import { createReadingMarkdownComponents } from './markdownReading';
import { ReadingMarkdown } from './ReadingMarkdown';
import {
  countWordsAndChars,
  DEFAULT_SAMPLE_NOTE,
} from './markdownUtils';
import {
  extractNoteCitations,
  type ParsedNoteCitation,
} from './noteCitations';
import {
  buildWikilinkNoteEntries,
  isIsoDateTarget,
  resolveNewNoteDestination,
  resolveWikilinkTarget,
  type OpenWikilinkDetail,
  type WikilinkNoteEntry,
} from './noteWikilinks';
import {
  deleteUniversityExplainer,
  getUniversityExplainer,
  listGeneralExplainers,
  restoreUniversityExplainerRevision,
} from '../study/explainerClient';
import {
  createNote,
  createNoteFolder,
  deleteNote,
  deleteNoteFolder,
  getNote,
  getNotesTree,
  NoteConflictError,
  openLinkedNote,
  searchNotes,
  updateNote,
  updateNoteFolder,
  type NoteSearchMode,
} from './notesClient';
import {
  createRecipe,
  getRecipeByNoteId,
} from './recipesClient';
import { useVoice } from '../chat/useVoice';
import { resolveReadAloudText } from '../chat/voiceHelpers';
import type {
  AttachmentSummary,
  EventNotesGroup,
  LearningCurriculumNotesTree,
  NoteDetail,
  NoteFolder,
  NoteSummary,
  NoteTagCount,
  PendingNoteTarget,
  RecipeDetail,
  RecipeSummary,
  ThemePreference,
  UniversityExplainerDetail,
  UniversityExplainerSummary,
  UniversitySemesterNotesTree,
  VoiceConfig,
} from '../../types/atrium';
import { ExplainerViewerModal } from '../study/ExplainerViewerModal';
import { MenuIcon, MoreHorizontalIcon } from '../../shared/components/Icons';
import { InkCanvas } from './InkCanvas';
import { NotesToolbarCollapse } from './NotesToolbarCollapse';
import { SegmentedToggle } from '../../shared/components/SegmentedToggle';
import {
  FileTextIcon,
  MicIcon,
  PencilIcon,
  SparklesIcon,
  SpeakerIcon,
  StopIcon,
} from '../../shared/components/Icons';
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
} from './MarkdownEditor';
import { MobileActionSheet, type ActionSheetItem } from '../../shared/components/MobileActionSheet';
import { NotePropertiesBar } from './NotePropertiesBar';
import { NotesSidebar } from './NotesSidebar';
import { NoteSourcesFooter } from './NoteSourcesFooter';
import { ReadAloudScriptPanel } from './ReadAloudScriptPanel';
import { RecipeIngredientsPanel } from './RecipeIngredientsPanel';
import { NoteReadPane, PdfViewerPane } from './SplitPanes';
import { SplitView } from '../../shared/components/SplitView';
import { errorMessage } from '../../shared/lib/errorMessage';
import { useOfflineSyncStatus } from '../offline/useOfflineSyncStatus';
import { ConflictResolutionDialog } from '../offline/ConflictResolutionDialog';
import { useConflictResolutionDialog } from '../offline/useConflictResolutionDialog';
import { entityIdsFromKeys } from '../offline/conflicts';
import { getPendingRestorableNotesDraft } from '../offline/runtime';
import { useOfflineStatus } from '../offline/OfflineStatus';
import { NeedsConnectionNotice, OfflineFeatureGate } from '../offline/OfflineFeatureGate';
import {
  canUseOnlineFeature,
  getOfflineNotePlaceholders,
  needsConnectionMessage,
  replaceOfflineMediaWithPlaceholders,
} from '../offline/offlineScope';

type SplitPaneState =
  | {
      kind: 'note';
      noteId: string;
      section?: string | null;
      quote?: string | null;
      jumpKey?: number;
    }
  | {
      kind: 'pdf';
      attachment: AttachmentSummary;
      page?: number | null;
      quote?: string | null;
      jumpKey?: number;
    }
  | null;

export type NotesViewMode = 'live' | 'reading' | 'source';

type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';

const SIDEBAR_STORAGE_KEY = 'atrium.notes.sidebar.open';
const TOOLBAR_COLLAPSED_STORAGE_KEY = 'atrium.notes.toolbar.collapsed';
const AUTOSAVE_DELAY_MS = 700;

interface NotesPageProps {
  userId: string;
  initialTarget?: PendingNoteTarget | null;
  onConsumeInitialTarget?: () => void;
  onJumpToUniversityCourse?: (courseId: string) => void;
  onJumpToLearningCurriculum?: (curriculumId: string) => void;
  theme?: ThemePreference;
  voiceConfig?: VoiceConfig | null;
  explainerRefreshKey?: number;
  onIterateExplainerInChat?: (
    explainer: UniversityExplainerDetail,
    errorContext?: string,
  ) => void;
  onAnnounce: (message: string) => void;
}

function replaceSketchPreviewVersion(
  content: string,
  sketchId: string,
  newUrl: string,
): string {
  const escaped = sketchId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `/api/notes/sketches/${escaped}/preview(?:\\?[^)\\s]*)?`,
    'gi',
  );
  return content.replace(re, newUrl);
}

function insertTranscriptBelowSketchImage(
  content: string,
  sketchId: string,
  transcript: string,
): string {
  const cleanTranscript = transcript.trim();
  if (!cleanTranscript) return content;
  const targetPrefix = `/api/notes/sketches/${sketchId.toLowerCase()}/preview`;
  const lines = content.split('\n');
  const lineIdx = lines.findIndex((line) =>
    line.toLowerCase().includes(targetPrefix),
  );
  if (lineIdx === -1) {
    const sep = content.trim().length > 0 ? '\n\n' : '';
    return `${content}${sep}${cleanTranscript}\n`;
  }
  const before = lines.slice(0, lineIdx + 1).join('\n');
  const after = lines.slice(lineIdx + 1).join('\n');
  return after.trim().length > 0
    ? `${before}\n\n${cleanTranscript}\n\n${after.replace(/^\n+/, '')}`
    : `${before}\n\n${cleanTranscript}\n`;
}

export function NotesPage({
  userId,
  initialTarget = null,
  onConsumeInitialTarget,
  onJumpToUniversityCourse,
  onJumpToLearningCurriculum,
  theme = 'system',
  voiceConfig = null,
  explainerRefreshKey = 0,
  onIterateExplainerInChat,
  onAnnounce,
}: NotesPageProps) {
  const { isOffline } = useOfflineStatus();
  const mobileInitialSidebar =
    typeof window !== 'undefined' && window.innerWidth < 768;
  const [sidebarOpen, toggleSidebar, setSidebarOpen] = usePersistedBoolean(
    SIDEBAR_STORAGE_KEY,
    !mobileInitialSidebar,
    { ignoreStoredValue: mobileInitialSidebar },
  );
  const [toolbarCollapsed, toggleToolbarCollapsed] = usePersistedBoolean(
    TOOLBAR_COLLAPSED_STORAGE_KEY,
    false,
  );
  const [folders, setFolders] = useState<NoteFolder[]>([]);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [generalExplainers, setGeneralExplainers] = useState<
    UniversityExplainerSummary[]
  >([]);
  const [activeExplainer, setActiveExplainer] =
    useState<UniversityExplainerDetail | null>(null);
  const voice = useVoice(voiceConfig);
  const [showReadAloudScript, setShowReadAloudScript] = useState(false);
  const [savingReadAloudScript, setSavingReadAloudScript] = useState(false);
  const [loadingExplainer, setLoadingExplainer] = useState(false);
  const explainerRequestIdRef = useRef(0);
  const activeExplainerIdRef = useRef<string | null>(null);
  activeExplainerIdRef.current = activeExplainer?.id ?? null;

  useEffect(() => {
    let active = true;
    void listGeneralExplainers()
      .then((list) => {
        if (active) setGeneralExplainers(list);
      })
      .catch(() => {
        if (active) setGeneralExplainers([]);
      });
    return () => {
      active = false;
    };
  }, [explainerRefreshKey]);

  useEffect(() => {
    const currentId = activeExplainerIdRef.current;
    if (!currentId || explainerRefreshKey === 0) return;
    let active = true;
    void getUniversityExplainer(currentId)
      .then((detail) => {
        if (active && activeExplainerIdRef.current === currentId) {
          setActiveExplainer(detail);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [explainerRefreshKey]);

  const handleCloseExplainer = () => {
    explainerRequestIdRef.current += 1;
    setLoadingExplainer(false);
    setActiveExplainer(null);
  };

  const handleOpenExplainer = async (explainerId: string) => {
    const reqId = ++explainerRequestIdRef.current;
    setLoadingExplainer(true);
    try {
      const detail = await getUniversityExplainer(explainerId);
      if (explainerRequestIdRef.current !== reqId) return;
      setActiveExplainer(detail);
    } catch (err) {
      if (explainerRequestIdRef.current !== reqId) return;
      onAnnounce(
        errorMessage(err, 'Could not load explainer'),
      );
    } finally {
      if (explainerRequestIdRef.current === reqId) {
        setLoadingExplainer(false);
      }
    }
  };

  const handleRestoreExplainerRevision = async (
    explainerId: string,
    version: number,
  ) => {
    try {
      const updated = await restoreUniversityExplainerRevision(
        explainerId,
        version,
      );
      if (activeExplainerIdRef.current === updated.id) {
        setActiveExplainer(updated);
      }
      setGeneralExplainers((prev) =>
        prev.map((e) =>
          e.id === updated.id
            ? {
                ...e,
                title: updated.title,
                description: updated.description,
                version: updated.version,
                updatedAt: updated.updatedAt,
              }
            : e,
        ),
      );
      onAnnounce(`Restored v${version} as v${updated.version}`);
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not restore revision'),
      );
    }
  };

  const handleDeleteExplainer = async (explainerId: string) => {
    try {
      await deleteUniversityExplainer(explainerId);
      setGeneralExplainers((prev) => prev.filter((e) => e.id !== explainerId));
      handleCloseExplainer();
      onAnnounce('Explainer deleted');
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not delete explainer'),
      );
    }
  };
  const [universityTree, setUniversityTree] = useState<
    UniversitySemesterNotesTree[]
  >([]);
  const [learningTree, setLearningTree] = useState<
    LearningCurriculumNotesTree[]
  >([]);
  const [eventsTree, setEventsTree] = useState<EventNotesGroup[]>([]);
  const [dailyNotes, setDailyNotes] = useState<NoteSummary[]>([]);
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [activeRecipe, setActiveRecipe] = useState<RecipeDetail | null>(null);
  const [tags, setTags] = useState<NoteTagCount[]>([]);
  const [treeLoading, setTreeLoading] = useState(true);
  const [noteArtifacts, setNoteArtifacts] = useState<AttachmentSummary[]>([]);
  const [uploadingArtifact, setUploadingArtifact] = useState(false);
  const { activeKey: activeFileDropKey, getDropProps } = useFileDropUpload();
  const [splitPane, setSplitPane] = useState<SplitPaneState>(null);
  const [splitSide, setSplitSide] = useState<'left' | 'right'>('right');
  const inlineImageInputRef = useRef<HTMLInputElement | null>(null);
  const noteArtifactInputRef = useRef<HTMLInputElement | null>(null);

  // Embedded sketch modal state
  const [sketchModalOpen, setSketchModalOpen] = useState(false);
  const [editingSketchId, setEditingSketchId] = useState<string | null>(null);
  const [editingSketchTitle, setEditingSketchTitle] = useState('Sketch');
  const [sketchModalDoc, setSketchModalDoc] = useState<InkDocument>(() =>
    createEmptyInkDocument('dots', 'landscape'),
  );
  const [sketchModalSaving, setSketchModalSaving] = useState(false);
  const [sketchModalError, setSketchModalError] = useState<string | null>(null);
  const [transcribingSketchId, setTranscribingSketchId] = useState<string | null>(
    null,
  );
  const sketchModalExportPngRef = useRef<(() => Promise<Blob>) | null>(null);

  // Full-page handwritten note workspace state
  const [handwrittenDoc, setHandwrittenDoc] = useState<InkDocument>(() =>
    createEmptyInkDocument('dots', 'portrait'),
  );
  const [handwrittenLoading, setHandwrittenLoading] = useState(false);
  const [handwrittenSketchSaveState, setHandwrittenSketchSaveState] = useState<
    'idle' | 'saving' | 'saved' | 'error'
  >('idle');
  const [handwrittenDrawerOpen, setHandwrittenDrawerOpen] = useState(false);
  const [handwrittenFullscreen, setHandwrittenFullscreen] = useState(false);
  const [transcribingHandwrittenPage, setTranscribingHandwrittenPage] =
    useState(false);
  const [inkToolbarSlot, setInkToolbarSlot] = useState<HTMLElement | null>(null);
  const [handwrittenTranscriptNotice, setHandwrittenTranscriptNotice] =
    useState<string | null>(null);
  const handwrittenSaveTimerRef = useRef<number | null>(null);
  const handwrittenExportPngRef = useRef<(() => Promise<Blob>) | null>(null);
  const handwrittenDirtyRef = useRef<{
    sketchId: string;
    doc: InkDocument;
    title: string;
  } | null>(null);
  const [sketchTaskQueue] = useState(createKeyedTaskQueue);
  const loadedHandwrittenSketchIdRef = useRef<string | null>(null);
  const handwrittenDocRef = useRef<InkDocument>(handwrittenDoc);
  handwrittenDocRef.current = handwrittenDoc;

  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<NoteSearchMode>('titles');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [searchResults, setSearchResults] = useState<NoteSummary[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchRefreshTick, setSearchRefreshTick] = useState(0);

  // In-note Ctrl+F / Ctrl+H find & replace state
  const [findOpen, setFindOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceValue, setReplaceValue] = useState('');
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findMatchIndex, setFindMatchIndex] = useState(0);
  const [findMatchCount, setFindMatchCount] = useState(0);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [activeNote, setActiveNote] = useState<NoteDetail | null>(null);
  const [noteLoading, setNoteLoading] = useState(false);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [mode, setMode] = useState<NotesViewMode>('live');
  const [editorMode, setEditorMode] = useState<'live' | 'source'>('live');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflictNote, setConflictNote] = useState<NoteDetail | null>(null);
  const { conflictDialog, openConflictDialog, closeConflictDialog } =
    useConflictResolutionDialog(onAnnounce);
  const noteDeleteConfirm = useConfirmTarget<string>();
  const cancelNoteDelete = noteDeleteConfirm.cancel;
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const modeRef = useRef<NotesViewMode>(mode);
  const selectedNoteIdRef = useRef<string | null>(selectedNoteId);
  const activeNoteRef = useRef<NoteDetail | null>(activeNote);
  const draftTitleRef = useRef(draftTitle);
  const draftContentRef = useRef(draftContent);
  const titleEditedInPropertiesRef = useRef(false);
  const dirtyRef = useRef(false);
  const conflictRef = useRef(false);
  const editSeqRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);
  const loadSeqRef = useRef(0);
  const [noteTaskQueue] = useState(createKeyedTaskQueue);
  const latestVersionByNoteRef = useRef<Map<string, number>>(new Map());
  const offlineSyncStatus = useOfflineSyncStatus();
  const pendingNoteIds = useMemo(
    () => entityIdsFromKeys(offlineSyncStatus.pendingEntityKeys, 'note'),
    [offlineSyncStatus.pendingEntityKeys],
  );
  const conflictedNoteIds = useMemo(
    () => entityIdsFromKeys(offlineSyncStatus.conflictedEntityKeys, 'note'),
    [offlineSyncStatus.conflictedEntityKeys],
  );
  const pendingFolderIds = useMemo(
    () => entityIdsFromKeys(offlineSyncStatus.pendingEntityKeys, 'noteFolder'),
    [offlineSyncStatus.pendingEntityKeys],
  );
  const conflictedFolderIds = useMemo(
    () => entityIdsFromKeys(offlineSyncStatus.conflictedEntityKeys, 'noteFolder'),
    [offlineSyncStatus.conflictedEntityKeys],
  );

  modeRef.current = mode;
  selectedNoteIdRef.current = selectedNoteId;
  activeNoteRef.current = activeNote;
  draftTitleRef.current = draftTitle;
  draftContentRef.current = draftContent;

  const [localPr1Draft, setLocalPr1Draft] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void getPendingRestorableNotesDraft(userId)
      .then((draft) => {
        if (active) setLocalPr1Draft(draft);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userId, offlineSyncStatus.pendingCount, offlineSyncStatus.lastSyncedAt]);

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const refreshTree = useCallback(async () => {
    const data = await getNotesTree();
    setFolders(data.folders);
    setNotes(data.notes);
    setUniversityTree(data.university ?? []);
    setLearningTree(data.learningCurriculums ?? []);
    setEventsTree(data.events ?? []);
    setDailyNotes(data.daily ?? []);
    setRecipes(data.recipes ?? []);
    setTags(data.tags);
    setSearchRefreshTick((t) => t + 1);
    return data;
  }, []);

  const handleConflictResolved = useCallback(async () => {
    await refreshTree().catch(() => undefined);
    const current = activeNoteRef.current;
    if (!current) return;
    try {
      const detail = await getNote(current.id);
      setActiveNote(detail);
      activeNoteRef.current = detail;
      setSelectedNoteId(detail.id);
      setDraftTitle(detail.title);
      draftTitleRef.current = detail.title;
      setDraftContent(detail.content);
      draftContentRef.current = detail.content;
      dirtyRef.current = false;
    } catch {
      setActiveNote(null);
      activeNoteRef.current = null;
      setSelectedNoteId(null);
    }
  }, [refreshTree]);

  useEffect(() => {
    if (!activeNote || activeNote.linkKind !== 'recipe') {
      setActiveRecipe(null);
      return;
    }
    let cancelled = false;
    getRecipeByNoteId(activeNote.id)
      .then((detail) => {
        if (!cancelled) setActiveRecipe(detail);
      })
      .catch(() => {
        if (!cancelled) setActiveRecipe(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeNote?.id, activeNote?.linkKind, activeNote?.version]);

  const enqueueNoteTask = useCallback(
    (noteId: string, task: () => Promise<void>): Promise<void> =>
      noteTaskQueue.enqueue(noteId, task),
    [noteTaskQueue],
  );

  const persistNote = useCallback(
    (
      noteId: string,
      payload: {
        title?: string;
        content: string;
        overrideExpectedVersion?: number;
      },
      editSeqAtStart: number,
      trackUiState: boolean,
    ) => {
      if (trackUiState) {
        setSaveState('saving');
        setSaveError(null);
      }

      return enqueueNoteTask(noteId, async () => {
        const expectedVersion =
          payload.overrideExpectedVersion ??
          latestVersionByNoteRef.current.get(noteId);
        try {
          const updated = await updateNote(noteId, {
            title: payload.title,
            content: payload.content,
            expectedVersion,
          });
          latestVersionByNoteRef.current.set(noteId, updated.version);

          if (selectedNoteIdRef.current === noteId) {
            setActiveNote(updated);
            activeNoteRef.current = updated;
            if (editSeqRef.current === editSeqAtStart) {
              dirtyRef.current = false;
              titleEditedInPropertiesRef.current = false;
              conflictRef.current = false;
              setDraftTitle(updated.title);
              if (trackUiState) {
                setSaveState('saved');
                setConflictNote(null);
              }
            }
          }
          void refreshTree().catch(() => undefined);
        } catch (err) {
          if (err instanceof NoteConflictError) {
            if (selectedNoteIdRef.current === noteId && trackUiState) {
              conflictRef.current = true;
              setSaveState('conflict');
              setConflictNote(err.currentNote);
            } else {
              onAnnounce('A note was modified in another session');
            }
            return;
          }
          if (selectedNoteIdRef.current === noteId && trackUiState) {
            setSaveState('error');
            setSaveError(
              errorMessage(err, 'Could not save note.'),
            );
          } else {
            onAnnounce('Could not save note changes');
          }
        }
      });
    },
    [enqueueNoteTask, onAnnounce, refreshTree],
  );

  const flushCurrentNote = useCallback(
    (trackUiState: boolean) => {
      clearSaveTimer();
      const note = activeNoteRef.current;
      if (!note || !dirtyRef.current || conflictRef.current) return;

      const capturedSeq = editSeqRef.current;
      const shouldSendTitle =
        modeRef.current !== 'source' || titleEditedInPropertiesRef.current;
      dirtyRef.current = false;

      void persistNote(
        note.id,
        {
          title: shouldSendTitle
            ? draftTitleRef.current.trim() || 'Untitled'
            : undefined,
          content: draftContentRef.current,
        },
        capturedSeq,
        trackUiState,
      );
    },
    [clearSaveTimer, persistNote],
  );

  const closeMobileSidebar = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  }, [setSidebarOpen]);

  const openNote = useCallback(
    async (noteId: string) => {
      if (selectedNoteIdRef.current && selectedNoteIdRef.current !== noteId) {
        flushCurrentNote(false);
        if (handwrittenSaveTimerRef.current !== null) {
          window.clearTimeout(handwrittenSaveTimerRef.current);
          handwrittenSaveTimerRef.current = null;
        }
        const dirtySketch = handwrittenDirtyRef.current;
        if (dirtySketch) {
          handwrittenDirtyRef.current = null;
          void sketchTaskQueue.enqueue(dirtySketch.sketchId, async () => {
            const page =
              dirtySketch.doc.pages[dirtySketch.doc.activePageIndex] ??
              dirtySketch.doc.pages[0];
            let previewPngBase64: string | null = null;
            if (page) {
              const blob = await exportInkPageToPngBlob(page);
              previewPngBase64 = await blobToBase64(blob);
            }
            await updateNoteSketch(dirtySketch.sketchId, {
              title: dirtySketch.title.trim() || 'Sketch',
              strokeJson: serializeInkDocument(dirtySketch.doc),
              previewPngBase64,
              pageCount: dirtySketch.doc.pages.length,
            });
            invalidateSketchPreviewCache(dirtySketch.sketchId);
          });
        }
      }

      const seq = ++loadSeqRef.current;
      setSelectedNoteId(noteId);
      cancelNoteDelete();
      closeMobileSidebar();
      setConflictNote(null);
      conflictRef.current = false;
      setSaveState('idle');
      setSaveError(null);
      setNoteLoading(true);

      try {
        if (noteTaskQueue.hasPending(noteId)) {
          await noteTaskQueue.waitFor(noteId);
        }
        if (seq !== loadSeqRef.current) return;

        const detail = await getNote(noteId);
        if (seq !== loadSeqRef.current) return;

        latestVersionByNoteRef.current.set(detail.id, detail.version);
        setActiveNote(detail);
        activeNoteRef.current = detail;
        setDraftTitle(detail.title);
        draftTitleRef.current = detail.title;
        setDraftContent(detail.content);
        draftContentRef.current = detail.content;
        dirtyRef.current = false;
        titleEditedInPropertiesRef.current = false;
        editSeqRef.current += 1;
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setSelectedNoteId(activeNoteRef.current?.id ?? null);
        onAnnounce(errorMessage(err, 'Could not load note'));
      } finally {
        if (seq === loadSeqRef.current) {
          setNoteLoading(false);
        }
      }
    },
    [flushCurrentNote, noteTaskQueue, onAnnounce, sketchTaskQueue, cancelNoteDelete],
  );

  const switchMode = useCallback(
    (nextMode: NotesViewMode) => {
      // Flush before changing modeRef so Source-mode YAML title edits keep their precedence
      if (dirtyRef.current) {
        flushCurrentNote(true);
      }
      modeRef.current = nextMode;
      setMode(nextMode);
      if (nextMode !== 'reading') {
        setEditorMode(nextMode);
        requestAnimationFrame(() => editorRef.current?.focus());
      }
    },
    [flushCurrentNote],
  );

  const readingArticleRef = useRef<HTMLElement | null>(null);
  const pendingSectionJumpRef = useRef<string | null>(null);
  const pendingWikilinkCreatesRef = useRef<Set<string>>(new Set());

  const wikilinkNotes = useMemo(() => {
    const base = buildWikilinkNoteEntries({
      notes,
      folders,
      university: universityTree,
      events: eventsTree,
      daily: dailyNotes,
    });
    if (!activeNote) return base;
    const liveTitle = draftTitle.trim() || activeNote.title;
    return base.map((entry) =>
      entry.id === activeNote.id ? { ...entry, title: liveTitle } : entry,
    );
  }, [activeNote, dailyNotes, draftTitle, eventsTree, folders, notes, universityTree]);

  const wikilinkNotesRef = useRef<WikilinkNoteEntry[]>(wikilinkNotes);
  const foldersRef = useRef<NoteFolder[]>(folders);
  wikilinkNotesRef.current = wikilinkNotes;
  foldersRef.current = folders;

  const jumpToSectionInMainPane = useCallback((section: string) => {
    const normTarget = section.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!normTarget) return;

    if (modeRef.current === 'reading') {
      const container = readingArticleRef.current;
      if (!container) return;
      container
        .querySelectorAll('.note-citation-target-highlight')
        .forEach((el) => el.classList.remove('note-citation-target-highlight'));
      const headings = Array.from(
        container.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'),
      );
      const exact = headings.find(
        (h) =>
          (h.textContent ?? '').toLowerCase().replace(/\s+/g, ' ').trim() ===
          normTarget,
      );
      const matched =
        exact ??
        headings.find((h) =>
          (h.textContent ?? '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim()
            .includes(normTarget),
        );
      if (matched) {
        matched.classList.add('note-citation-target-highlight');
        matched.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    editorRef.current?.scrollToHeading(section);
  }, []);

  useEffect(() => {
    if (noteLoading || !activeNote || !pendingSectionJumpRef.current) return;
    const section = pendingSectionJumpRef.current;
    pendingSectionJumpRef.current = null;
    const rafId = requestAnimationFrame(() => {
      jumpToSectionInMainPane(section);
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeNote, jumpToSectionInMainPane, mode, noteLoading]);

  const handleOpenWikilink = useCallback(
    async (
      detail: OpenWikilinkDetail,
      options?: {
        fromSplitPane?: boolean;
        explicitEntries?: readonly WikilinkNoteEntry[];
        explicitFolders?: readonly NoteFolder[];
      },
    ) => {
      const fromSplit = Boolean(options?.fromSplitPane);
      const entries = options?.explicitEntries ?? wikilinkNotesRef.current;
      const currentFolders = options?.explicitFolders ?? foldersRef.current;

      // 1. Same-note #section link (e.g. [[#Overview]] or [[#Overview|Overview]])
      if (!detail.target && detail.section) {
        if (fromSplit) {
          setSplitPane((prev) =>
            prev && prev.kind === 'note'
              ? { ...prev, section: detail.section, jumpKey: Date.now() }
              : prev,
          );
          return;
        }
        if (detail.openInSplit && activeNoteRef.current) {
          citationReqIdRef.current += 1;
          setSplitPane({
            kind: 'note',
            noteId: activeNoteRef.current.id,
            section: detail.section,
            jumpKey: Date.now(),
          });
          closeMobileSidebar();
          return;
        }
        jumpToSectionInMainPane(detail.section);
        return;
      }

      if (!detail.target) return;

      // 2. Existing note in vault
      const resolved = resolveWikilinkTarget(detail.target, entries);
      if (resolved) {
        if (detail.openInSplit) {
          citationReqIdRef.current += 1;
          setSplitPane({
            kind: 'note',
            noteId: resolved.id,
            section: detail.section,
            jumpKey: Date.now(),
          });
          closeMobileSidebar();
          return;
        }

        if (fromSplit) {
          if (resolved.id === selectedNoteIdRef.current) {
            if (detail.section) {
              jumpToSectionInMainPane(detail.section);
            } else {
              editorRef.current?.focus();
            }
            return;
          }
          citationReqIdRef.current += 1;
          setSplitPane({
            kind: 'note',
            noteId: resolved.id,
            section: detail.section,
            jumpKey: Date.now(),
          });
          return;
        }

        if (resolved.id === selectedNoteIdRef.current) {
          if (detail.section) {
            jumpToSectionInMainPane(detail.section);
          }
          closeMobileSidebar();
          return;
        }

        pendingSectionJumpRef.current = detail.section;
        await openNote(resolved.id);
        return;
      }

      // 3. Unresolved [[Note name]] — create & open like Obsidian
      if (isOffline) {
        onAnnounce(needsConnectionMessage('linkedNoteCreate'));
        return;
      }
      const createKey = detail.target.trim().toLowerCase();
      if (pendingWikilinkCreatesRef.current.has(createKey)) {
        return;
      }
      pendingWikilinkCreatesRef.current.add(createKey);
      flushCurrentNote(false);
      try {
        if (isIsoDateTarget(detail.target)) {
          const dailyDetail = await openLinkedNote({
            kind: 'daily',
            dailyDate: detail.target.trim(),
          });
          latestVersionByNoteRef.current.set(
            dailyDetail.id,
            dailyDetail.version,
          );
          await refreshTree();
          if (detail.openInSplit || fromSplit) {
            citationReqIdRef.current += 1;
            setSplitPane({
              kind: 'note',
              noteId: dailyDetail.id,
              section: detail.section,
              jumpKey: Date.now(),
            });
            closeMobileSidebar();
          } else {
            pendingSectionJumpRef.current = detail.section;
            await openNote(dailyDetail.id);
            if (modeRef.current === 'reading') {
              switchMode('live');
            }
          }
          return;
        }

        const fallbackFolderId =
          activeNoteRef.current &&
          (!activeNoteRef.current.linkKind ||
            activeNoteRef.current.linkKind === 'general')
            ? activeNoteRef.current.folderId
            : null;
        const { title, folderId } = resolveNewNoteDestination(
          detail.target,
          currentFolders,
          fallbackFolderId,
        );
        const created = await createNote({
          title,
          folderId,
          content: '',
        });
        latestVersionByNoteRef.current.set(created.id, created.version);
        await refreshTree();

        if (detail.openInSplit || fromSplit) {
          citationReqIdRef.current += 1;
          setSplitPane({ kind: 'note', noteId: created.id });
          closeMobileSidebar();
          onAnnounce(`Created note "${created.title}"`);
          return;
        }

        selectedNoteIdRef.current = created.id;
        setSelectedNoteId(created.id);
        setActiveNote(created);
        activeNoteRef.current = created;
        setDraftTitle(created.title);
        draftTitleRef.current = created.title;
        setDraftContent(created.content);
        draftContentRef.current = created.content;
        dirtyRef.current = false;
        conflictRef.current = false;
        setSaveState('idle');
        setConflictNote(null);
        if (modeRef.current === 'reading') {
          switchMode('live');
        } else {
          requestAnimationFrame(() => editorRef.current?.focus());
        }
        closeMobileSidebar();
        onAnnounce(`Created note "${created.title}"`);
      } catch (err) {
        onAnnounce(
          errorMessage(err, 'Could not create linked note'),
        );
      } finally {
        pendingWikilinkCreatesRef.current.delete(createKey);
      }
    },
    [
      closeMobileSidebar,
      flushCurrentNote,
      isOffline,
      jumpToSectionInMainPane,
      onAnnounce,
      openNote,
      refreshTree,
      switchMode,
    ],
  );

  // Initial vault tree load
  useEffect(() => {
    let active = true;
    setTreeLoading(true);
    void refreshTree()
      .then((data) => {
        if (!active) return;
        if (
          !initialTarget &&
          data.notes.length > 0 &&
          !selectedNoteIdRef.current
        ) {
          void openNote(data.notes[0].id);
        }
      })
      .catch(() => {
        if (active) onAnnounce('Could not load notes vault');
      })
      .finally(() => {
        if (active) setTreeLoading(false);
      });

    return () => {
      active = false;
    };
  }, [initialTarget, onAnnounce, openNote, refreshTree]);

  // Handle cross-view navigation targets from University, Calendar, or Daily Note wikilinks
  useEffect(() => {
    if (!initialTarget) return;
    if (
      isOffline &&
      (initialTarget.kind === 'daily' ||
        initialTarget.kind === 'university_item' ||
        initialTarget.kind === 'calendar_event' ||
        initialTarget.kind === 'new_course_note' ||
        initialTarget.kind === 'new_learning_curriculum_note' ||
        initialTarget.kind === 'new_learning_topic_note')
    ) {
      onAnnounce(needsConnectionMessage('linkedNoteCreate'));
      onConsumeInitialTarget?.();
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        if (initialTarget.kind === 'note_id') {
          await openNote(initialTarget.noteId);
        } else if (initialTarget.kind === 'wikilink') {
          const treeData = await refreshTree();
          if (cancelled) return;
          const entries = buildWikilinkNoteEntries({
            notes: treeData.notes,
            folders: treeData.folders,
            university: treeData.university,
            events: treeData.events,
            daily: treeData.daily,
          });
          await handleOpenWikilink(
            {
              target: initialTarget.target,
              section: initialTarget.section ?? null,
              alias: null,
              openInSplit: false,
            },
            {
              explicitEntries: entries,
              explicitFolders: treeData.folders,
            },
          );
        } else if (initialTarget.kind === 'new_course_note') {
          flushCurrentNote(false);
          const created = await createNote({
            title: 'Untitled',
            universityCourseId: initialTarget.universityCourseId,
            content: '',
          });
          if (cancelled) return;
          latestVersionByNoteRef.current.set(created.id, created.version);
          await refreshTree();
          await openNote(created.id);
        } else if (initialTarget.kind === 'new_learning_curriculum_note') {
          flushCurrentNote(false);
          const created = await createNote({
            title: initialTarget.defaultTitle ?? 'Untitled',
            learningCurriculumId: initialTarget.learningCurriculumId,
            content: '',
          });
          if (cancelled) return;
          latestVersionByNoteRef.current.set(created.id, created.version);
          await refreshTree();
          await openNote(created.id);
        } else if (initialTarget.kind === 'new_learning_topic_note') {
          flushCurrentNote(false);
          const created = await createNote({
            title: initialTarget.defaultTitle ?? 'Untitled',
            learningCurriculumId: initialTarget.learningCurriculumId,
            learningTopicId: initialTarget.learningTopicId,
            content: '',
          });
          if (cancelled) return;
          latestVersionByNoteRef.current.set(created.id, created.version);
          await refreshTree();
          await openNote(created.id);
        } else if (initialTarget.kind === 'university_item') {
          flushCurrentNote(false);
          const detail = await openLinkedNote({
            kind: 'university_item',
            universityActivityItemId: initialTarget.universityActivityItemId,
          });
          if (cancelled) return;
          latestVersionByNoteRef.current.set(detail.id, detail.version);
          await refreshTree();
          await openNote(detail.id);
        } else if (initialTarget.kind === 'calendar_event') {
          flushCurrentNote(false);
          const detail = await openLinkedNote({
            kind: 'calendar_event',
            calendarEventId: initialTarget.calendarEventId,
            occurrenceStartAt: initialTarget.occurrenceStartAt ?? null,
          });
          if (cancelled) return;
          latestVersionByNoteRef.current.set(detail.id, detail.version);
          await refreshTree();
          await openNote(detail.id);
        } else if (initialTarget.kind === 'daily') {
          flushCurrentNote(false);
          const detail = await openLinkedNote({
            kind: 'daily',
            dailyDate: initialTarget.dailyDate,
          });
          if (cancelled) return;
          latestVersionByNoteRef.current.set(detail.id, detail.version);
          await refreshTree();
          await openNote(detail.id);
        }
      } catch (err) {
        if (!cancelled) {
          onAnnounce(
            errorMessage(err, 'Could not open linked note'),
          );
        }
      } finally {
        if (!cancelled) {
          onConsumeInitialTarget?.();
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    flushCurrentNote,
    handleOpenWikilink,
    initialTarget,
    isOffline,
    onAnnounce,
    onConsumeInitialTarget,
    openNote,
    refreshTree,
  ]);

  // Load visible artifacts for the active note (or its linked uni item / event)
  const refreshActiveArtifacts = useCallback(async (note: NoteDetail | null) => {
    if (!note) {
      setNoteArtifacts([]);
      return;
    }
    try {
      const { filter } = resolveAttachmentOwnerForNote(note);
      const list = await listAttachments(filter);
      if (activeNoteRef.current?.id === note.id) {
        setNoteArtifacts(list);
      }
    } catch {
      if (activeNoteRef.current?.id === note.id) {
        setNoteArtifacts([]);
      }
    }
  }, []);

  useEffect(() => {
    void refreshActiveArtifacts(activeNote);
  }, [activeNote, refreshActiveArtifacts]);

  // Flush pending edits on unmount
  useEffect(() => {
    return () => {
      clearSaveTimer();
      const note = activeNoteRef.current;
      if (note && dirtyRef.current && !conflictRef.current) {
        dirtyRef.current = false;
        const shouldSendTitle =
          modeRef.current !== 'source' || titleEditedInPropertiesRef.current;
        void enqueueNoteTask(note.id, async () => {
          await updateNote(note.id, {
            title: shouldSendTitle
              ? draftTitleRef.current.trim() || 'Untitled'
              : undefined,
            content: draftContentRef.current,
            expectedVersion: latestVersionByNoteRef.current.get(note.id),
          }).catch(() => undefined);
        });
      }
    };
  }, [clearSaveTimer, enqueueNoteTask]);

  // Debounced search & multi-tag filter
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed && selectedTags.length === 0) {
      setSearchResults(null);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      const run = async () => {
        if (selectedTags.length > 0) {
          const perTagResults = await Promise.all(
            selectedTags.map((tag) =>
              searchNotes({
                q: searchMode !== 'tags' && trimmed ? trimmed : undefined,
                searchIn: searchMode !== 'tags' && trimmed ? searchMode : undefined,
                tag,
              }),
            ),
          );
          const merged = new Map<string, NoteSummary>();
          for (const list of perTagResults) {
            for (const note of list) {
              merged.set(note.id, note);
            }
          }
          return Array.from(merged.values()).sort((a, b) =>
            b.updatedAt.localeCompare(a.updatedAt),
          );
        }

        return searchNotes({
          q: trimmed || undefined,
          searchIn: trimmed ? searchMode : undefined,
        });
      };

      void run()
        .then((res) => {
          if (!cancelled) setSearchResults(res);
        })
        .catch(() => {
          if (!cancelled) setSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedTags, searchMode, searchQuery, searchRefreshTick]);

  // Keyboard shortcuts: Cmd/Ctrl+E (Reading toggle), Cmd/Ctrl+\ (Sidebar), Cmd/Ctrl+F (Find), Ctrl+H / Cmd+Alt+F (Replace)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey) {
        return;
      }
      if (document.querySelector('dialog[open]')) {
        return;
      }

      const key = event.key.toLowerCase();

      if (
        activeNoteRef.current &&
        ((event.ctrlKey && !event.metaKey && !event.altKey && key === 'h') ||
          (event.metaKey && event.altKey && key === 'f'))
      ) {
        event.preventDefault();
        if (modeRef.current === 'reading') {
          switchMode('live');
        }
        setFindOpen(true);
        setReplaceOpen(true);
        requestAnimationFrame(() => {
          if (findInputRef.current && !findInputRef.current.value) {
            findInputRef.current.focus();
          } else {
            replaceInputRef.current?.focus();
            replaceInputRef.current?.select();
          }
        });
        return;
      }

      if (event.altKey) {
        return;
      }

      if (key === 'e') {
        event.preventDefault();
        switchMode(modeRef.current === 'reading' ? 'live' : 'reading');
      } else if (event.key === '\\') {
        event.preventDefault();
        toggleSidebar();
      } else if (key === 'f' && activeNoteRef.current) {
        event.preventDefault();
        if (modeRef.current === 'reading') {
          switchMode('live');
        }
        setFindOpen(true);
        requestAnimationFrame(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [switchMode, toggleSidebar]);

  const scheduleAutoSave = useCallback(() => {
    clearSaveTimer();
    const note = activeNoteRef.current;
    if (!note || conflictRef.current) return;

    const capturedSeq = editSeqRef.current;
    const capturedNoteId = note.id;
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      if (
        !dirtyRef.current ||
        conflictRef.current ||
        selectedNoteIdRef.current !== capturedNoteId
      ) {
        return;
      }
      const shouldSendTitle =
        modeRef.current !== 'source' || titleEditedInPropertiesRef.current;
      void persistNote(
        capturedNoteId,
        {
          title: shouldSendTitle
            ? draftTitleRef.current.trim() || 'Untitled'
            : undefined,
          content: draftContentRef.current,
        },
        capturedSeq,
        true,
      );
    }, AUTOSAVE_DELAY_MS);
  }, [clearSaveTimer, persistNote]);

  const handleContentChange = useCallback(
    (nextContent: string) => {
      setDraftContent(nextContent);
      draftContentRef.current = nextContent;
      dirtyRef.current = true;
      editSeqRef.current += 1;
      if (!conflictRef.current) {
        setSaveState('idle');
        scheduleAutoSave();
      }
    },
    [scheduleAutoSave],
  );

  const handleTitleChange = (nextTitle: string) => {
    setDraftTitle(nextTitle);
    draftTitleRef.current = nextTitle;
    titleEditedInPropertiesRef.current = true;
    const syncedContent = updateFrontmatterTitleIfPresent(
      draftContentRef.current,
      nextTitle,
    );
    if (syncedContent !== draftContentRef.current) {
      setDraftContent(syncedContent);
      draftContentRef.current = syncedContent;
    }
    dirtyRef.current = true;
    editSeqRef.current += 1;
    if (!conflictRef.current) {
      setSaveState('idle');
      scheduleAutoSave();
    }
  };

  const parsedFm = useMemo(() => parseFrontmatter(draftContent), [draftContent]);

  const handleAddTag = (tag: string) => {
    const nextContent = updateFrontmatterTags(draftContentRef.current, [
      ...parsedFm.tags,
      tag,
    ]);
    handleContentChange(nextContent);
  };

  const handleRemoveTag = (tag: string) => {
    const nextContent = updateFrontmatterTags(
      draftContentRef.current,
      parsedFm.tags.filter((t) => t !== tag),
    );
    handleContentChange(nextContent);
  };

  const handleCreateCourseNote = async (universityCourseId: string) => {
    if (!canUseOnlineFeature('linkedNoteCreate', isOffline)) {
      onAnnounce(needsConnectionMessage('linkedNoteCreate'));
      return;
    }
    flushCurrentNote(false);
    try {
      const created = await createNote({
        title: 'Untitled',
        universityCourseId,
        content: '',
      });
      latestVersionByNoteRef.current.set(created.id, created.version);
      await refreshTree();
      await openNote(created.id);
      if (modeRef.current === 'reading') {
        switchMode('live');
      }
      onAnnounce('Created course note');
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not create course note'),
      );
    }
  };

  const handleCreateLearningCurriculumNote = async (
    learningCurriculumId: string,
  ) => {
    if (!canUseOnlineFeature('linkedNoteCreate', isOffline)) {
      onAnnounce(needsConnectionMessage('linkedNoteCreate'));
      return;
    }
    flushCurrentNote(false);
    try {
      const created = await createNote({
        title: 'Untitled',
        learningCurriculumId,
        content: '',
      });
      latestVersionByNoteRef.current.set(created.id, created.version);
      await refreshTree();
      await openNote(created.id);
      if (modeRef.current === 'reading') {
        switchMode('live');
      }
      closeMobileSidebar();
      onAnnounce('Created curriculum note');
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not create curriculum note'),
      );
    }
  };

  const handleCreateLearningTopicNote = async (learningTopicId: string) => {
    if (!canUseOnlineFeature('linkedNoteCreate', isOffline)) {
      onAnnounce(needsConnectionMessage('linkedNoteCreate'));
      return;
    }
    flushCurrentNote(false);
    try {
      const created = await createNote({
        title: 'Untitled',
        learningTopicId,
        content: '',
      });
      latestVersionByNoteRef.current.set(created.id, created.version);
      await refreshTree();
      await openNote(created.id);
      if (modeRef.current === 'reading') {
        switchMode('live');
      }
      closeMobileSidebar();
      onAnnounce('Created topic note');
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not create topic note'),
      );
    }
  };

  const handleUploadSidebarArtifact = async (
    file: File,
    owner: Omit<UploadAttachmentOptions, 'kind'>,
  ) => {
    if (isOffline) {
      onAnnounce(needsConnectionMessage('attachmentUpload'));
      return;
    }
    try {
      await uploadAttachment(file, { kind: 'artifact', ...owner });
      await refreshTree();
      if (activeNoteRef.current) {
        await refreshActiveArtifacts(activeNoteRef.current);
      }
      onAnnounce(`Uploaded "${file.name}"`);
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not upload artifact'),
      );
    }
  };

  const handleUploadInlineImage = useCallback(
    async (file: File): Promise<{ url: string; alt: string } | null> => {
      if (isOffline) {
        onAnnounce(needsConnectionMessage('attachmentUpload'));
        return null;
      }
      const note = activeNoteRef.current;
      if (!note) return null;
      try {
        const uploaded = await uploadAttachment(file, {
          kind: 'inline_image',
          noteId: note.id,
        });
        const alt =
          file.name.replace(/\.[^.]+$/, '').trim() || 'pasted-image';
        onAnnounce(`Inserted image "${uploaded.fileName}"`);
        return { url: uploaded.url, alt };
      } catch (err) {
        onAnnounce(
          errorMessage(err, 'Could not upload image'),
        );
        return null;
      }
    },
    [isOffline, onAnnounce],
  );

  const handleToolbarImagePicked = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const uploaded = await handleUploadInlineImage(file);
    if (uploaded) {
      editorRef.current?.insertImageMarkdown(uploaded.alt, uploaded.url);
    }
  };

  const handleNoteArtifactPicked = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const note = activeNoteRef.current;
    if (!file || !note) return;
    if (isOffline) {
      onAnnounce(needsConnectionMessage('attachmentUpload'));
      return;
    }
    setUploadingArtifact(true);
    try {
      const { upload } = resolveAttachmentOwnerForNote(note);
      await uploadAttachment(file, { kind: 'artifact', ...upload });
      await refreshActiveArtifacts(note);
      await refreshTree();
      onAnnounce(`Attached "${file.name}"`);
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not attach file'),
      );
    } finally {
      setUploadingArtifact(false);
    }
  };

  const handleDeleteNoteArtifact = async (artifact: AttachmentSummary) => {
    if (isOffline) {
      onAnnounce(needsConnectionMessage('attachmentEdit'));
      return;
    }
    try {
      await deleteAttachment(artifact.id);
      setNoteArtifacts((prev) => prev.filter((a) => a.id !== artifact.id));
      await refreshTree();
      onAnnounce(`Removed "${artifact.fileName}"`);
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not delete attachment'),
      );
    }
  };

  const handleCreateNote = async (
    folderId: string | null,
    initialTitle = 'Untitled',
    initialContent = '',
  ) => {
    flushCurrentNote(false);
    flushHandwrittenSketch();
    try {
      const created = await createNote({
        title: initialTitle,
        folderId,
        content: initialContent,
      });
      latestVersionByNoteRef.current.set(created.id, created.version);
      await refreshTree();
      setSelectedNoteId(created.id);
      setActiveNote(created);
      activeNoteRef.current = created;
      setDraftTitle(created.title);
      draftTitleRef.current = created.title;
      setDraftContent(created.content);
      draftContentRef.current = created.content;
      dirtyRef.current = false;
      conflictRef.current = false;
      setSaveState('idle');
      setConflictNote(null);
      if (modeRef.current === 'reading') {
        switchMode('live');
      }
      closeMobileSidebar();
      onAnnounce(`Created note "${created.title}"`);
    } catch (err) {
      onAnnounce(errorMessage(err, 'Could not create note'));
    }
  };

  const handleCreateHandwrittenNote = async (folderId: string | null) => {
    if (isOffline) {
      onAnnounce(needsConnectionMessage('inkSketch'));
      return;
    }
    flushCurrentNote(false);
    flushHandwrittenSketch();
    try {
      const created = await createNote({
        title: 'Untitled Handwritten Note',
        folderId,
        content: '',
        noteKind: 'handwritten',
      });
      latestVersionByNoteRef.current.set(created.id, created.version);
      await refreshTree();
      await openNote(created.id);
      closeMobileSidebar();
      onAnnounce(`Created handwritten note "${created.title}"`);
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not create handwritten note'),
      );
    }
  };

  const enqueueSketchSave = useCallback(
    (sketchId: string, task: () => Promise<void>) =>
      sketchTaskQueue.enqueue(sketchId, task),
    [sketchTaskQueue],
  );

  const clearPendingHandwrittenSketch = useCallback(() => {
    if (handwrittenSaveTimerRef.current !== null) {
      window.clearTimeout(handwrittenSaveTimerRef.current);
      handwrittenSaveTimerRef.current = null;
    }
    handwrittenDirtyRef.current = null;
    loadedHandwrittenSketchIdRef.current = null;
    setHandwrittenSketchSaveState('idle');
  }, []);

  const persistHandwrittenSketch = useCallback(
    (sketchId: string, doc: InkDocument, title: string) => {
      if (isOffline) {
        onAnnounce(needsConnectionMessage('inkSketch'));
        return Promise.resolve();
      }
      return enqueueSketchSave(sketchId, async () => {
        if (activeNoteRef.current?.primarySketchId === sketchId) {
          setHandwrittenSketchSaveState('saving');
        }
        try {
          const page = doc.pages[doc.activePageIndex] ?? doc.pages[0];
          let previewPngBase64: string | null = null;
          if (page) {
            const blob = await exportInkPageToPngBlob(page);
            previewPngBase64 = await blobToBase64(blob);
          }
          await updateNoteSketch(sketchId, {
            title: title.trim() || 'Sketch',
            strokeJson: serializeInkDocument(doc),
            previewPngBase64,
            pageCount: doc.pages.length,
          });
          invalidateSketchPreviewCache(sketchId);
          if (activeNoteRef.current?.primarySketchId === sketchId) {
            setHandwrittenSketchSaveState('saved');
          }
        } catch (err) {
          if (activeNoteRef.current?.primarySketchId === sketchId) {
            setHandwrittenSketchSaveState('error');
          }
          onAnnounce(
            errorMessage(err, 'Could not save handwritten sketch'),
          );
        }
      });
    },
    [enqueueSketchSave, isOffline, onAnnounce],
  );

  const flushHandwrittenSketch = useCallback(() => {
    if (handwrittenSaveTimerRef.current !== null) {
      window.clearTimeout(handwrittenSaveTimerRef.current);
      handwrittenSaveTimerRef.current = null;
    }
    const dirty = handwrittenDirtyRef.current;
    if (dirty) {
      handwrittenDirtyRef.current = null;
      void persistHandwrittenSketch(dirty.sketchId, dirty.doc, dirty.title);
    }
  }, [persistHandwrittenSketch]);

  const activeNoteId = activeNote?.id ?? null;

  useEffect(() => {
    voice.cancelListening();
    voice.stopSpeaking();
  }, [activeNoteId, mode, voice.cancelListening, voice.stopSpeaking]);
  const activeNoteKind = activeNote?.noteKind ?? 'markdown';
  const activePrimarySketchId = activeNote?.primarySketchId ?? null;

  useEffect(() => {
    if (!handwrittenFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        setHandwrittenFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handwrittenFullscreen]);

  useEffect(() => {
    if (
      !activeNoteId ||
      activeNoteKind !== 'handwritten' ||
      !activePrimarySketchId
    ) {
      loadedHandwrittenSketchIdRef.current = null;
      setHandwrittenLoading(false);
      setHandwrittenSketchSaveState('idle');
      setHandwrittenTranscriptNotice(null);
      setHandwrittenFullscreen(false);
      return;
    }

    const sketchId = activePrimarySketchId;
    if (loadedHandwrittenSketchIdRef.current === sketchId) {
      return;
    }

    let cancelled = false;
    setHandwrittenLoading(true);
    setHandwrittenSketchSaveState('idle');
    setHandwrittenTranscriptNotice(null);

    void (async () => {
      try {
        if (sketchTaskQueue.hasPending(sketchId)) {
          await sketchTaskQueue.waitFor(sketchId);
        }
        if (cancelled) return;
        const sketch = await getNoteSketch(sketchId);
        if (cancelled) return;
        const parsed = parseInkDocument(sketch.strokeJson, 'dots', 'portrait');
        loadedHandwrittenSketchIdRef.current = sketchId;
        setHandwrittenDoc(parsed);
        handwrittenDocRef.current = parsed;
      } catch (err) {
        if (cancelled) return;
        const fallback = createEmptyInkDocument('dots', 'portrait');
        loadedHandwrittenSketchIdRef.current = sketchId;
        setHandwrittenDoc(fallback);
        handwrittenDocRef.current = fallback;
        onAnnounce(
          errorMessage(err, 'Could not load handwritten note'),
        );
      } finally {
        if (!cancelled) setHandwrittenLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      flushHandwrittenSketch();
    };
  }, [
    activeNoteId,
    activeNoteKind,
    activePrimarySketchId,
    flushHandwrittenSketch,
    onAnnounce,
    sketchTaskQueue,
  ]);

  const handleHandwrittenDocChange = useCallback(
    (nextDoc: InkDocument) => {
      setHandwrittenDoc(nextDoc);
      handwrittenDocRef.current = nextDoc;
      const sketchId = activeNoteRef.current?.primarySketchId;
      if (!sketchId) return;
      const titleSnapshot = draftTitleRef.current;
      handwrittenDirtyRef.current = {
        sketchId,
        doc: nextDoc,
        title: titleSnapshot,
      };
      setHandwrittenSketchSaveState('saving');

      if (handwrittenSaveTimerRef.current !== null) {
        window.clearTimeout(handwrittenSaveTimerRef.current);
      }
      handwrittenSaveTimerRef.current = window.setTimeout(() => {
        handwrittenSaveTimerRef.current = null;
        flushHandwrittenSketch();
      }, 1500);
    },
    [flushHandwrittenSketch],
  );

  const handleTranscribeHandwrittenPage = useCallback(async () => {
    if (isOffline) {
      onAnnounce(needsConnectionMessage('inkSketch'));
      return;
    }
    const note = activeNoteRef.current;
    if (!note || transcribingHandwrittenPage) return;
    const targetNoteId = note.id;

    setTranscribingHandwrittenPage(true);
    setSaveError(null);
    setHandwrittenTranscriptNotice(null);
    try {
      const page =
        handwrittenDocRef.current.pages[
          handwrittenDocRef.current.activePageIndex
        ] ?? handwrittenDocRef.current.pages[0];
      const blob = handwrittenExportPngRef.current
        ? await handwrittenExportPngRef.current()
        : await exportInkPageToPngBlob(page);
      const imageBase64 = await blobToBase64(blob);
      const res = await transcribeHandwriting({
        pageIndex: handwrittenDocRef.current.activePageIndex,
        imageBase64,
      });

      if (activeNoteRef.current?.id !== targetNoteId) {
        return;
      }

      const current = draftContentRef.current;
      const nextContent = current.trim()
        ? `${current.trimEnd()}\n\n${res.markdown.trim()}\n`
        : `${res.markdown.trim()}\n`;

      setDraftContent(nextContent);
      draftContentRef.current = nextContent;
      dirtyRef.current = true;
      editSeqRef.current += 1;
      flushCurrentNote(true);

      setHandwrittenDrawerOpen(true);
      const msg = `Transcribed with ${res.modelDisplayName}`;
      setHandwrittenTranscriptNotice(msg);
      onAnnounce(msg);
    } catch (err) {
      const msg =
        errorMessage(err, 'Handwriting transcription failed.');
      if (activeNoteRef.current?.id === targetNoteId) {
        setSaveError(msg);
      }
      onAnnounce(msg);
    } finally {
      setTranscribingHandwrittenPage(false);
    }
  }, [flushCurrentNote, isOffline, onAnnounce, transcribingHandwrittenPage]);

  const closeSketchModal = useCallback(() => {
    setSketchModalOpen(false);
    setEditingSketchId(null);
    setSketchModalError(null);
  }, []);

  const {
    dialogRef: sketchModalDialogRef,
    dialogProps: sketchModalDialogProps,
  } = useNativeDialog({
    isOpen: sketchModalOpen,
    onClose: closeSketchModal,
  });

  const handleOpenInsertSketch = useCallback(() => {
    if (isOffline) {
      onAnnounce(needsConnectionMessage('inkSketch'));
      return;
    }
    setEditingSketchId(null);
    setEditingSketchTitle('Sketch');
    setSketchModalDoc(createEmptyInkDocument('dots', 'landscape'));
    setSketchModalError(null);
    setSketchModalOpen(true);
  }, [isOffline, onAnnounce]);

  const handleOpenEditSketch = useCallback(
    async (sketchId: string) => {
      if (isOffline) {
        onAnnounce(needsConnectionMessage('inkSketch'));
        return;
      }
      const targetNoteId = activeNoteRef.current?.id ?? null;
      try {
        const sketch = await getNoteSketch(sketchId);
        if (targetNoteId && activeNoteRef.current?.id !== targetNoteId) {
          return;
        }
        setEditingSketchId(sketch.id);
        setEditingSketchTitle(sketch.title || 'Sketch');
        setSketchModalDoc(
          parseInkDocument(sketch.strokeJson, 'dots', 'landscape'),
        );
        setSketchModalError(null);
        setSketchModalOpen(true);
      } catch (err) {
        onAnnounce(
          errorMessage(err, 'Could not load sketch'),
        );
      }
    },
    [isOffline, onAnnounce],
  );

  const handleSaveSketchModal = useCallback(async () => {
    if (isOffline) {
      setSketchModalError(needsConnectionMessage('inkSketch'));
      return;
    }
    const note = activeNoteRef.current;
    if (!note || sketchModalSaving) return;
    const targetNoteId = note.id;

    setSketchModalSaving(true);
    setSketchModalError(null);
    try {
      const activePage =
        sketchModalDoc.pages[sketchModalDoc.activePageIndex] ??
        sketchModalDoc.pages[0];
      const blob = sketchModalExportPngRef.current
        ? await sketchModalExportPngRef.current()
        : await exportInkPageToPngBlob(activePage);
      const previewPngBase64 = await blobToBase64(blob);
      const strokeJson = serializeInkDocument(sketchModalDoc);

      if (editingSketchId) {
        const updated = await updateNoteSketch(editingSketchId, {
          title: editingSketchTitle.trim() || 'Sketch',
          strokeJson,
          previewPngBase64,
          pageCount: sketchModalDoc.pages.length,
        });
        invalidateSketchPreviewCache(editingSketchId);
        if (activeNoteRef.current?.id === targetNoteId) {
          const bustedUrl = `${updated.previewUrl ?? `/api/notes/sketches/${editingSketchId}/preview`}?v=${Date.now()}`;
          const nextContent = replaceSketchPreviewVersion(
            draftContentRef.current,
            editingSketchId,
            bustedUrl,
          );
          if (nextContent !== draftContentRef.current) {
            handleContentChange(nextContent);
            flushCurrentNote(true);
          }
        }
        onAnnounce('Updated sketch');
      } else {
        const created = await createNoteSketch({
          noteId: targetNoteId,
          title: editingSketchTitle.trim() || 'Sketch',
          strokeJson,
          previewPngBase64,
          pageCount: sketchModalDoc.pages.length,
        });
        if (activeNoteRef.current?.id === targetNoteId) {
          const url = `${created.previewUrl ?? `/api/notes/sketches/${created.id}/preview`}?v=${Date.now()}`;
          if (editorRef.current && modeRef.current !== 'reading') {
            editorRef.current.insertImageMarkdown(
              created.title || 'Sketch',
              url,
            );
          } else {
            const snippet = `![${created.title || 'Sketch'}](${url})\n`;
            const sep = draftContentRef.current.trim() ? '\n\n' : '';
            handleContentChange(`${draftContentRef.current}${sep}${snippet}`);
            flushCurrentNote(true);
          }
        }
        onAnnounce('Inserted sketch');
      }

      closeSketchModal();
    } catch (err) {
      setSketchModalError(
        errorMessage(err, 'Could not save sketch.'),
      );
    } finally {
      setSketchModalSaving(false);
    }
  }, [
    closeSketchModal,
    editingSketchId,
    editingSketchTitle,
    flushCurrentNote,
    handleContentChange,
    isOffline,
    onAnnounce,
    sketchModalDoc,
    sketchModalSaving,
  ]);

  const handleTranscribeEmbeddedSketch = useCallback(
    async (sketchId: string) => {
      if (isOffline) {
        onAnnounce(needsConnectionMessage('inkSketch'));
        return;
      }
      const targetNoteId = activeNoteRef.current?.id ?? null;
      if (!targetNoteId || transcribingSketchId) return;
      setTranscribingSketchId(sketchId);
      setSaveError(null);
      onAnnounce('Transcribing sketch with Vision AI…');
      try {
        const res = await transcribeHandwriting({ sketchId });
        if (activeNoteRef.current?.id !== targetNoteId) {
          return;
        }
        const nextContent = insertTranscriptBelowSketchImage(
          draftContentRef.current,
          sketchId,
          res.markdown,
        );
        handleContentChange(nextContent);
        flushCurrentNote(true);
        onAnnounce(`Transcribed with ${res.modelDisplayName}`);
      } catch (err) {
        const msg =
          errorMessage(err, 'Could not transcribe sketch.');
        if (activeNoteRef.current?.id === targetNoteId) {
          setSaveError(msg);
        }
        onAnnounce(msg);
      } finally {
        setTranscribingSketchId(null);
      }
    },
    [flushCurrentNote, handleContentChange, isOffline, onAnnounce, transcribingSketchId],
  );

  const handleCreateUniversityItemNote = async (itemId: string) => {
    if (isOffline) {
      onAnnounce(needsConnectionMessage('linkedNoteCreate'));
      return;
    }
    flushCurrentNote(false);
    flushHandwrittenSketch();
    try {
      const created = await createNote({
        title: 'Untitled',
        universityActivityItemId: itemId,
        content: '',
      });
      latestVersionByNoteRef.current.set(created.id, created.version);
      await refreshTree();
      setSelectedNoteId(created.id);
      setActiveNote(created);
      activeNoteRef.current = created;
      setDraftTitle(created.title);
      draftTitleRef.current = created.title;
      setDraftContent(created.content);
      draftContentRef.current = created.content;
      dirtyRef.current = false;
      conflictRef.current = false;
      setSaveState('idle');
      setConflictNote(null);
      if (modeRef.current === 'reading') {
        switchMode('live');
      }
      closeMobileSidebar();
      onAnnounce(`Created note "${created.title}"`);
    } catch (err) {
      onAnnounce(errorMessage(err, 'Could not create lecture note'));
    }
  };

  const handleDeleteCurrentNote = async () => {
    if (!activeNote) return;
    clearSaveTimer();
    clearPendingHandwrittenSketch();
    dirtyRef.current = false;
    try {
      await deleteNote(activeNote.id);
      noteDeleteConfirm.cancel();
      const nextTree = await refreshTree();
      if (nextTree.notes.length > 0) {
        await openNote(nextTree.notes[0].id);
      } else {
        setSelectedNoteId(null);
        setActiveNote(null);
        setDraftTitle('');
        setDraftContent('');
      }
      onAnnounce('Deleted note');
    } catch (err) {
      onAnnounce(errorMessage(err, 'Could not delete note'));
    }
  };

  const handleMoveAnyNoteToFolder = async (
    noteId: string,
    nextFolderId: string | null,
  ) => {
    if (activeNoteRef.current?.id === noteId) {
      flushCurrentNote(false);
    }
    await enqueueNoteTask(noteId, async () => {
      try {
        const updated = await updateNote(noteId, {
          folderId: nextFolderId,
          moveToRoot: nextFolderId === null,
        });
        latestVersionByNoteRef.current.set(updated.id, updated.version);
        if (selectedNoteIdRef.current === updated.id) {
          setActiveNote(updated);
          activeNoteRef.current = updated;
        }
        await refreshTree();
        const targetName = nextFolderId
          ? folders.find((f) => f.id === nextFolderId)?.name ?? 'folder'
          : 'Unfiled';
        onAnnounce(`Moved "${updated.title}" to ${targetName}`);
      } catch (err) {
        onAnnounce(errorMessage(err, 'Could not move note'));
      }
    });
  };

  const handleMoveNoteFolder = async (nextFolderId: string | null) => {
    const note = activeNoteRef.current;
    if (!note) return;
    await handleMoveAnyNoteToFolder(note.id, nextFolderId);
  };

  const handleSelectSearchResult = (noteId: string) => {
    const trimmed = searchQuery.trim();
    if (searchMode === 'content' && trimmed) {
      if (modeRef.current === 'reading') {
        switchMode('live');
      }
      setFindOpen(true);
      setFindQuery(trimmed);
      setFindMatchIndex(0);
    }
    void openNote(noteId);
  };

  const stepFindMatch = (delta: number) => {
    if (findMatchCount <= 0) return;
    setFindMatchIndex((prev) => {
      const next = ((prev + delta) % findMatchCount + findMatchCount) % findMatchCount;
      editorRef.current?.scrollToMatch(next);
      return next;
    });
  };

  const closeFindBar = () => {
    setFindOpen(false);
    setReplaceOpen(false);
    setFindQuery('');
    editorRef.current?.focus();
  };

  const handleReplaceCurrent = () => {
    if (findMatchCount <= 0 || !findQuery) return;
    const currentClamped =
      ((findMatchIndex % findMatchCount) + findMatchCount) % findMatchCount;
    const replaced = editorRef.current?.replaceCurrentMatch(
      replaceValue,
      currentClamped,
    );
    if (!replaced) return;

    const queryCmp = findCaseSensitive ? findQuery : findQuery.toLowerCase();
    const replCmp = findCaseSensitive
      ? replaceValue
      : replaceValue.toLowerCase();
    if (replCmp.includes(queryCmp)) {
      setFindMatchIndex(currentClamped + 1);
    } else if (findMatchCount > 1 && currentClamped >= findMatchCount - 1) {
      setFindMatchIndex(0);
    }
  };

  const handleReplaceAll = () => {
    if (findMatchCount <= 0 || !findQuery) return;
    const count = editorRef.current?.replaceAllMatches(replaceValue) ?? 0;
    if (count > 0) {
      setFindMatchIndex(0);
      onAnnounce(
        `Replaced ${count} ${count === 1 ? 'occurrence' : 'occurrences'}`,
      );
    }
  };

  const handleToggleNoteAgentRead = async () => {
    const note = activeNoteRef.current;
    if (!note) return;
    flushCurrentNote(false);
    await enqueueNoteTask(note.id, async () => {
      try {
        const latestAllowed = activeNoteRef.current?.allowAgentRead ?? note.allowAgentRead;
        const updated = await updateNote(note.id, {
          allowAgentRead: !latestAllowed,
        });
        latestVersionByNoteRef.current.set(updated.id, updated.version);
        if (selectedNoteIdRef.current === updated.id) {
          setActiveNote(updated);
          activeNoteRef.current = updated;
        }
        await refreshTree();
        onAnnounce(
          updated.allowAgentRead
            ? 'AI agents can now read this note'
            : 'Note hidden from AI agents',
        );
      } catch (err) {
        onAnnounce(
          errorMessage(err, 'Could not update agent access'),
        );
      }
    });
  };

  const handleChangeNoteSync = async (value: boolean | null) => {
    const note = activeNoteRef.current;
    if (!note) return;
    flushCurrentNote(false);
    await enqueueNoteTask(note.id, async () => {
      try {
        const updated = await updateNote(note.id, {
          syncToKnowledgeGraph: value,
        });
        latestVersionByNoteRef.current.set(updated.id, updated.version);
        if (selectedNoteIdRef.current === updated.id) {
          setActiveNote(updated);
          activeNoteRef.current = updated;
        }
        await refreshTree();
        onAnnounce(
          value === null
            ? 'Knowledge Map sync inherited'
            : value
              ? 'This note will sync to the Knowledge Map'
              : 'This note is excluded from the Knowledge Map',
        );
      } catch (err) {
        onAnnounce(
          errorMessage(err, 'Could not update Knowledge Map sync'),
        );
      }
    });
  };

  const handleToggleNoteReadAloud = () => {
    const note = activeNoteRef.current;
    if (!note) return;
    const noteVoiceId = `note:${note.id}`;
    if (
      voice.speakingId === noteVoiceId ||
      voice.ttsLoadingId === noteVoiceId
    ) {
      voice.stopSpeaking();
      return;
    }
    const textToSpeak = resolveReadAloudText({
      title: draftTitleRef.current || note.title,
      markdownContent: stripFrontmatterForReading(draftContentRef.current),
      readAloudScript: note.readAloudScript,
    });
    if (!textToSpeak) {
      onAnnounce('Nothing to read aloud in this note.');
      return;
    }
    voice.speak(textToSpeak, noteVoiceId);
  };

  const handleSaveReadAloudScript = async (nextScript: string | null) => {
    const note = activeNoteRef.current;
    if (!note) return;
    flushCurrentNote(false);
    setSavingReadAloudScript(true);
    try {
      await enqueueNoteTask(note.id, async () => {
        try {
          const updated = await updateNote(note.id, {
            readAloudScript: nextScript,
          });
          latestVersionByNoteRef.current.set(updated.id, updated.version);
          if (selectedNoteIdRef.current === updated.id) {
            setActiveNote(updated);
            activeNoteRef.current = updated;
          }
          onAnnounce(
            nextScript
              ? 'Read aloud script saved'
              : 'Read aloud script cleared (using auto-fallback)',
          );
        } catch (err) {
          onAnnounce(
            errorMessage(err, 'Could not update read aloud script'),
          );
        }
      });
    } finally {
      setSavingReadAloudScript(false);
    }
  };

  const handleCreateFolder = async (
    name: string,
    parentFolderId: string | null,
  ) => {
    try {
      await createNoteFolder({ name, parentFolderId });
      await refreshTree();
      onAnnounce(`Created folder "${name}"`);
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not create folder'),
      );
    }
  };

  const handleRenameFolder = async (folder: NoteFolder, name: string) => {
    try {
      await updateNoteFolder(folder.id, { name });
      await refreshTree();
      onAnnounce(`Renamed folder to "${name}"`);
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not rename folder'),
      );
    }
  };

  const handleToggleFolderAgent = async (folder: NoteFolder) => {
    try {
      const updated = await updateNoteFolder(folder.id, {
        allowAgentRead: !folder.allowAgentRead,
      });
      await refreshTree();
      if (activeNote) {
        const refreshedNote = await getNote(activeNote.id);
        setActiveNote(refreshedNote);
        activeNoteRef.current = refreshedNote;
      }
      onAnnounce(
        updated.allowAgentRead
          ? `AI agents can read "${updated.name}"`
          : `Hidden "${updated.name}" from AI agents`,
      );
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not update folder access'),
      );
    }
  };

  const handleUpdateFolderSync = async (
    folder: NoteFolder,
    value: boolean | null,
  ) => {
    try {
      await updateNoteFolder(folder.id, { syncToKnowledgeGraph: value });
      await refreshTree();
      onAnnounce(
        value === null
          ? `"${folder.name}" Knowledge Map sync inherited`
          : value
            ? `"${folder.name}" will sync to the Knowledge Map`
            : `"${folder.name}" excluded from the Knowledge Map`,
      );
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not update folder sync'),
      );
    }
  };

  const handleDeleteFolder = async (folder: NoteFolder) => {
    try {
      await deleteNoteFolder(folder.id);
      const nextTree = await refreshTree();
      if (
        selectedNoteIdRef.current &&
        !nextTree.notes.some((n) => n.id === selectedNoteIdRef.current)
      ) {
        clearSaveTimer();
        clearPendingHandwrittenSketch();
        dirtyRef.current = false;
        conflictRef.current = false;
        setConflictNote(null);
        setSaveState('idle');
        setSaveError(null);
        if (nextTree.notes.length > 0) {
          await openNote(nextTree.notes[0].id);
        } else {
          setSelectedNoteId(null);
          setActiveNote(null);
          activeNoteRef.current = null;
          setDraftTitle('');
          setDraftContent('');
        }
      }
      onAnnounce(`Deleted folder "${folder.name}"`);
    } catch (err) {
      onAnnounce(
        errorMessage(err, 'Could not delete folder'),
      );
    }
  };

  const handleReloadConflict = () => {
    if (!conflictNote) return;
    clearSaveTimer();
    latestVersionByNoteRef.current.set(conflictNote.id, conflictNote.version);
    setActiveNote(conflictNote);
    activeNoteRef.current = conflictNote;
    setDraftTitle(conflictNote.title);
    draftTitleRef.current = conflictNote.title;
    setDraftContent(conflictNote.content);
    draftContentRef.current = conflictNote.content;
    dirtyRef.current = false;
    titleEditedInPropertiesRef.current = false;
    conflictRef.current = false;
    editSeqRef.current += 1;
    setConflictNote(null);
    setSaveState('idle');
    setSaveError(null);
    onAnnounce('Loaded latest version from server');
  };

  const handleOverwriteConflict = () => {
    if (!conflictNote || !activeNote) return;
    clearSaveTimer();
    const serverVersion = conflictNote.version;
    const shouldSendTitle =
      modeRef.current !== 'source' || titleEditedInPropertiesRef.current;
    conflictRef.current = false;
    dirtyRef.current = false;
    setConflictNote(null);
    void persistNote(
      activeNote.id,
      {
        title: shouldSendTitle
          ? draftTitleRef.current.trim() || 'Untitled'
          : undefined,
        content: draftContentRef.current,
        overrideExpectedVersion: serverVersion,
      },
      editSeqRef.current,
      true,
    );
  };

  const canvasDropProps = getDropProps('canvas', {
    canDrop: () => Boolean(activeNoteRef.current),
    stopPropagation: false,
    ignoreNestedDragLeave: true,
    clearOnDrop: true,
    dataFileDrop: false,
    filterFiles: (files) =>
      files.filter(
        (f) =>
          modeRef.current === 'reading' ||
          !/^image\/(png|jpeg|webp|gif)$/i.test(f.type),
      ),
    onUpload: (files) => {
      const note = activeNoteRef.current;
      if (!note) return;
      if (isOffline) {
        onAnnounce(needsConnectionMessage('attachmentUpload'));
        return;
      }
      void (async () => {
        setUploadingArtifact(true);
        try {
          const { upload } = resolveAttachmentOwnerForNote(note);
          for (const file of files) {
            await uploadAttachment(file, { kind: 'artifact', ...upload });
          }
          await refreshActiveArtifacts(note);
          await refreshTree();
          onAnnounce(
            files.length === 1
              ? `Attached "${files[0].name}"`
              : `Attached ${files.length} files`,
          );
        } catch (err) {
          onAnnounce(
            errorMessage(err, 'Could not attach file'),
          );
        } finally {
          setUploadingArtifact(false);
        }
      })();
    },
  });

  const splitOptions = useMemo(() => {
    const noteOpts: Array<{ id: string; label: string }> = [];
    const pdfMap = new Map<string, { att: AttachmentSummary; label: string }>();
    const addPdf = (att: AttachmentSummary, label: string) => {
      if (isPdfAttachment(att) && !pdfMap.has(att.id)) {
        pdfMap.set(att.id, { att, label: `${label} · ${att.fileName}` });
      }
    };
    for (const n of notes) noteOpts.push({ id: n.id, label: n.title });
    for (const sem of universityTree) {
      for (const c of sem.courses) {
        const cl = c.code ?? c.name;
        for (const n of c.notes) noteOpts.push({ id: n.id, label: `${cl} · ${n.title}` });
        for (const a of c.artifacts) addPdf(a, cl);
        for (const act of c.activities) {
          for (const item of act.items) {
            const iNotes =
              item.notes && item.notes.length > 0
                ? item.notes
                : item.note
                  ? [item.note]
                  : [];
            for (const n of iNotes) {
              noteOpts.push({ id: n.id, label: `${cl} › ${item.title} · ${n.title}` });
            }
            for (const a of item.artifacts) addPdf(a, `${cl} › ${item.title}`);
          }
        }
      }
    }
    for (const curr of learningTree) {
      for (const n of curr.notes) {
        noteOpts.push({ id: n.id, label: `${curr.title} · ${n.title}` });
      }
      for (const a of curr.artifacts) addPdf(a, curr.title);
      for (const mod of curr.modules) {
        for (const topic of mod.topics) {
          for (const n of topic.notes) {
            noteOpts.push({
              id: n.id,
              label: `${curr.title} › ${topic.title} · ${n.title}`,
            });
          }
          for (const a of topic.artifacts) {
            addPdf(a, `${curr.title} › ${topic.title}`);
          }
        }
      }
    }
    for (const evt of eventsTree) {
      if (evt.sharedNote) {
        noteOpts.push({ id: evt.sharedNote.id, label: evt.sharedNote.title });
      }
      for (const a of evt.sharedArtifacts) addPdf(a, evt.title);
      for (const occ of evt.occurrences) {
        if (occ.note) noteOpts.push({ id: occ.note.id, label: occ.note.title });
        for (const a of occ.artifacts) addPdf(a, evt.title);
      }
    }
    for (const n of dailyNotes) {
      noteOpts.push({ id: n.id, label: `Daily · ${n.dailyDate ?? n.title}` });
    }
    for (const a of noteArtifacts) addPdf(a, 'This note');
    return {
      notes: noteOpts,
      pdfs: Array.from(pdfMap.values()),
    };
  }, [dailyNotes, eventsTree, learningTree, noteArtifacts, notes, universityTree]);

  const citationReqIdRef = useRef(0);

  const handleSplitSelect = (value: string) => {
    citationReqIdRef.current += 1;
    if (value.startsWith('note:')) {
      setSplitPane({ kind: 'note', noteId: value.slice(5) });
    } else if (value.startsWith('pdf:')) {
      const found = splitOptions.pdfs.find((p) => p.att.id === value.slice(4));
      if (found) setSplitPane({ kind: 'pdf', attachment: found.att });
    }
  };

  const handleViewPdf = (artifact: AttachmentSummary) => {
    citationReqIdRef.current += 1;
    setSplitPane({ kind: 'pdf', attachment: artifact });
    closeMobileSidebar();
  };

  const handleOpenNoteSplit = (noteId: string) => {
    if (noteId === selectedNoteIdRef.current) return;
    citationReqIdRef.current += 1;
    setSplitPane({ kind: 'note', noteId });
    closeMobileSidebar();
  };

  const handleOpenCitation = useCallback(
    async (citation: ParsedNoteCitation) => {
      if (citation.kind === 'web') {
        window.open(citation.url, '_blank', 'noopener,noreferrer');
        return;
      }

      const reqId = ++citationReqIdRef.current;

      if (citation.kind === 'note') {
        setSplitPane({
          kind: 'note',
          noteId: citation.id,
          section: citation.section,
          quote: citation.quote,
          jumpKey: Date.now(),
        });
        closeMobileSidebar();
        return;
      }

      const cached =
        splitOptions.pdfs.find((p) => p.att.id === citation.id)?.att ??
        noteArtifacts.find((a) => a.id === citation.id);
      if (cached) {
        if (!isPdfAttachment(cached)) {
          onAnnounce(`Cited attachment "${cached.fileName}" is not a PDF`);
          return;
        }
        setSplitPane({
          kind: 'pdf',
          attachment: cached,
          page: citation.page,
          quote: citation.quote,
          jumpKey: Date.now(),
        });
        closeMobileSidebar();
        return;
      }

      try {
        const fetched = await getAttachmentMeta(citation.id);
        if (citationReqIdRef.current !== reqId) return;
        if (!isPdfAttachment(fetched)) {
          onAnnounce(`Cited attachment "${fetched.fileName}" is not a PDF`);
          return;
        }
        setSplitPane({
          kind: 'pdf',
          attachment: fetched,
          page: citation.page,
          quote: citation.quote,
          jumpKey: Date.now(),
        });
        closeMobileSidebar();
      } catch (err) {
        if (citationReqIdRef.current !== reqId) return;
        const detail = errorMessage(err, '');
        onAnnounce(
          detail
            ? `Could not open cited PDF: ${detail}`
            : 'Could not open cited PDF',
        );
      }
    },
    [closeMobileSidebar, noteArtifacts, onAnnounce, splitOptions.pdfs],
  );

  useEffect(() => {
    const onOpenCitationEvent = (event: Event) => {
      const custom = event as CustomEvent<ParsedNoteCitation>;
      if (!custom.detail) return;
      void handleOpenCitation(custom.detail);
    };
    const onEditSketchEvent = (event: Event) => {
      const custom = event as CustomEvent<{ sketchId?: string }>;
      if (!custom.detail?.sketchId) return;
      void handleOpenEditSketch(custom.detail.sketchId);
    };
    const onTranscribeSketchEvent = (event: Event) => {
      const custom = event as CustomEvent<{ sketchId?: string }>;
      if (!custom.detail?.sketchId) return;
      void handleTranscribeEmbeddedSketch(custom.detail.sketchId);
    };
    window.addEventListener('atrium:open-citation', onOpenCitationEvent);
    window.addEventListener('atrium:edit-sketch', onEditSketchEvent);
    window.addEventListener('atrium:transcribe-sketch', onTranscribeSketchEvent);
    return () => {
      window.removeEventListener('atrium:open-citation', onOpenCitationEvent);
      window.removeEventListener('atrium:edit-sketch', onEditSketchEvent);
      window.removeEventListener(
        'atrium:transcribe-sketch',
        onTranscribeSketchEvent,
      );
    };
  }, [
    handleOpenCitation,
    handleOpenEditSketch,
    handleTranscribeEmbeddedSketch,
  ]);

  const readingBody = useMemo(
    () => stripFrontmatterForReading(draftContent),
    [draftContent],
  );
  const offlineReadingBody = useMemo(
    () =>
      isOffline ? replaceOfflineMediaWithPlaceholders(readingBody) : readingBody,
    [isOffline, readingBody],
  );
  const offlinePlaceholders = useMemo(
    () =>
      isOffline && activeNote
        ? getOfflineNotePlaceholders(activeNote, noteArtifacts)
        : [],
    [activeNote, isOffline, noteArtifacts],
  );
  const readingCitationIndex = useMemo(
    () => extractNoteCitations(readingBody),
    [readingBody],
  );
  const readingComponents = useMemo(
    () =>
      createReadingMarkdownComponents({
        onOpenCitation: (citation) => void handleOpenCitation(citation),
        citationIndex: readingCitationIndex,
        wikilinkNotes,
        onOpenWikilink: (detail) => void handleOpenWikilink(detail),
        onEditSketch: isOffline
          ? undefined
          : (sketchId) => void handleOpenEditSketch(sketchId),
        onTranscribeSketch: isOffline
          ? undefined
          : (sketchId) => void handleTranscribeEmbeddedSketch(sketchId),
      }),
    [
      handleOpenCitation,
      handleOpenEditSketch,
      handleOpenWikilink,
      handleTranscribeEmbeddedSketch,
      isOffline,
      readingCitationIndex,
      wikilinkNotes,
    ],
  );

  const handleSplitOpenInEditor = async (noteId: string) => {
    citationReqIdRef.current += 1;
    const previous = selectedNoteIdRef.current;
    await openNote(noteId);
    setSplitPane(previous && previous !== noteId ? { kind: 'note', noteId: previous } : null);
  };

  const toggleSplitSide = () =>
    setSplitSide((prev) => (prev === 'right' ? 'left' : 'right'));

  const closeSplit = () => {
    citationReqIdRef.current += 1;
    setSplitPane(null);
  };

  const splitPaneNode = splitPane ? (
    splitPane.kind === 'pdf' ? (
      <PdfViewerPane
        attachment={splitPane.attachment}
        initialPage={splitPane.page}
        highlightQuote={splitPane.quote}
        jumpKey={splitPane.jumpKey}
        onSwap={toggleSplitSide}
        onClose={closeSplit}
      />
    ) : (
      <NoteReadPane
        noteId={splitPane.noteId}
        refreshKey={notes.length + (activeNote?.version ?? 0)}
        targetSection={splitPane.section}
        highlightQuote={splitPane.quote}
        jumpKey={splitPane.jumpKey}
        wikilinkNotes={wikilinkNotes}
        onOpenCitation={(citation) => void handleOpenCitation(citation)}
        onOpenWikilink={(detail) =>
          void handleOpenWikilink(detail, { fromSplitPane: true })
        }
        onOpenInEditor={(id) => void handleSplitOpenInEditor(id)}
        onSwap={toggleSplitSide}
        onClose={closeSplit}
      />
    )
  ) : null;

  const stats = useMemo(() => countWordsAndChars(readingBody), [readingBody]);

  const mobileNoteActions: ActionSheetItem[] = activeNote
    ? [
        {
          id: 'note-read-aloud',
          label:
            voice.speakingId === `note:${activeNote.id}` ||
            voice.ttsLoadingId === `note:${activeNote.id}`
              ? 'Stop reading aloud'
              : 'Read note aloud',
          description: activeNote.readAloudScript?.trim()
            ? 'Uses this note’s Read Aloud script'
            : 'Auto-cleans Markdown, LaTeX, and image captions',
          onSelect: () => handleToggleNoteReadAloud(),
        },
        {
          id: 'note-read-aloud-script',
          label: showReadAloudScript
            ? 'Hide Read Aloud script'
            : activeNote.readAloudScript?.trim()
              ? 'View / edit Read Aloud script'
              : 'Add Read Aloud script',
          onSelect: () => setShowReadAloudScript((prev) => !prev),
        },
        ...(mode !== 'reading'
          ? [
              {
                id: 'note-find',
                label: 'Find & replace',
                onSelect: () => {
                  setFindOpen(true);
                  setReplaceOpen(true);
                  requestAnimationFrame(() => findInputRef.current?.focus());
                },
              },
            ]
          : []),
        {
          id: 'note-attach',
          label: uploadingArtifact ? 'Uploading file…' : 'Attach file',
          disabled: uploadingArtifact || isOffline,
          onSelect: () => noteArtifactInputRef.current?.click(),
        },
        {
          id: 'note-agent-access',
          label: activeNote.effectiveAllowAgentRead
            ? 'Hide from AI agents'
            : 'Allow AI agents to read',
          description:
            activeNote.allowAgentRead && !activeNote.effectiveAllowAgentRead
              ? 'Inherited hidden from parent folder'
              : undefined,
          disabled:
            activeNote.allowAgentRead && !activeNote.effectiveAllowAgentRead,
          onSelect: () => void handleToggleNoteAgentRead(),
        },
        ...(splitPane
          ? [
              {
                id: 'note-close-split',
                label: 'Close reference pane',
                onSelect: () => closeSplit(),
              },
            ]
          : []),
        {
          id: 'note-delete',
          label: 'Delete note',
          tone: 'danger',
          confirmLabel: 'Confirm delete note',
          onSelect: () => void handleDeleteCurrentNote(),
        },
      ]
    : [];

  const renderFormatButtons = () => {
    const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();
    return (
      <>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Heading 1"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => editorRef.current?.runCommand(setHeading(1))}
        >
          H1
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Heading 2"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(setHeading(2))}
        >
          H2
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Heading 3"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(setHeading(3))}
        >
          H3
        </button>
        <span className="notes-toolbar-sep" aria-hidden="true" />
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Bold (Cmd/Ctrl+B)"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(toggleBold)}
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Italic (Cmd/Ctrl+I)"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(toggleItalic)}
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Blockquote"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(toggleBlockquote)}
        >
          Quote
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Insert callout (> [!note])"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(insertCallout)}
        >
          Callout
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Insert code block (```lang)"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(insertCodeBlock)}
        >
          Code
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Insert LaTeX math ($...$ or $$...$$)"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(insertMathBlock)}
        >
          Math
        </button>
        <span className="notes-toolbar-sep" aria-hidden="true" />
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Insert note link [[Note]] (Cmd/Ctrl+Alt+K)"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(insertWikilink)}
        >
          [[Note]]
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Insert web link (Cmd/Ctrl+Shift+K)"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(insertLink)}
        >
          Link
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title={isOffline ? needsConnectionMessage('attachmentUpload') : 'Upload & insert image (Shift+Click for image URL)'}
          disabled={isOffline}
          onMouseDown={keepFocus}
          onClick={(e) => {
            if (isOffline) return;
            if (e.shiftKey) {
              editorRef.current?.runCommand(insertImage);
            } else {
              inlineImageInputRef.current?.click();
            }
          }}
        >
          Image
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title={isOffline ? needsConnectionMessage('inkSketch') : 'Insert handwritten sketch'}
          disabled={isOffline}
          onMouseDown={keepFocus}
          onClick={handleOpenInsertSketch}
        >
          <PencilIcon />
          Sketch
        </button>
        <button
          type="button"
          className={`btn btn-ghost btn-xs notes-fmt-btn voice-dictate-btn ${
            voice.isListening ? 'is-recording voice-recording-pulse' : ''
          }`}
          title={
            voice.isListening
              ? 'Stop dictation'
              : 'Dictate text at cursor'
          }
          aria-pressed={voice.isListening}
          disabled={
            mode === 'reading' ||
            (activeRecipe !== null && !activeRecipe.isOwner) ||
            voice.sttBusy
          }
          onMouseDown={keepFocus}
          onClick={() => {
            if (voice.isListening) {
              voice.stopListening();
            } else {
              const startNoteId = activeNoteRef.current?.id ?? null;
              voice.startListening((text) => {
                if (
                  !startNoteId ||
                  activeNoteRef.current?.id !== startNoteId ||
                  modeRef.current === 'reading'
                ) {
                  return;
                }
                const clean = text.trim();
                if (!clean) return;
                editorRef.current?.insertTextAtCursor(`${clean} `);
                onAnnounce('Dictated text inserted');
              });
            }
          }}
        >
          {voice.sttBusy ? (
            'Transcribing…'
          ) : voice.isListening ? (
            <>
              <StopIcon />
              Stop
            </>
          ) : (
            <>
              <MicIcon />
              Dictate
            </>
          )}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs notes-fmt-btn"
          title="Horizontal rule"
          onMouseDown={keepFocus}
          onClick={() => editorRef.current?.runCommand(insertHorizontalRule)}
        >
          HR
        </button>
      </>
    );
  };

  return (
    <main className="notes-page-shell" aria-label="Markdown Notes">
      <div
        className={`notes-toolbar-bar ${toolbarCollapsed ? 'is-collapsed' : ''} ${
          activeNote &&
          activeNote.noteKind !== 'handwritten' &&
          mode === 'reading'
            ? 'is-reading'
            : ''
        }`}
      >
        {(voice.isListening || voice.sttBusy || voice.sttError) && (
          <div
            className={`notes-voice-banner ${voice.sttError ? 'is-error' : ''}`}
            role={voice.sttError ? 'alert' : 'status'}
            aria-live="polite"
          >
            {voice.sttError ? (
              <span>{voice.sttError}</span>
            ) : voice.sttBusy ? (
              <span>Transcribing dictation…</span>
            ) : (
              <span>
                <span className="voice-live-dot" aria-hidden="true" />{' '}
                {voice.interimText || 'Listening for dictation…'}
              </span>
            )}
          </div>
        )}
        <div className="notes-toolbar-inner">
          <button
            id="notes-sidebar-toggle"
            type="button"
            className="btn btn-ghost btn-xs notes-sidebar-toggle-btn"
            onClick={toggleSidebar}
            title="Toggle sidebar (Cmd/Ctrl+\)"
            aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
            aria-expanded={sidebarOpen}
          >
            <MenuIcon className="notes-mobile-only" />
            <svg
              className="notes-desktop-only notes-sidebar-icon"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <path d="M9 4v16" />
              {sidebarOpen && <path d="M5.5 9h1.5M5.5 12h1.5M5.5 15h1.5" />}
            </svg>
            <span className="notes-label-mobile">Files</span>
          </button>

          {!activeNote && (treeLoading || noteLoading) && (
            <div className="notes-toolbar-loading-placeholder" aria-hidden="true">
              <SegmentedToggle
                value={mode}
                onChange={() => {}}
                ariaLabel="Editor view mode"
                className="notes-mode-switcher is-loading-placeholder"
                options={[
                  {
                    id: 'live',
                    label: (
                      <>
                        <span className="notes-label-desktop">Live Preview</span>
                        <span className="notes-label-mobile">Live</span>
                      </>
                    ),
                  },
                  {
                    id: 'reading',
                    label: (
                      <>
                        <span className="notes-label-desktop">Reading</span>
                        <span className="notes-label-mobile">Read</span>
                      </>
                    ),
                  },
                ]}
              />
            </div>
          )}

          {activeNote && activeNote.noteKind !== 'handwritten' && (
            <>
              <SegmentedToggle
                value={mode}
                onChange={switchMode}
                ariaLabel="Editor view mode"
                className="notes-mode-switcher"
                options={[
                  {
                    id: 'live',
                    domId: 'notes-mode-live',
                    label: (
                      <>
                        <span className="notes-label-desktop">Live Preview</span>
                        <span className="notes-label-mobile">Live</span>
                      </>
                    ),
                  },
                  {
                    id: 'reading',
                    domId: 'notes-mode-reading',
                    label: (
                      <>
                        <span className="notes-label-desktop">Reading</span>
                        <span className="notes-label-mobile">Read</span>
                      </>
                    ),
                  },
                  {
                    id: 'source',
                    domId: 'notes-mode-source',
                    label: (
                      <>
                        <span className="notes-label-desktop">Source</span>
                        <span className="notes-label-mobile">Src</span>
                      </>
                    ),
                  },
                ]}
              />

              <input
                ref={inlineImageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                hidden
                disabled={isOffline}
                onChange={(e) => void handleToolbarImagePicked(e)}
              />

              <NotesToolbarCollapse
                collapsed={toolbarCollapsed || mode === 'reading'}
                className="notes-toolbar-collapse--fmt"
              >
                <div
                  className="notes-format-toolbar notes-desktop-only"
                  role="toolbar"
                  aria-label="Markdown formatting"
                >
                  {renderFormatButtons()}
                </div>
              </NotesToolbarCollapse>
            </>
          )}

          {activeNote && activeNote.noteKind === 'handwritten' && (
            <NotesToolbarCollapse
              collapsed={toolbarCollapsed}
              className="notes-toolbar-collapse--handwritten"
            >
              <div className="notes-handwritten-toolbar-group">
              <span className="pill-neutral">
                <PencilIcon width={13} height={13} />
                Handwritten
              </span>
              <button
                type="button"
                className={`btn btn-xs ${handwrittenDrawerOpen ? 'btn-primary' : 'btn-secondary'}`}
                aria-expanded={handwrittenDrawerOpen}
                onClick={() => setHandwrittenDrawerOpen((prev) => !prev)}
              >
                Transcript &amp; Properties
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                disabled={transcribingHandwrittenPage || handwrittenLoading || isOffline}
                title={isOffline ? needsConnectionMessage('inkSketch') : undefined}
                onClick={() => void handleTranscribeHandwrittenPage()}
              >
                {transcribingHandwrittenPage ? (
                  'Transcribing…'
                ) : (
                  <>
                    <SparklesIcon />
                    Transcribe Page
                  </>
                )}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={handwrittenLoading || !activeNote.primarySketchId || isOffline}
                title={isOffline ? needsConnectionMessage('inkSketch') : undefined}
                onClick={() => {
                  if (activeNote.primarySketchId) {
                    if (handwrittenSaveTimerRef.current !== null) {
                      window.clearTimeout(handwrittenSaveTimerRef.current);
                      handwrittenSaveTimerRef.current = null;
                    }
                    void persistHandwrittenSketch(
                      activeNote.primarySketchId,
                      handwrittenDocRef.current,
                      draftTitleRef.current,
                    );
                  }
                  flushCurrentNote(true);
                }}
              >
                Save
              </button>
              </div>
            </NotesToolbarCollapse>
          )}

          {activeNote &&
            activeNote.noteKind === 'handwritten' &&
            !handwrittenFullscreen && (
              <NotesToolbarCollapse
                collapsed={toolbarCollapsed}
                className="notes-toolbar-collapse--ink"
              >
                <div
                  ref={setInkToolbarSlot}
                  className="notes-ink-toolbar-slot"
                />
              </NotesToolbarCollapse>
            )}

          {activeNote && (
            <>
              <NotesToolbarCollapse
                collapsed={toolbarCollapsed}
                className="notes-toolbar-collapse--right"
              >
                <div className="notes-toolbar-right">
                <div className="notes-desktop-only learn-page-voice-actions">
                  <button
                    type="button"
                    className={`btn btn-ghost btn-xs voice-listen-btn ${
                      voice.speakingId === `note:${activeNote.id}`
                        ? 'is-speaking'
                        : ''
                    }`}
                    aria-pressed={voice.speakingId === `note:${activeNote.id}`}
                    title={
                      activeNote.readAloudScript?.trim()
                        ? 'Read note aloud using its Read Aloud script'
                        : 'Read note aloud (auto-cleans Markdown, LaTeX, and image captions)'
                    }
                    onClick={handleToggleNoteReadAloud}
                  >
                    {voice.ttsLoadingId === `note:${activeNote.id}` ? (
                      'Loading…'
                    ) : voice.speakingId === `note:${activeNote.id}` ? (
                      <>
                        <StopIcon />
                        Stop Reading
                      </>
                    ) : (
                      <>
                        <SpeakerIcon />
                        Read Aloud
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-ghost btn-xs ${
                      showReadAloudScript ? 'is-active' : ''
                    }`}
                    aria-expanded={showReadAloudScript}
                    title={
                      activeNote.readAloudScript?.trim()
                        ? 'View or edit this note’s Read Aloud script'
                        : 'Add a custom Read Aloud script'
                    }
                    onClick={() => setShowReadAloudScript((prev) => !prev)}
                  >
                    {showReadAloudScript ? (
                      'Hide Script'
                    ) : activeNote.readAloudScript?.trim() ? (
                      <>
                        <FileTextIcon />
                        Script
                      </>
                    ) : (
                      'Script'
                    )}
                  </button>
                </div>
                <div className="notes-split-controls notes-desktop-only">
                  <select
                    className="input notes-split-select"
                    aria-label="Open beside the current note"
                    value=""
                    onChange={(e) => handleSplitSelect(e.target.value)}
                  >
                    <option value="">Split view…</option>
                    <optgroup label="Notes">
                      {splitOptions.notes
                        .filter((o) => o.id !== activeNote.id)
                        .map((o) => (
                          <option key={o.id} value={`note:${o.id}`}>
                            {o.label}
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="PDFs">
                      {splitOptions.pdfs.map((p) => (
                        <option key={p.att.id} value={`pdf:${p.att.id}`}>
                          {p.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  {splitPane && (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={toggleSplitSide}
                        title="Swap sides"
                        aria-label="Swap sides"
                      >
                        ⇄
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={closeSplit}
                        title="Close split view"
                        aria-label="Close split view"
                      >
                        ×
                      </button>
                    </>
                  )}
                </div>
                {(saveState === 'saving' ||
                  handwrittenSketchSaveState === 'saving') && (
                  <span className="pill-neutral daily-note-status">Saving…</span>
                )}
                {saveState !== 'saving' &&
                  handwrittenSketchSaveState !== 'saving' &&
                  (saveState === 'saved' ||
                    handwrittenSketchSaveState === 'saved') && (
                    <span className="pill-neutral daily-note-status">Saved</span>
                  )}
                {saveState === 'error' && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs daily-note-retry"
                    onClick={() => flushCurrentNote(true)}
                  >
                    Retry save
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-ghost btn-icon notes-mobile-only"
                  aria-label="More note actions"
                  title="More note actions"
                  onClick={() => setMobileSheetOpen(true)}
                >
                  <MoreHorizontalIcon />
                </button>

                <div className="notes-desktop-only">
                  {noteDeleteConfirm.isConfirming(activeNote.id) ? (
                    <InlineConfirm
                      className="uni-inline-confirm"
                      confirmLabel="Delete"
                      onCancel={noteDeleteConfirm.cancel}
                      onConfirm={() => void handleDeleteCurrentNote()}
                    />
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs uni-danger-text"
                      onClick={() => noteDeleteConfirm.request(activeNote.id)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
              </NotesToolbarCollapse>
            </>
          )}

          <button
            id="notes-toolbar-collapse"
            type="button"
            className="notes-toolbar-collapse-btn notes-desktop-only"
            onClick={toggleToolbarCollapsed}
            aria-expanded={!toolbarCollapsed}
            aria-label={toolbarCollapsed ? 'Expand toolbar' : 'Collapse toolbar'}
            title={toolbarCollapsed ? 'Expand toolbar' : 'Collapse toolbar'}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m6 15 6-6 6 6" />
            </svg>
          </button>
        </div>

        {activeNote &&
          activeNote.noteKind !== 'handwritten' &&
          mode !== 'reading' && (
          <div
            className="notes-mobile-format-row notes-mobile-only"
            role="toolbar"
            aria-label="Markdown formatting"
          >
            {renderFormatButtons()}
          </div>
        )}
      </div>

      <div className="notes-vault-layout">
        <NotesSidebar
          isOpen={sidebarOpen}
          folders={folders}
          notes={notes}
          pendingNoteIds={pendingNoteIds}
          conflictedNoteIds={conflictedNoteIds}
          pendingFolderIds={pendingFolderIds}
          conflictedFolderIds={conflictedFolderIds}
          onResolveConflict={(entityType, entityId) => {
            void openConflictDialog(entityType, entityId);
          }}
          generalExplainers={generalExplainers}
          university={universityTree}
          learningCurriculums={learningTree}
          events={eventsTree}
          daily={dailyNotes}
          recipes={recipes}
          tags={tags}
          searchQuery={searchQuery}
          searchMode={searchMode}
          selectedTags={selectedTags}
          searchResults={searchResults}
          searching={searching}
          selectedNoteId={selectedNoteId}
          onCloseMobile={() => {
            if (window.innerWidth < 768) setSidebarOpen(false);
          }}
          onSearchChange={setSearchQuery}
          onSearchModeChange={setSearchMode}
          onChangeSelectedTags={setSelectedTags}
          onSelectNote={(id) => void openNote(id)}
          onOpenExplainer={(id) => void handleOpenExplainer(id)}
          onSelectSearchResult={handleSelectSearchResult}
          onCreateUniversityItemNote={handleCreateUniversityItemNote}
          onCreateLearningCurriculumNote={handleCreateLearningCurriculumNote}
          onCreateLearningTopicNote={handleCreateLearningTopicNote}
          onViewPdf={handleViewPdf}
          onOpenNoteSplit={handleOpenNoteSplit}
          onCreateCourseNote={handleCreateCourseNote}
          onUploadArtifact={handleUploadSidebarArtifact}
          onMoveNoteToFolder={handleMoveAnyNoteToFolder}
          onCreateNote={(folderId) => handleCreateNote(folderId)}
          onCreateHandwrittenNote={handleCreateHandwrittenNote}
          onCreateRecipe={async () => {
            if (isOffline) {
              onAnnounce(needsConnectionMessage('recipes'));
              return;
            }
            try {
              const created = await createRecipe({
                title: 'Untitled Recipe',
                content: '## Instructions\n\n',
              });
              await refreshTree();
              setActiveRecipe(created);
              await openNote(created.noteId);
            } catch (err) {
              setSaveError(
                errorMessage(err, 'Could not create recipe'),
              );
            }
          }}
          onCreateFolder={handleCreateFolder}
          onRenameFolder={handleRenameFolder}
          onToggleFolderAgent={handleToggleFolderAgent}
          onUpdateFolderSync={handleUpdateFolderSync}
          onDeleteFolder={handleDeleteFolder}
        />

        <SplitView pane={splitPaneNode} side={splitSide}>

        <div className={`notes-canvas-scroll ${activeFileDropKey === 'canvas' ? 'is-file-drag' : ''}`}
          {...canvasDropProps}
        >
          <div className="notes-canvas">
            {activeNote && conflictedNoteIds.has(activeNote.id) && (
              <div className="offline-sync-banner is-conflict" role="status">
                <span>Sync conflict · your local copy is kept until resolved</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => void openConflictDialog('note', activeNote.id)}
                >
                  Resolve conflict…
                </button>
              </div>
            )}
            {activeNote &&
              !conflictedNoteIds.has(activeNote.id) &&
              pendingNoteIds.has(activeNote.id) && (
                <div className="offline-sync-banner" role="status">
                  Waiting to sync
                </div>
              )}
            {saveState === 'conflict' && conflictNote && (
              <div className="notes-conflict-banner" role="alert">
                <span>
                  This note was updated in another session (v{conflictNote.version}).
                </span>
                <div className="notes-conflict-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={handleReloadConflict}
                  >
                    Reload latest
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-xs"
                    onClick={handleOverwriteConflict}
                  >
                    Overwrite with mine
                  </button>
                </div>
              </div>
            )}

            {saveError && (
              <p className="calendar-inline-error" role="alert">
                {saveError}
              </p>
            )}

            {activeNote && offlinePlaceholders.length > 0 && (
              <div className="offline-note-placeholders" role="status" aria-live="polite">
                <span className="meta-text">Unavailable offline:</span>
                {offlinePlaceholders.map((placeholder) => (
                  <span
                    key={`${placeholder.kind}-${placeholder.id ?? placeholder.label}`}
                    className="offline-media-placeholder"
                    title={placeholder.message}
                  >
                    <span className="offline-media-placeholder-icon" aria-hidden="true">
                      {placeholder.kind === 'sketch' ? '✎' : '📎'}
                    </span>
                    <span>
                      {placeholder.kind === 'sketch' ? 'Sketch' : 'Attachment'}:{' '}
                      {placeholder.label} — needs connection
                    </span>
                  </span>
                ))}
              </div>
            )}

            {(treeLoading || noteLoading) && !activeNote ? (
              <div className="card notes-loading-sheet" role="status" aria-label="Loading notes">
                <div className="notes-skeleton-kicker" />
                <div className="notes-skeleton-title" />
                <div className="notes-skeleton-divider" />
                <div className="notes-skeleton-line is-w-90" />
                <div className="notes-skeleton-line is-w-75" />
                <div className="notes-skeleton-line is-w-85" />
                <div className="notes-skeleton-line is-w-50" />
              </div>
            ) : !activeNote ? (
              <div className="card notes-empty-state">
                <h2 className="card-title">Your Knowledge Base</h2>
                <p className="meta-text">
                  Create Markdown notes organized in folders with YAML frontmatter
                  tags and per-note AI agent access controls.
                </p>
                <div className="notes-empty-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() =>
                      void handleCreateNote(
                        null,
                        'Welcome to Atrium Notes',
                        DEFAULT_SAMPLE_NOTE,
                      )
                    }
                  >
                    Create first note
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={isOffline}
                    title={isOffline ? needsConnectionMessage('inkSketch') : undefined}
                    onClick={() => void handleCreateHandwrittenNote(null)}
                  >
                    <PencilIcon />
                    New Handwritten Note
                  </button>
                  {localPr1Draft && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() =>
                        void handleCreateNote(
                          null,
                          'Imported Draft',
                          localPr1Draft,
                        )
                      }
                    >
                      Import local draft
                    </button>
                  )}
                </div>
              </div>
            ) : noteLoading ? (
              <div className="card notes-loading-sheet" role="status" aria-label="Loading note">
                <div className="notes-skeleton-kicker" />
                <div className="notes-skeleton-title" />
                <div className="notes-skeleton-divider" />
                <div className="notes-skeleton-line is-w-90" />
                <div className="notes-skeleton-line is-w-75" />
                <div className="notes-skeleton-line is-w-85" />
                <div className="notes-skeleton-line is-w-50" />
              </div>
            ) : activeNote.noteKind === 'handwritten' ? (
              <div
                className={`notes-handwritten-workspace${handwrittenFullscreen ? ' is-fullscreen' : ''}`}
              >
                {!handwrittenFullscreen && (
                  <div className="notes-handwritten-title-row">
                    <input
                      type="text"
                      className="input notes-handwritten-title-input"
                      value={draftTitle}
                      onChange={(e) => handleTitleChange(e.target.value)}
                      placeholder="Untitled Handwritten Note"
                      aria-label="Handwritten note title"
                    />
                  </div>
                )}

                {isOffline ? (
                  <div className="offline-handwritten-placeholder">
                    <NeedsConnectionNotice feature="inkSketch" />
                    <p className="meta-text">
                      Showing the text transcript only. The ink sketch reopens
                      when connectivity returns.
                    </p>
                    {offlineReadingBody.trim().length > 0 ? (
                      <div className="notes-reading-prose">
                        <ReadingMarkdown
                          content={offlineReadingBody}
                          components={readingComponents}
                        />
                      </div>
                    ) : (
                      <p className="meta-text empty-state">
                        No text transcript saved for this handwritten note yet.
                      </p>
                    )}
                  </div>
                ) : (
                <div className="notes-handwritten-split">
                  <div className="notes-handwritten-canvas-pane">
                    {handwrittenLoading ? (
                      <p className="meta-text empty-state">
                        Loading handwritten pages…
                      </p>
                    ) : (
                      <InkCanvas
                        key={activeNote.primarySketchId ?? activeNote.id}
                        document={handwrittenDoc}
                        onChange={handleHandwrittenDocChange}
                        theme={theme}
                        multiPage
                        onExportPngRef={handwrittenExportPngRef}
                        toolbarPortal={!handwrittenFullscreen}
                        toolbarPortalTarget={inkToolbarSlot}
                        extraActions={
                          <span className="ink-fullscreen-actions">
                            {handwrittenFullscreen &&
                              handwrittenSketchSaveState === 'saving' && (
                                <span className="pill-neutral daily-note-status">
                                  Saving…
                                </span>
                              )}
                            {handwrittenFullscreen &&
                              handwrittenSketchSaveState === 'saved' && (
                                <span className="pill-neutral daily-note-status">
                                  Saved
                                </span>
                              )}
                            <button
                              type="button"
                              className={`btn btn-xs ${handwrittenFullscreen ? 'btn-primary' : 'btn-secondary'}`}
                              aria-pressed={handwrittenFullscreen}
                              title={
                                handwrittenFullscreen
                                  ? 'Exit fullscreen (Esc)'
                                  : 'Expand canvas to fullscreen'
                              }
                              onClick={() =>
                                setHandwrittenFullscreen((prev) => !prev)
                              }
                            >
                              {handwrittenFullscreen
                                ? '✕ Exit Fullscreen'
                                : '⤢ Fullscreen'}
                            </button>
                          </span>
                        }
                      />
                    )}
                  </div>

                  {!handwrittenFullscreen && handwrittenDrawerOpen && (
                    <aside
                      className="notes-handwritten-drawer"
                      aria-label="Transcript and Properties"
                    >
                      <div className="notes-handwritten-drawer-header">
                        <span className="kicker">
                          Transcript &amp; Properties
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => setHandwrittenDrawerOpen(false)}
                        >
                          Hide
                        </button>
                      </div>

                      <NotePropertiesBar
                        title={draftTitle}
                        tags={parsedFm.tags}
                        folderId={activeNote.folderId}
                        folders={folders}
                        linkKind={activeNote.linkKind}
                        linkLabel={activeNote.linkLabel}
                        universityCourseId={activeNote.universityCourseId}
                        learningCurriculumId={activeNote.learningCurriculumId}
                        allowAgentRead={activeNote.allowAgentRead}
                        effectiveAllowAgentRead={
                          activeNote.effectiveAllowAgentRead
                        }
                        syncToKnowledgeGraph={
                          activeNote.syncToKnowledgeGraph ?? null
                        }
                        effectiveSyncToKnowledgeGraph={
                          activeNote.effectiveSyncToKnowledgeGraph ?? false
                        }
                        readOnly={false}
                        onTitleChange={handleTitleChange}
                        onAddTag={handleAddTag}
                        onRemoveTag={handleRemoveTag}
                        onFolderChange={(fid) =>
                          void handleMoveNoteFolder(fid)
                        }
                        onToggleAgentRead={() =>
                          void handleToggleNoteAgentRead()
                        }
                        onSyncChange={(v) => void handleChangeNoteSync(v)}
                        onJumpToUniversityCourse={onJumpToUniversityCourse}
                        onJumpToLearningCurriculum={onJumpToLearningCurriculum}
                      />

                      <div className="notes-handwritten-transcript-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-xs"
                          disabled={
                            transcribingHandwrittenPage || handwrittenLoading
                          }
                          onClick={() => void handleTranscribeHandwrittenPage()}
                        >
                          {transcribingHandwrittenPage ? (
                            'Transcribing…'
                          ) : (
                            <>
                              <SparklesIcon />
                              Transcribe Page with Vision AI
                            </>
                          )}
                        </button>
                        {handwrittenTranscriptNotice && (
                          <span className="meta-text">
                            {handwrittenTranscriptNotice}
                          </span>
                        )}
                      </div>

                      <label
                        className="field-label"
                        htmlFor="notes-handwritten-transcript"
                      >
                        Searchable Markdown Transcript
                      </label>
                      <textarea
                        id="notes-handwritten-transcript"
                        className="input notes-handwritten-transcript-input"
                        rows={7}
                        value={draftContent}
                        onChange={(e) => handleContentChange(e.target.value)}
                        onBlur={() => flushCurrentNote(true)}
                        placeholder="Transcribe handwriting with Vision AI or add searchable Markdown notes and [[wikilinks]]…"
                      />

                      {offlineReadingBody.trim().length > 0 && (
                        <div className="notes-handwritten-transcript-preview notes-reading-prose">
                          <ReadingMarkdown
                            content={offlineReadingBody}
                            components={readingComponents}
                          />
                        </div>
                      )}
                    </aside>
                  )}
                </div>
                )}
              </div>
            ) : (
              <>
                {findOpen && mode !== 'reading' && (
                  <div
                    className="notes-find-bar"
                    role="search"
                    aria-label="Find and replace in note"
                  >
                    <div className="notes-find-row">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs notes-find-toggle-replace"
                        aria-expanded={replaceOpen}
                        onClick={() => {
                          setReplaceOpen((prev) => {
                            const next = !prev;
                            if (next) {
                              requestAnimationFrame(() =>
                                replaceInputRef.current?.focus(),
                              );
                            }
                            return next;
                          });
                        }}
                        title="Toggle replace (Ctrl+H)"
                        aria-label="Toggle replace"
                      >
                        {replaceOpen ? '▾' : '▸'}
                      </button>
                      <input
                        ref={findInputRef}
                        type="text"
                        className="input notes-find-input"
                        placeholder="Find in note…"
                        value={findQuery}
                        onChange={(e) => {
                          setFindQuery(e.target.value);
                          setFindMatchIndex(0);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            stepFindMatch(e.shiftKey ? -1 : 1);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            closeFindBar();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className={`btn btn-ghost btn-xs notes-find-case-btn ${findCaseSensitive ? 'is-active' : ''}`}
                        aria-pressed={findCaseSensitive}
                        onClick={() => {
                          setFindCaseSensitive((prev) => !prev);
                          setFindMatchIndex(0);
                        }}
                        title="Match case"
                        aria-label="Match case"
                      >
                        Aa
                      </button>
                      <span className="meta-text mono-num notes-find-count">
                        {findQuery
                          ? findMatchCount > 0
                            ? `${(findMatchIndex % findMatchCount) + 1} / ${findMatchCount}`
                            : '0 / 0'
                          : ''}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={findMatchCount === 0}
                        onClick={() => stepFindMatch(-1)}
                        title="Previous match (Shift+Enter)"
                        aria-label="Previous match"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={findMatchCount === 0}
                        onClick={() => stepFindMatch(1)}
                        title="Next match (Enter)"
                        aria-label="Next match"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={closeFindBar}
                        title="Close find bar (Esc)"
                        aria-label="Close find bar"
                      >
                        ×
                      </button>
                    </div>

                    {replaceOpen && (
                      <div className="notes-find-row notes-replace-row">
                        <span
                          className="notes-find-row-spacer"
                          aria-hidden="true"
                        />
                        <input
                          ref={replaceInputRef}
                          type="text"
                          className="input notes-find-input"
                          placeholder="Replace with…"
                          value={replaceValue}
                          onChange={(e) => setReplaceValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (e.ctrlKey || e.metaKey) {
                                handleReplaceAll();
                              } else {
                                handleReplaceCurrent();
                              }
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              closeFindBar();
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          disabled={findMatchCount === 0}
                          onClick={handleReplaceCurrent}
                          title="Replace current match (Enter)"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          disabled={findMatchCount === 0}
                          onClick={handleReplaceAll}
                          title="Replace all matches (Ctrl+Enter)"
                        >
                          Replace all
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <NotePropertiesBar
                  title={draftTitle}
                  tags={parsedFm.tags}
                  folderId={activeNote.folderId}
                  folders={folders}
                  linkKind={activeNote.linkKind}
                  linkLabel={activeNote.linkLabel}
                  universityCourseId={activeNote.universityCourseId}
                  learningCurriculumId={activeNote.learningCurriculumId}
                  allowAgentRead={activeNote.allowAgentRead}
                  effectiveAllowAgentRead={activeNote.effectiveAllowAgentRead}
                  syncToKnowledgeGraph={activeNote.syncToKnowledgeGraph ?? null}
                  effectiveSyncToKnowledgeGraph={
                    activeNote.effectiveSyncToKnowledgeGraph ?? false
                  }
                  readOnly={
                    mode === 'reading' ||
                    (activeRecipe !== null && !activeRecipe.isOwner)
                  }
                  onTitleChange={handleTitleChange}
                  onAddTag={handleAddTag}
                  onRemoveTag={handleRemoveTag}
                  onFolderChange={(fid) => void handleMoveNoteFolder(fid)}
                  onToggleAgentRead={() => void handleToggleNoteAgentRead()}
                  onSyncChange={(v) => void handleChangeNoteSync(v)}
                  onJumpToUniversityCourse={onJumpToUniversityCourse}
                  onJumpToLearningCurriculum={onJumpToLearningCurriculum}
                />

                {voice.ttsError && (
                  <div className="notes-voice-banner is-error" role="alert">
                    <span>{voice.ttsError}</span>
                  </div>
                )}

                {showReadAloudScript && (
                  <ReadAloudScriptPanel
                    script={activeNote.readAloudScript}
                    readOnly={activeRecipe !== null && !activeRecipe.isOwner}
                    saving={savingReadAloudScript}
                    onSave={handleSaveReadAloudScript}
                    onClose={() => setShowReadAloudScript(false)}
                  />
                )}

                {activeRecipe && activeRecipe.noteId === activeNote.id && (
                  <OfflineFeatureGate feature="recipes" title="Recipe ingredients">
                  <RecipeIngredientsPanel
                    recipe={activeRecipe}
                    getCurrentDraft={() => ({
                      title: draftTitleRef.current,
                      content: draftContentRef.current,
                    })}
                    onRecipeUpdated={(updated) => {
                      if (saveTimerRef.current !== null) {
                        window.clearTimeout(saveTimerRef.current);
                        saveTimerRef.current = null;
                      }
                      setActiveRecipe(updated);
                      latestVersionByNoteRef.current.set(
                        updated.noteId,
                        updated.version,
                      );
                      setActiveNote((prev) =>
                        prev && prev.id === updated.noteId
                          ? {
                              ...prev,
                              title: updated.title,
                              content: updated.content,
                              tags: updated.tags,
                              contentHash: updated.contentHash,
                              version: updated.version,
                              updatedAt: updated.updatedAt,
                              linkLabel: updated.isShared
                                ? 'Recipe · Shared'
                                : 'Recipe',
                            }
                          : prev,
                      );
                      setDraftTitle(updated.title);
                      draftTitleRef.current = updated.title;
                      setDraftContent(updated.content);
                      draftContentRef.current = updated.content;
                      dirtyRef.current = false;
                      void refreshTree();
                    }}
                  />
                  </OfflineFeatureGate>
                )}

                <div className="notes-artifacts-strip" aria-label="Attached files">
                  <input
                    ref={noteArtifactInputRef}
                    type="file"
                    hidden
                    disabled={isOffline}
                    onChange={(e) => void handleNoteArtifactPicked(e)}
                  />
                  {noteArtifacts.map((art) => (
                    <span key={art.id} className="notes-artifact-chip">
                      <button
                        type="button"
                        className="notes-artifact-download"
                        disabled={isOffline}
                        onClick={() =>
                          void downloadAttachment(art.id, art.fileName)
                        }
                        title={
                          isOffline
                            ? needsConnectionMessage('attachmentEdit')
                            : `Download ${art.fileName} (${formatFileSize(art.sizeBytes)})`
                        }
                      >
                        <span>📎</span>
                        <span className="notes-artifact-name">
                          {art.fileName}
                        </span>
                        <span className="meta-text mono-num">
                          {formatFileSize(art.sizeBytes)}
                        </span>
                      </button>
                      {isPdfAttachment(art) && (
                        <button
                          type="button"
                          className="notes-artifact-view"
                          disabled={isOffline}
                          onClick={() => handleViewPdf(art)}
                          title={
                            isOffline
                              ? needsConnectionMessage('attachmentEdit')
                              : `View ${art.fileName} beside this note`
                          }
                        >
                          View
                        </button>
                      )}
                      {mode !== 'reading' &&
                        !(activeRecipe && !activeRecipe.isOwner) && (
                          <button
                            type="button"
                            className="notes-artifact-remove"
                            aria-label={`Remove ${art.fileName}`}
                            disabled={isOffline}
                            title={isOffline ? needsConnectionMessage('attachmentEdit') : undefined}
                            onClick={() => void handleDeleteNoteArtifact(art)}
                          >
                            ×
                          </button>
                        )}
                    </span>
                  ))}
                  {isOffline && (
                    <NeedsConnectionNotice feature="attachmentUpload" compact />
                  )}
                  {mode !== 'reading' &&
                    !(activeRecipe && !activeRecipe.isOwner) && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs notes-artifact-add-btn"
                        disabled={uploadingArtifact || isOffline}
                        title={isOffline ? needsConnectionMessage('attachmentUpload') : undefined}
                        onClick={() => noteArtifactInputRef.current?.click()}
                      >
                        {uploadingArtifact ? 'Uploading…' : '+ Attach file'}
                      </button>
                    )}
                </div>

                {(mode === 'reading' ||
                  (activeRecipe !== null && !activeRecipe.isOwner)) && (
                  <article
                    ref={readingArticleRef}
                    className="notes-reading-prose"
                    aria-label="Rendered Markdown note"
                  >
                    {readingBody.trim().length === 0 ? (
                      <p className="meta-text empty-state">
                        Nothing to preview yet. Switch to Live Preview or Source
                        to start writing.
                      </p>
                    ) : (
                      <ReadingMarkdown
                        content={offlineReadingBody}
                        components={readingComponents}
                      />
                    )}
                  </article>
                )}

                <div
                  className="notes-editor-wrap"
                  hidden={
                    mode === 'reading' ||
                    (activeRecipe !== null && !activeRecipe.isOwner)
                  }
                  onBlur={() => flushCurrentNote(true)}
                >
                  <MarkdownEditor
                    key={activeNote.id}
                    ref={editorRef}
                    value={draftContent}
                    mode={editorMode}
                    highlightQuery={findOpen ? findQuery : ''}
                    caseSensitive={findCaseSensitive}
                    activeMatchIndex={findMatchIndex}
                    onMatchCountChange={setFindMatchCount}
                    onUploadInlineImage={handleUploadInlineImage}
                    wikilinkNotes={wikilinkNotes}
                    onOpenWikilink={(detail) => void handleOpenWikilink(detail)}
                    onChange={handleContentChange}
                  />
                </div>

                {mode !== 'source' && (
                  <NoteSourcesFooter
                    citations={readingCitationIndex.items}
                    onOpenCitation={(citation) => void handleOpenCitation(citation)}
                  />
                )}
              </>
            )}
          </div>
        </div>
        </SplitView>
      </div>

      <footer className="notes-statusbar">
        <div className="notes-statusbar-inner">
          <span className="meta-text mono-num">
            {activeNote
              ? `${stats.words} ${stats.words === 1 ? 'word' : 'words'} · ${stats.chars} ${stats.chars === 1 ? 'char' : 'chars'} · v${activeNote.version}`
              : `${notes.length} ${notes.length === 1 ? 'note' : 'notes'} · ${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}`}
          </span>
          <span className="meta-text notes-statusbar-hint">
            {mode === 'live'
              ? 'Live Preview · Cmd/Ctrl+E for Reading · Cmd/Ctrl+\\ Sidebar'
              : mode === 'reading'
                ? 'Reading mode · Cmd/Ctrl+E to edit'
                : 'Source mode · Cmd/Ctrl+E for Reading'}
          </span>
        </div>
      </footer>

      {activeNote && (
        <MobileActionSheet
          isOpen={mobileSheetOpen}
          title={activeNote.title || 'Untitled'}
          subtitle="Note actions"
          actions={mobileNoteActions}
          onClose={() => setMobileSheetOpen(false)}
        >
          {(splitOptions.notes.filter((o) => o.id !== activeNote.id).length > 0 ||
            splitOptions.pdfs.length > 0) && (
            <div className="form-field">
              <label className="field-label" htmlFor="notes-mobile-split-select">
                Open reference note or PDF
              </label>
              <select
                id="notes-mobile-split-select"
                className="input"
                value=""
                onChange={(e) => {
                  if (!e.target.value) return;
                  handleSplitSelect(e.target.value);
                  setMobileSheetOpen(false);
                }}
              >
                <option value="">Choose a note or PDF…</option>
                <optgroup label="Notes">
                  {splitOptions.notes
                    .filter((o) => o.id !== activeNote.id)
                    .map((o) => (
                      <option key={o.id} value={`note:${o.id}`}>
                        {o.label}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="PDFs">
                  {splitOptions.pdfs.map((p) => (
                    <option key={p.att.id} value={`pdf:${p.att.id}`}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          )}
        </MobileActionSheet>
      )}

      <ExplainerViewerModal
        explainer={activeExplainer}
        loading={loadingExplainer}
        theme={theme}
        onClose={handleCloseExplainer}
        onIterateInChat={(explainer, errorContext) => {
          handleCloseExplainer();
          onIterateExplainerInChat?.(explainer, errorContext);
        }}
        onRestoreRevision={handleRestoreExplainerRevision}
        onDelete={handleDeleteExplainer}
      />

      <ConflictResolutionDialog
        isOpen={conflictDialog !== null}
        conflict={conflictDialog}
        onClose={closeConflictDialog}
        onResolved={handleConflictResolved}
      />

      <dialog
        ref={sketchModalDialogRef}
        className="atrium-dialog ink-modal-dialog"
        aria-label={editingSketchId ? 'Edit Sketch' : 'Insert Sketch'}
        {...sketchModalDialogProps}
      >
        <div className="dialog-header">
          <div className="ink-modal-title-group">
            <span className="kicker">
              {editingSketchId ? 'Edit Sketch' : 'Insert Sketch'}
            </span>
            <input
              type="text"
              className="input ink-modal-title-input"
              value={editingSketchTitle}
              maxLength={160}
              aria-label="Sketch title"
              placeholder="Sketch title…"
              onChange={(e) => setEditingSketchTitle(e.target.value)}
            />
          </div>
          <div className="dialog-header-actions">
            <button
              type="button"
              className="btn btn-ghost btn-compact"
              disabled={sketchModalSaving}
              onClick={closeSketchModal}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-compact"
              disabled={sketchModalSaving}
              onClick={() => void handleSaveSketchModal()}
            >
              {sketchModalSaving ? 'Saving…' : 'Save Sketch'}
            </button>
          </div>
        </div>
        {sketchModalError && (
          <div className="alert alert-danger">{sketchModalError}</div>
        )}
        <div className="ink-modal-body">
          {sketchModalOpen && (
            <InkCanvas
              key={editingSketchId ?? 'new-note-sketch'}
              document={sketchModalDoc}
              onChange={setSketchModalDoc}
              theme={theme}
              multiPage={false}
              onExportPngRef={sketchModalExportPngRef}
            />
          )}
        </div>
      </dialog>
    </main>
  );
}
