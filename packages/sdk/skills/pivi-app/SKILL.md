---
name: pivi-app
description: Build, extend or debug a pivi app, the sandboxed integration that connects a service (a video site, a streaming platform, a media server) to the pivi TV box. Use whenever the task is to hook a service up to pivi, write or change a pivi app's manifest, `defineApp` handlers, dashboard cards, declarative screens, stream resolving, sign-in or chat, or to package an app as an image.
---

# Building a pivi app

A pivi app teaches pivi about one service. It is a small program in an OCI image that the
host runs in a locked-down microVM and talks to with JSON-RPC over stdin/stdout. The app never
draws anything: it sends **data** (home cards, screens as a tree of nodes) and answers
**requests** ("give me a playable stream for this id"). The host renders the UI, owns focus and
remote control, and runs the player. This keeps every app looking and behaving like pivi.

## Where the truth is

Read these instead of guessing. Paths are relative to the SDK package: `node_modules/@pivi/sdk/`
in an app project, `packages/sdk/` in the pivi repository.

| Need                                                | Read                                                                                       |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Every message, its feature gate and its exact shape | `skills/pivi-app/references/protocol.md`                                                   |
| What each field means, constraints and caveats      | `src/protocol.ts`, `src/manifest.ts` (the comments are the specification)                  |
| Every UI node you can put on a screen               | `src/ui.ts`, the `UiNode` type                                                             |
| Home cards and actions                              | `src/dashboard.ts`                                                                         |
| Size caps applied to everything you send            | `src/limits.ts`                                                                            |
| Host icon names                                     | `src/icons.ts`                                                                             |
| A complete real app                                 | [github.com/m1212e/pivi-twitch](https://github.com/m1212e/pivi-twitch) (about 2,000 lines) |

## Workflow

Start a project with `pivi-app init` (`npx @pivi/cli init my-app`): it scaffolds the manifest,
`main.ts`, `service.ts`, tests and CI.

1. **Understand the service first.** Before writing any pivi code, work out how to get from a
   video id to a playable URL, and how a person signs in (if they must). Prove it with plain
   `fetch` or `curl`. Most of the effort of an app is here, not in pivi.
2. **Pick the features** (table below), then write `manifest.json`.
3. **Write `main.ts`** with `defineApp`. Keep service logic in separate modules with no
   protocol code in them, so it can be unit tested.
4. **Test it** (see Testing) before packaging.
5. **Publish** it with `pivi-app publish <registry>/<repository>` and install it in pivi.

## Features: declare what you implement

| Feature        | Declare it when the app                                            | Handlers and calls                                                                   |
| -------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `dashboard`    | puts cards on the home screen (continue watching, recommendations) | `app.publishDashboard`, `onRefreshDashboard`                                         |
| `screen`       | has its own pages (browse, search, settings, sign-in)              | `app.publishScreen`, `onUiEvent`, `app.openOnPhone`                                  |
| `playback`     | plays video                                                        | `resolveStream`, optionally `resolveNext`, `resolveLiveStatus`, `onPlaybackProgress` |
| `skipSegments` | knows skippable stretches (sponsors, intros)                       | `resolveSkipSegments`                                                                |
| `chat`         | shows live chat next to a stream                                   | `onOpenChat`, `onCloseChat`, `app.sendChat`                                          |

The host only sends what the manifest declares and drops what an undeclared feature sends. A
handler without its feature is dead code, and a feature without its handler is a broken app.

## The manifest

```json
{
	"id": "demo",
	"name": "Demo",
	"version": "0.1.0",
	"description": "One line, at most 140 characters",
	"protocol": 2,
	"features": ["dashboard", "screen", "playback"],
	"permissions": ["network", "storage"],
	"network": { "domains": ["api.example.com", "*.cdn.example.com"] },
	"entryScreenId": "main",
	"icon": "<svg …></svg>",
	"primaryColor": "#4f46e5",
	"secondaryColor": "#18181b"
}
```

- `id`: lowercase letters, digits and dashes. `protocol` must equal the SDK's `PROTOCOL_VERSION`.
- **Permissions** are `network`, `storage` (persistent `/storage`, per profile) and `cache`
  (disposable `/cache`). The user approves them at install, and the sandbox enforces them.
  Never write `'/storage'` by hand: use `storagePath('file.json')` and `cachePath(...)` from
  `@pivi/sdk/storage` (plus `readJson`, `writeJson`, `removeFile`, `hasStorage`, `hasCache`). They
  resolve to the volumes in pivi and to local folders under `pivi-app dev` and in tests.
- `network.domains` is required exactly when `network` is requested. Entries are hostnames or
  `*.suffix`, never IPs, ports, paths or overly broad wildcards like `*.com`.
- **List every host you touch**: the API, the CDN the video comes from, each host an HLS
  playlist references, and the image CDN. Anything else is unreachable from inside the app, and
  URLs the app hands back to the host (streams, images) are checked against the same list and
  must be `https`. A missing domain looks like a silent failure: a blank card, a stream that
  never starts.
- Validate the manifest in a test with `appManifestSchema.parse(...)`, the host refuses an
  image whose manifest doesn't validate (`pivi-app validate` and `publish` check it too).

## `main.ts`

```ts
import { defineApp } from '@pivi/sdk/app';

defineApp((app) => ({
	onActivate() {
		// Start loading and publishing here. Earlier publishes are dropped.
	},
	onLocale() {
		// The user switched language: republish what shows text.
	},
	resolveStream: async ({ sessionId, maxHeight }) => ({
		videoUrl: await findUrl(sessionId),
		vcodec: 'h264',
		videoContainer: 'mp4',
		title: 'Title',
		duration: 596
	})
}));
```

- `defineApp` sends `app/ready`, registers the handlers right away so an early `activate` is not
  missed, and moves `console.log` to stderr. **stdout is the protocol channel: never write to
  it.** Log with `app.log(level, message)` or `console.error`.
- Handlers may return promises. A thrown error becomes a JSON-RPC error for requests, and is
  logged for `onActivate`.
- `host/ping` is answered for you. Keep the event loop free: an app that stops answering after
  a request timeout is killed, so do not block it with long synchronous work.

## Language

`app.locale` is the user's language as a canonical BCP 47 tag (`de-DE`, `en`, `pt-BR`): the
language pivi's own UI is shown in, with the region the browser prefers for it. It is set before
`onActivate` runs and updated before `onLocale`, which the host sends when the user switches.

- Pick your translations with `pickLocale(app.locale, ['en', 'de'], 'en')` from
  `@pivi/sdk/locale`: an exact match, else the same language, else the fallback.
- Pass `app.locale` to services that take a language (`hl=`, `Accept-Language`) and to
  `Intl.DateTimeFormat`/`Intl.NumberFormat`, so dates and numbers read the way the user expects.
- Republish the dashboard and open screens in `onLocale`; nothing re-renders by itself.
- `pivi-app dev --locale de-DE` (and the `start` MCP tool's `locale`) start the app in another
  language, `locale de` at the dev prompt switches it while running.

## Playback

`resolveStream` maps a `sessionId` (an opaque string you chose in a card's
`action: { type: 'session', sessionId }`) to a stream. Return exactly one of:

- **A single file**: `videoUrl` (with audio inside), `videoContainer: 'mp4' | 'webm'`.
- **Separate tracks**: `videoUrl` plus `audioUrl`, played through MSE. Each file needs its
  segment index near the start: an mp4 a `sidx` box, a webm a `Cues` element, within the first
  2 MiB, as DASH-ready files have.
- **HLS**: `videoContainer: 'hls'`, `videoUrl` a master or media playlist. The host proxies the
  playlist and everything it references, so every variant playlist and segment must be on a
  declared domain. The player picks variants itself, so list their heights in `qualities` and
  ignore `maxHeight`.
- **DASH**: `videoContainer: 'dash'`, `videoUrl` an `.mpd` manifest, proxied the same way, so
  every segment host must be declared. For Widevine encrypted content add
  `drm: { keySystem: 'com.widevine.alpha', licenseUrl, licenseHeaders }` (header name to value,
  at most 16). The host relays the license request with those headers, so tokens stay on the
  server, and `licenseUrl` must be on a declared domain. If the license server answers with JSON,
  set `licenseJsonField` to the field that holds the base64 license. The TV runs Widevine L3
  (software), which most services cap at 480p to 720p.

When the source offers one height in several codecs, pick by `codecs`, the viewer's preference
(most wanted first, from `h264`, `vp9`, `av1`, `hevc`). It reflects what the device decodes
smoothly, or a choice the viewer made on purpose, so follow it even when another codec would look
better. It never changes which height you pick, `maxHeight` alone decides that.

Set `duration: 0` and `live: true` for a live stream, `chat: true` when `chat` is implemented
for it, and `subtitleTracks` (WebVTT) when you have captions. `controls` switches individual
player controls off. `resolveNext` answers what plays after this one, using the `context` the
card's action carried.

**Resume and watch progress.** The host keeps no watch history, that is the app's job.
`onPlaybackProgress` gets `{ sessionId, context, position, duration, state }` about every 15
seconds while a video plays (`state: 'playing'`) and once when it is `paused`, `stopped` (the user
left early) or `ended`; never for live streams. Write it back to the service when it has a
progress API (Plex timeline, Jellyfin/Emby `Sessions/Playing`, a broadcaster's watch history),
otherwise keep it in the app's `storage` volume. Update your in-memory state before any network
call: after `stopped` the host drops its cached stream, so reopening the session calls
`resolveStream` again right away. Answer it with `startPosition` (seconds) to resume there, and
leave it out for something barely started or watched to the end so it starts over.

## Dashboard and screens

- **Dashboard** (`publishDashboard`): home cards, plain data. `resume` cards carry a 0..1
  progress, `suggestion` cards do not. Each has an `action`: open a screen, play a session, or
  `openOnPhone`. The host asks for fresh cards via `onRefreshDashboard` when the home screen
  opens (at most twice a minute), so keep live lists cheap to reload.
- **Screens** (`publishScreen`): a `{ screenId, root: UiNode }`. Publish again with the same id
  to update it. The first screen is `entryScreenId`. Build them from the shell's own nodes
  (`mediaCard`, `shelf`, `hero`, `button`, `textInput`, `container`…). Do not try to style
  things: there is no CSS, and that is what keeps every app consistent.
- **Events**: nodes carry event ids (`onSelect`, `onSubmit`, `onInput`, `onChange`,
  `onReachEnd`). The host sends them back as `onUiEvent({ screenId, eventId, value })`. An
  `action` on a node instead navigates, with no round trip.
- **It is a TV.** People sit across the room with a remote. Prefer `size: 'lg'` for primary
  buttons, short text, and `lines` to clamp titles. Infinite scroll: send `skeleton` children
  and an `onReachEnd` event only while more items exist.
- Keep screens small. A list is capped (`MAX_LIST_ITEMS`), send one page and append on
  `onReachEnd`.

## Signing in

There is no sign-in feature: a sign-in is just a screen. The reliable pattern, used by the
Twitch and YouTube apps, is the **device code flow**: show a code and a URL on a `center`ed
container, let the person enter it on their phone, and poll the service for the token.
`app.openOnPhone(url)` can push an `https` link straight to the paired phone (the phone asks
the user first; it is rate limited, so send it once).

- Never embed a client secret. Use the service's public device or TV client id where one exists.
- Store tokens with `writeJson(storagePath('auth.json'), tokens)` (permission `storage`): they
  then persist per profile across restarts. `writeJson` writes atomically with mode 0600. Without
  the permission the session is gone after a restart, and `hasStorage()` is false.
- Refresh shortly before expiry and once on a 401. Share one in-flight refresh promise so
  concurrent callers don't reuse a rotated refresh token. Clear the session only on a definitive
  refusal (400, 401, `invalid_grant`), never on a network error.
  `auth.ts` in [pivi-twitch](https://github.com/m1212e/pivi-twitch) is a complete implementation.
- Show personal data only from live responses. Do not store more than the tokens.

## Testing

The `pivi-app` CLI (`@pivi/cli`, a dev dependency of apps made with `pivi-app init`) runs the app
against a fake pivi host, so most problems show up before the TV does:

- `pivi-app validate`: static checks of the manifest and the code: invalid manifest, features
  without code (and code without the feature), hosts spelled out in the source that
  `network.domains` does not allow, writes to stdout, a a Containerfile without an ignore file, runtime-only APIs.
- `pivi-app dev`: bundles the app exactly as the image does and runs it on Node, speaks the
  protocol to it and validates **every message in both directions** with the SDK schemas, the way
  the host does. It then gives you a prompt (`help` lists
  the commands): `status`, `dashboard`, `screen <id>`, `event <screen> <event> [value]`,
  `stream <sessionId>`, `domains`, `problems`, `logs`.
  - `stream <id>` resolves a stream, checks it against the schema and probes it: https, allowed
    domains, a reachable URL, the segment index for separate tracks, the hosts an HLS playlist
    references.
  - **Network is enforced like the sandbox**: the app's traffic goes through a local proxy that lets
    through only `network.domains`, over https. `domains` lists every host the app contacted and
    which were blocked, `problems` everything the host would reject or drop. This catches the
    classic "blank cards, nothing plays" cause, a host missing from the manifest.
  - `pivi-app dev --exec "stream abc" --exec domains` runs commands once and exits non-zero when
    anything is wrong, which is what CI should use. `--watch` restarts on changes, `--preview`
    shows the screens in a browser and lets you click through them.
  - **Agents**: `pivi-app mcp` serves all of this as MCP tools (`validate`, `start`, `status`,
    `screen`, `event`, `stream`, `domains`, `problems`, `logs`, `build`). Projects from
    `pivi-app init` register it in `.mcp.json`.
  - `/storage` and `/cache` do not exist locally: `PIVI_STORAGE_DIR` and `PIVI_CACHE_DIR` point at
    `.pivi-dev/`, but only for permissions the manifest requests, as in the sandbox. Storage
    survives restarts, so a sign-in stays signed in while you iterate.
- Plain unit tests (`bun test`) for pure logic (parsing, URL building, playlist handling), with
  recorded responses as fixtures, and a test that `appManifestSchema.parse`s the manifest.

Run `pivi-app dev` and read `problems` and `domains` after every change that touches the network
or what the app publishes. A new project from `pivi-app init` has all of this set up.

Without the CLI, run the app as the host does and speak newline-delimited JSON-RPC to it:

```sh
printf '%s\n' \
  '{"jsonrpc":"2.0","method":"host/activate","params":{"locale":"en-US"}}' \
  '{"jsonrpc":"2.0","id":1,"method":"app/resolveStream","params":{"sessionId":"abc"}}' \
  | bun run main.ts
```

`packages/sdk/test/demoApp.ts` and `src/app.spec.ts` show the pattern in a test.

## Runtime

Apps run on **Node** (`node:26-alpine`, the project's `Containerfile`), and `pivi-app dev` runs
the same bundle on Node. So app code uses **web standards** (`fetch`, `WebSocket`, `URL`,
`TextEncoder`, `crypto.subtle`) and **`node:` built-ins** (`node:fs`, `node:path`,
`node:child_process`, `process`). Never `Bun.*`, `bun:*` modules, `Deno.*` or `jsr:`/`npm:`
specifiers: `pivi-app validate` warns about them. Bun as a tool (`bun install`, `bun test`,
`bun run`) is fine; tests import from `vitest`, which `bun test` understands too. Node trusts
the sandbox's TLS interception on its own.

Another runtime is possible by editing the Containerfile's `FROM` and `ENTRYPOINT` by hand, but
`pivi-app dev` keeps testing on Node.

## Packaging

The image is described by the project's **`Containerfile`** (`pivi-app init` writes it): the
app's bundle on Node. `pivi-app build` and `publish` bundle `main.ts`, the SDK and every
dependency into one file with tsdown (`.pivi-dev/bundle/main.mjs`, copied to `/app/main.mjs`)
and build the image with **buildah** (or podman) for linux/amd64 and linux/arm64 (pivi runs on
Raspberry Pis). The manifest is added as the image's `dev.pivi.manifest` label, which pivi reads
before pulling anything so the user can approve the permissions.

```sh
pivi-app publish ghcr.io/me/my-app        # tags <manifest version> and latest
pivi-app publish registry.example.com/me/my-app:dev --tag latest
pivi-app build                            # only build, into a local manifest list
pivi-app keygen && pivi-app publish ghcr.io/me/my-app --sign pivi-signing.private
```

- Any OCI registry works (ghcr.io, GitLab, Gitea/Forgejo, Docker Hub, a self-hosted registry).
  Credentials: `PIVI_REGISTRY_USERNAME` and `PIVI_REGISTRY_PASSWORD`, or buildah's own login
  (`buildah login`, docker's config, credential helpers).
- The build validates the app first and refuses one the host would refuse. `--timestamp 0` makes
  the same input give the same digest.
- Anything else the app needs in its image (a system package, a binary like yt-dlp) goes into
  the Containerfile as `RUN` steps. Building those for the other architecture needs QEMU
  (`qemu-user-static`); a Containerfile with only `COPY` needs none.
- **Signing**: `pivi-app keygen` creates a key pair, `publish --sign <key>` (or
  `PIVI_SIGNING_KEY`) signs with skopeo in cosign's format. Give users the `.pub` file: pivi asks
  for it at install and then accepts updates only signed by the same key.
- Projects from `pivi-app init` have `bun run image` and `bun run publish -- <ref>`, and their CI
  (GitHub, GitLab or Gitea/Forgejo) publishes on a version tag. In a container runner buildah
  needs a privileged runner, or seccomp unconfined plus `/dev/fuse` (the CI files say how).

Install the app in pivi on the **Apps** page by entering the printed reference. It is then
pinned by digest. Updating means publishing a new version, which pivi picks up within the hour.

## Pitfalls

- Writing to stdout, or a library that does, corrupts the protocol. Check dependencies too.
- Publishing before `onActivate`, or a feature declared without its handler.
- A domain missing from the manifest (see above), or an `http` URL.
- Returning a stream URL that expires before the player uses it, or one that needs headers the
  host doesn't send. Resolve lazily, on `resolveStream`, not when building cards.
- Messages that fail validation, size caps included, are ignored. Send less.
- Heavy work on the event loop. The watchdog stops an app that stops answering, or one that
  burns CPU for too long.
- Assuming an unofficial API is stable. Isolate it in one module and add fixture tests so a
  change shows up in CI, not on the TV.
