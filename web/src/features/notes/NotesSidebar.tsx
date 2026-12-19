import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  downloadAttachment,
  isPdfAttachment,
  resolveAttachmentOwnerForNote,
  type UploadAttachmentOptions,
} from './attachmentsClient';
import type { NoteSearchMode } from './notesClient';
import type {
  AttachmentSummary,
  EventNotesGroup,
  LearningCurriculumNotesTree,
  NoteFolder,
  NoteSummary,
  NoteTagCount,
  RecipeSummary,
  UniversityExplainerSummary,
  UniversitySemesterNotesTree,
} from '../../types/atrium';
import {
  ChevronRightIcon,
  CloseIcon,
  EyeIcon,
  EyeOffIcon,
  NoteIcon,
  PaperclipIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  UploadIcon,
} from '../../shared/components/Icons';
import { SegmentedToggle } from '../../shared/components/SegmentedToggle';
import { useFileDropUpload } from './useFileDropUpload';
import { usePersistedBoolean } from './usePersistedBoolean';
import { useConfirmTarget } from '../../shared/hooks/useConfirmTarget';
import { InlineConfirm } from '../../shared/components/InlineConfirm';
import { SidebarSection } from './NotesSidebarSection';
import {
  TreeBranch,
  TreeOccurrenceLabel,
  TreeQuickActionButton,
  TreeRow,
  TreeRowLabel,
  treeNoteIndent,
} from './NotesTreeRow';
import {
  expandTreeNode,
  isTreeNodeExpanded,
  toggleTreeNode,
  type NotesTreeExpandedNodes,
} from './notesTreeExpand';
import { useOfflineStatus } from '../offline/OfflineStatus';
import { NeedsConnectionNotice } from '../offline/OfflineFeatureGate';
import { needsConnectionMessage } from '../offline/offlineScope';

const SHOW_UNI_KEY = 'atrium.notes.sidebar.showUni';
const SHOW_LEARNING_KEY = 'atrium.notes.sidebar.showLearning';
const SHOW_EVENTS_KEY = 'atrium.notes.sidebar.showEvents';
const SHOW_DAILY_KEY = 'atrium.notes.sidebar.showDaily';
const SHOW_RECIPES_KEY = 'atrium.notes.sidebar.showRecipes';
const EMPTY_ID_SET: ReadonlySet<string> = new Set();

function formatShortOccurrenceDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

interface NotesSidebarProps {
  isOpen: boolean;
  folders: NoteFolder[];
  notes: NoteSummary[];
  pendingNoteIds?: ReadonlySet<string>;
  conflictedNoteIds?: ReadonlySet<string>;
  pendingFolderIds?: ReadonlySet<string>;
  conflictedFolderIds?: ReadonlySet<string>;
  onResolveConflict?: (
    entityType: 'note' | 'noteFolder',
    entityId: string,
  ) => void;
  generalExplainers?: UniversityExplainerSummary[];
  university: UniversitySemesterNotesTree[];
  learningCurriculums?: LearningCurriculumNotesTree[];
  events: EventNotesGroup[];
  daily: NoteSummary[];
  recipes: RecipeSummary[];
  tags: NoteTagCount[];
  searchQuery: string;
  searchMode: NoteSearchMode;
  selectedTags: string[];
  searchResults: NoteSummary[] | null;
  searching: boolean;
  selectedNoteId: string | null;
  onCloseMobile: () => void;
  onSearchChange: (q: string) => void;
  onSearchModeChange: (mode: NoteSearchMode) => void;
  onChangeSelectedTags: (tags: string[]) => void;
  onSelectNote: (noteId: string) => void;
  onOpenExplainer?: (explainerId: string) => void;
  onSelectSearchResult: (noteId: string) => void;
  onCreateUniversityItemNote: (itemId: string) => Promise<void>;
  onCreateLearningCurriculumNote?: (curriculumId: string) => Promise<void>;
  onCreateLearningTopicNote?: (topicId: string) => Promise<void>;
  onViewPdf: (artifact: AttachmentSummary) => void;
  onOpenNoteSplit: (noteId: string) => void;
  onCreateCourseNote: (courseId: string) => Promise<void>;
  onUploadArtifact: (
    file: File,
    owner: Omit<UploadAttachmentOptions, 'kind'>,
  ) => Promise<void>;
  onMoveNoteToFolder: (noteId: string, folderId: string | null) => Promise<void>;
  onCreateNote: (folderId: string | null) => Promise<void>;
  onCreateHandwrittenNote?: (folderId: string | null) => Promise<void>;
  onCreateRecipe: () => Promise<void>;
  onCreateFolder: (name: string, parentFolderId: string | null) => Promise<void>;
  onRenameFolder: (folder: NoteFolder, name: string) => Promise<void>;
  onToggleFolderAgent: (folder: NoteFolder) => Promise<void>;
  onUpdateFolderSync: (folder: NoteFolder, value: boolean | null) => Promise<void>;
  onDeleteFolder: (folder: NoteFolder) => Promise<void>;
}

export function NotesSidebar({
  isOpen,
  folders,
  notes,
  pendingNoteIds = EMPTY_ID_SET,
  conflictedNoteIds = EMPTY_ID_SET,
  pendingFolderIds = EMPTY_ID_SET,
  conflictedFolderIds = EMPTY_ID_SET,
  onResolveConflict,
  generalExplainers = [],
  university,
  learningCurriculums = [],
  events,
  daily,
  recipes,
  tags,
  searchQuery,
  searchMode,
  selectedTags,
  searchResults,
  searching,
  selectedNoteId,
  onCloseMobile,
  onSearchChange,
  onSearchModeChange,
  onChangeSelectedTags,
  onSelectNote,
  onOpenExplainer,
  onSelectSearchResult,
  onCreateUniversityItemNote,
  onCreateLearningCurriculumNote,
  onCreateLearningTopicNote,
  onViewPdf,
  onOpenNoteSplit,
  onCreateCourseNote,
  onUploadArtifact,
  onMoveNoteToFolder,
  onCreateNote,
  onCreateHandwrittenNote,
  onCreateRecipe,
  onCreateFolder,
  onRenameFolder,
  onToggleFolderAgent,
  onUpdateFolderSync,
  onDeleteFolder,
}: NotesSidebarProps) {
  const { isOffline } = useOfflineStatus();
  const [showUni, toggleShowUni] = usePersistedBoolean(SHOW_UNI_KEY, true);
  const [showLearning, toggleShowLearning] = usePersistedBoolean(
    SHOW_LEARNING_KEY,
    true,
  );
  const [showEvents, toggleShowEvents] = usePersistedBoolean(
    SHOW_EVENTS_KEY,
    false,
  );
  const [showDaily, toggleShowDaily] = usePersistedBoolean(SHOW_DAILY_KEY, true);
  const [showRecipes, toggleShowRecipes] = usePersistedBoolean(
    SHOW_RECIPES_KEY,
    true,
  );
  const { getDropProps } = useFileDropUpload();
  const [sectionsMenuOpen, setSectionsMenuOpen] = useState(false);
  const sectionsMenuRef = useRef<HTMLDivElement | null>(null);
  const [expandedNodes, setExpandedNodes] = useState<NotesTreeExpandedNodes>({});
  const [creatingFolderParent, setCreatingFolderParent] = useState<
    string | null | undefined
  >(undefined);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const folderDeleteConfirm = useConfirmTarget<string>();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [dropTargetFolderId, setDropTargetFolderId] = useState<
    string | null
  >(null);
  const [selectedContainer, setSelectedContainer] = useState<
    | { kind: 'folder'; folderId: string; label: string }
    | { kind: 'course'; courseId: string; label: string }
    | { kind: 'university_item'; itemId: string; label: string }
    | { kind: 'learning_curriculum'; curriculumId: string; label: string }
    | { kind: 'learning_topic'; topicId: string; label: string }
    | null
  >(null);

  const isNodeExpanded = (key: string, defaultOpen = true): boolean =>
    isTreeNodeExpanded(expandedNodes, key, defaultOpen);

  const expandNode = (key: string) => {
    setExpandedNodes((prev) => expandTreeNode(prev, key));
  };

  const toggleExpand = (key: string, defaultOpen = true) => {
    setExpandedNodes((prev) => toggleTreeNode(prev, key, defaultOpen));
  };

  const handleTopNewNote = () => {
    if (!selectedContainer) {
      void onCreateNote(null);
      return;
    }
    if (selectedContainer.kind === 'folder') {
      expandNode(selectedContainer.folderId);
      void onCreateNote(selectedContainer.folderId);
    } else if (selectedContainer.kind === 'course') {
      expandNode(`uni:course:${selectedContainer.courseId}`);
      void onCreateCourseNote(selectedContainer.courseId);
    } else if (selectedContainer.kind === 'university_item') {
      expandNode(`uni:item:${selectedContainer.itemId}`);
      void onCreateUniversityItemNote(selectedContainer.itemId);
    } else if (
      selectedContainer.kind === 'learning_curriculum' &&
      onCreateLearningCurriculumNote
    ) {
      expandNode(`learn:curr:${selectedContainer.curriculumId}`);
      void onCreateLearningCurriculumNote(selectedContainer.curriculumId);
    } else if (
      selectedContainer.kind === 'learning_topic' &&
      onCreateLearningTopicNote
    ) {
      expandNode(`learn:topic:${selectedContainer.topicId}`);
      void onCreateLearningTopicNote(selectedContainer.topicId);
    } else {
      void onCreateNote(null);
    }
  };

  const artifactUploadInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadOwnerRef = useRef<Omit<
    UploadAttachmentOptions,
    'kind'
  > | null>(null);

  useEffect(() => {
    if (!sectionsMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        sectionsMenuRef.current &&
        !sectionsMenuRef.current.contains(event.target as Node)
      ) {
        setSectionsMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSectionsMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [sectionsMenuOpen]);

  const sectionToggleOptions = [
    { id: 'university', label: 'University', checked: showUni, onToggle: toggleShowUni },
    { id: 'learning', label: 'Learning', checked: showLearning, onToggle: toggleShowLearning },
    { id: 'events', label: 'Events', checked: showEvents, onToggle: toggleShowEvents },
    { id: 'daily', label: 'Daily', checked: showDaily, onToggle: toggleShowDaily },
    { id: 'recipes', label: 'Recipes', checked: showRecipes, onToggle: toggleShowRecipes },
  ];
  const visibleSectionCount = sectionToggleOptions.filter((s) => s.checked).length;

  const triggerArtifactUpload = (
    owner: Omit<UploadAttachmentOptions, 'kind'>,
  ) => {
    if (isOffline) return;
    pendingUploadOwnerRef.current = owner;
    artifactUploadInputRef.current?.click();
  };

  const handleArtifactFilePicked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const owner = pendingUploadOwnerRef.current;
    pendingUploadOwnerRef.current = null;
    if (!file || !owner) return;
    void onUploadArtifact(file, owner);
  };

  const foldersByParent = useMemo(() => {
    const map = new Map<string | null, NoteFolder[]>();
    for (const folder of folders) {
      const key = folder.parentFolderId ?? null;
      const list = map.get(key) ?? [];
      list.push(folder);
      map.set(key, list);
    }
    return map;
  }, [folders]);

  const notesByFolder = useMemo(() => {
    const map = new Map<string | null, NoteSummary[]>();
    for (const note of notes) {
      const key = note.folderId ?? null;
      const list = map.get(key) ?? [];
      list.push(note);
      map.set(key, list);
    }
    return map;
  }, [notes]);

  const handleCreateFolderSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || creatingFolderParent === undefined) return;
    const parentId = creatingFolderParent;
    setBusyId('new-folder');
    try {
      await onCreateFolder(trimmed, parentId);
      setNewFolderName('');
      setCreatingFolderParent(undefined);
      if (parentId) {
        expandNode(parentId);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRenameSubmit = async (folder: NoteFolder) => {
    const trimmed = renameDraft.trim();
    setRenamingFolderId(null);
    if (!trimmed || trimmed === folder.name) return;
    setBusyId(folder.id);
    try {
      await onRenameFolder(folder, trimmed);
    } finally {
      setBusyId(null);
    }
  };

  const isFiltering = Boolean(searchQuery.trim() || selectedTags.length > 0);

  const MAX_VISIBLE_TAG_SUGGESTIONS = 8;
  const matchingTags = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^#/, '');
    if (!q) return tags;
    return tags.filter((t) => t.tag.toLowerCase().includes(q));
  }, [searchQuery, tags]);

  const selectedTagSet = useMemo(() => new Set(selectedTags), [selectedTags]);
  const allMatchingTagsSelected =
    matchingTags.length > 0 &&
    matchingTags.every((t) => selectedTagSet.has(t.tag));

  const toggleTagSelection = (tag: string) => {
    if (selectedTagSet.has(tag)) {
      onChangeSelectedTags(selectedTags.filter((t) => t !== tag));
    } else {
      onChangeSelectedTags([...selectedTags, tag]);
    }
  };

  const handleToggleAllMatchingTags = () => {
    if (matchingTags.length === 0) return;
    if (allMatchingTagsSelected) {
      const matchSet = new Set(matchingTags.map((t) => t.tag));
      onChangeSelectedTags(selectedTags.filter((t) => !matchSet.has(t)));
    } else {
      const next = new Set(selectedTags);
      for (const t of matchingTags) next.add(t.tag);
      onChangeSelectedTags(Array.from(next));
    }
  };
  const displayedSearchNotes = searchResults ?? [];

  const draggingNote = useMemo(
    () =>
      draggingNoteId ? notes.find((n) => n.id === draggingNoteId) ?? null : null,
    [draggingNoteId, notes],
  );

  const handleNoteDragStart = (
    e: DragEvent<HTMLButtonElement>,
    noteId: string,
  ) => {
    e.dataTransfer.setData('text/atrium-note-id', noteId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggingNoteId(noteId);
  };

  const handleNoteDragEnd = () => {
    setDraggingNoteId(null);
    setDropTargetFolderId(null);
  };

  const handleFolderDragOver = (
    e: DragEvent<HTMLElement>,
    targetId: string,
  ) => {
    if (
      !e.dataTransfer.types.includes('text/atrium-note-id') &&
      !draggingNoteId
    ) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropTargetFolderId !== targetId) {
      setDropTargetFolderId(targetId);
    }
  };

  const handleFolderDrop = (
    e: DragEvent<HTMLElement>,
    targetFolderId: string | null,
  ) => {
    e.preventDefault();
    const noteId =
      e.dataTransfer.getData('text/atrium-note-id') || draggingNoteId;
    setDraggingNoteId(null);
    setDropTargetFolderId(null);
    if (!noteId) return;

    const note = notes.find((n) => n.id === noteId);
    if (!note || note.folderId === targetFolderId) return;

    if (targetFolderId) {
      expandNode(targetFolderId);
    }
    void onMoveNoteToFolder(noteId, targetFolderId);
  };

  const fileDropProps = (
    key: string,
    owner: Omit<UploadAttachmentOptions, 'kind'>,
  ) =>
    getDropProps(key, {
      onUpload: async (files) => {
        for (const file of files) {
          await onUploadArtifact(file, owner);
        }
      },
    });

  const renderArtifactButton = (artifact: AttachmentSummary, depth: number) => {
    const isPdf = isPdfAttachment(artifact);
    return (
      <div key={artifact.id} className="notes-tree-artifact-row">
        <button
          type="button"
          className="notes-tree-note notes-tree-artifact"
          style={{ paddingLeft: treeNoteIndent(depth) }}
          onClick={() =>
            isPdf
              ? onViewPdf(artifact)
              : void downloadAttachment(artifact.id, artifact.fileName)
          }
          title={
            isPdf
              ? `View ${artifact.fileName} beside your note`
              : `Download ${artifact.fileName}`
          }
        >
          <span className="notes-tree-artifact-glyph" aria-hidden="true">
            <PaperclipIcon width={13} height={13} />
          </span>
          <span className="notes-tree-note-title">{artifact.fileName}</span>
        </button>
        {isPdf && (
          <button
            type="button"
            className="btn btn-ghost btn-icon-sm notes-tree-artifact-download"
            title={`Download ${artifact.fileName}`}
            aria-label={`Download ${artifact.fileName}`}
            onClick={() =>
              void downloadAttachment(artifact.id, artifact.fileName)
            }
          >
            ↓
          </button>
        )}
      </div>
    );
  };

  const renderNoteButton = (
    note: NoteSummary,
    depth: number,
    allowDrag = true,
  ) => (
    <button
      key={note.id}
      type="button"
      draggable={allowDrag}
      onDragStart={
        allowDrag ? (e) => handleNoteDragStart(e, note.id) : undefined
      }
      onDragEnd={allowDrag ? handleNoteDragEnd : undefined}
      className={`notes-tree-note ${selectedNoteId === note.id ? 'is-selected' : ''} ${
        draggingNoteId === note.id ? 'is-dragging' : ''
      }`}
      {...fileDropProps(
        `note:${note.id}`,
        resolveAttachmentOwnerForNote(note).upload,
      )}
      style={{ paddingLeft: treeNoteIndent(depth) }}
      onClick={(e) => {
        if (e.shiftKey) {
          onOpenNoteSplit(note.id);
          return;
        }
        onSelectNote(note.id);
        onCloseMobile();
      }}
      title={
        allowDrag
          ? `${note.title} (drag into a folder to move, Shift+click to open beside)`
          : note.title
      }
    >
      <NoteIcon className="notes-tree-icon" />
      <span className="notes-tree-note-title">{note.title}</span>
      {conflictedNoteIds.has(note.id) ? (
        <span
          className="notes-sync-badge is-conflict is-actionable"
          role="button"
          tabIndex={0}
          title="Sync conflict — click to resolve"
          aria-label="Resolve sync conflict"
          onClick={(e) => {
            e.stopPropagation();
            onResolveConflict?.('note', note.id);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              onResolveConflict?.('note', note.id);
            }
          }}
        >
          !
        </span>
      ) : pendingNoteIds.has(note.id) ? (
        <span
          className="notes-sync-badge is-pending"
          title="Waiting to sync"
          aria-label="Pending sync"
        >
          •
        </span>
      ) : null}
      {note.noteKind === 'handwritten' && (
        <span
          className="notes-tree-handwritten-badge"
          title="Handwritten note"
          aria-label="Handwritten note"
        >
          <PencilIcon width={12} height={12} />
        </span>
      )}
      {!note.effectiveAllowAgentRead && (
        <span
          className="notes-tree-agent-hidden"
          title="Hidden from AI agents"
          aria-label="Hidden from AI agents"
        >
          <EyeOffIcon />
        </span>
      )}
    </button>
  );

  const renderFolderBranch = (folder: NoteFolder, depth: number) => {
    const isExpanded = isNodeExpanded(folder.id, true);
    const childFolders = foldersByParent.get(folder.id) ?? [];
    const childNotes = notesByFolder.get(folder.id) ?? [];
    const isRenaming = renamingFolderId === folder.id;
    const isConfirmingDelete = folderDeleteConfirm.isConfirming(folder.id);
    const isDropTarget = dropTargetFolderId === folder.id;
    const isContainerSelected =
      selectedContainer?.kind === 'folder' &&
      selectedContainer.folderId === folder.id;

    return (
      <TreeBranch key={folder.id}>
        <TreeRow
          indent={depth}
          expanded={isExpanded}
          onToggle={() => toggleExpand(folder.id, true)}
          toggleLabel={
            isExpanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`
          }
          selected={isContainerSelected}
          dropTarget={isDropTarget}
          dropProps={{
            onDragOver: (e) => handleFolderDragOver(e, folder.id),
            onDragLeave: () => {
              if (dropTargetFolderId === folder.id) setDropTargetFolderId(null);
            },
            onDrop: (e) => handleFolderDrop(e, folder.id),
          }}
          label={
            isRenaming ? (
              <input
                type="text"
                className="input notes-tree-rename-input"
                value={renameDraft}
                maxLength={120}
                autoFocus
                aria-label="Rename folder"
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={() => void handleRenameSubmit(folder)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleRenameSubmit(folder);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setRenamingFolderId(null);
                  }
                }}
              />
            ) : (
              <TreeRowLabel
                onClick={() => {
                  setSelectedContainer({
                    kind: 'folder',
                    folderId: folder.id,
                    label: folder.name,
                  });
                  toggleExpand(folder.id, true);
                }}
                onDoubleClick={() => {
                  setRenamingFolderId(folder.id);
                  setRenameDraft(folder.name);
                }}
                title={`${folder.name} (double-click to rename)`}
              >
                <span>{folder.name}</span>
                {conflictedFolderIds.has(folder.id) ? (
                  <span
                    className="notes-sync-badge is-conflict is-actionable"
                    role="button"
                    tabIndex={0}
                    title="Sync conflict — click to resolve"
                    aria-label="Resolve sync conflict"
                    onClick={(e) => {
                      e.stopPropagation();
                      onResolveConflict?.('noteFolder', folder.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        onResolveConflict?.('noteFolder', folder.id);
                      }
                    }}
                  >
                    !
                  </span>
                ) : pendingFolderIds.has(folder.id) ? (
                  <span
                    className="notes-sync-badge is-pending"
                    title="Waiting to sync"
                    aria-label="Pending sync"
                  >
                    •
                  </span>
                ) : null}
                {!folder.effectiveAllowAgentRead && (
                  <span
                    className="notes-tree-agent-hidden"
                    title="Hidden from AI agents"
                  >
                    <EyeOffIcon />
                  </span>
                )}
              </TreeRowLabel>
            )
          }
          actions={
            <>
              <TreeQuickActionButton
                title={`New note in ${folder.name}`}
                disabled={busyId === folder.id}
                onClick={() => {
                  expandNode(folder.id);
                  void onCreateNote(folder.id);
                }}
              >
                <PlusIcon />
              </TreeQuickActionButton>
              <TreeQuickActionButton
                title={`New subfolder in ${folder.name}`}
                className="btn btn-ghost btn-xs"
                disabled={busyId === folder.id}
                onClick={() => {
                  expandNode(folder.id);
                  setCreatingFolderParent(folder.id);
                  setNewFolderName('');
                }}
              >
                +Sub
              </TreeQuickActionButton>
              <TreeQuickActionButton
                title={
                  folder.allowAgentRead
                    ? 'AI agents can read this folder (click to hide)'
                    : 'Hidden from AI agents (click to allow)'
                }
                ariaLabel={`Toggle AI agent access for ${folder.name}`}
                disabled={busyId === folder.id}
                onClick={() => {
                  setBusyId(folder.id);
                  void onToggleFolderAgent(folder).finally(() =>
                    setBusyId(null),
                  );
                }}
              >
                {folder.allowAgentRead ? <EyeIcon /> : <EyeOffIcon />}
              </TreeQuickActionButton>
              <select
                className="notes-folder-sync-select"
                value={
                  folder.syncToKnowledgeGraph === null
                    ? ''
                    : String(folder.syncToKnowledgeGraph)
                }
                title={`Knowledge Map sync for ${folder.name}`}
                aria-label={`Knowledge Map sync for ${folder.name}`}
                disabled={busyId === folder.id || !folder.effectiveAllowAgentRead}
                onChange={(e) => {
                  const v = e.target.value;
                  setBusyId(folder.id);
                  void onUpdateFolderSync(
                    folder,
                    v === '' ? null : v === 'true',
                  ).finally(() => setBusyId(null));
                }}
              >
                <option value="">Inherit</option>
                <option value="true">Sync</option>
                <option value="false">Exclude</option>
              </select>
              <TreeQuickActionButton
                title={`Delete ${folder.name}`}
                disabled={busyId === folder.id}
                onClick={() =>
                  folderDeleteConfirm.toggle(folder.id)
                }
              >
                <CloseIcon />
              </TreeQuickActionButton>
            </>
          }
        />

        {isConfirmingDelete && (
          <InlineConfirm
            className="notes-tree-confirm-bar"
            confirmLabel="Delete"
            busy={busyId === folder.id}
            onCancel={folderDeleteConfirm.cancel}
            onConfirm={() => {
              setBusyId(folder.id);
              void onDeleteFolder(folder)
                .then(() => folderDeleteConfirm.cancel())
                .finally(() => setBusyId(null));
            }}
          >
            <span className="meta-text">Delete folder &amp; notes?</span>
          </InlineConfirm>
        )}

        {isExpanded && (
          <div className="notes-tree-children">
            {childFolders.map((sub) => renderFolderBranch(sub, depth + 1))}
            {childNotes.map((note) => renderNoteButton(note, depth + 1, true))}
          </div>
        )}
      </TreeBranch>
    );
  };

  const [rendered, setRendered] = useState(isOpen);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
      return;
    }
    if (!rendered) return;
    const timer = window.setTimeout(() => setRendered(false), 220);
    return () => window.clearTimeout(timer);
  }, [isOpen, rendered]);

  if (!rendered) return null;

  const rootFolders = foldersByParent.get(null) ?? [];
  const rootNotes = notesByFolder.get(null) ?? [];

  return (
    <>
      <div
        className={`notes-sidebar-backdrop ${isOpen ? '' : 'is-closing'}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        className={`notes-sidebar ${isOpen ? '' : 'is-closing'}`}
        aria-label="Notes vault navigation"
      >
        <input
          ref={artifactUploadInputRef}
          type="file"
          hidden
          disabled={isOffline}
          onChange={handleArtifactFilePicked}
        />

        <div className="notes-sidebar-top">
          <div className="notes-sidebar-actions">
            <button
              id="notes-new-note-btn"
              type="button"
              className="btn btn-primary btn-xs"
              onClick={handleTopNewNote}
              title={
                selectedContainer
                  ? `New note in ${selectedContainer.label}`
                  : 'New note'
              }
            >
              <PlusIcon />
              <span>New note</span>
            </button>
            {onCreateHandwrittenNote && (
              <button
                id="notes-new-handwritten-btn"
                type="button"
                className="btn btn-secondary btn-xs"
                disabled={isOffline}
                onClick={() => {
                  if (isOffline) return;
                  const targetFolderId =
                    selectedContainer?.kind === 'folder'
                      ? selectedContainer.folderId
                      : null;
                  if (targetFolderId) {
                    expandNode(targetFolderId);
                  }
                  void onCreateHandwrittenNote(targetFolderId);
                }}
                title={isOffline ? needsConnectionMessage('inkSketch') : 'New handwritten note'}
              >
                <span>
                  <PencilIcon width={13} height={13} />
                  Handwritten
                </span>
              </button>
            )}
            <button
              id="notes-new-folder-btn"
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => {
                setCreatingFolderParent((prev) =>
                  prev === undefined ? null : undefined,
                );
                setNewFolderName('');
              }}
            >
              <span>New folder</span>
            </button>
          </div>

          {isOffline && (
            <NeedsConnectionNotice
              feature="linkedNoteCreate"
              compact
              className="notes-sidebar-offline-notice"
            />
          )}

          {creatingFolderParent !== undefined && (
            <form
              className="notes-new-folder-form"
              onSubmit={(e) => void handleCreateFolderSubmit(e)}
            >
              <input
                type="text"
                className="input notes-new-folder-input"
                placeholder={
                  creatingFolderParent
                    ? `Subfolder in "${
                        folders.find((f) => f.id === creatingFolderParent)
                          ?.name ?? 'folder'
                      }"…`
                    : 'Folder name…'
                }
                maxLength={120}
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary btn-xs"
                disabled={!newFolderName.trim() || busyId === 'new-folder'}
              >
                Add
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  setCreatingFolderParent(undefined);
                  setNewFolderName('');
                }}
              >
                ×
              </button>
            </form>
          )}

          <div className="notes-search-wrap">
            <SearchIcon className="notes-search-icon" />
            <input
              id="notes-search-input"
              type="search"
              className="input notes-search-input"
              placeholder={
                searchMode === 'titles'
                  ? 'Search titles…'
                  : searchMode === 'content'
                    ? 'Search note content…'
                    : 'Search tags…'
              }
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>

          <SegmentedToggle
            value={searchMode}
            onChange={onSearchModeChange}
            ariaLabel="Search mode"
            columns={3}
            options={[
              { id: 'titles', label: 'Titles' },
              { id: 'content', label: 'Content' },
              { id: 'tags', label: 'Tags' },
            ]}
          />

          <div className="notes-sections-dropdown" ref={sectionsMenuRef}>
            <button
              type="button"
              className={`notes-sections-dropdown-trigger ${sectionsMenuOpen ? 'is-open' : ''}`}
              aria-haspopup="menu"
              aria-expanded={sectionsMenuOpen}
              onClick={() => setSectionsMenuOpen((prev) => !prev)}
            >
              <span className="notes-sections-dropdown-label">Categories</span>
              <span className="notes-sections-dropdown-meta mono-num">
                {visibleSectionCount}/{sectionToggleOptions.length}
              </span>
              <ChevronRightIcon
                className={`notes-sections-dropdown-caret ${sectionsMenuOpen ? 'is-open' : ''}`}
              />
            </button>
            {sectionsMenuOpen && (
              <div
                className="notes-sections-dropdown-menu"
                role="menu"
                aria-label="Visible sidebar categories"
              >
                {sectionToggleOptions.map((sec) => (
                  <label
                    key={sec.id}
                    role="menuitemcheckbox"
                    aria-checked={sec.checked}
                    className={`notes-sections-dropdown-item ${sec.checked ? 'is-checked' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={sec.checked}
                      onChange={sec.onToggle}
                    />
                    <span>{sec.label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          {searchMode === 'tags' && tags.length > 0 && (
            <div
              className="notes-tag-suggestions"
              aria-label="Tag search suggestions"
            >
              <div className="notes-tag-suggestions-header">
                <span className="meta-text">
                  {matchingTags.length === 0
                    ? 'No matching tags'
                    : selectedTags.length > 0
                      ? `${selectedTags.length} selected · ${matchingTags.length} matching`
                      : `${matchingTags.length} matching ${matchingTags.length === 1 ? 'tag' : 'tags'}`}
                </span>
                {matchingTags.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs notes-tag-select-all-btn"
                    onClick={handleToggleAllMatchingTags}
                  >
                    {allMatchingTagsSelected ? 'Deselect all' : 'Select all'}
                  </button>
                )}
              </div>

              {matchingTags.length > 0 && (
                <div className="notes-tag-suggestions-list">
                  {matchingTags
                    .slice(0, MAX_VISIBLE_TAG_SUGGESTIONS)
                    .map((t) => {
                      const checked = selectedTagSet.has(t.tag);
                      return (
                        <label
                          key={t.tag}
                          className={`notes-tag-suggestion-row ${checked ? 'is-checked' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTagSelection(t.tag)}
                          />
                          <span className="notes-tag-suggestion-name">
                            #{t.tag}
                          </span>
                          <span className="meta-text mono-num">{t.count}</span>
                        </label>
                      );
                    })}
                </div>
              )}

              {matchingTags.length > MAX_VISIBLE_TAG_SUGGESTIONS && (
                <div className="notes-tag-suggestions-more meta-text">
                  Showing {MAX_VISIBLE_TAG_SUGGESTIONS} of {matchingTags.length}{' '}
                  tags — &ldquo;{allMatchingTagsSelected ? 'Deselect all' : 'Select all'}&rdquo; applies to all {matchingTags.length}.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="notes-sidebar-scroll">
          {isFiltering ? (
            <div className="notes-search-results">
              <div className="notes-search-results-header">
                <span className="meta-text">
                  {searching
                    ? 'Searching…'
                    : `${displayedSearchNotes.length} ${
                        displayedSearchNotes.length === 1 ? 'result' : 'results'
                      }`}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => {
                    onSearchChange('');
                    onChangeSelectedTags([]);
                  }}
                >
                  Clear
                </button>
              </div>
              {displayedSearchNotes.length === 0 && !searching ? (
                <p className="meta-text empty-state">No matching notes.</p>
              ) : (
                displayedSearchNotes.map((note) => (
                  <button
                    key={note.id}
                    type="button"
                    className={`notes-search-result-card ${
                      selectedNoteId === note.id ? 'is-selected' : ''
                    }`}
                    onClick={() => {
                      onSelectSearchResult(note.id);
                      onCloseMobile();
                    }}
                  >
                    <span className="notes-tree-note-title">
                      {note.noteKind === 'handwritten' && (
                        <PencilIcon
                          width={12}
                          height={12}
                          className="notes-inline-icon"
                        />
                      )}
                      {note.title}
                    </span>
                    {note.linkLabel && (
                      <span className="meta-text notes-search-link-label">
                        {note.linkLabel}
                      </span>
                    )}
                    {note.excerpt && (
                      <span className="meta-text notes-search-excerpt">
                        {note.excerpt}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          ) : (
            <div className="notes-sections-stack">
              {/* General Section */}
              <SidebarSection
                title="General"
                expanded={isNodeExpanded('section:general', true)}
                onToggle={() => toggleExpand('section:general', true)}
              >
                {folders.length === 0 && notes.length === 0 ? (
                  <p className="meta-text empty-state">
                    No notes yet. Create your first note above.
                  </p>
                ) : (
                  <>
                    {rootFolders.map((folder) => renderFolderBranch(folder, 0))}
                    {rootNotes.map((note) => renderNoteButton(note, 0, true))}
                    {draggingNote && draggingNote.folderId !== null && (
                      <div
                        className={`notes-root-drop-zone ${
                          dropTargetFolderId === 'root' ? 'is-drop-target' : ''
                        }`}
                        onDragOver={(e) => handleFolderDragOver(e, 'root')}
                        onDragLeave={() => {
                          if (dropTargetFolderId === 'root') {
                            setDropTargetFolderId(null);
                          }
                        }}
                        onDrop={(e) => handleFolderDrop(e, null)}
                      >
                        Drop here to move to Unfiled
                      </div>
                    )}
                  </>
                )}
              </SidebarSection>

              {/* General Interactive Explainers Section */}
              {generalExplainers.length > 0 && onOpenExplainer && (
                <SidebarSection
                  title="Interactive Explainers"
                  expanded={isNodeExpanded('section:explainers', true)}
                  onToggle={() => toggleExpand('section:explainers', true)}
                  count={generalExplainers.length}
                >
                  {generalExplainers.map((explainer) => (
                    <button
                      key={explainer.id}
                      type="button"
                      className="notes-tree-note-btn notes-explainer-row"
                      onClick={() => {
                        onOpenExplainer(explainer.id);
                        onCloseMobile();
                      }}
                      title={
                        explainer.description ??
                        `Open interactive explainer (v${explainer.version})`
                      }
                    >
                      <span className="notes-tree-note-title">
                        <SparklesIcon
                          width={13}
                          height={13}
                          className="notes-inline-icon"
                        />
                        {explainer.title}
                      </span>
                      <span className="meta-text mono-num">
                        v{explainer.version}
                      </span>
                    </button>
                  ))}
                </SidebarSection>
              )}

              {/* University Section */}
              {showUni && (
                <SidebarSection
                  title="University"
                  expanded={isNodeExpanded('section:university', true)}
                  onToggle={() => toggleExpand('section:university', true)}
                >
                  {university.length === 0 ? (
                        <p className="meta-text empty-state">
                          No university courses yet.
                        </p>
                      ) : (
                        university.map((sem) => {
                          const semKey = `uni:sem:${sem.semester}`;
                          const semOpen = isNodeExpanded(semKey, true);
                          return (
                            <TreeBranch key={semKey}>
                              <TreeRow
                                expanded={semOpen}
                                onToggle={() => toggleExpand(semKey, true)}
                                toggleLabel={`Toggle ${sem.semester}`}
                                label={
                                  <TreeRowLabel
                                    onClick={() => toggleExpand(semKey, true)}
                                  >
                                    <span>{sem.semester}</span>
                                  </TreeRowLabel>
                                }
                              />

                              {semOpen &&
                                sem.courses.map((course) => {
                                  const cKey = `uni:course:${course.id}`;
                                  const cOpen = isNodeExpanded(cKey, false);
                                  const isCourseSelected =
                                    selectedContainer?.kind === 'course' &&
                                    selectedContainer.courseId === course.id;
                                  return (
                                    <TreeBranch key={cKey}>
                                      <TreeRow
                                        indent={1}
                                        expanded={cOpen}
                                        onToggle={() => toggleExpand(cKey, false)}
                                        toggleLabel={`Toggle ${course.name}`}
                                        selected={isCourseSelected}
                                        dropProps={fileDropProps(
                                          `course:${course.id}`,
                                          { universityCourseId: course.id },
                                        )}
                                        label={
                                          <TreeRowLabel
                                            onClick={() => {
                                              setSelectedContainer({
                                                kind: 'course',
                                                courseId: course.id,
                                                label: course.name,
                                              });
                                              toggleExpand(cKey, false);
                                            }}
                                            title={course.name}
                                          >
                                            <span
                                              className="notes-course-dot"
                                              style={{
                                                backgroundColor: course.color,
                                              }}
                                              aria-hidden="true"
                                            />
                                            <span>
                                              {course.code
                                                ? `${course.code} · ${course.name}`
                                                : course.name}
                                            </span>
                                          </TreeRowLabel>
                                        }
                                        actions={
                                          <>
                                            <TreeQuickActionButton
                                              title={
                                                isOffline
                                                  ? needsConnectionMessage('linkedNoteCreate')
                                                  : `New course note in ${course.name}`
                                              }
                                              disabled={isOffline}
                                              onClick={() => {
                                                expandNode(cKey);
                                                void onCreateCourseNote(
                                                  course.id,
                                                );
                                              }}
                                            >
                                              <PlusIcon />
                                            </TreeQuickActionButton>
                                            <TreeQuickActionButton
                                              title={
                                                isOffline
                                                  ? needsConnectionMessage('attachmentUpload')
                                                  : `Upload course artifact to ${course.name}`
                                              }
                                              disabled={isOffline}
                                              onClick={() => {
                                                expandNode(cKey);
                                                triggerArtifactUpload({
                                                  universityCourseId:
                                                    course.id,
                                                });
                                              }}
                                            >
                                              <UploadIcon />
                                            </TreeQuickActionButton>
                                          </>
                                        }
                                      />

                                      {cOpen && (
                                        <div className="notes-tree-children">
                                          {course.notes.map((n) =>
                                            renderNoteButton(n, 2, false),
                                          )}
                                          {course.artifacts.map((a) =>
                                            renderArtifactButton(a, 2),
                                          )}
                                          {course.activities.map((act) => {
                                            const aKey = `uni:act:${act.id}`;
                                            const aOpen = isNodeExpanded(
                                              aKey,
                                              false,
                                            );
                                            return (
                                              <TreeBranch key={aKey}>
                                                <TreeRow
                                                  indent={2}
                                                  expanded={aOpen}
                                                  onToggle={() =>
                                                    toggleExpand(aKey, false)
                                                  }
                                                  toggleLabel={`Toggle ${act.title}`}
                                                  label={
                                                    <TreeRowLabel
                                                      onClick={() =>
                                                        toggleExpand(aKey, false)
                                                      }
                                                    >
                                                      <span>{act.title}</span>
                                                    </TreeRowLabel>
                                                  }
                                                />

                                                {aOpen &&
                                                  act.items.map((item) => {
                                                    const iKey = `uni:item:${item.id}`;
                                                    const itemNotes =
                                                      item.notes &&
                                                      item.notes.length > 0
                                                        ? item.notes
                                                        : item.note
                                                          ? [item.note]
                                                          : [];
                                                    const hasChildren =
                                                      itemNotes.length > 0 ||
                                                      item.artifacts.length > 0;
                                                    const iOpen =
                                                      isNodeExpanded(
                                                        iKey,
                                                        false,
                                                      );
                                                    const isItemContainerSelected =
                                                      selectedContainer?.kind ===
                                                        'university_item' &&
                                                      selectedContainer.itemId ===
                                                        item.id;
                                                    return (
                                                      <TreeBranch key={iKey}>
                                                        <TreeRow
                                                          indent={3}
                                                          expanded={iOpen}
                                                          onToggle={() =>
                                                            toggleExpand(iKey, false)
                                                          }
                                                          toggleLabel={`Toggle ${item.title}`}
                                                          selected={
                                                            isItemContainerSelected
                                                          }
                                                          dropProps={fileDropProps(
                                                            `item:${item.id}`,
                                                            {
                                                              universityActivityItemId:
                                                                item.id,
                                                            },
                                                          )}
                                                          label={
                                                            <TreeRowLabel
                                                              onClick={() => {
                                                                setSelectedContainer(
                                                                  {
                                                                    kind: 'university_item',
                                                                    itemId:
                                                                      item.id,
                                                                    label:
                                                                      item.title,
                                                                  },
                                                                );
                                                                toggleExpand(
                                                                  iKey,
                                                                  false,
                                                                );
                                                              }}
                                                              title={`${item.title} (${itemNotes.length} notes, ${item.artifacts.length} files)`}
                                                            >
                                                              <span>
                                                                {item.title}
                                                              </span>
                                                            </TreeRowLabel>
                                                          }
                                                          actions={
                                                            <>
                                                              <TreeQuickActionButton
                                                                title={
                                                                  isOffline
                                                                    ? needsConnectionMessage('linkedNoteCreate')
                                                                    : `New note in ${item.title}`
                                                                }
                                                                disabled={isOffline}
                                                                onClick={() => {
                                                                  setSelectedContainer(
                                                                    {
                                                                      kind: 'university_item',
                                                                      itemId:
                                                                        item.id,
                                                                      label:
                                                                        item.title,
                                                                    },
                                                                  );
                                                                  expandNode(iKey);
                                                                  void onCreateUniversityItemNote(
                                                                    item.id,
                                                                  );
                                                                }}
                                                              >
                                                                <PlusIcon />
                                                              </TreeQuickActionButton>
                                                              <TreeQuickActionButton
                                                                title={
                                                                  isOffline
                                                                    ? needsConnectionMessage('attachmentUpload')
                                                                    : `Upload artifact to ${item.title}`
                                                                }
                                                                disabled={isOffline}
                                                                onClick={() => {
                                                                  expandNode(iKey);
                                                                  triggerArtifactUpload(
                                                                    {
                                                                      universityActivityItemId:
                                                                        item.id,
                                                                    },
                                                                  );
                                                                }}
                                                              >
                                                                <UploadIcon />
                                                              </TreeQuickActionButton>
                                                            </>
                                                          }
                                                        />
                                                        {iOpen && hasChildren && (
                                                          <div className="notes-tree-children">
                                                            {itemNotes.map(
                                                              (n) =>
                                                                renderNoteButton(
                                                                  n,
                                                                  4,
                                                                  false,
                                                                ),
                                                            )}
                                                            {item.artifacts.map(
                                                              (art) =>
                                                                renderArtifactButton(
                                                                  art,
                                                                  4,
                                                                ),
                                                            )}
                                                          </div>
                                                        )}
                                                      </TreeBranch>
                                                    );
                                                  })}
                                              </TreeBranch>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </TreeBranch>
                                  );
                                })}
                            </TreeBranch>
                          );
                        })
                      )}
                </SidebarSection>
              )}

              {/* Structured Learning Section */}
              {showLearning && (
                <SidebarSection
                  title="Structured Learning"
                  expanded={isNodeExpanded('section:learning', true)}
                  onToggle={() => toggleExpand('section:learning', true)}
                >
                  {learningCurriculums.length === 0 ? (
                        <p className="meta-text empty-state">
                          No learning curriculums yet.
                        </p>
                      ) : (
                        learningCurriculums.map((curr) => {
                          const cKey = `learn:curr:${curr.id}`;
                          const cOpen = isNodeExpanded(cKey, false);
                          const isCurrSelected =
                            selectedContainer?.kind === 'learning_curriculum' &&
                            selectedContainer.curriculumId === curr.id;
                          return (
                            <TreeBranch key={cKey}>
                              <TreeRow
                                expanded={cOpen}
                                onToggle={() => toggleExpand(cKey, false)}
                                toggleLabel={`Toggle ${curr.title}`}
                                selected={isCurrSelected}
                                dropProps={fileDropProps(
                                  `learn-curr:${curr.id}`,
                                  { learningCurriculumId: curr.id },
                                )}
                                label={
                                  <TreeRowLabel
                                    onClick={() => {
                                      setSelectedContainer({
                                        kind: 'learning_curriculum',
                                        curriculumId: curr.id,
                                        label: curr.title,
                                      });
                                      toggleExpand(cKey, false);
                                    }}
                                    title={curr.title}
                                  >
                                    <span
                                      className="notes-course-dot"
                                      style={{ backgroundColor: curr.color }}
                                      aria-hidden="true"
                                    />
                                    <span>{curr.title}</span>
                                  </TreeRowLabel>
                                }
                                actions={
                                  <>
                                    {onCreateLearningCurriculumNote && (
                                      <TreeQuickActionButton
                                        title={
                                          isOffline
                                            ? needsConnectionMessage('linkedNoteCreate')
                                            : `New note in ${curr.title}`
                                        }
                                        disabled={isOffline}
                                        onClick={() => {
                                          expandNode(cKey);
                                          void onCreateLearningCurriculumNote(
                                            curr.id,
                                          );
                                        }}
                                      >
                                        <PlusIcon />
                                      </TreeQuickActionButton>
                                    )}
                                    <TreeQuickActionButton
                                      title={
                                        isOffline
                                          ? needsConnectionMessage('attachmentUpload')
                                          : `Upload file to ${curr.title}`
                                      }
                                      disabled={isOffline}
                                      onClick={() => {
                                        expandNode(cKey);
                                        triggerArtifactUpload({
                                          learningCurriculumId: curr.id,
                                        });
                                      }}
                                    >
                                      <UploadIcon />
                                    </TreeQuickActionButton>
                                  </>
                                }
                              />

                              {cOpen && (
                                <div className="notes-tree-children">
                                  {curr.notes.map((n) =>
                                    renderNoteButton(n, 1, false),
                                  )}
                                  {curr.artifacts.map((a) =>
                                    renderArtifactButton(a, 1),
                                  )}
                                  {curr.modules.map((mod) => {
                                    const mKey = `learn:mod:${mod.id}`;
                                    const mOpen = isNodeExpanded(mKey, false);
                                    return (
                                      <TreeBranch key={mKey}>
                                        <TreeRow
                                          indent={1}
                                          expanded={mOpen}
                                          onToggle={() =>
                                            toggleExpand(mKey, false)
                                          }
                                          toggleLabel={`Toggle ${mod.title}`}
                                          label={
                                            <TreeRowLabel
                                              onClick={() =>
                                                toggleExpand(mKey, false)
                                              }
                                            >
                                              <span>{mod.title}</span>
                                            </TreeRowLabel>
                                          }
                                        />

                                        {mOpen &&
                                          mod.topics.map((topic) => {
                                            const tKey = `learn:topic:${topic.id}`;
                                            const tOpen = isNodeExpanded(
                                              tKey,
                                              false,
                                            );
                                            const hasChildren =
                                              topic.notes.length > 0 ||
                                              topic.artifacts.length > 0;
                                            const isTopicSelected =
                                              selectedContainer?.kind ===
                                                'learning_topic' &&
                                              selectedContainer.topicId ===
                                                topic.id;
                                            return (
                                              <TreeBranch key={tKey}>
                                                <TreeRow
                                                  indent={2}
                                                  expanded={tOpen}
                                                  onToggle={() =>
                                                    toggleExpand(tKey, false)
                                                  }
                                                  toggleLabel={`Toggle ${topic.title}`}
                                                  selected={isTopicSelected}
                                                  dropProps={fileDropProps(
                                                    `learn-topic:${topic.id}`,
                                                    {
                                                      learningTopicId:
                                                        topic.id,
                                                    },
                                                  )}
                                                  label={
                                                    <TreeRowLabel
                                                      onClick={() => {
                                                        setSelectedContainer({
                                                          kind: 'learning_topic',
                                                          topicId: topic.id,
                                                          label: topic.title,
                                                        });
                                                        toggleExpand(
                                                          tKey,
                                                          false,
                                                        );
                                                      }}
                                                      title={`${topic.title} (${topic.notes.length} notes, ${topic.artifacts.length} files)`}
                                                    >
                                                      <span>{topic.title}</span>
                                                    </TreeRowLabel>
                                                  }
                                                  actions={
                                                    <>
                                                      {onCreateLearningTopicNote && (
                                                        <TreeQuickActionButton
                                                          title={
                                                            isOffline
                                                              ? needsConnectionMessage('linkedNoteCreate')
                                                              : `New note in ${topic.title}`
                                                          }
                                                          disabled={isOffline}
                                                          onClick={() => {
                                                            setSelectedContainer(
                                                              {
                                                                kind: 'learning_topic',
                                                                topicId:
                                                                  topic.id,
                                                                label:
                                                                  topic.title,
                                                              },
                                                            );
                                                            expandNode(tKey);
                                                            void onCreateLearningTopicNote(
                                                              topic.id,
                                                            );
                                                          }}
                                                        >
                                                          <PlusIcon />
                                                        </TreeQuickActionButton>
                                                      )}
                                                      <TreeQuickActionButton
                                                        title={
                                                          isOffline
                                                            ? needsConnectionMessage('attachmentUpload')
                                                            : `Upload file to ${topic.title}`
                                                        }
                                                        disabled={isOffline}
                                                        onClick={() => {
                                                          expandNode(tKey);
                                                          triggerArtifactUpload(
                                                            {
                                                              learningTopicId:
                                                                topic.id,
                                                            },
                                                          );
                                                        }}
                                                      >
                                                        <UploadIcon />
                                                      </TreeQuickActionButton>
                                                    </>
                                                  }
                                                />

                                                {tOpen && hasChildren && (
                                                  <div className="notes-tree-children">
                                                    {topic.notes.map((n) =>
                                                      renderNoteButton(
                                                        n,
                                                        3,
                                                        false,
                                                      ),
                                                    )}
                                                    {topic.artifacts.map(
                                                      (art) =>
                                                        renderArtifactButton(
                                                          art,
                                                          3,
                                                        ),
                                                    )}
                                                  </div>
                                                )}
                                              </TreeBranch>
                                            );
                                          })}
                                      </TreeBranch>
                                    );
                                  })}
                                </div>
                              )}
                            </TreeBranch>
                          );
                        })
                      )}
                </SidebarSection>
              )}

              {/* Events Section */}
              {showEvents && (
                <SidebarSection
                  title="Events"
                  expanded={isNodeExpanded('section:events', true)}
                  onToggle={() => toggleExpand('section:events', true)}
                >
                  {events.length === 0 ? (
                        <p className="meta-text empty-state">
                          No event notes yet. Open a note from any calendar
                          event to see it here.
                        </p>
                      ) : (
                        events.map((evt) => {
                          const eKey = `evt:${evt.calendarEventId}`;
                          const eOpen = isNodeExpanded(eKey, true);
                          if (
                            !evt.isRecurring &&
                            evt.occurrences.length === 0 &&
                            evt.sharedNote &&
                            evt.sharedArtifacts.length === 0
                          ) {
                            return renderNoteButton(evt.sharedNote, 0, false);
                          }
                          return (
                            <TreeBranch key={eKey}>
                              <TreeRow
                                expanded={eOpen}
                                onToggle={() => toggleExpand(eKey, true)}
                                toggleLabel={`Toggle ${evt.title}`}
                                label={
                                  <TreeRowLabel
                                    onClick={() => toggleExpand(eKey, true)}
                                  >
                                    <span>{evt.title}</span>
                                  </TreeRowLabel>
                                }
                              />

                              {eOpen && (
                                <div className="notes-tree-children">
                                  {evt.sharedNote &&
                                    renderNoteButton(evt.sharedNote, 1, false)}
                                  {evt.sharedArtifacts.map((a) =>
                                    renderArtifactButton(a, 1),
                                  )}
                                  {evt.occurrences.map((occ) => (
                                    <TreeBranch key={occ.occurrenceStartAt}>
                                      {occ.note ? (
                                        renderNoteButton(occ.note, 1, false)
                                      ) : (
                                        <TreeOccurrenceLabel>
                                          {formatShortOccurrenceDate(
                                            occ.occurrenceStartAt,
                                          )}
                                        </TreeOccurrenceLabel>
                                      )}
                                      {occ.artifacts.map((a) =>
                                        renderArtifactButton(a, 2),
                                      )}
                                    </TreeBranch>
                                  ))}
                                </div>
                              )}
                            </TreeBranch>
                          );
                        })
                      )}
                </SidebarSection>
              )}

              {/* Daily Section */}
              {showDaily && (
                <SidebarSection
                  title="Daily"
                  expanded={isNodeExpanded('section:daily', true)}
                  onToggle={() => toggleExpand('section:daily', true)}
                >
                  {daily.length === 0 ? (
                        <p className="meta-text empty-state">
                          No daily notes yet.
                        </p>
                      ) : (
                        daily.map((note) => renderNoteButton(note, 0, false))
                      )}
                </SidebarSection>
              )}

              {/* Recipes Section */}
              {showRecipes && (
                <SidebarSection
                  title="Recipes"
                  expanded={isNodeExpanded('section:recipes', true)}
                  onToggle={() => toggleExpand('section:recipes', true)}
                  headerAction={
                    <TreeQuickActionButton
                      title={
                        isOffline
                          ? needsConnectionMessage('recipes')
                          : 'New recipe'
                      }
                      className="btn btn-ghost btn-icon-sm notes-section-add-btn"
                      disabled={isOffline}
                      onClick={() => void onCreateRecipe()}
                    >
                      <PlusIcon />
                    </TreeQuickActionButton>
                  }
                >
                  {recipes.length === 0 ? (
                        <p className="meta-text empty-state">
                          No recipes yet.
                        </p>
                      ) : (
                        recipes.map((recipe) => {
                          const isSelected = selectedNoteId === recipe.noteId;
                          return (
                            <button
                              key={recipe.id}
                              type="button"
                              className={`notes-tree-note ${isSelected ? 'is-selected' : ''}`}
                              style={{ paddingLeft: treeNoteIndent(0) }}
                              onClick={(e) => {
                                if (e.shiftKey) {
                                  onOpenNoteSplit(recipe.noteId);
                                  return;
                                }
                                onSelectNote(recipe.noteId);
                                onCloseMobile();
                              }}
                              title={
                                recipe.isOwner
                                  ? `${recipe.title} (${recipe.ingredientCount} ingredients)`
                                  : `${recipe.title} · Shared by ${recipe.ownerDisplayName}`
                              }
                            >
                              <NoteIcon className="notes-tree-icon" />
                              <span className="notes-tree-note-title">
                                {recipe.title}
                              </span>
                              {recipe.isShared && (
                                <span
                                  className="recipe-sidebar-badge"
                                  title={
                                    recipe.isOwner
                                      ? 'Shared with household'
                                      : `Shared by ${recipe.ownerDisplayName}`
                                  }
                                >
                                  {recipe.isOwner ? 'Shared' : recipe.ownerDisplayName}
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                </SidebarSection>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
