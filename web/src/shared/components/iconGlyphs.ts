import { createElement, type SVGProps } from 'react';

type GlyphTag = 'path' | 'circle' | 'rect' | 'line' | 'polyline' | 'polygon';

interface GlyphChild {
  tag: GlyphTag;
  attrs: Record<string, string | number>;
}

export interface IconGlyphSpec {
  width: number;
  height: number;
  viewBox: string;
  svgAttrs?: Record<string, string | number | boolean>;
  children: readonly GlyphChild[];
}

/**
 * Single source of truth for shared icon path/glyph data. Both the TSX icon
 * components in `Icons.tsx` and SSR-safe `createElement` components import
 * from here so glyph paths are never duplicated.
 */
export const ICON_GLYPHS = {
  arrowLeft: {
    width: 15,
    height: 15,
    viewBox: '0 0 16 16',
    svgAttrs: { fill: 'none' },
    children: [
      {
        tag: 'path',
        attrs: {
          d: 'M12.75 8H3.25M7 4.25L3.25 8L7 11.75',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      },
    ],
  },
  chevronLeft: {
    width: 16,
    height: 16,
    viewBox: '0 0 16 16',
    svgAttrs: { fill: 'none' },
    children: [
      {
        tag: 'path',
        attrs: {
          d: 'M9.75 3.75L5.5 8L9.75 12.25',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      },
    ],
  },
  pencil: {
    width: 14,
    height: 14,
    viewBox: '0 0 24 24',
    svgAttrs: {
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    children: [
      { tag: 'path', attrs: { d: 'M12 20h9' } },
      {
        tag: 'path',
        attrs: { d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z' },
      },
    ],
  },
  moreHorizontal: {
    width: 16,
    height: 16,
    viewBox: '0 0 16 16',
    svgAttrs: { fill: 'none' },
    children: [
      { tag: 'circle', attrs: { cx: 3.5, cy: 8, r: 1.25, fill: 'currentColor' } },
      { tag: 'circle', attrs: { cx: 8, cy: 8, r: 1.25, fill: 'currentColor' } },
      { tag: 'circle', attrs: { cx: 12.5, cy: 8, r: 1.25, fill: 'currentColor' } },
    ],
  },
  cards: {
    width: 14,
    height: 14,
    viewBox: '0 0 24 24',
    svgAttrs: {
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.9,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    children: [
      { tag: 'rect', attrs: { x: 3, y: 6, width: 13, height: 15, rx: 2 } },
      { tag: 'path', attrs: { d: 'M8 3h11a2 2 0 0 1 2 2v12' } },
    ],
  },
} as const satisfies Record<string, IconGlyphSpec>;

export type IconGlyphName = keyof typeof ICON_GLYPHS;

export function createIconElement(
  name: IconGlyphName,
  props: SVGProps<SVGSVGElement> = {},
) {
  const glyph = ICON_GLYPHS[name] as IconGlyphSpec;
  return createElement(
    'svg',
    {
      width: glyph.width,
      height: glyph.height,
      viewBox: glyph.viewBox,
      ...glyph.svgAttrs,
      'aria-hidden': 'true',
      ...props,
    },
    ...glyph.children.map((child, index) =>
      createElement(child.tag, { key: index, ...child.attrs }),
    ),
  );
}
