import React from 'react';
import ReactDOM from 'react-dom/client';
import '@douyinfe/semi-ui/dist/css/semi.min.css';
import './app/app.css';
import './shared/ui/semi/semiTheme.css';
import './shared/ui/book-spirit/bookSpiritPrimitives.css';
import './shared/ui/paper/paperPrimitives.css';
import './shared/ui/workbench/workbenchShell.css';
import './shared/ui/workbench/editorDialog.css';
import './shared/ui/workbench/streamingPreview.css';
import { App } from './app/App';
// Semi's component styles declare defaults as well as the bundled stylesheet.
// Apply our body tokens after those imports so portalled controls share the theme.
import './app/designTokens.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
