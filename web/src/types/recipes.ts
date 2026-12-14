export interface IngredientItem {
  id: string;
  name: string;
  normalizedName: string;
  category: string | null;
  defaultUnit: string | null;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeIngredientItem {
  id: string;
  ingredientId: string;
  ingredientName: string;
  category: string | null;
  quantity: number | null;
  unit: string | null;
  preparation: string | null;
  groupName: string | null;
  sortOrder: number;
}

export interface RecipeIngredientInput {
  ingredientId?: string | null;
  name?: string | null;
  category?: string | null;
  quantity?: number | null;
  unit?: string | null;
  preparation?: string | null;
  groupName?: string | null;
}

export interface RecipeSummary {
  id: string;
  noteId: string;
  ownerUserId: string;
  ownerDisplayName: string;
  isOwner: boolean;
  isShared: boolean;
  title: string;
  tags: string[];
  excerpt: string;
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  sourceUrl: string | null;
  ingredientCount: number;
  allowAgentRead: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeDetail {
  id: string;
  noteId: string;
  ownerUserId: string;
  ownerDisplayName: string;
  isOwner: boolean;
  isShared: boolean;
  title: string;
  content: string;
  tags: string[];
  contentHash: string;
  version: number;
  allowAgentRead: boolean;
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  sourceUrl: string | null;
  ingredients: RecipeIngredientItem[];
  createdAt: string;
  updatedAt: string;
}
