import { connectSession } from './services/session';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { App } from './App';

const root = document.getElementById('root')!;
void connectSession().then(() => {
  ReactDOM.createRoot(root).render(<React.StrictMode><App /></React.StrictMode>);
}).catch(() => {
  root.textContent = 'Open RimWebSort from the launcher or press Enter in its terminal for a new tab.';
});
