import type {
  IngredientItem,
  RecipeDetail,
  RecipeIngredientInput,
  RecipeSummary,
} from '../../types/atrium';
import { apiFetch } from '../account/authClient';

export async function listIngredients(params?: {
  q?: string;
  category?: string;
  limit?: number;
}): Promise<IngredientItem[]> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.category?.trim()) qs.set('category', params.category.trim());
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<IngredientItem[]>(`/api/ingredients${suffix}`);
}

export async function createOrGetIngredient(input: {
  name: string;
  category?: string | null;
  defaultUnit?: string | null;
}): Promise<IngredientItem> {
  return apiFetch<IngredientItem>('/api/ingredients', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listRecipes(params?: {
  q?: string;
  ingredientId?: string;
  sharedOnly?: boolean;
}): Promise<RecipeSummary[]> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.ingredientId) qs.set('ingredientId', params.ingredientId);
  if (params?.sharedOnly) qs.set('sharedOnly', 'true');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<RecipeSummary[]>(`/api/recipes${suffix}`);
}

export async function getRecipeById(recipeId: string): Promise<RecipeDetail> {
  return apiFetch<RecipeDetail>(`/api/recipes/${encodeURIComponent(recipeId)}`);
}

export async function getRecipeByNoteId(noteId: string): Promise<RecipeDetail> {
  return apiFetch<RecipeDetail>(
    `/api/recipes/by-note/${encodeURIComponent(noteId)}`,
  );
}

export async function createRecipe(input: {
  title?: string;
  content?: string;
  isShared?: boolean;
  allowAgentRead?: boolean;
  servings?: number | null;
  prepMinutes?: number | null;
  cookMinutes?: number | null;
  sourceUrl?: string | null;
  ingredients?: RecipeIngredientInput[];
}): Promise<RecipeDetail> {
  return apiFetch<RecipeDetail>('/api/recipes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateRecipe(
  recipeId: string,
  input: {
    title?: string;
    content?: string;
    isShared?: boolean;
    allowAgentRead?: boolean;
    servings?: number | null;
    clearServings?: boolean;
    prepMinutes?: number | null;
    clearPrepMinutes?: boolean;
    cookMinutes?: number | null;
    clearCookMinutes?: boolean;
    sourceUrl?: string | null;
    clearSourceUrl?: boolean;
    ingredients?: RecipeIngredientInput[];
    expectedVersion?: number;
  },
): Promise<RecipeDetail> {
  return apiFetch<RecipeDetail>(`/api/recipes/${encodeURIComponent(recipeId)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function deleteRecipe(recipeId: string): Promise<void> {
  await apiFetch<void>(`/api/recipes/${encodeURIComponent(recipeId)}`, {
    method: 'DELETE',
  });
}
