import React from 'react';
import ReactDOM from 'react-dom/client';
import '@douyinfe/semi-ui/dist/css/semi.min.css';
import './app/designTokens.css';
import './app/app.css';
import { App } from './app/App';
import './app/completion.css';
import './app/prototypeTheme.css';
import './app/businessLayout.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
