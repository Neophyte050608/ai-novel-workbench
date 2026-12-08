import { defineConfig, mergeConfig } from 'vite';
import base from '../vite.config';

export default mergeConfig(base, defineConfig({
  plugins: [{
    name: 't06-render-evidence',
    enforce: 'pre',
    transform(source, id) {
      const markers = [
        ['/chapters/ChapterWorkspace.tsx', 'const initialLocation =', 'ChapterWorkspace'],
        ['/chapters/ChapterNavigator.tsx', 'const [query, setQuery]', 'ChapterNavigator'],
        ['/chapters/ChapterBodyEditorPane.tsx', 'const unsavedGuard =', 'ChapterBodyEditorPane'],
        ['/chapters/ChapterFlowPanel.tsx', 'return <ChapterFlowPanel', 'WritingFlowPanel'],
        ['/chapters/ChapterContextPanel.tsx', 'const next = nextSuggestions', 'ContextPanel'],
        ['/projects/workspace/ProjectWorkspace.tsx', 'const projectId =', 'ProjectWorkspace'],
      ];
      const marker = markers.find(([path]) => id.endsWith(path));
      if (!marker) return;
      const [, match, name] = marker;
      if (!source.includes(match)) throw new Error(`Missing render evidence marker for ${name}`);
      return source.replace(match, `window.__t06.renders['${name}'] = (window.__t06.renders['${name}'] ?? 0) + 1; ${match}`);
    },
  }],
}));
