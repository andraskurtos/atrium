import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = resolve(__dirname, '..', 'src');

function readSrc(relPath) {
  return readFileSync(resolve(SRC_ROOT, relPath), 'utf8');
}

test('useChatAttachments owns attachment state, five-file cap, upload and drag handlers', () => {
  const src = readSrc('features/chat/useChatAttachments.ts');
  assert.match(src, /export function useChatAttachments\(/);
  assert.match(src, /export const MAX_CHAT_ATTACHMENTS = 5;/);
  assert.match(
    src,
    /export const MAX_CHAT_ATTACHMENTS_ERROR =\s*'Maximum 5 attachments per message\.';/,
  );
  assert.match(src, /const \[pendingAttachments, setPendingAttachments\] = useState<ChatAttachment\[\]>\(\[\]\);/);
  assert.match(src, /const \[uploadingFiles, setUploadingFiles\] = useState\(false\);/);
  assert.match(src, /const \[uploadError, setUploadError\] = useState<string \| null>\(null\);/);
  assert.match(src, /const \[isDragOver, setIsDragOver\] = useState\(false\);/);
  assert.match(src, /uploadChatAttachment\(/);
  assert.match(src, /function handleUploadFiles\(/);
  assert.match(src, /function handleFileInputChange\(/);
  assert.match(src, /function handlePaste\(/);
  assert.match(src, /function handleDragOver\(/);
  assert.match(src, /function handleDragLeave\(/);
  assert.match(src, /function handleDrop\(/);
  assert.match(src, /const removeAttachment = useCallback\(/);
  assert.match(src, /const clearAttachments = useCallback\(/);
  assert.match(src, /const clearUploadError = useCallback\(/);
});

test('ChatComposer supports a non-streaming disabled state for background page generation', () => {
  const src = readSrc('features/chat/ChatComposer.tsx');
  assert.match(src, /disabled\?: boolean;/);
  assert.match(src, /const textareaDisabled = isLearn\s*\?\s*streaming \|\| disabled/);
  assert.match(src, /const micDisabled = isLearn\s*\?\s*streaming \|\| disabled \|\| voice\.sttBusy/);
  assert.match(src, /disabled=\{disabled \|\| sendDisabled\}/);
});

test('ChatComposer owns shared chrome while preserving chat and learn markup', () => {
  const src = readSrc('features/chat/ChatComposer.tsx');
  assert.match(src, /export function ChatComposer\(/);
  assert.match(src, /variant\?: ChatComposerVariant/);
  assert.match(src, /ChatComposerVariant = 'chat' \| 'learn'/);
  assert.match(src, /chat-pending-attachments/);
  assert.match(src, /chat-attachment-chip is-pending/);
  assert.match(src, /chat-pending-chip/);
  assert.match(src, /field-error chat-upload-error/);
  assert.match(src, /className="chat-upload-error"/);
  assert.match(src, /voice-live-banner/);
  assert.match(src, /Math\.min\(el\.scrollHeight/);
  assert.match(src, /voice\.stopSpeaking\(\)/);
  assert.match(src, /Dictate message/);
  assert.match(src, /Dictate question/);
  assert.match(src, /chat-composer-send-btn/);
  assert.match(src, /'btn-danger'/);
  assert.match(src, /'btn-secondary'/);
  assert.match(src, /btn \$\{isLearn \? 'btn-danger' : 'btn-secondary'\} btn-xs/);
  assert.match(src, /handlePaste/);
  assert.match(src, /handleFileInputChange/);
  assert.match(src, /\{children\}/);
});

test('ChatSidebar migrates onto the shared attachment hook and composer chrome', () => {
  const src = readSrc('features/chat/ChatSidebar.tsx');
  assert.match(src, /import \{ useChatAttachments \} from '\.\/useChatAttachments';/);
  assert.match(src, /import \{ ChatComposer \} from '\.\/ChatComposer';/);
  assert.match(src, /useChatAttachments\(\)/);
  assert.match(src, /<ChatComposer/);
  assert.match(src, /attachments=\{chatAttachments\}/);
  assert.doesNotMatch(src, /uploadChatAttachment/);
  assert.doesNotMatch(src, /function handleUploadFiles\(/);
  assert.doesNotMatch(src, /function handleFileInputChange\(/);
  assert.doesNotMatch(src, /function handlePaste\(/);
  assert.doesNotMatch(src, /function handleDragOver\(/);
  assert.doesNotMatch(src, /Maximum 5 attachments per message\./);
  assert.match(src, /onOpenLearnPicker/);
  assert.match(src, /chat-model-picker/);
  assert.match(src, /chat-drop-overlay/);
});

test('Chat options live in one openable ChatOptionsMenu without an email suggestions toggle', () => {
  const sidebar = readSrc('features/chat/ChatSidebar.tsx');
  const menu = readSrc('features/chat/ChatOptionsMenu.tsx');
  assert.match(sidebar, /import \{ ChatOptionsMenu \} from '\.\/ChatOptionsMenu';/);
  assert.match(sidebar, /<ChatOptionsMenu/);
  assert.doesNotMatch(sidebar, /Email suggestions/);
  assert.doesNotMatch(sidebar, /allowEmailSuggestions/);
  assert.match(menu, /aria-haspopup="menu"/);
  assert.match(menu, /role="menu"/);
  assert.match(menu, /Web search/);
  assert.match(menu, /Write tools/);
  assert.match(menu, /Email \(read-only\)/);
  assert.match(menu, /Learn mode/);
});

test('LearnWorkspace adopts shared hook and chrome without gaining chat model/context controls', () => {
  const src = readSrc('features/learning/LearnWorkspace.tsx');
  const tutorPaneSrc = readSrc('features/learning/LearnTutorQaPane.tsx');
  assert.match(
    src,
    /import \{\s*MAX_CHAT_ATTACHMENTS,\s*MAX_CHAT_ATTACHMENTS_ERROR,\s*useChatAttachments,\s*\} from '\.\.\/chat\/useChatAttachments';/,
  );
  assert.match(src, /useChatAttachments\(\)/);
  assert.match(tutorPaneSrc, /import \{ ChatComposer \} from '\.\.\/chat\/ChatComposer';/);
  assert.match(tutorPaneSrc, /<ChatComposer/);
  assert.match(tutorPaneSrc, /variant="learn"/);
  assert.match(src, /chatAttachments=\{chatAttachments\}/);
  assert.doesNotMatch(src, /function handleUploadFiles\(/);
  assert.doesNotMatch(src, /function handleFileInputChange\(/);
  assert.doesNotMatch(src, /function handlePaste\(/);
  assert.doesNotMatch(src, /function handleDragOver\(/);
  assert.doesNotMatch(src, /Maximum 5 attachments per message\./);
  assert.doesNotMatch(src, /chat-model-picker/);
  assert.doesNotMatch(src, /chat-mode-toggle/);
  assert.match(tutorPaneSrc, /learn-quick-replies/);
  assert.match(tutorPaneSrc, /learn-attach-btn/);
});
