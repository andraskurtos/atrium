import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCombinedStyles } from './helpers/readStyles.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(__dirname, '..');

function readWebFile(relPath) {
  return readFileSync(resolve(WEB_ROOT, relPath), 'utf8');
}

test('base.css defines the canonical .btn-outline variant using Botanical Paper tokens only', () => {
  const css = readCombinedStyles(resolve(WEB_ROOT, 'src/styles.css'));
  const outlineRule = css.match(/\.btn-outline\s*\{[^}]*\}/);
  assert.ok(outlineRule, 'base.css must define a .btn-outline rule');
  assert.match(outlineRule[0], /background-color:\s*transparent/);
  assert.match(outlineRule[0], /border-color:\s*var\(--border\)/);
  assert.match(outlineRule[0], /color:\s*var\(--text\)/);

  const hoverRule = css.match(/\.btn-outline:hover:not\(:disabled\)\s*\{[^}]*\}/);
  assert.ok(hoverRule, 'base.css must define a hover state for .btn-outline');
  assert.match(hoverRule[0], /background-color:\s*var\(--surface-subtle\)/);
  assert.match(hoverRule[0], /border-color:\s*var\(--border-strong\)/);
});

test('Learn header toggles use canonical button primitives with visible active and inactive variants', () => {
  const src = readWebFile('src/features/learning/LearnWorkspace.tsx');

  assert.match(
    src,
    /className=\{`btn btn-compact \$\{scratchpadOpen \? 'btn-primary' : 'btn-outline'\}`\}/,
    'Scratchpad header toggle must switch between btn-primary and btn-outline',
  );
  assert.match(
    src,
    /className=\{`btn btn-compact \$\{planDrawerOpen \? 'btn-primary' : 'btn-outline'\}`\}/,
    'Study Plan header toggle must switch between btn-primary and btn-outline',
  );
  assert.doesNotMatch(
    src,
    /btn-sm/,
    'LearnWorkspace must use canonical .btn-compact instead of undefined .btn-sm',
  );
  assert.doesNotMatch(
    src,
    /chat-tool-chip/,
    'LearnWorkspace must not use the undefined .chat-tool-chip class',
  );
  assert.match(
    src,
    /className=\{`btn btn-xs \$\{chatLayout\.isChatVisible \? 'btn-primary' : 'btn-outline'\}`\}/,
    'Tutor Q&A header chip must use canonical active/inactive button classes',
  );
  assert.match(
    src,
    /className=\{`btn btn-xs \$\{enableWebSearch \? 'btn-primary' : 'btn-outline'\}`\}/,
    'Web header chip must use canonical active/inactive button classes',
  );
  assert.match(
    src,
    /aria-pressed=\{chatLayout\.isChatVisible\}/,
    'Tutor Q&A chip must expose its pressed state',
  );
  assert.match(
    src,
    /aria-pressed=\{enableWebSearch\}/,
    'Web chip must expose its pressed state',
  );
});

test('ChatMessageBubble Listen/Stop control renders shared Speaker/Stop icons with preserved labels', () => {
  const src = readWebFile('src/features/chat/ChatMessageBubble.tsx');
  assert.match(
    src,
    /import \{\s*SpeakerIcon,\s*StopIcon,?\s*\} from '\.\.\/\.\.\/shared\/components\/Icons';/,
  );
  assert.match(src, /<StopIcon\b/);
  assert.match(src, /<SpeakerIcon\b/);
  assert.doesNotMatch(src, /🔊|⏹/);
  assert.match(src, /'Loading…'/);
  assert.match(src, /\bStop\b/);
  assert.match(src, /\bListen\b/);
  assert.match(src, /voice\.ttsLoadingId === id/);
  assert.match(src, /voice\.speakingId === id/);
  assert.match(src, /voice\.stopSpeaking\(\)/);
  assert.match(src, /voice\.speak\(content, id\)/);
});

test('VoiceSettingsCard Test Voice/Stop Test and mic controls use shared icons with no emoji', () => {
  const src = readWebFile('src/features/chat/VoiceSettingsCard.tsx');
  assert.match(
    src,
    /import \{\s*MicIcon,\s*SpeakerIcon,\s*StopIcon,?\s*\} from '\.\.\/\.\.\/shared\/components\/Icons';/,
  );
  assert.match(src, /<SpeakerIcon\b/);
  assert.match(src, /<StopIcon\b/);
  assert.match(src, /<MicIcon\b/);
  assert.doesNotMatch(src, /🔊|⏹|🎤/);
  assert.match(src, /'Loading…'/);
  assert.match(src, /'Transcribing…'/);
  assert.match(src, /Stop Test/);
  assert.match(src, /Test Voice/);
  assert.match(src, /Stop Mic/);
  assert.match(src, /Test Mic/);
  assert.match(src, /voice\.ttsLoadingId === 'settings-test'/);
  assert.match(src, /voice\.speakingId === 'settings-test'/);
  assert.match(src, /voice\.sttBusy/);
  assert.match(src, /voice\.isListening/);
});
