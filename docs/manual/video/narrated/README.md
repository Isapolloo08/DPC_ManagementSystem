# Narrated introduction — review build

**Status: review only.** The requested Higgsfield church animation is blocked by the account's subscription. Seedance 2.0 returned `"Pro" or "Ultimate" plan required` after successful authentication and workspace selection. No generated church clip was received. Opening and closing show the supplied reference and visibly say that church animation is pending. The earlier video remains available and is archived in `../archive/`.

[Review video](./DPC-Narrated-Introduction-REVIEW.mp4) · [Narration](./assets/narration.wav) · [Editable subtitles](./narration.srt)

## Completed production

- 60-second portrait composition with English feature captions, actual recorded UI interactions, a cursor overlay and click pulses, camera pans, and fades.
- Female Filipino speech synthesis (`fil-PH-BlessicaNeural`) of the Taglish script. The opening and closing were shortened for timing. `narration.json` preserves the exact script, original durations, and tempo adjustments.
- Original instrumental music mixed under the narration using voice-triggered ducking. No voice cloning or voice impersonation.
- Sixteen real UI captures from the local guide sandbox. The Members & Families shot opens a member record; Batch Roll Call selects sample members, saves, and displays a successful update. Other shots demonstrate navigation and the available feature screens; they do not assert completed backup or restore operations.
- Capture fixtures are isolated in browser memory. The supplied visit and invitation examples express intention separately from attendance. No production data or application files were changed.

## Reproduction

Start Vite from `client` on port 3012. From the repository root, run `node docs/manual/video/narrated/capture.cjs`, then `python docs/manual/video/narrated/narration.py` and `python docs/manual/video/narrated/render.py`. Dependencies are Playwright, Pillow, NumPy, edge-tts and imageio-ffmpeg. The Python scripts use the ignored `build/video-runtime` dependency directory when present. Narration generation requires internet access and sends only the public narration script.

`capture.json` contains recorded scene times and failure information; `raw/ui-interactions.webm` is the original recording. `render.py` is the editable compositor. The generated review's technical checks are in `verification.json`.

## Remaining before final release

1. Generate the approved eight-second portrait church animation when Seedance 2.0 access is available. Use `church-prompt.txt` and `assets/church-reference.png`; save the received clip as `assets/church.mp4`.
2. Review the church for architectural consistency. The renderer then exports the final filename automatically without the pending-shot label.
3. Listen to the complete narration, particularly “Daet Presbyterian Church,” and review the full motion at phone size. Speech timings and digital audio checks do not substitute for a listening review. The current build has not received a human pronunciation review.
4. Re-run full video verification against the final filename. Do not promote the review file to final simply by renaming it.
