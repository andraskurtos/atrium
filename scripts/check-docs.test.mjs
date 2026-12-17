import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  ROOT_DIR,
  extractMcpTools,
  extractPatScopes,
  extractRoutesFromFile,
} from './gen-codebase-map.mjs';
import { isIgnoredDirName } from './ignored-dirs.mjs';
import {
  auditDomainCoverage,
  auditMarkdownLinks,
  auditMigrationsDoc,
} from './check-docs.mjs';

test('extractRoutesFromFile resolves MapGroup prefixes and HTTP verbs', () => {
  const sample = `
    var group = app.MapGroup("/api/notes");
    group.MapGet("/tree", async () => {});
    group.MapPost("/", async () => {});
    app.MapGet("/api/health", () => {});
  `;
  assert.deepEqual(extractRoutesFromFile(sample), [
    'GET /api/notes/tree',
    'POST /api/notes',
    'GET /api/health',
  ]);
});

test('extractMcpTools parses tool names and read-only/write modes', () => {
  const sample = `
    [McpServerTool(Name = "read_note", ReadOnly = true, Idempotent = true)]
    [McpServerTool(Name = "create_note", ReadOnly = false, Destructive = false)]
    [McpServerTool(Name = "nuke_demo", ReadOnly = false, Destructive = true)]
  `;
  assert.deepEqual(extractMcpTools(sample), [
    { name: 'read_note', mode: 'read-only' },
    { name: 'create_note', mode: 'write' },
    { name: 'nuke_demo', mode: 'destructive' },
  ]);
});

test('extractPatScopes extracts AllowedScopes entries', () => {
  const sample = `
    public static readonly IReadOnlySet<string> AllowedScopes = new HashSet<string>(StringComparer.Ordinal)
    {
        "notes:read",
        "learning:write",
    };
  `;
  assert.deepEqual(extractPatScopes(sample), ['notes:read', 'learning:write']);
});

test('auditMigrationsDoc flags undocumented EF migrations', () => {
  const issues = auditMigrationsDoc(
    ['20261125222000_InitialAuthAndAccounts', '20261299120000_NewThing'],
    '| `20261125222000_InitialAuthAndAccounts` | Initial |',
  );
  assert.equal(issues.length, 1);
  assert.equal(issues[0].rule, 'undocumented-migration');
  assert.match(issues[0].message, /20261299120000_NewThing/);
});

test('auditDomainCoverage flags missing domain folder references', () => {
  const issues = auditDomainCoverage(['Notes/', 'Billing/'], 'AGENTS.md', 'See Notes/ for notes.');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].rule, 'undocumented-domain');
  assert.match(issues[0].message, /Billing\//);
});

test('auditMarkdownLinks catches broken relative links while ignoring URLs and code fences', () => {
  const fakeDoc = path.join(ROOT_DIR, 'docs', 'fake.md');
  const md = [
    '[Good](../README.md)',
    '[External](https://example.com/nope)',
    '[Anchor](#section)',
    '```md',
    '[IgnoredInFence](./does-not-exist.md)',
    '```',
    '[Broken](./definitely-missing-file.md)',
  ].join('\n');
  const issues = auditMarkdownLinks(fakeDoc, md, ROOT_DIR);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].rule, 'broken-doc-link');
  assert.match(issues[0].message, /definitely-missing-file\.md/);
});

test('repository tooling ignores runtime uploads storage directories', () => {
  // api/Atrium.Api/uploads is runtime attachment storage (gitignored) and must
  // never enter the codebase map or trigger undocumented-domain checks.
  assert.equal(isIgnoredDirName('uploads'), true);
});
