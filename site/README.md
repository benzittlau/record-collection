# Dad’s record room — maintainer guide

For a visual tour, screenshots, and a plain-language explanation of the project, start with the [main README](../README.md).

A photographic collection browser with native JavaScript modules and a dependency-free static build. The room is reconstructed from the six original family photographs, with five selectable boxes. Clicking a box moves the same camera toward it and isolates it in focus. Records lift out in front of the original box. Browse by spine, the centered cover carousel, keyboard arrows, touch swipes, or the searchable collection view.

## Run locally

From the repository root, run `npm run dev` and open `http://127.0.0.1:4173/`. Node.js and Python 3.9 or newer are the only runtime requirements. No npm install or Spotify credentials are needed for normal browsing and embedded playback.

Edit `src/`, then run `npm run build` to refresh the served files. `npm run check` builds and runs all behavioral, syntax, and archive checks. `npm run prepare:resources` remains an alias for building.

## Source and output

- `src/` contains browser JavaScript, HTML, and CSS. Local resource references are ordinary filenames without generated cache hashes.
- `public/` contains the editable catalog and spine masks. The build prepares these two JSON documents in staging. Other archive inputs, including artwork, photographs, calibration and the frozen capture guide, keep their original bytes.
- `dist/` is ignored, generated output. Do not edit or commit it.
- `scripts/build.mjs` fingerprints each page and module after preparing its dependencies. Browser resource names are flat, literal filenames. Adding an import requires no manifest edit.

The build rejects missing dependencies, cycles, overlapping filenames and invalid archive inputs before replacing output. Identical inputs produce identical files. Build from a stable tree and wait for a build to finish before starting another. After an interrupted build, rerun the same command. Independent research checks run after the build. A preview on disk alone does not establish that those checks passed.

## Module ownership

`app.js` loads the catalog, renders summary counts, and connects the room, gallery, and turntable. Catalog loading errors stay separate from presentation work.

`record-room.js` exposes `open(box, recordId)`. It privately composes selection, scene rendering, camera timing, and sleeve presentation. Callers never coordinate those transitions.

- `catalog.js` normalizes source rows, resolves folded aliases, orders boxes, and searches physical items. Folded positions remain available for traced outlines.
- `box-browsing.js` owns selection, previews, carousel settling, focus, accessibility, and location. Every input goes through the same transitions.
- `record-preview.js` owns cover preview content, visibility, remembered anchors, and responsive placement. Browsing supplies the record after updating the spine marker; hidden previews ignore late placement requests.
- `room-view.js` renders the photographed room, spines, carousel, and input gestures. `spine-layout.js` computes estimated/traced outlines without touching the DOM.
- `room-camera.js` keeps the room, detailed photograph, and traced spines aligned; stale animation and image work loses to navigation. Its `focus(box, records)` and `leave()` calls own the requested scene, including resize and delayed photo work, without reading browsing or dialog state.
- `sleeve-view.js` exposes `renderRecord()` and owns sleeve artwork, metadata, listening actions, and front/back/vinyl controls. Record selection and user face changes use the same private transition to keep artwork notes, CSS, and accessibility state together. `artwork.js` owns provenance, front/back placeholders, and thumbnail recovery. `mountCover()` owns the mounted image’s failure state; callbacks from replaced images cannot change newer artwork.
- `collection-gallery.js` owns search/filter controls and delegates selected records to the room.
- `turntable.js` exposes `open(record)` and `restore(records)`. Its factory owns one Spotify iframe independently of browsing, with no import-time DOM work.

Keep selection in browsing, projection in the camera, and playback in the turntable. Their tests exercise those public seams; the check runner discovers browser modules and behavioral test files automatically.

## Catalog and evidence

Edit [public/catalog.json](public/catalog.json) by stable ID and run `npm run check`. For a tracing change edit [public/spine-masks.json](public/spine-masks.json) under the same ID. A combined edit uses the same command. Every build, including a hosted build without research, uses those inputs directly.

Before moving a polygon or its anchor, check which evidence protects that ID.

- In the [reviewed corrections](research/capture-intake-2026-10-14/mask-corrections.json), check `records[].id`. If present, the live polygon and anchor must match `after.outline` and `after.anchor`. This includes later inserts such as `right-04b`.
- Otherwise check `pairs[].outlines[].id` in the [frozen guide](research/capture-plans/7ac3efbb41aa.json). If present, the live polygon and anchor must match the frozen outline. A mention as a neighbor doesn’t count.

The build can put a rejected edit in `dist/` before the local checks fail. For an accidental change, restore just the affected points and rerun `npm run check`. You can keep unrelated transcription edits.

For a deliberate change to a protected outline, review the source photo and document the reason and geometry in a single correction per ID. Use the frozen geometry for a first correction. Preserve the original `before` value on later reviews, including `null` for inserts. Set the live outline’s `captureReview` to `research/capture-intake-2026-10-14/mask-corrections.json`. Keep the issued guide unchanged.

`scripts/archive.mjs` supplies both the build and the intentional guide generator. Numeric position within each box determines physical order. Every source position needs exactly one outline, even a folded edge. Keep the catalog note in `meta` and leave totals to the build. The generated catalog in `dist/` contains the counters. Use explicit relative paths for `cover`, `back` and `label`, or null for an absent selection. Existing path aliases must agree. Keep attribution and review evidence with the selection. The build requires selected paths to point to regular files. Check image content separately when choosing artwork.

Everything in these two documents is public. Review new published fields in `archive.mjs` and keep internal annotation and rejected evidence under `research/`. The reader limits field names at the document, row, box and outline levels. Nested source and provenance text still requires editorial review.

The catalog retains 320 stable source positions, including two documented folded-edge aliases, representing 318 physical items. After the October 14 front/back capture intake, 311 identities are confirmed and seven thin or conditional edges remain unresolved. One item is Roger Dean’s Views art book. The archive has 311 fronts, 311 outer backs (LP sleeves and the book), 123 sourced LP labels, and 283 verified Spotify album links.

Artwork comes from documented MusicBrainz/Cover Art Archive releases, Discogs LP scans, Apple Music, Deezer, Spotify and book sources. Per-item provenance lives in the catalog. The 90 phone captures establish the identities and editions of 45 family copies; clean external artwork is preferred for display. Two rare classical outer backs use perspective-corrected family photos because usable external scans remain unavailable. Other artwork may show a different pressing or digital edition, with differences documented per face. The visible vinyl is an illustration; verified sourced labels are representative editions, not photographs of the family discs.

The source photographs are in `public/assets/IMG_3569.jpg` through `IMG_3573.jpg`. The generated room asset is `public/assets/room-wide.jpg`. Selected box faces use the original 4032 × 3024 photographs in `public/assets/boxes/`, not an enlarged crop of that rendering. A tested projective homography in `src/photo-projection.js` maps each calibrated photo face onto its room perspective and blends it into the shared camera during zoom. `public/box-photos.json` stores source and destination corners; `research/photo-calibration.json` documents the measured points and the one small lower-middle frame corner that lies outside its source photograph. That corner retains the room rendering underneath. Photographs retain their EXIF orientation and are rendered from their native dimensions. The full rendering and generation prompts are preserved one directory above this project under `visuals/`.

Spine outlines in `public/spine-masks.json` use the displayed source-photo coordinates and the same homography as the photographic texture. Multiple vertices follow leaning or bent sleeves; measured widths preserve broad box sets, narrow records, divider gaps, and empty space at the edges. The numbered marker follows the photographed sleeve's lower edge. Masks are clipped to the actual image bounds, including the missing lower-middle corner.

Check changed outlines against the source image. The build checks each calibrated photo path, dimensions and checksum against the trace and issued guide for that box. It cannot determine that a polygon depicts the intended record. Restore an accidentally replaced photo. An intentional replacement requires a separate calibration and tracing review and a plan to retain the issued guide’s original photo. Ordinary edits never sign a replacement.

`capture.js` owns the saved photo sequence, navigation, focus, and progress. `capture-map.js` renders detail, whole-photo, and interactive section maps; crop geometry, clipped outlines, and label placement stay behind `renderCaptureMap(pairs, box, mode)`.

## Adding missing records later

The retained first-pass phone guide is `capture.html`. Its 47 requested entries allowed up to 94 photos, front then back, in original box order; this is the completed intake sequence, not a new list of the seven remaining gaps. Conditional folded edges could be skipped. Each entry shows the original source-photo mask, neighboring albums and the reason for capture. No image renaming, captions or folders were required. Original file order and cover content resolve retakes and skipped folds.

The frozen sequence is `research/capture-plans/7ac3efbb41aa.json`; retain it when matching uploads even if the catalogue changes. `research/photo-capture-plan.md` contains the complete list, and `public/capture-map.pdf` is the printable visual map. Refresh guide scripts or styles with `npm run build`; the saved sequence stays unchanged. `node scripts/build-capture-plan.mjs` generates a new manifest from current research and calls preparation; use it only when intentionally preparing a new guide, and `--freeze` only when issuing a reviewed new sequence. Existing checks require the published guide to retain the completed intake's frozen sequence. PDF regeneration uses `scripts/render-capture-map.py` with Pillow and ReportLab; run the build afterward to refresh the PDF link.

`research/deep-research-report.md` describes identifications, corrections and remaining gaps. The three `deep-*-audit.json` files account for all 320 source positions, with queries, sources, accepted editions, rejected images and remaining photo needs. Their `beforeCapture` fields preserve earlier outcomes. Independently reviewed contact sheets and peer reviews record the artwork checks. Unselected and superseded images are retained under `research/artwork-candidates/`; these do not ship to the website.

`research/capture-intake-2026-10-14/README.md` records the completed intake. Its reconciliation maps all 90 original files to 45 physical items, retaining the frozen guide and original IDs. Julian Bream and Herbie Mann are inserted as `lower-middle-04b` and `right-04b`; two confirmed folds resolve to their parent albums, including for old direct links. Raw phone originals stay in the ignored repository-root `captures/` directory, outside the site. Published fallbacks omit capture metadata.

For new photos, match the saved front/back sequence to the stable item IDs, then update the corresponding public catalog row and supporting evidence while retaining its box/position until physical evidence justifies a correction. Add artwork under `public/assets/covers/`. Set Spotify IDs only after verifying both artist and album on the actual Spotify album page, and include that page in `sources`. Otherwise retain the clearly labeled search fallback.

The original Spotify matching audit accounts for all 188 confirmed music slots that originally lacked album IDs. `research/spotify-link-audit-summary.json` and the three shard audits preserve that historical research. The capture intake adds 22 independently verified links in `research/capture-intake-2026-10-14/spotify-decisions.json`, retaining every earlier verified link. `research/spotify-link-verification/` contains primary album metadata with track-level credits. Remasters and expanded reissues may be linked when the original album programme is verified, with differences stated in sleeve details. Classical matches require the original performers and recording; partial anthologies and uncertain alternate takes retain search.

The [October inputs](research/2026-10-14-shards/) are exact historical copies. Checks reject changes there and revived shard files at their old locations. Historical scripts and reviews refer to files as they were at the time. For reconstruction, follow the [intake notes](research/capture-intake-2026-10-14/README.md#reproduction-and-validation) in a disposable historical export. Replaying those writers can overwrite subsequent work.

Checks validate listening provenance alongside the catalog, frozen guide and import receipt. A verified ID establishes album identity. Spotify controls regional availability and playback. Observed restrictions appear beside the listen button.

## Playback and hosting

Verified albums open Spotify's own widget inside the turntable and offer the exact album link. The widget handles Spotify sign-in and determines full playback versus previews using its own account session, browser support and album availability. There is no separate Connect banner or custom account player, including for users who previously authorized the app. The iframe retains Spotify's recommended autoplay and encrypted-media permissions. Playback starts only through Spotify's own controls; the iframe API observes playback and pauses it, without calling play/resume or advancing tracks. Minimizing the turntable preserves the same mounted iframe while browsing boxes, the collection and photo views. Reload player deliberately stops and recreates it. Other identified albums offer a Spotify search. Unidentified records and the art book have no playback action.

`.openai/hosting.json` declares the private Sites project and static `dist` output. No credentials are stored in this repository. Publishing keeps the owner-private audience until the user explicitly changes sharing.

## Vercel hosting

The Vercel project is `record-collection` in `ben-zittlaus-projects`, with production domain `records.zittlau.ca`. Use the Vercel CLI for deployment and account configuration. `vercel.json` runs `npm run build` and serves the generated `dist/` directory. No dependency install is required. Vercel automatically deploys `api/spotify-config.js` as a Node.js function alongside that static output. `.vercelignore` excludes research, generated output, hosting metadata and local environment files from CLI uploads. It includes the source, public inputs, and build script. Original phone captures live outside `site/`.

Existing `SPOTIFY_CLIENT_ID`, `SPOTIFY_REDIRECT_URI` and `SPOTIFY_CLIENT_SECRET` settings remain in local and Vercel environment storage, outside tracked files. Production's retained redirect is `https://records.zittlau.ca/`. These settings support the legacy tools and in-flight callback recovery; the embedded player does not require them. Use the Vercel CLI's interactive environment input for any future changes so values stay outside tracked files and shell command arguments. The runtime endpoint reads only public configuration, never the secret.

From the repository root, link a fresh checkout once, then validate and deploy:

```sh
npx --yes vercel@64.1.0 --cwd site link --yes --project record-collection --scope ben-zittlaus-projects
npm run check
npx --yes vercel@64.1.0 --cwd site deploy --prod --scope ben-zittlaus-projects
```

The Vercel site is public, as explicitly requested on October 14, 2026. Vercel Authentication is disabled for this project, including its production domain. The existing private Sites project remains separate.

Vercel's recommended DNS record, retrieved October 14, 2026, is a `CNAME` named `records` pointing to `ffff5ae07e97b6f2.vercel-dns-017.com.`. Add this record at the authoritative DNS provider; the root domain and nameservers do not need to move. Recheck the recommendation and propagation with:

```sh
npx --yes vercel@64.1.0 --cwd site domains verify records.zittlau.ca --scope ben-zittlaus-projects
```

The retained developer-app redirect is `https://records.zittlau.ca/`, with a separate numeric loopback entry for local development. Spotify's embedded player does not require an app OAuth redirect.

## Optional legacy Spotify tools

Ordinary browsing and the embedded turntable do not need this setup. These notes apply only to the retained developer tools and recovery of authorization callbacks from the earlier custom player.

The earlier custom account player and its configuration tools are retained for development, but the collection no longer opens that player or starts an app authorization flow. To configure those tools, copy `.env.example` to the ignored `.env.local` in this directory, then replace its client ID placeholder with the public client ID from the Spotify developer app. The local server loads this file at startup; inherited environment variables take priority. It supports single-line `KEY=value` settings, single or double quotes, and comments. Restart the server after changing local settings.

The configuration names are `SPOTIFY_CLIENT_ID` and `SPOTIFY_REDIRECT_URI`. Locally, the redirect defaults to `http://127.0.0.1:4173/`. Register that exact URI separately from the production URI `https://records.zittlau.ca/` in the Spotify developer app. Open the numeric loopback address for sign-in so the callback returns to the same browser origin. `localhost` is unsuitable as a Spotify OAuth redirect.

`/api/spotify-config` exposes only `{clientId, redirectUri}` and disables caching; the client ID is public OAuth application metadata. Missing or invalid configuration returns HTTP 503. The collection loads the legacy session module only to finish an in-flight OAuth callback from the earlier player, then restores the album in Spotify's own widget. Normal browsing does not load the session module or Web Playback SDK. Authorization Code with PKCE does not require a client secret. Never put a client secret in browser code, the runtime response, or tracked files. `.env.local` is ignored by Git and excluded from Vercel uploads; `.env.example` contains placeholders only.
