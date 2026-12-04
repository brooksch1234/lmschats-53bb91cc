# Architecture

- Keep both delivery paths working: Vite injects the local React entry into `index.html`, while an unprocessed copy loads the compiled app from jsDelivr; the local-entry flag prevents double mounting.
- GitHub Actions publishes stable browser assets under `standalone/` for jsDelivr; keep the main entry and stylesheet names stable so the standalone HTML does not need hashed filenames.
