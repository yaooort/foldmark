# <img src="./public/mark.svg" width="36" height="36" alt=""> Foldmark

[简体中文](./README.md) · **English**　|　[Deploy with Codex](#deploy-with-codex) · [Try it locally](#try-it-locally) · [Deploy a team workspace](#deploy-a-team-workspace) · [Import from Notion](#import-from-notion) · [Security and privacy](#security-and-privacy) · [Backup and recovery](#backup-and-recovery)

**Foldmark is a private notes website for individuals and teams. The open-source software is free forever and you can deploy it for free.** Organize nested Markdown pages, edit together in real time, and decide who can view or edit each page. Run it within Cloudflare’s free tier without renting a server. Optionally archive encrypted backups in a separate private GitHub repository.

![Foldmark workspace showing a nested page tree, a lake cover, a meeting reminder, and a camping checklist](./docs/screenshots/workspace-en.jpg)

*These screenshots use a fictional Pinewood Club workspace. The checklist on Pine Lake Weekend links to the itinerary and gear list.*

> This repository contains application code, examples, and documentation. Keep notes, exports, private keys, login codes, recovery codes, and deployment credentials out of it. Forking the project grants no access to existing workspaces.

## Why we built Foldmark

We started looking for an alternative when Notion became a paid tool for us. On a typical day, two to five people wrote in separate documents. Occasionally everyone edited the same page during a meeting. We wanted to keep the page tree and block editor, bring our Markdown files, screenshots, and attachments with us, and avoid maintaining a server or a database.

Take a release meeting. The team can check off tasks together on the launch checklist. An outside collaborator can read the release notes. The budget, nested under the checklist, stays private. Each page has its own key and access list, even when the pages sit next to each other in the sidebar. If you change tools, you can export the pages and their attachments as a Markdown archive.

| What you need | How Foldmark handles it |
| --- | --- |
| A place to try writing | Encrypted browser storage without an account or cloud credentials |
| A growing knowledge base | Nested pages, drag to reorder, search, favorites, outlines, and local history |
| A shared draft | Live cursors, simultaneous editing, and local changes that sync on reconnect |
| Access to just one page | Single-use invitations, device fingerprint checks, and per-page view or edit access |
| A team workspace without a server to maintain | One Cloudflare Worker with optional backups in a private GitHub repository |

## Deploy with Codex

Open Codex on your own computer with **terminal and browser access**. Copy the entire prompt below as written. The basic setup needs only a Cloudflare account. Codex installs, deploys and verifies the site. You handle sign-in, approvals and recovery codes.

```text
Use my local terminal and browser to deploy Foldmark to my Cloudflare Free account.
Create a new private notes site for me or my team with an admin sign-in code,
invite-only membership and per-page encryption. Carry out the deployment and verify it.
Let me handle sign-ins, verification challenges, approvals and terms, then continue.
Only the required tools should handle credentials. Never inspect, print, screenshot or
commit them, or ask me to send them in chat.

1. Check for Git, Node.js 22.19+ and npm. Install missing tools without replacing my
   existing development environment. Clone the main branch of
   https://github.com/yaooort/foldmark.git into a new, permanent local directory.
   Read “Deploy a team workspace” in README.en.md, wrangler.jsonc and scripts/init.mjs.
   Run npm ci, npm test and npm run build. Deploy only after they pass.
2. Check npx wrangler whoami. If signed out, run npx wrangler login, open the authorization
   page in the browser and check again. Ask me to choose if there are multiple accounts.
   Use my existing workers.dev subdomain or guide me through setting one up in the dashboard.
   Check the dashboard for a Worker named foldmark. If taken, append a random suffix
   and check again. Only change name in the local wrangler.jsonc. Keep the SQLite
   Durable Objects configuration. Preserve existing sites and domains. No paid services.
3. Verify that Git ignores .local/. Run npm run init:team once for this new site, then run
   npx wrangler deploy --secrets-file .local/deploy.json
   If it fails, check remote state and fix the issue before retrying from the same
   directory with the same configuration. Never regenerate or overwrite keys.
4. Open the actual HTTPS URL and confirm the invite-only sign-in screen. Without cookies,
   check that /api/session returns mode=cloud, inviteOnly=true and user=null, and that
   /api/pages returns 401.
5. Give me the full local path to .local/管理员登录码.txt. Let me enter the code in my
   regular browser profile. Guide me through Create encrypted team workspace and check
   for Synced. Let me privately open Share → Team and devices → Show recovery code,
   save it offline and hide it before you resume. Never enroll a temporary browser
   as the first admin device.

Report the site URL, local directory, checks and remaining tasks. State separately
whether the site is live and whether the encrypted workspace has been created.
Remind me to store the two files in .local/ securely and separately from the recovery code.
```

To enable both optional services, append “Follow the optional setup instructions in README.en.md to create a separate private GitHub data repository and configure encrypted backups and Google admin sign-in. Let me enter credentials in the local setup form, then verify sign-in and the first archive.”

## Try it locally

You'll need Git, Node.js 22.19 or later, npm, and a modern browser with Web Crypto and IndexedDB.

**Language** defaults to **Automatic**. Foldmark uses Simplified Chinese if Chinese is your browser’s first choice, and English otherwise. Use the globe on the sign-in screen or **Workspace settings → Language** to select English, Simplified Chinese, or Automatic. Your selection takes effect immediately and is saved in this browser. Existing notes and workspace names stay as written.

```sh
git clone https://github.com/yaooort/foldmark.git
cd foldmark
npm ci
npm run dev
```

Open the local URL printed in the terminal. Type `/` to insert a heading, task, table, or code block. Select text to format it. Drop images into the body at the insertion point, or onto the title or surrounding blank space to append them. You can also paste a screenshot or click **Insert image**. PNG, JPEG, WebP, GIF, and AVIF display inline. Other files become attachments. Each batch can total up to 4 MiB.

**A local workspace lives in this browser profile for this site.** Before clearing site data or changing browsers or domains, use **… → Export all Markdown**. The exported ZIP contains plaintext. Creating a team workspace leaves existing local notes on the device.

Turn on **Dark mode** under **Workspace settings**. In this example, the two-day itinerary is a child of Pine Lake Weekend. You can edit each stop directly in the table.

![Dark mode showing the breadcrumb path to the two-day itinerary, a table of four stops, and a photography tip](./docs/screenshots/itinerary-en.jpg)

## Deploy a team workspace

Each deployment serves one team. Follow the steps above to clone the repository and install dependencies. Run the commands below from the project root. Collaboration requires a Cloudflare account with SQLite-backed Durable Objects. GitHub backups and third-party sign-in are optional.

### 1. Deploy for the first time

Check `name` in [wrangler.jsonc](./wrangler.jsonc). The default is `foldmark`. If the account already has a Worker with that name, choose an unused name for your new team. Keep the `WORKSPACE` binding and SQLite migration.

```sh
npx wrangler login
npx wrangler whoami
npm run init:team
npm run build
npx wrangler deploy --secrets-file .local/deploy.json
```

- Confirm the target account with `whoami`. Run `init:team` only once per **new team**. For GitHub admin sign-in, replace that line with `npm run init:team -- 12345678`, substituting your numeric GitHub user ID.
- The [setup script](./scripts/init.mjs) generates a random admin login code in `.local/管理员登录码.txt`. It stores `OWNER_ID`, `SESSION_SECRET`, and the login code digest `ADMIN_HASH` in `.local/deploy.json`. The directory is ignored by Git. Keep both files in secure storage and out of all repositories. The script refuses to overwrite existing files.
- Open the HTTPS URL printed by Wrangler, sign in with the admin login code, and choose **Create encrypted team workspace**. Go to **Share → Team and devices → Show recovery code**. **Store the recovery code offline.** Consider approving a second trusted admin device. The login code authenticates you. The recovery code decrypts backups. You need to keep them separately.

**How free deployment works**

This version is free forever under the [MIT license](./LICENSE). There is no trial period, subscription, or per-seat fee. Local mode runs without a cloud account. To go online, use [Cloudflare Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) with [SQLite-backed Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) and the included `workers.dev` address. For off-site archives, you can add a [private repository on GitHub Free](https://docs.github.com/en/get-started/learning-about-github/githubs-plans).

Hosting and backups can stay at zero cost within the providers’ free allowances. Third-party plans and prices may change. If you exceed a quota, some operations may pause until it resets or you choose to upgrade.

### 2. Invite someone and share one page

1. As an admin, go to **Share → Team and devices**. Enter a nickname and send the invitation privately. Each link works once, for one member device, within 24 hours. You can cancel an invitation before device registration.
2. After the member accepts, compare the **full device fingerprint** over a trusted channel. Approve the device and decide whether it can create pages. The member clicks **Check approval**. They still have no access to existing pages.
3. Open the page and go to **Share → Page permissions**. Choose **No access**, **Can view**, or **Can edit**, then **Save permissions**. A link alone grants no access.
4. Try editing one page from two separate browser profiles. Check that edits appear in both. Switch the member to **Can view** and confirm they can still read the page, cannot modify it, and cannot see an unshared child page.

For Pine Lake Weekend, Pine can edit, Heron can only view, and Spruce has no access. The short fingerprints under these names belong to temporary test devices.

![Page permissions for Pine Lake Weekend showing three example members with Can edit, Can view, and No access selected](./docs/screenshots/permissions-en.jpg)

Members need a fresh invitation, fingerprint check, and page grants after switching devices, signing out, or reaching the end of a 30-day session. Reusing a nickname grants no previous permissions. Remove unused devices under **Team and devices**.

### 3. Optional backups and admin sign-in

Create a **separate, initialized private repository** for encrypted data. Adding a README when creating it is sufficient. Create a [fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new) scoped to that repository alone, grant [Contents read and write](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents), and note the expiry date. Keep the private archive separate from the public source repository.

```sh
npm run connect -- owner/private-data https://foldmark.example.workers.dev
```

Substitute your data repository and site origin, with no path or trailing slash. Open the `127.0.0.1` address printed by the command. You can configure backups and Google sign-in independently. The [local helper](./scripts/connect.mjs) writes [Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) through Wrangler and closes after an hour. Use a trusted machine and keep the port local. Alternatively, run `npx wrangler secret put NAME` for each value.

| Optional feature | Worker Secrets | Configuration |
| --- | --- | --- |
| Automatic backups | `DATA_REPO`, `REPO_TOKEN` | Use `owner/name`. No GitHub sign-in or GitHub Actions required |
| Google admin sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OWNER_EMAIL` | Create a web client in [Google Auth Platform](https://console.cloud.google.com/auth/clients). Register `https://your-domain/api/google/callback`. The app requests `openid email` and accepts only the configured, verified Gmail address |
| GitHub admin sign-in | `OAUTH_ID`, `OAUTH_SECRET` | Configure a [GitHub OAuth app](https://github.com/settings/developers) manually with `https://your-domain/api/callback`. The numeric user ID must match `OWNER_ID`. Sign-in requests no repository access |

Third-party sign-in is for admins only. Once the workspace exists, new admin devices also need approval from an existing admin device. Members always join by invitation.

### 4. Update an existing deployment

Back up your data, update the code in the original project directory, and run `npm ci` followed by `npm run deploy`. Keep the Cloudflare account, Worker name, site origin, and secrets unchanged. Skip `init:team`.

If upgrading from the original workspace-wide encryption format, sync all devices first and keep the old recovery code. The first approved admin browser to open the new version online rebuilds an encrypted snapshot for each page. Migrated pages start with admin-only access. Save the new recovery code, verify the hierarchy, attachments, and backup, then share pages individually. Retain the old code for earlier archives.

## Import from Notion

[Export your Notion pages or workspace](https://www.notion.com/help/export-your-content) as **Markdown & CSV** with subpages, images, and attachments. Keep the original ZIP. In the destination workspace, choose **Import documents** and drop in the ZIP. The browser parses it locally without access to your Notion account. Individual `.md`, `.markdown`, and `.csv` files also work.

- Start with one folder containing images, tables, and child pages. The importer uses paths and Notion page IDs to reconstruct the hierarchy, common internal links, and local attachments. It handles nested Export or Part ZIPs. Multiple pages go into a new folder. Reimporting creates copies.
- CSV data becomes editable tables. Database views, formulas, relations, comments, history, permissions, and some complex blocks do not transfer faithfully. External images are blocked by default. Review the import warnings and a sample of pages before moving the rest in batches. Share pages after review.
- The compressed ZIP and decompressed contents each have a 96 MiB limit, with up to 5,000 files. Individual pages are limited to 3 MiB and attachments to 4 MiB. Team imports allow up to 4.8 MB of compressed internal data per batch. Split larger exports by parent page.

## Security and privacy

| Location | What it handles |
| --- | --- |
| Trusted browser | Vue and Tiptap render plaintext. Yjs merges edits. IndexedDB holds encrypted documents, local history, device keys, and preferences |
| Cloudflare Worker and SQLite Durable Object | Authenticate users, enforce access, relay WebSocket messages by page, and persist encrypted changes. Visible metadata includes accounts, device public keys, page and version IDs, access lists, IP addresses, timing, and traffic sizes |
| Optional private GitHub repository | Stores `.enc` files containing ciphertext, wrapped keys, version IDs, and sequence numbers. Cloudflare handles live collaboration |

### Who can read and write

- **Admins can read every team page.** Only admins and the creator can initially access new, duplicated, or imported pages. Children do not inherit access. Moving a page preserves its permissions. A member who can only access a child sees it at the top level.
- **View** allows reading, copying, and exporting. **Edit** also allows changing the title and body, moving a page, or sending it to the trash. Only admins can change access. Check link text, quotations, and attachments before sharing. They are part of the page.
- Each team page has its own Y.Doc and randomly generated AES-256-GCM key. The browser encrypts titles, hierarchy, content, attachments, and cursor data. Additional authenticated data binds each encrypted message to its purpose, workspace key version, page ID, and page key version.
- The browser wraps each page key for authorized devices using RSA-OAEP with 3072-bit keys and SHA-256. It also wraps a copy with the admin recovery public key. The corresponding recovery private key is encrypted. Regular members receive no workspace recovery key. The service enforces device, role, and version checks on reads, writes, and live messages.
- Saving a changed access list rotates the page key and encrypts a fresh snapshot of the current content and referenced attachments. Removing a member device rotates the affected pages. Removing an admin device rotates the workspace recovery key and all page keys. Sync before rotation. Offline edits from a previous key version cannot merge automatically.

### What encryption cannot protect

End-to-end encryption depends on the delivered web code, operator, browser, and device. A compromised frontend or device can read plaintext. Signing out leaves local caches in place. Revoking access cannot retrieve downloaded copies, old keys, or screenshots. Avoid shared browser profiles. Foldmark has not undergone an independent security audit.

Read the code for [cryptography](./src/core/crypto.ts), [page keys and recovery](./src/core/library.ts), [authentication](./worker/auth.ts), and [page authorization](./worker/pages.ts).

## Backup and recovery

**Synced** means Cloudflare has received your updates. Check **Last archive** separately for GitHub. WebSockets relay live changes. Pending changes normally persist in batches every 10 seconds. With backups configured, a write schedules an archive roughly 10 minutes later. The Worker checks that the repository is still private before each upload. Failed batches stay queued for retry.

1. Edit a sample page. Under **Share → Team and devices**, click **Archive now** or wait for a scheduled backup and refresh the status. Verify the timestamp and look for `foldmark/<key-version>/*.enc` in the data repository. Keep the full directory. A single recent file usually contains only part of the history.
2. Download the **entire private data repository as a ZIP**. In a separate, trusted local workspace, choose **Import documents → Restore encrypted GitHub archive**. Enter the matching recovery code and select the ZIP. The browser decrypts it and imports Markdown copies and attachments. Check titles, nested pages, and images.
3. Restoring leaves the original workspace intact. Trash, edit history, and device permissions are excluded. Import size limits still apply. If all admin devices are lost, prepare a fresh deployment, restore the content from backup, and invite members again.

> **The recovery code can decrypt the entire team archive for its key version.** Keep it offline, separate from the repository. Never paste it into issues, chats, or notes. Save a new code after workspace key rotation and keep earlier codes. If all approved admin devices and recovery codes are lost, the service cannot decrypt your data for you.

### Capacity and editing limits

The SQLite update log and GitHub archive grow over time. A page snapshot or single update can hold up to 7 million Base64 characters. Workspace key rotation requests are limited to about 31 MB and bulk member access removal requests to about 32 MB. Large attachments can prevent sharing or revocation. If you reach a limit, verify who still has access, back up first, then split the pages or migrate to smaller workspaces.

Local history keeps up to 20 Markdown snapshots per page. Concurrent title edits leave a single merged title. Editing Markdown source and restoring history replace the entire page body. Coordinate with other editors first.

## Development and license

```sh
npm test
npm run build
npm run preview
```

`npm test` uses Vitest, Web Crypto, fake-indexeddb, and Miniflare to check sync, permissions, imports, image insertion, and recovery. Tests simulate external OAuth and GitHub requests. `npm run build` type-checks the frontend and Worker. `npm run preview` serves the build with a local Worker. Production builds cache the app shell. The development server skips the offline cache.

Released under the [MIT License](./LICENSE). Examples, reproduction steps, and improvements are welcome. Use synthetic data when reporting issues. Keep invitation links, credentials, real notes, and recovery codes private.
