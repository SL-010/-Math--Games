# Adding games to the site

A small website that lists browser games. It is plain HTML, so GitHub Pages can host it as is.

## Publish it

1. On github.com, create a new **public** repository (for example `games`).
2. Open the repository, choose **Add file > Upload files**, and drag in everything inside this folder (index.html, games.js, .nojekyll, README.md and the games folder). Commit the upload.
3. Go to **Settings > Pages**. Under "Build and deployment", set Source to **Deploy from a branch**, pick the `main` branch and the `/ (root)` folder, then save.
4. After a minute or so the site is live at `https://YOUR-USERNAME.github.io/REPO-NAME/`.

## Add a game

1. Make a folder `games/<game-name>/` with the game's `index.html` and its other files inside it.
2. In `games.js`, set `ready: true` on that game's entry (or add a new entry).
3. Commit the change. The site updates after a minute or so.

Tips: file and folder names are case-sensitive on GitHub Pages, and links inside a game should be relative (`sprites/hero.png`, not `C:\...` or `/sprites/hero.png`).
