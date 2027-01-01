# Security Specification — Nahid AI Fuel Manager

## 1. Data Invariants
1. **Strict Per-User Isolation:** Every workspace (`/users/{userId}`), daily record (`/users/{userId}/records/{recordId}`), and refill entry (`/users/{userId}/refills/{refillId}`) belongs strictly to one verified Google account (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. **PII Isolation:** `email` and `photoURL` live only inside `/users/{userId}` with owner-only `read` — no other authenticated user can read or list profiles.
3. **Immutable Ownership & Timestamps:** `ownerId` and `createdAt` can never change after creation; `createdAt` and `updatedAt` must equal `request.time`.
4. **Master Gate Sync:** Subcollection writes (`records`, `refills`) require the parent `/users/{userId}` document to exist.
5. **Day Lock Integrity:** Once a `DailyRecord` has `locked == true`, content fields (`entries`, `dispensed`, `prevMeter`, `todayMeter`, etc.) cannot be overwritten until the owner explicitly unlocks it (`locked: false`).
6. **Bounded Payloads:** All strings enforce `.size()` limits, IDs match `^[a-zA-Z0-9_\-]+$`, and arrays (`fleet`, `entries`, `missing`, `dups`) are bounded to `<= 250` elements.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with `PERMISSION_DENIED`)
1. **Cross-User Read:** User B tries `get /users/userA`.
2. **Cross-User List:** User B tries `list /users/userA/records`.
3. **Unverified Email Write:** User A with `email_verified: false` tries `create /users/userA`.
4. **Owner Spoofing:** User A creates `/users/userA/refills/r1` with `ownerId: "userB"`.
5. **Shadow Ghost Field:** User A creates `/users/userA` with extra field `isAdmin: true`.
6. **ID Poisoning:** User A writes `/users/userA/refills/invalid$$id` or >128-char ID.
7. **Orphan Subcollection Record:** User A creates `/users/userA/records/2026-12-31` before `/users/userA` exists.
8. **Immutable Field Mutation:** User A updates `ownerId` or `createdAt` on `/users/userA/refills/r1`.
9. **Fake Client Timestamp:** User A sets `createdAt` to a backdated client timestamp instead of `request.time`.
10. **Edit While Locked:** User A tries modifying `dispensed` or `entries` on a `DailyRecord` where `existing().locked == true`.
11. **Oversized String Poisoning:** User A writes a 500-char `supplier` or 2000-char `summary`.
12. **Blanket Users List:** User A runs `list /users`.
