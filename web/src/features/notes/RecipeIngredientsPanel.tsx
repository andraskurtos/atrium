import { useEffect, useMemo, useState } from 'react';
import { listIngredients, updateRecipe } from './recipesClient';
import type {
  IngredientItem,
  RecipeDetail,
  RecipeIngredientInput,
} from '../../types/atrium';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  CloseIcon,
  PlusIcon,
} from '../../shared/components/Icons';
import { errorMessage } from '../../shared/lib/errorMessage';

const COMMON_UNITS = [
  'g',
  'kg',
  'ml',
  'l',
  'tsp',
  'tbsp',
  'cup',
  'pcs',
  'clove',
  'can',
  'pinch',
  'slice',
  'bunch',
];

interface DraftIngredientRow {
  localId: string;
  ingredientId: string | null;
  name: string;
  quantity: string;
  unit: string;
  preparation: string;
  groupName: string;
}

interface RecipeIngredientsPanelProps {
  recipe: RecipeDetail;
  getCurrentDraft?: () => { title: string; content: string };
  onRecipeUpdated: (updated: RecipeDetail) => void;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function toDraftRows(recipe: RecipeDetail): DraftIngredientRow[] {
  return recipe.ingredients.map((item) => ({
    localId: item.id,
    ingredientId: item.ingredientId,
    name: item.ingredientName,
    quantity: item.quantity !== null && item.quantity !== undefined ? String(item.quantity) : '',
    unit: item.unit ?? '',
    preparation: item.preparation ?? '',
    groupName: item.groupName ?? '',
  }));
}

export function RecipeIngredientsPanel({
  recipe,
  getCurrentDraft,
  onRecipeUpdated,
}: RecipeIngredientsPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const [rows, setRows] = useState<DraftIngredientRow[]>(() => toDraftRows(recipe));
  const [servings, setServings] = useState<string>(recipe.servings?.toString() ?? '');
  const [prepMinutes, setPrepMinutes] = useState<string>(recipe.prepMinutes?.toString() ?? '');
  const [cookMinutes, setCookMinutes] = useState<string>(recipe.cookMinutes?.toString() ?? '');
  const [sourceUrl, setSourceUrl] = useState<string>(recipe.sourceUrl ?? '');
  const [isShared, setIsShared] = useState<boolean>(recipe.isShared);
  const [catalog, setCatalog] = useState<IngredientItem[]>([]);
  const [activeAutocompleteRow, setActiveAutocompleteRow] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRows(toDraftRows(recipe));
    setServings(recipe.servings?.toString() ?? '');
    setPrepMinutes(recipe.prepMinutes?.toString() ?? '');
    setCookMinutes(recipe.cookMinutes?.toString() ?? '');
    setSourceUrl(recipe.sourceUrl ?? '');
    setIsShared(recipe.isShared);
    setDirty(false);
    setError(null);
  }, [recipe]);

  useEffect(() => {
    let cancelled = false;
    listIngredients({ limit: 300 })
      .then((items) => {
        if (!cancelled) setCatalog(items);
      })
      .catch(() => {
        // Non-blocking: autocomplete falls back to free text
      });
    return () => {
      cancelled = true;
    };
  }, [recipe.id]);

  const catalogByNormalized = useMemo(() => {
    const map = new Map<string, IngredientItem>();
    for (const item of catalog) {
      map.set(item.normalizedName, item);
    }
    return map;
  }, [catalog]);

  const addRow = () => {
    const localId = `new-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setRows((prev) => [
      ...prev,
      {
        localId,
        ingredientId: null,
        name: '',
        quantity: '',
        unit: '',
        preparation: '',
        groupName: '',
      },
    ]);
    setDirty(true);
    setExpanded(true);
  };

  const updateRow = (localId: string, patch: Partial<DraftIngredientRow>) => {
    setRows((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, ...patch } : row)),
    );
    setDirty(true);
  };

  const removeRow = (localId: string) => {
    setRows((prev) => prev.filter((row) => row.localId !== localId));
    setDirty(true);
  };

  const moveRow = (index: number, delta: -1 | 1) => {
    setRows((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
    setDirty(true);
  };

  const handleSave = async () => {
    if (!recipe.isOwner || saving) return;
    setSaving(true);
    setError(null);

    try {
      const ingredientsPayload: RecipeIngredientInput[] = [];
      for (const row of rows) {
        const trimmedName = row.name.trim();
        if (!trimmedName && !row.ingredientId) continue;

        let parsedQty: number | null = null;
        if (row.quantity.trim() !== '') {
          const n = Number(row.quantity.trim().replace(',', '.'));
          if (Number.isNaN(n) || n < 0) {
            setError(`Invalid quantity "${row.quantity}" for "${trimmedName || 'ingredient'}".`);
            setSaving(false);
            return;
          }
          parsedQty = n;
        }

        const normalized = trimmedName.toLowerCase().replace(/\s+/g, ' ');
        const matchedCatalog = catalogByNormalized.get(normalized);

        ingredientsPayload.push({
          ingredientId: matchedCatalog?.id ?? row.ingredientId,
          name: trimmedName,
          quantity: parsedQty,
          unit: row.unit.trim() || null,
          preparation: row.preparation.trim() || null,
          groupName: row.groupName.trim() || null,
        });
      }

      const parsedServings = servings.trim() ? Number.parseInt(servings.trim(), 10) : null;
      const parsedPrep = prepMinutes.trim() ? Number.parseInt(prepMinutes.trim(), 10) : null;
      const parsedCook = cookMinutes.trim() ? Number.parseInt(cookMinutes.trim(), 10) : null;

      if (parsedServings !== null && (Number.isNaN(parsedServings) || parsedServings < 1)) {
        setError('Servings must be a positive whole number.');
        setSaving(false);
        return;
      }
      if (parsedPrep !== null && (Number.isNaN(parsedPrep) || parsedPrep < 0)) {
        setError('Prep minutes must be 0 or greater.');
        setSaving(false);
        return;
      }
      if (parsedCook !== null && (Number.isNaN(parsedCook) || parsedCook < 0)) {
        setError('Cook minutes must be 0 or greater.');
        setSaving(false);
        return;
      }

      const trimmedSourceUrl = sourceUrl.trim();
      if (trimmedSourceUrl && !isSafeHttpUrl(trimmedSourceUrl)) {
        setError('Source URL must start with http:// or https://.');
        setSaving(false);
        return;
      }

      const currentDraft = getCurrentDraft?.();
      const updated = await updateRecipe(recipe.id, {
        title: currentDraft?.title?.trim() || undefined,
        content: currentDraft?.content,
        isShared,
        servings: parsedServings,
        clearServings: parsedServings === null,
        prepMinutes: parsedPrep,
        clearPrepMinutes: parsedPrep === null,
        cookMinutes: parsedCook,
        clearCookMinutes: parsedCook === null,
        sourceUrl: trimmedSourceUrl || null,
        clearSourceUrl: trimmedSourceUrl === '',
        ingredients: ingredientsPayload,
      });

      onRecipeUpdated(updated);
      setDirty(false);

      // Refresh shared ingredient catalog so newly created declarations appear in autocomplete
      listIngredients({ limit: 300 })
        .then(setCatalog)
        .catch(() => {});
    } catch (err) {
      setError(errorMessage(err, 'Failed to save recipe ingredients.'));
    } finally {
      setSaving(false);
    }
  };

  const getSuggestions = (query: string): IngredientItem[] => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog.slice(0, 8);
    return catalog
      .filter((item) => item.normalizedName.includes(q))
      .slice(0, 8);
  };

  return (
    <section className="recipe-panel" aria-label="Recipe ingredients and metadata">
      <div className="recipe-panel-header">
        <button
          type="button"
          className="recipe-panel-toggle"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
        >
          <span className={`notes-tree-chevron ${expanded ? 'is-expanded' : ''}`}>
            <ChevronRightIcon />
          </span>
          <span className="recipe-panel-title">
            Ingredients ({recipe.isOwner ? rows.length : recipe.ingredients.length})
          </span>
        </button>

        <div className="recipe-panel-header-actions">
          {recipe.isOwner ? (
            <>
              <label className="recipe-share-toggle" title="Share this recipe (read-only) with your household">
                <input
                  type="checkbox"
                  checked={isShared}
                  onChange={(e) => {
                    setIsShared(e.target.checked);
                    setDirty(true);
                  }}
                />
                <span>Share with household</span>
              </label>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={addRow}
              >
                <PlusIcon /> Add ingredient
              </button>
              <button
                type="button"
                className={`btn btn-xs ${dirty ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => void handleSave()}
                disabled={saving || !dirty}
              >
                {saving ? 'Saving…' : dirty ? 'Save recipe' : 'Synced'}
              </button>
            </>
          ) : (
            <span className="pill-neutral">
              Shared by {recipe.ownerDisplayName || 'Household'} · Read-only
            </span>
          )}
        </div>
      </div>

      {expanded && (
        <div className="recipe-panel-body">
          {/* Metadata strip */}
          <div className="recipe-meta-grid">
            {recipe.isOwner ? (
              <>
                <label className="recipe-meta-field">
                  <span>Servings</span>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    placeholder="4"
                    value={servings}
                    onChange={(e) => {
                      setServings(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
                <label className="recipe-meta-field">
                  <span>Prep (min)</span>
                  <input
                    type="number"
                    min={0}
                    max={10080}
                    placeholder="15"
                    value={prepMinutes}
                    onChange={(e) => {
                      setPrepMinutes(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
                <label className="recipe-meta-field">
                  <span>Cook (min)</span>
                  <input
                    type="number"
                    min={0}
                    max={10080}
                    placeholder="30"
                    value={cookMinutes}
                    onChange={(e) => {
                      setCookMinutes(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
                <label className="recipe-meta-field recipe-meta-field-url">
                  <span>Source URL</span>
                  <input
                    type="url"
                    placeholder="https://..."
                    value={sourceUrl}
                    onChange={(e) => {
                      setSourceUrl(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
              </>
            ) : (
              <div className="recipe-meta-readonly">
                {recipe.servings && <span>Servings: {recipe.servings}</span>}
                {recipe.prepMinutes !== null && <span>Prep: {recipe.prepMinutes} min</span>}
                {recipe.cookMinutes !== null && <span>Cook: {recipe.cookMinutes} min</span>}
                {recipe.sourceUrl && isSafeHttpUrl(recipe.sourceUrl) && (
                  <a
                    href={recipe.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Source link ↗
                  </a>
                )}
              </div>
            )}
          </div>

          {error && <p className="recipe-panel-error">{error}</p>}

          {recipe.isOwner ? (
            rows.length === 0 ? (
              <p className="meta-text recipe-empty-hint">
                No ingredients tracked yet. Click &ldquo;Add ingredient&rdquo; or ask the AI chat to populate this recipe.
              </p>
            ) : (
              <div className="recipe-ingredients-list">
                <datalist id="atrium-recipe-units">
                  {COMMON_UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>

                {rows.map((row, idx) => {
                  const suggestions =
                    activeAutocompleteRow === row.localId
                      ? getSuggestions(row.name)
                      : [];
                  return (
                    <div key={row.localId} className="recipe-ingredient-row">
                      <input
                        type="text"
                        inputMode="decimal"
                        className="recipe-ing-qty"
                        placeholder="Qty"
                        aria-label="Quantity"
                        value={row.quantity}
                        onChange={(e) => updateRow(row.localId, { quantity: e.target.value })}
                      />
                      <input
                        type="text"
                        list="atrium-recipe-units"
                        className="recipe-ing-unit"
                        placeholder="Unit"
                        aria-label="Unit"
                        value={row.unit}
                        onChange={(e) => updateRow(row.localId, { unit: e.target.value })}
                      />
                      <div className="recipe-ing-name-wrap">
                        <input
                          type="text"
                          className="recipe-ing-name"
                          placeholder="Ingredient (e.g. tomato paste)"
                          aria-label="Ingredient name"
                          value={row.name}
                          onFocus={() => setActiveAutocompleteRow(row.localId)}
                          onBlur={() => {
                            window.setTimeout(() => {
                              setActiveAutocompleteRow((cur) =>
                                cur === row.localId ? null : cur,
                              );
                            }, 150);
                          }}
                          onChange={(e) =>
                            updateRow(row.localId, {
                              name: e.target.value,
                              ingredientId: null,
                            })
                          }
                        />
                        {activeAutocompleteRow === row.localId && suggestions.length > 0 && (
                          <div className="recipe-ing-suggestions" role="listbox">
                            {suggestions.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                className="recipe-ing-suggestion-item"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  updateRow(row.localId, {
                                    ingredientId: item.id,
                                    name: item.name,
                                    unit: row.unit || item.defaultUnit || '',
                                  });
                                  setActiveAutocompleteRow(null);
                                }}
                              >
                                <span>{item.name}</span>
                                {item.category && (
                                  <span className="meta-text">{item.category}</span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <input
                        type="text"
                        className="recipe-ing-prep"
                        placeholder="Prep (diced, drained…)"
                        aria-label="Preparation"
                        value={row.preparation}
                        onChange={(e) =>
                          updateRow(row.localId, { preparation: e.target.value })
                        }
                      />
                      <div className="recipe-ing-row-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon-sm recipe-ing-action-btn"
                          title="Move up"
                          aria-label="Move ingredient up"
                          disabled={idx === 0}
                          onClick={() => moveRow(idx, -1)}
                        >
                          <ArrowUpIcon />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon-sm recipe-ing-action-btn"
                          title="Move down"
                          aria-label="Move ingredient down"
                          disabled={idx === rows.length - 1}
                          onClick={() => moveRow(idx, 1)}
                        >
                          <ArrowDownIcon />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon-sm recipe-ing-action-btn recipe-ing-remove-btn"
                          title="Remove ingredient"
                          aria-label="Remove ingredient"
                          onClick={() => removeRow(row.localId)}
                        >
                          <CloseIcon />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : recipe.ingredients.length === 0 ? (
            <p className="meta-text">No ingredients listed.</p>
          ) : (
            <ul className="recipe-readonly-list">
              {recipe.ingredients.map((item) => (
                <li key={item.id}>
                  <strong>
                    {[item.quantity, item.unit, item.ingredientName]
                      .filter((x) => x !== null && x !== undefined && x !== '')
                      .join(' ')}
                  </strong>
                  {item.preparation ? ` (${item.preparation})` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
