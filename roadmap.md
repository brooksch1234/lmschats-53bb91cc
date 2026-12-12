# Current tasks

- [x] Keep GitHub’s single-file loader connected to the latest app; run tests before publishing and refresh the HTML cache.
- [x] Replace typed email codes with verification-button instructions; check signup, resend, and return to sign in in both routing modes (email delivery mocked).

- [ ] Add real-time chess to chat games with legal moves and server-derived results.
- [ ] Open the new conversation immediately after accepting a friend request.
- [ ] Test chess rules and both sides of friend acceptance.

# Selected security fixes

- [x] Protect premium entitlements, request approval, group membership, and private helper lookups.
- [x] Protect game results against forged moves and outcomes.
- [x] Retire the unused game proxy; secure nearby discovery and image-moderation inputs.
- [x] Protect linking codes and bind uploads to their owner.
- [ ] Make shared media private (waiting for approval because old saved links would stop working).
- [x] Test the selected fixes and update only their scan statuses (24 checks passed; admin, group, and direct messaging checked in browser).
- [ ] Tighten broad visibility of statuses, tags, and announcements only if the owner changes their public-sharing requirement; related rescan flags remain untouched.
