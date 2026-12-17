import type { LearnWorkspaceChatLayout } from './learnHelpers.ts';

export interface LearnMobileSheetAction {
  id: string;
  label: string;
  description?: string;
  disabled?: boolean;
  badge?: string;
  keepOpen?: boolean;
  onSelect: () => void;
}

export interface BuildLearnMobileSheetActionsInput {
  layout: Pick<
    LearnWorkspaceChatLayout,
    'isMobile' | 'isSidecarMode' | 'isSpotlightMode' | 'isChatVisible'
  >;
  allowWebSearch: boolean;
  enableWebSearch: boolean;
  streaming: boolean;
  onToggleWebSearch: () => void;
  onToggleTutorQa: () => void;
}

/**
 * Pure config for the Learn workspace mobile overflow sheet actions. Gating
 * uses the shared resolved layout so mobile breakpoint behavior stays
 * consistent with the compact header and pane rendering.
 */
export function buildLearnMobileSheetActions(
  input: BuildLearnMobileSheetActionsInput,
): LearnMobileSheetAction[] {
  const actions: LearnMobileSheetAction[] = [];

  if (input.allowWebSearch) {
    actions.push({
      id: 'learn-mobile-web-search',
      label: input.enableWebSearch ? 'Web search on' : 'Web search off',
      description: 'Toggle web search for this turn',
      badge: input.enableWebSearch ? 'On' : 'Off',
      disabled: input.streaming,
      keepOpen: true,
      onSelect: input.onToggleWebSearch,
    });
  }

  if (
    !input.layout.isMobile &&
    (input.layout.isSidecarMode || input.layout.isSpotlightMode)
  ) {
    actions.push({
      id: 'learn-mobile-tutor-qa',
      label: input.layout.isSpotlightMode
        ? 'Tutor Q&A Spotlight'
        : 'Tutor Q&A Sidecar',
      description: input.layout.isChatVisible
        ? 'Hide Tutor Q&A'
        : 'Show Tutor Q&A',
      badge: input.layout.isChatVisible ? 'Open' : 'Closed',
      keepOpen: true,
      onSelect: input.onToggleTutorQa,
    });
  }

  return actions;
}
