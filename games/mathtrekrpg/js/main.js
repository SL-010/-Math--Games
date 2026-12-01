import { loadContent } from './content.js';
import { initUI, startRun } from './interface.js';

loadContent().then(content => { initUI(content); startRun(); })
  .catch(e => { document.getElementById('center').textContent = 'Failed to start: ' + e; console.error(e); });
