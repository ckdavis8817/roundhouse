# Security

HIPAA compliance is a property of an organization, not a codebase. This lists what the code does and what is still yours to do.

## In place

| Control | How |
|---|---|
| Access by role | Checked on the server in every API route. Providers see their own patients and their call group's. Billers see charges once sent, never drafts. |
| Sessions | Random token, stored hashed. HttpOnly, SameSite cookie. 15 minutes idle, 12 hours at most. Turning off an account ends its sessions at once. |
| Photos | AES-256-GCM encrypted before they reach the database. |
| Phone storage | Photos and dictations waiting to send are AES-GCM encrypted in IndexedDB with a key the browser won't export. Deleted once sent. Nothing in localStorage. |
| Audit trail | User, role, time, IP and record ID for views, photos, AI decisions, edits, exports and sign-ins. Append-only, with each row hashed to the one before. Check with `npm run audit:verify`. |
| Browser | Per-page script nonce, no third-party scripts, cross-site writes refused. |
| Logs, jobs, push alerts | No patient details. |

## Open before real patients

1. **Sign agreements (BAAs)** with your host, database, AI, and email or push vendors.
2. **Add MFA or single sign-on.** Password only today. There is no self-service password change or reset either.
3. **Use a limited database role.** The app role must not be a superuser or own the tables. An owner can switch off the audit trigger. The hash chain would show an edit, but not a full rewrite, so also copy the trail to storage the app can't change.
4. **Encrypt the database disk and backups.** Only photos are encrypted by the app. Names, notes and the rest rely on disk encryption. Test a restore.
5. **Move `PHI_ENCRYPTION_KEY` to a managed key service** and plan rotation. Lose it and the photos are gone.
6. **Set a retention policy** for records, photos and the audit trail.
7. **Risk analysis, penetration test, incident plan and staff training.**
8. **Set `DEMO_MODE=false`** and delete the demo accounts.

## Know these limits

- **The 15-minute wipe can destroy unsent work.** A doctor with no signal who leaves the phone idle for 15 minutes loses what hasn't sent. The app warns for the last minute. If the app is closed, the wipe runs the next time it opens.
- Copying a note puts it on the phone's clipboard, outside our control.
- **Anthropic data retention:** the default model needs 30-day retention. With zero retention, set `ANTHROPIC_MODEL=claude-opus-5-5`. If a safety check declines a request, the adapter lets Anthropic retry on another of its models. Confirm your BAA covers both.
- `npm audit` reports high-severity issues in `effect` and `mysql2`. Both arrive through the Prisma command-line tool, which is used for migrations and builds. The app does not use either while serving requests. Update when Prisma ships a fix.
