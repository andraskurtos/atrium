import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IGNORED_DIRS } from './ignored-dirs.mjs';
import {
  MAP_REL_PATH,
  ROOT_DIR,
  extractCssManifestOrder,
  extractMigrations,
  generateCodebaseMap,
} from './gen-codebase-map.mjs';

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function collectActiveMarkdownFiles(rootDir) {
  const results = [];
  const rootDocs = [
    'README.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    'CODE_OF_CONDUCT.md',
    'AGENTS.md',
    'CLAUDE.md',
    'api/AGENTS.md',
    'web/AGENTS.md',
    'plot-runner/AGENTS.md',
    '.github/PULL_REQUEST_TEMPLATE.md',
    '.github/copilot-instructions.md',
  ];
  for (const rel of rootDocs) {
    const full = path.join(rootDir, rel);
    if (fs.existsSync(full)) results.push(full);
  }

  function walkDocs(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = toPosix(path.relative(rootDir, full));
      if (rel === 'docs/archive/superpowers') continue;
      if (entry.isDirectory()) {
        walkDocs(full);
      } else if (entry.name.endsWith('.md')) {
        results.push(full);
      }
    }
  }

  walkDocs(path.join(rootDir, 'docs'));
  return results;
}

export function auditMarkdownLinks(filePath, content, rootDir = ROOT_DIR) {
  const violations = [];
  // Strip fenced code blocks before scanning links
  const stripped = content.replace(/```[\s\S]*?```/g, '');
  const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const m of stripped.matchAll(linkRe)) {
    const rawTarget = m[1].trim();
    if (
      rawTarget.startsWith('http://') ||
      rawTarget.startsWith('https://') ||
      rawTarget.startsWith('mailto:') ||
      rawTarget.startsWith('#') ||
      rawTarget.startsWith('data:')
    ) {
      continue;
    }
    const cleanTarget = rawTarget.split('#')[0].split('?')[0];
    if (!cleanTarget) continue;
    const resolved = path.resolve(path.dirname(filePath), cleanTarget);
    if (!fs.existsSync(resolved)) {
      violations.push({
        rule: 'broken-doc-link',
        file: toPosix(path.relative(rootDir, filePath)),
        message: `Broken relative link target \`${rawTarget}\` (resolved to \`${toPosix(path.relative(rootDir, resolved))}\`).`,
      });
    }
  }
  return violations;
}

export function auditMigrationsDoc(migrations, migrationsDocContent) {
  const violations = [];
  for (const id of migrations) {
    if (!migrationsDocContent.includes(id)) {
      violations.push({
        rule: 'undocumented-migration',
        file: 'docs/engineering/database-migrations.md',
        message: `EF Core migration \`${id}\` is missing from docs/engineering/database-migrations.md.`,
      });
    }
  }
  return violations;
}

export function auditDomainCoverage(domains, docPath, docContent) {
  const violations = [];
  for (const domain of domains) {
    if (!docContent.includes(domain)) {
      violations.push({
        rule: 'undocumented-domain',
        file: docPath,
        message: `Domain folder \`${domain}\` is not referenced in ${docPath}.`,
      });
    }
  }
  return violations;
}

export function runDocAudit(rootDir = ROOT_DIR) {
  const violations = [];

  // 1. Codebase map freshness
  const mapPath = path.join(rootDir, MAP_REL_PATH);
  const expectedMap = generateCodebaseMap(rootDir);
  if (!fs.existsSync(mapPath)) {
    violations.push({
      rule: 'missing-codebase-map',
      file: MAP_REL_PATH,
      message: `${MAP_REL_PATH} does not exist. Run \`npm run gen:map\`.`,
    });
  } else {
    const actualMap = fs.readFileSync(mapPath, 'utf8');
    if (actualMap !== expectedMap) {
      violations.push({
        rule: 'stale-codebase-map',
        file: MAP_REL_PATH,
        message: `${MAP_REL_PATH} is out of date with the codebase. Run \`npm run gen:map\`.`,
      });
    }
  }

  // 2. All EF Core migrations documented
  const migrations = extractMigrations(rootDir);
  const migrationsDocPath = path.join(rootDir, 'docs', 'engineering', 'database-migrations.md');
  if (!fs.existsSync(migrationsDocPath)) {
    violations.push({
      rule: 'missing-migrations-doc',
      file: 'docs/engineering/database-migrations.md',
      message: 'docs/engineering/database-migrations.md is missing.',
    });
  } else {
    const migDoc = fs.readFileSync(migrationsDocPath, 'utf8');
    violations.push(...auditMigrationsDoc(migrations, migDoc));
  }

  // 3. All API domain folders & Web feature folders referenced in AGENTS.md and docs/architecture/modules.md
  const apiRoot = path.join(rootDir, 'api', 'Atrium.Api');
  const apiDomains = fs.existsSync(apiRoot)
    ? fs
        .readdirSync(apiRoot, { withFileTypes: true })
        .filter(
          (e) =>
            e.isDirectory() &&
            !IGNORED_DIRS.has(e.name) &&
            !['Data', 'Properties', 'Health'].includes(e.name),
        )
        .map((e) => `${e.name}/`)
    : [];
  const webFeaturesRoot = path.join(rootDir, 'web', 'src', 'features');
  const webFeatures = fs.existsSync(webFeaturesRoot)
    ? fs
        .readdirSync(webFeaturesRoot, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !IGNORED_DIRS.has(e.name))
        .map((e) => `${e.name}/`)
    : [];

  for (const docRel of ['AGENTS.md', 'docs/architecture/modules.md']) {
    const docAbs = path.join(rootDir, docRel);
    if (!fs.existsSync(docAbs)) {
      violations.push({ rule: 'missing-core-doc', file: docRel, message: `${docRel} is missing.` });
      continue;
    }
    const content = fs.readFileSync(docAbs, 'utf8');
    violations.push(...auditDomainCoverage(apiDomains, docRel, content));
    violations.push(...auditDomainCoverage(webFeatures, docRel, content));
  }

  // 4. CSS cascade invariant: mobile-guard.css must remain last import in web/src/styles.css
  const cssImports = extractCssManifestOrder(rootDir);
  if (cssImports.length > 0 && cssImports[cssImports.length - 1] !== 'web/src/styles/mobile-guard.css') {
    violations.push({
      rule: 'css-cascade-guard',
      file: 'web/src/styles.css',
      message: `web/src/styles/mobile-guard.css must remain the final @import in web/src/styles.css (found \`${cssImports[cssImports.length - 1]}\` last).`,
    });
  }

  // 5. Broken relative links in all active markdown docs
  const mdFiles = collectActiveMarkdownFiles(rootDir);
  for (const mdFile of mdFiles) {
    const content = fs.readFileSync(mdFile, 'utf8');
    violations.push(...auditMarkdownLinks(mdFile, content, rootDir));
  }

  return {
    docsChecked: mdFiles.length,
    migrationsChecked: migrations.length,
    violations,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { docsChecked, migrationsChecked, violations } = runDocAudit(ROOT_DIR);
  if (violations.length > 0) {
    console.error(`Docs & map freshness check FAILED (${violations.length} issue(s)):\n`);
    for (const v of violations) {
      console.error(`  ${v.file} [${v.rule}] ${v.message}`);
    }
    console.error('\nRun `npm run gen:map` to refresh the codebase map and update relevant docs.');
    process.exit(1);
  }
  console.log(
    `Docs & map freshness check passed (${docsChecked} active markdown docs, ${migrationsChecked} migrations verified, 0 issues).`,
  );
}
