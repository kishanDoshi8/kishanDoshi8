# The tuck video and screenshots

The source of `tuck/img/tuck.mp4`, its poster and the page's four screenshots.
Not part of the site: don't upload this folder.

Everything shows tuck's real interface with its Tauri bridge stubbed and fake
data. Nothing here opens a vault or touches the clipboard.

| File | What |
| --- | --- |
| `capture.cjs` | Captures the screenshots into `tuck/img/` and the popup states for the video |
| `scene.html` | The video: every frame is a function of time (`setTime`), with captions and timings at the top |
| `audio.js` | The soundtrack, made with Web Audio on the same beat grid |
| `render.cjs`, `mux.js` | Renders the frames and writes the MP4 |
| `data.json` | tuck-core's own answers for everything typed, made by `data/main.rs` |

It needs a checkout of [tuck](https://github.com/kishanDoshi8/tuck) with
`npm install` run in `app/`, and Microsoft Edge. No ffmpeg. From this folder:

```bash
node capture.cjs ../../tuck
```

```bash
node render.cjs ../../tuck
```

The second takes about two minutes and writes `out/tuck.mp4` and
`out/tuck-poster.jpg`; copy both to `tuck/img/`. Add seconds after the path
(`node render.cjs ../../tuck 2.5 9.5`) to get stills only.

Typing something else in the video needs new data: change `data/main.rs`, run it
in a small crate that depends on `tuck-core` and `serde_json`, and save what it
prints as `data.json`.
