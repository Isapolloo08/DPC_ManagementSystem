# DPC System Introduction Video

A newer [narrated review version](./narrated/README.md) adds actual UI clicks and female Taglish narration. Its requested Higgsfield church animation is pending subscription access; it is not the final revised video. The original version below is preserved in `archive/DPC-System-Introduction-v1.mp4`.

[Watch/download the video](./DPC-System-Introduction.mp4) · [Poster](./poster.png) · [Local player](./preview.html)

60 seconds · vertical 9:16 · 1080 × 1920 · 30 fps · H.264 video / AAC stereo audio.

The feature showcase uses animated sample screen excerpts, the manual's 3D cartoon artwork, English feature captions, gentle motion and instrumental music. It has no voiceover or tutorial steps.

## Sequence

| Time | Features |
| --- | --- |
| 0–5s | DPC Management System introduction |
| 5–13s | Dashboard, role-based navigation, Members & Families |
| 13–23s | Sunday attendance, Batch Roll Call, event check-in |
| 23–33s | Bible Study Groups, Curriculum, Daily Bible Reading |
| 33–43s | Calendar, invitation replies, Planned visits |
| 43–51s | Saturday Duty, Dishwashing, Announcements |
| 51–57s | Notifications, Analytics, accounts and backups |
| 57–60s | Daet Presbyterian Church closing title |

## Editable production source

- `timeline.json`: scene timestamps, feature captions, asset selection, crop coordinates and palette. Crop coordinates are `[left, top, width, height]` in source-image pixels.
- `render.py`: portrait composition, text styles, floating screen frames, animation and transitions.
- `music.py`: original synthesized instrumental composition; its editable track is `assets/original-instrumental.wav`.
- `assets/`: original sample screenshots, cartoon artwork and font files with their OFL licenses.
- `capture-fixtures.cjs`: capture recipe for additional sample attendance, invitation and visit screens. Run only against the local guide demo; it changes fixtures in browser memory and performs no live writes.

To reproduce the video, use Python with Pillow and NumPy and provide FFmpeg through PATH, `FFMPEG_EXE`, or `python render.py --ffmpeg <executable>`. An installed `imageio-ffmpeg` package is also supported. Run `python render.py` from this folder. For a smaller review copy use `python render.py --preview`; use `--stills-only` for storyboard inspection. Intermediate outputs are saved under the repository's ignored `build/dpc-intro-video/` directory.

To regenerate the sample captures, start the local client on port 3012 and run `node docs/manual/video/capture-fixtures.cjs` from the repository root. Playwright must be available in the repository. Existing manual screen examples were reused for the other features.

## Sources and music

Feature names follow the current application and [technical app-flow reference](../../diagrams/app-flow.md). Screen excerpts are examples from isolated sample fixtures, not live member or visitor records. The event, visit and notification fixtures supply demonstrative data to the actual UI without modifying application files. Screens are panned/zoomed image excerpts rather than recordings of live user actions.

The original music uses digitally synthesized keyboard tones, bass and light percussion. It contains no sampled recordings, third-party melody, stock loops or lyrics. The music source is included so the track can be revised or replaced. The final audio is normalized to an instrumental presentation level and fades in/out.

The cartoon artwork was created for this project's manual and is reused here. It illustrates fictional people and a stylized church, not an actual photograph. Barlow Condensed and Outfit fonts retain their supplied OFL notices.

Invitation intention is shown separately from actual attendance. The video does not claim automatic import, automatic attendance finalization or personal Bible-reading completion. Account and backup features are an overview, not a demonstration of a completed restore. Access varies by role; the manual contains the detailed restrictions.
