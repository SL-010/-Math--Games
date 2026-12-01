// Developer Mode (playtesting aid). Press Alt+N to toggle it on/off. While active:
//   - any answer submitted to a math question (even a blank one) counts as correct
//   - a "Skip Encounter" button appears under "End Turn" during combat (rendered by interface.js when DEV.active)
// Self-contained: nothing here imports the game. questions.js and interface.js only read DEV.
// To remove all dev features for a release: set CONFIG.devMode = false (js/gameState.js); initDevTools is then never called.
export const DEV = { active: false };

export function initDevTools(onToggle = () => {}) {
  document.addEventListener('keydown', e => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyN') { e.preventDefault(); DEV.active = !DEV.active; onToggle(DEV.active); }
  });
}
