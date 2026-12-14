# Contributing to Kurgu Stüdyo

Thanks for your interest! Contributions in English or Turkish are both fine.

## Ways to help

- **Test on real devices** (Android phones, other GPUs, other Windows versions) and report what works or breaks.
- **Report bugs** with the issue template: steps, expected vs. actual result, OS/browser, and a sample file if possible.
- **Translate** the UI or the docs.
- **Send pull requests** for bugs or features from the issue list.

## Development setup

1. Install [Node.js](https://nodejs.org/) 18 or newer.
2. Run `node server.js` and open `http://localhost:5178`.
3. Edit files in `css/` and `js/`; reload the page to see changes. There is no build step.
4. Optional: `node model/hazirla.js` to enable background removal.

## Code guidelines

- Plain JavaScript, no frameworks and no bundler. Each module attaches itself to the global `App` object (`App.timeline`, `App.render`, …).
- Keep everything on-device: do not add code that uploads user media or telemetry.
- Run `node --check js/*.js` before opening a PR (CI runs it too).
- Keep pull requests focused: one fix or feature per PR, with a short description of how you tested it.
- New third-party code or models must have a license compatible with MIT, or be downloaded separately like the matting model.

## Commit messages

Short imperative summary (`Fix trim handle on touch devices`), optional body explaining why.

## Releases

Maintainers bump the version, build the Windows exe, APK and web package, and attach them to a GitHub Release with notes in `CHANGELOG.md`.
