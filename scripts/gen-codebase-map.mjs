import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const MAP_REL_PATH = 'docs/architecture/codebase-map.md';

const LARGE_FILE_THRESHOLD = 1500;
const IGNORED_DIRS = new Set(['bin', 'obj', 'node_modules', 'dist', 'dev-dist', '.git']);

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function listDirSorted(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => !IGNORED_DIRS.has(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

function walkFiles(dirPath, exts, out = []) {
  for (const entry of listDirSorted(dirPath)) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (!exts || exts.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

function joinRoute(prefix, suffix) {
  const cleanPrefix = (prefix || '').replace(/\/+$/, '');
  const cleanSuffix = (suffix || '').replace(/^\/+/, '');
  if (!cleanPrefix) return '/' + cleanSuffix;
  if (!cleanSuffix) return cleanPrefix || '/';
  return `${cleanPrefix}/${cleanSuffix}`;
}

export function extractRoutesFromFile(content) {
  const groupPrefixes = new Map();
  const groupRe = /\bvar\s+(\w+)\s*=\s*(\w+)\.MapGroup\(\s*"([^"]+)"\s*\)/g;
  for (const m of content.matchAll(groupRe)) {
    const [, varName, parentVar, rawPrefix] = m;
    const parentPrefix = groupPrefixes.get(parentVar) ?? '';
    groupPrefixes.set(varName, joinRoute(parentPrefix, rawPrefix));
  }

  const routes = [];
  const mapRe = /\b(\w+)\.Map(Get|Post|Put|Patch|Delete)\(\s*"([^"]*)"/g;
  for (const m of content.matchAll(mapRe)) {
    const [, targetVar, verb, rawRoute] = m;
    const prefix = targetVar === 'app' ? '' : (groupPrefixes.get(targetVar) ?? '');
    const fullPath = joinRoute(prefix, rawRoute);
    routes.push(`${verb.toUpperCase()} ${fullPath}`);
  }
  return routes;
}

export function extractMcpTools(content) {
  const tools = [];
  const re = /\[McpServerTool\(([^)]+)\)\]/g;
  for (const m of content.matchAll(re)) {
    const args = m[1];
    const nameMatch = args.match(/Name\s*=\s*"([^"]+)"/);
    if (!nameMatch) continue;
    const readOnly = /ReadOnly\s*=\s*true/.test(args);
    const destructive = /Destructive\s*=\s*true/.test(args);
    tools.push({
      name: nameMatch[1],
      mode: readOnly ? 'read-only' : destructive ? 'destructive' : 'write',
    });
  }
  return tools;
}

export function extractPatScopes(content) {
  const blockMatch = content.match(/AllowedScopes\s*=\s*new\s+HashSet<string>[^{]*\{([\s\S]*?)\};/);
  if (!blockMatch) return [];
  return [...blockMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

export function extractMigrations(rootDir) {
  const dir = path.join(rootDir, 'api', 'Atrium.Api', 'Data', 'Migrations');
  return listDirSorted(dir)
    .filter((e) => !e.isDirectory() && /^\d{14}_.*\.cs$/.test(e.name) && !e.name.endsWith('.Designer.cs'))
    .map((e) => e.name.replace(/\.cs$/, ''));
}

export function extractCssManifestOrder(rootDir) {
  const cssPath = path.join(rootDir, 'web', 'src', 'styles.css');
  if (!fs.existsSync(cssPath)) return [];
  const content = fs.readFileSync(cssPath, 'utf8');
  return [...content.matchAll(/^@import\s+['"](\.\/styles\/[^'"]+)['"]\s*;/gm)].map((m) =>
    m[1].replace(/^\.\//, 'web/src/'),
  );
}

export function generateCodebaseMap(rootDir = ROOT_DIR) {
  const apiRoot = path.join(rootDir, 'api', 'Atrium.Api');
  const entitiesRoot = path.join(apiRoot, 'Data', 'Entities');
  const webSrcRoot = path.join(rootDir, 'web', 'src');
  const webFeaturesRoot = path.join(webSrcRoot, 'features');
  const webSharedRoot = path.join(webSrcRoot, 'shared');
  const webTypesRoot = path.join(webSrcRoot, 'types');

  // 1. Backend domain folders
  const apiDomainDirs = listDirSorted(apiRoot)
    .filter((e) => e.isDirectory() && e.name !== 'Data' && e.name !== 'Properties')
    .map((e) => {
      const files = listDirSorted(path.join(apiRoot, e.name))
        .filter((f) => !f.isDirectory() && f.name.endsWith('.cs'))
        .map((f) => f.name);
      return { domain: e.name, files };
    });

  // 2. API routes grouped by endpoint file
  const endpointFiles = walkFiles(apiRoot, new Set(['.cs']))
    .filter((f) => f.endsWith('Endpoints.cs') || path.basename(f) === 'Program.cs')
    .sort((a, b) => toPosix(a).localeCompare(toPosix(b), 'en'));

  const routesByFile = [];
  for (const file of endpointFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const routes = extractRoutesFromFile(content);
    if (routes.length > 0) {
      routesByFile.push({
        relPath: toPosix(path.relative(rootDir, file)),
        routes,
      });
    }
  }

  // 3. EF Core entities by domain
  const entityGroups = listDirSorted(entitiesRoot)
    .filter((e) => e.isDirectory())
    .map((e) => {
      const entities = listDirSorted(path.join(entitiesRoot, e.name))
        .filter((f) => !f.isDirectory() && f.name.endsWith('.cs'))
        .map((f) => f.name.replace(/\.cs$/, ''));
      return { domain: e.name, entities };
    });

  // 4. Migrations
  const migrations = extractMigrations(rootDir);

  // 5. MCP tools & PAT scopes
  const mcpPath = path.join(apiRoot, 'Mcp', 'AtriumMcpTools.cs');
  const mcpTools = fs.existsSync(mcpPath)
    ? extractMcpTools(fs.readFileSync(mcpPath, 'utf8'))
    : [];

  const authConstantsPath = path.join(apiRoot, 'Auth', 'AuthConstants.cs');
  const patScopes = fs.existsSync(authConstantsPath)
    ? extractPatScopes(fs.readFileSync(authConstantsPath, 'utf8'))
    : [];

  // 6. Frontend features, shared, types, styles
  const webFeatures = listDirSorted(webFeaturesRoot)
    .filter((e) => e.isDirectory())
    .map((e) => {
      const files = listDirSorted(path.join(webFeaturesRoot, e.name))
        .filter((f) => !f.isDirectory())
        .map((f) => f.name);
      return { feature: e.name, files };
    });

  const webSharedFiles = walkFiles(webSharedRoot, new Set(['.ts', '.tsx'])).map((f) =>
    toPosix(path.relative(webSharedRoot, f)),
  );

  const webTypeFiles = listDirSorted(webTypesRoot)
    .filter((f) => !f.isDirectory() && f.name.endsWith('.ts'))
    .map((f) => f.name);

  const cssImports = extractCssManifestOrder(rootDir);

  // 7. Test suites
  const apiTests = listDirSorted(path.join(rootDir, 'api', 'Atrium.Api.Tests'))
    .filter((f) => !f.isDirectory() && f.name.endsWith('Tests.cs'))
    .map((f) => f.name);
  const webTests = listDirSorted(path.join(rootDir, 'web', 'tests'))
    .filter((f) => !f.isDirectory() && f.name.endsWith('.test.mjs'))
    .map((f) => f.name);
  const scriptTests = listDirSorted(path.join(rootDir, 'scripts'))
    .filter((f) => !f.isDirectory() && f.name.endsWith('.test.mjs'))
    .map((f) => f.name);
  const plotTests = listDirSorted(path.join(rootDir, 'plot-runner'))
    .filter((f) => !f.isDirectory() && /^test_.*\.py$/.test(f.name))
    .map((f) => f.name);

  // 8. Large-file hotspots (> 1,500 lines, excluding generated Migrations)
  const candidateFiles = [
    ...walkFiles(apiRoot, new Set(['.cs'])).filter(
      (f) => !toPosix(f).includes('/Data/Migrations/'),
    ),
    ...walkFiles(webSrcRoot, new Set(['.ts', '.tsx', '.css'])),
    ...walkFiles(path.join(rootDir, 'plot-runner'), new Set(['.py'])),
  ];
  const hotspots = candidateFiles
    .filter((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).length > LARGE_FILE_THRESHOLD)
    .map((f) => toPosix(path.relative(rootDir, f)))
    .sort((a, b) => a.localeCompare(b, 'en'));

  const out = [];
  out.push('# Atrium — Auto-Generated Codebase Map');
  out.push('');
  out.push('> **DO NOT EDIT BY HAND.** Regenerate with `npm run gen:map` and verify with `npm run check:docs`.');
  out.push('> Designed for zero-guesswork navigation so contributors and AI agents load only the exact files needed.');
  out.push('');

  out.push('## 1. Backend Domains (`api/Atrium.Api/`)');
  out.push('');
  out.push('| Domain Folder | Source Files |');
  out.push('| :--- | :--- |');
  for (const g of apiDomainDirs) {
    out.push(`| \`api/Atrium.Api/${g.domain}/\` | ${g.files.map((f) => `\`${f}\``).join(', ')} |`);
  }
  out.push('');

  out.push('## 2. API Route Inventory');
  out.push('');
  for (const entry of routesByFile) {
    out.push(`### \`${entry.relPath}\``);
    for (const r of entry.routes) {
      out.push(`- \`${r}\``);
    }
    out.push('');
  }

  out.push('## 3. EF Core Entities (`api/Atrium.Api/Data/Entities/`)');
  out.push('');
  out.push('| Domain Folder | Entities |');
  out.push('| :--- | :--- |');
  for (const g of entityGroups) {
    out.push(`| \`Data/Entities/${g.domain}/\` | ${g.entities.map((e) => `\`${e}\``).join(', ')} |`);
  }
  out.push('');

  out.push(`## 4. EF Core Migrations (${migrations.length} total)`);
  out.push('');
  for (const m of migrations) {
    out.push(`- \`${m}\``);
  }
  out.push('');

  out.push(`## 5. MCP Server Tools (${mcpTools.length} tools on \`/mcp\`)`);
  out.push('');
  out.push('| Tool Name | Mode |');
  out.push('| :--- | :--- |');
  for (const t of mcpTools) {
    out.push(`| \`${t.name}\` | ${t.mode} |`);
  }
  out.push('');

  out.push('## 6. Allowed Agent PAT Scopes (`api/Atrium.Api/Auth/AuthConstants.cs`)');
  out.push('');
  out.push(patScopes.map((s) => `\`${s}\``).join(' · '));
  out.push('');

  out.push('## 7. Frontend Features (`web/src/features/`)');
  out.push('');
  out.push('| Feature Folder | Files |');
  out.push('| :--- | :--- |');
  for (const g of webFeatures) {
    out.push(`| \`web/src/features/${g.feature}/\` | ${g.files.map((f) => `\`${f}\``).join(', ')} |`);
  }
  out.push('');

  out.push('## 8. Frontend Shared Primitives, Types & CSS Cascade');
  out.push('');
  out.push(`- **Shared (\`web/src/shared/\`):** ${webSharedFiles.map((f) => `\`${f}\``).join(', ')}`);
  out.push(`- **Domain Types (\`web/src/types/\`):** ${webTypeFiles.map((f) => `\`${f}\``).join(', ')}`);
  out.push('- **CSS Cascade Order (`web/src/styles.css` — keep `mobile-guard.css` LAST):**');
  for (const c of cssImports) {
    out.push(`  1. \`${c}\``);
  }
  out.push('');

  out.push('## 9. Test Suites');
  out.push('');
  out.push(`- **Backend (\`api/Atrium.Api.Tests/\`, ${apiTests.length} suites):** ${apiTests.map((f) => `\`${f}\``).join(', ')}`);
  out.push(`- **Frontend (\`web/tests/\`, ${webTests.length} suites):** ${webTests.map((f) => `\`${f}\``).join(', ')}`);
  out.push(`- **Plot Runner (\`plot-runner/\`):** ${plotTests.map((f) => `\`${f}\``).join(', ')}`);
  out.push(`- **Repo Scripts (\`scripts/\`):** ${scriptTests.map((f) => `\`${f}\``).join(', ')}`);
  out.push('');

  out.push(`## 10. Large-File Hotspots (> ${LARGE_FILE_THRESHOLD} lines — Use \`rg -n\` Before Reading!)`);
  out.push('');
  for (const h of hotspots) {
    out.push(`- \`${h}\``);
  }
  out.push('');

  return out.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = path.join(ROOT_DIR, MAP_REL_PATH);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const markdown = generateCodebaseMap(ROOT_DIR);
  fs.writeFileSync(target, markdown, 'utf8');
  console.log(`Generated ${MAP_REL_PATH} (${markdown.split('\n').length} lines).`);
}
