# Architecture

- Keep both delivery paths working: Vite injects the local React entry into `index.html`, while an unprocessed copy loads the compiled app from jsDelivr; the local-entry flag prevents double mounting.
- GitHub Actions publishes stable browser assets under `standalone/` for jsDelivr; keep the main entry and stylesheet names stable so the standalone HTML does not need hashed filenames.
- Refresh jsDelivr's stable entry files after publishing browser assets so copied HTML receives fixes rather than a cached earlier app.
- Standalone delivery uses hash-based routing and relative bundle imports so copied HTML needs no hosting rewrite rules; normal Vite delivery retains browser-history routing.
- Chat subscriptions reconcile persisted messages on focus, visibility, connectivity, and subscription recovery; Realtime does not replay missed events.
- Call signaling waits for both peers to be ready and queues ICE until the remote description exists; media elements attach stored streams when mounted.
