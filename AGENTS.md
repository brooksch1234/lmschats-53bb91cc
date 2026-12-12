# Architecture

- Keep both delivery paths working: Vite injects the local React entry into `index.html`, while an unprocessed copy loads the compiled app from jsDelivr; the local-entry flag prevents double mounting.
- GitHub Actions publishes stable browser assets under `standalone/` for jsDelivr; keep the main entry and stylesheet names stable so the standalone HTML does not need hashed filenames.
- Refresh jsDelivr's stable entry files after publishing browser assets so copied HTML receives fixes rather than a cached earlier app.
- Signup verification uses the built-in email link, not a typed OTP; keep resend instructions consistent in both delivery modes.
- Standalone delivery uses hash-based routing and relative bundle imports so copied HTML needs no hosting rewrite rules; normal Vite delivery retains browser-history routing.
- Chat subscriptions reconcile persisted messages on focus, visibility, connectivity, and subscription recovery; Realtime does not replay missed events.
- Call signaling waits for both peers to be ready and queues ICE until the remote description exists; media elements attach stored streams when mounted.
- Read public profile fields explicitly; use `my_profile` for the caller's linking code and `find_profile_by_code` for exact-code discovery, because profile codes have no client SELECT grant.
- Connection creation happens atomically on recipient acceptance; clients send fresh requests after unlinking and never insert connections directly.
- Premium group/call creation is enforced by database permissions, and the premium provider reads `has_premium_access` so UI eligibility agrees with the server.
- Game validation triggers preserve participant identities and derive outcomes from legal moves; client winner and score fields are never authoritative.
- Upload chat media and avatars under the caller's UUID folder; nearby presence is written only by the authenticated edge handler.
- Security regression tests use explicitly supplied temporary session files via `SECURITY_TEST_SESSION_A/B`; ordinary test runs skip live tests rather than using a real user's credentials.
