# puff

Turns text, a doodle, an SVG or a 3D model into animated ASCII. All but the models are inflated into balloons first.

```sh
npm install
npm run dev
```

Needs a browser with WebGL 2. Video export also needs WebCodecs (Chrome, Edge, recent Safari).

## What goes in

- **Text** in any bundled, system or uploaded font. Several lines and emoji work.
- **Doodles** drawn right on the page, with mirroring and up to 12 copies around the middle as you draw.
- **SVG** files, pasted SVG code, or PNG/JPG/WebP images.
- **3D models** as GLB, glTF, OBJ, STL, PLY or FBX, including skinned animation, Draco and Meshopt.
  Pick a `.gltf` together with its `.bin` and textures.

Files can also be dropped anywhere on the page, and SVG code or images pasted.

## Controls

| On the artwork | |
| --- | --- |
| Drag | Orbit |
| Shift-drag or right-drag | Move |
| Scroll or pinch | Zoom |
| Double-click the background | Recenter |
| Space | Play or pause |

It opens paused, facing you. Press Play to see it move. Embeds play by themselves.

**Color by: Gradient** runs from the characters' color to a second one, at any **Angle**: 0° is up, 90° to the
right, 180° down. It's fitted to the artwork and keeps its angle on screen while the artwork turns.

**Color by: Full color** shows the artwork's own colors. Text gets a new color for each letter, and artwork with
no color at all, such as an STL file or a black icon, gets stripes. Pick those colors under **Palette**, or paste
hex codes or the address of a palette from a site such as Coolors. The ready-made ones are in `src/paints.ts`.

**Jiggle when pressed** in the Motion section makes it dent under the cursor and wobble back. It's off to begin with.
*Squish* sets how far it dents. Embeds jiggle too if the piece has it on, unless they react to nothing. Exported files
never show a dent.

Undo and redo are in the panel, or Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z. **Surprise me** restyles whatever is on
stage and leaves your words or picture alone.

Double-click any slider to reset it. Hover a control for a hint. Settings are kept between visits; uploaded
models, images and fonts are not.

## Doodles

Pick **Doodle** under Source and draw. End a stroke where it started and it becomes a shape that can be filled. Strokes
whose ends meet are joined, so an outline can be drawn in parts, or as one half against the mirror line.

| On the pad | |
| --- | --- |
| Drag | Draw, or erase whole strokes with **Erase** |
| Tap | A dot |
| [ and ] | A smaller or bigger brush |
| Shift-drag | A straight line, in steps of 15° |
| Drag an end of the mirror line | Turn it. Shift snaps to 15° |
| Escape | Drop the stroke, or finish |

**Brush**, **Mirror** and **Copies** apply to the strokes drawn from then on, so one doodle can mix them. The strokes are
kept as drawn: **Smoothing**, **Line noise**, **Fill** and **Outlines** can all be changed afterwards, and **Line width**
makes every line thicker or thinner than its brush was. Under Fine-tune, *Raise lines* sets how far lines stand out from filled shapes, and *Join gaps* how close ends have to be.

Doodles are saved between visits and travel in links. Very long ones lose a little detail there. The code is in
`src/doodle.ts`, modeled on the doodle pad in Plotka.

## Puffing up

**Puff up** in the Motion section makes inflating part of the loop: *In and out* goes flat again at the end, *Pop*
bursts. Text and SVGs start flat; 3D models can't be flattened, so they grow from nothing. Breaths, bounce and
crinkle are under Fine-tune.

**Letter by letter** makes every letter a balloon of its own. *Take turns* sets how long they wait for each other, and
*Letter bob* lets them float about. Arabic is split by word, as its letters join up.

## What comes out

| | |
| --- | --- |
| GIF | Up to 25 frames a second, at 1× or 2× the size on screen |
| Animated HTML | One self-contained page of real text |
| Image | PNG of the current frame |
| Video | MP4, always with a background |
| Text | A `.txt` file or the clipboard |
| Live embed | A script or an `<iframe>` that runs puff on another site |
| Terminal | A shell script, a Node module, an asciinema recording or one colored frame |

Pick **None** next to Background in the Color section, or turn **Background** off in the Export menu, to get a
transparent GIF, PNG or HTML page. The background color and background character are left out, and GIF and PNG are
trimmed to the artwork, so the file can go straight onto a site, and the stage shows a checkerboard where the file
will be see-through. Opened by itself in a browser tab, a transparent picture gets a plain gray box behind it. That's
the browser's, not the file's. GIF has no partial transparency, so its characters get hard edges; PNG and HTML stay
smooth.

GIFs store only what changes from one frame to the next, with four shades from paper to ink. Set **GIF edges** to
*Crisp* to use nothing but the colors you picked, which makes the file about a quarter smaller. Transparent GIFs are
always crisp, and larger, because GIF can't erase: every frame has to be stored whole. If a file is still too big,
lower the frame rate or shorten the loop.

Every motion setting completes a whole number of cycles per loop, so GIF, video and HTML repeat without a jump.

### Formats

Pick 9:16, 4:5, 1:1 or 16:9 in the Export menu and a frame appears on the stage. What's inside it is what gets
saved, at 1080 × 1920, 1080 × 1350, 1080 × 1080 or 1920 × 1080 (GIF at 1× is half that). Scroll, pinch or
shift-drag to frame the piece. That zoom and position belong to the format: the normal view, links and embeds
don't change. With the background off, the file keeps the size of the format instead of being trimmed.

For 9:16, **Safe zone** shows where TikTok, Reels and Stories put their own buttons and captions, and **Fit** places
the artwork clear of them. The guides are never in the file. Their sizes are in `GUIDES` in `src/formats.ts`;
they're rounded from published guides, which don't fully agree, so check a test post.

**Video length** repeats the loop, up to a minute.

## Pages of examples

`ascii-animation.html` is served at `/ascii-animation`: pieces made in puff, each with a GIF and a link that opens it in
puff. It's plain HTML, styled by `src/gallery.css`. To add or replace a piece, make it in puff, pick 1:1 and *Crisp*
in the Export menu, save the GIF to `public/gallery` and paste what **Copy link** gives into the page, without the
address. The PNG next to each GIF is its first frame, for visitors who ask for less motion.

`ascii-loading-animation.html` is the same kind of page for loaders, at `/ascii-loading-animation`. Each one in
`public/loaders` is also there as **Animated HTML** and as a **Terminal** shell script. Keep the script to 20 lines or
so by lowering its **Width**, so it fits a window of 80 × 24, and set its **Colors** to 256 for older terminals. Where a loop starts with nothing there, the PNG is a later
frame. `seo/robots.txt` keeps the HTML files out of search, as they're downloads, and `public/_headers` stops Cloudflare
from adding the site's analytics script to them.

`terminal-ascii-art.html`, at `/terminal-ascii-art`, has pieces for the terminal. Each one in `public/terminal` is there
as a shell script and one frame in 256 colors, which every terminal can show, and as a Node module, which picks its own.
They're at most 40 × 20 characters, have no background and use colors that can be read on black and on white. The GIFs
show the terminal's version, drawn at 12 × 24 pixels a character, so they don't come out of the Export menu.

## Embedding

**Live embed** in the Export menu has two ways to put a piece on a site:

- **Your site** downloads `name.puff.js`, one file with the player, fonts and artwork in it, uploads included. It
  defines an element, so the page only needs:

  ```html
  <script type="module" src="name.puff.js"></script>
  <puff-name></puff-name>
  ```

  Size it with CSS. `text="Other words"` changes what a text piece says, `element.replay()` puffs it up again, and
  anything between the tags shows if WebGL isn't available. The file can be imported during server rendering.
- **puff** gives an `<iframe>` that loads `embed.html` from wherever puff is published. It carries the same things a
  shared link does, so not uploaded models, images or fonts.

Embeds rest while they're out of view and hold still for people who prefer reduced motion. Each `.puff.js` file has
its own copy of the player (about 170 KB compressed, 330 KB with an uploaded 3D model).

## Terminal

The artwork is drawn again at terminal proportions, at up to 15 frames a second. `bash name.sh` and
`node name.mjs` play until Ctrl+C, or a number of times with `node name.mjs 3`. In your own tool:

```js
import { play, still } from './name.mjs'
await play({ times: 1 }) // false if it isn't a terminal or doesn't fit
console.log(still())
```

## Sharing

**Copy link** puts every setting in the address, for example `#v=1&text=hello&noise=0.4`, so a link can also be
written by hand. Pasted SVGs travel along if they're small enough. Uploaded models, images and fonts can't, and
the app says so. Opening a link doesn't touch your saved settings until you change something.

`src/baseline.v1.json` is what links are measured against. Leave it alone when changing defaults, or links that
are already out there will change too. The same goes for the character set names in `src/looks.ts`.

## Search and link previews

The site's address is `homepage` in `package.json`. The build puts it wherever `%SITE%` stands in `index.html` and
`seo/`, so changing it there changes the canonical link, previews, sitemap and the rest.

- `index.html` has the title, description, preview tags and structured data, plus a plain introduction to puff. The app
  replaces the introduction when it starts. It stays for browsers without WebGL 2 and crawlers that don't run scripts.
- `seo/robots.txt` lets every crawler in, AI ones included. `seo/llms.txt` sums puff up for AI assistants, including
  what it doesn't do. Update it, the introduction and `featureList` when features change.
- `public/og-image.png` is the preview for every link. A shared piece lives after the `#`, which servers never see, so
  links to pieces can't have previews of their own.

When publishing, don't turn on the "single-page application" setting for missing pages. puff has one address, and
that setting would answer every wrong one with a copy of it.

## Privacy

There is no backend. Files are opened in the browser and never uploaded, and the latest work is kept in local storage.
The Privacy text, behind the info icon next to the title, also says that Cloudflare hosts the site and that its Web
Analytics counts visits. It's in `src/ui/InfoDialog.tsx`, so change it there if either stops being true.

## How it works

1. **Inflate** (`src/source`). Text and SVG are drawn to a canvas, so anything the browser can draw will work.
   A worker solves a Poisson equation over the shape with the outline held at zero. The square root of the
   result is the balloon's height: a disc gives an exact hemisphere.
2. **Shade** (`src/engine/material.ts`). three.js renders the scene at 4×6 samples per character, writing lit
   color, normals with depth, and unlit color in a single draw.
   Letters are posed through a small texture with one column each, and a poke is a dent on a spring
   (`src/engine/poke.ts`). To find what's under the cursor, a few pixels are drawn again with positions for colors.
3. **Pick characters** (`CELL_FRAG` in `src/engine/shaders.ts`). A pass with one pixel per character compares
   six regions of each cell with the measured ink of every glyph and keeps the closest.
4. **Print** (`PRINT_FRAG`). Glyphs are copied from an atlas pixel for pixel. Text and HTML exports read the
   output of step 3, so they always match the screen.

`src/embed` is the player for other sites. `vite.config.ts` packs it into `embed/puff.js`, which the Live embed
dialog adds a piece's settings and files to.

`src/settings.ts` holds every setting and its default, and `src/store.ts` the live values and undo. Looks, character sets and palettes are in `src/looks.ts`.
