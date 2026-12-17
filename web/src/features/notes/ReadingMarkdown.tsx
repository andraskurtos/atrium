import ReactMarkdown, { type Components } from 'react-markdown';
import {
  readingRehypePlugins,
  readingRemarkPlugins,
  readingUrlTransform,
} from './markdownReading';
import { normalizeBlockMathFences } from './markdownUtils';

export interface ReadingMarkdownProps {
  content: string;
  components?: Components;
}

/**
 * Shared ReactMarkdown wrapper for study and notes reading surfaces. Always
 * reuses the canonical reading remark/rehype plugins and URL transform so
 * citations, wikilinks, math and code rendering stay identical everywhere.
 */
export function ReadingMarkdown({
  content,
  components,
}: ReadingMarkdownProps) {
  return (
    <ReactMarkdown
      remarkPlugins={readingRemarkPlugins}
      rehypePlugins={readingRehypePlugins}
      components={components}
      urlTransform={readingUrlTransform}
    >
      {normalizeBlockMathFences(content)}
    </ReactMarkdown>
  );
}
