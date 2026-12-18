// Barrel re-export for Atrium domain types.
// Prefer importing from a specific domain file (e.g. ./notes, ./learning, ./university)
// to minimize context loaded when working on a single feature.
export * from './core';
export * from './account';
export * from './calendar';
export * from './recipes';
export * from './notes';
export * from './university';
export * from './ai';
export * from './study';
export * from './learning';
export * from './knowledgeGraph';
export * from './email';
