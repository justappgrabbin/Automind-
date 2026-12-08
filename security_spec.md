# LinuxVM Firestore Security Specification

## Data Invariants
1. Every user document `/users/{userId}` contains PII (`email`) and is strictly readable and writable only by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. Every subcollection document under `/users/{userId}/gasApps/{appId}`, `/users/{userId}/studioSnapshots/{snapshotId}`, and `/users/{userId}/automindRuns/{runId}` requires parent existence (`exists(/databases/$(database)/documents/users/$(userId))`), verified owner identity, and matching `ownerId == request.auth.uid`.
3. Every string field enforces strict `.size()` bounds matching `firebase-blueprint.json` verbatim, and every array field enforces strict `.size() <= MAX` plus index-0 type checking.
4. All `createdAt` and `updatedAt` timestamps must strictly equal `request.time`; `ownerId` and `createdAt` are immutable after creation.
5. `AutoMindRunRecord` documents are append-only terminal audit records (`allow update: if false`).

## Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated read** on `/users/u1/gasApps/a1`.
2. **Unverified email write** (`email_verified: false`) creating `/users/u1`.
3. **Cross-user PII read** (`auth.uid == 'u2'` reading `/users/u1`).
4. **Cross-user subcollection list** (`auth.uid == 'u2'` listing `/users/u1/gasApps`).
5. **Identity spoofing on create** (`auth.uid == 'u1'` writing `ownerId: 'u2'` inside `/users/u1/gasApps/a1`).
6. **Shadow field injection** adding ghost field `isAdmin: true` to `/users/u1` or `/users/u1/gasApps/a1`.
7. **Orphaned subcollection write** creating `/users/u1/gasApps/a1` when parent `/users/u1` does not exist.
8. **ID poisoning** creating `/users/u1/gasApps/<150-char-invalid-id>` or special characters.
9. **Array overflow / type poisoning** sending 15 capabilities or numeric capability `[123]` in `GasApp`.
10. **Immutable field mutation** updating `ownerId` or `createdAt` on an existing `GasApp`.
11. **Client timestamp forgery** sending a backdated `updatedAt` instead of `serverTimestamp()` (`request.time`).
12. **Terminal record tampering** attempting to `update` an immutable `AutoMindRunRecord`.
