# puff

![Two mirrored flames made of pink ASCII characters, slowly turning from side to side](docs/flames.gif)

![A doodle of two mirrored flames is drawn in puff, fills in, and becomes 3D ASCII art. Then its colors and characters are changed and it's turned around.](docs/puff.gif)

`puff` turns a doodle, some text, an SVG or a 3D model into animated ASCII in the browser: https://puff.blnkhz.me

I made it to replace a workflow. I used to smooth and inflate a doodle in Illustrator, move it to Blender for an ASCII
shader, then render the animation. `puff` does all of that on one page. Everything except 3D models is inflated into a
balloon first.

To run it yourself:

```sh
npm install
npm run dev
```

You need a browser with WebGL 2. Saving a video also needs WebCodecs, which Chrome, Edge and recent versions of Safari
have.

## What goes in

- Text in any bundled, system or uploaded font. Multiple lines and emojis work too.
- Doodles, drawn right on the page. `puff` can mirror them and make up to 12 copies around the middle as you draw.
- SVG files, pasted SVG code, or PNG, JPG and WebP images.
- 3D models as GLB, glTF, OBJ, STL, PLY or FBX. Skinned animation, Draco and Meshopt work. If yours is a `.gltf`, pick
  its `.bin` and textures along with it.

You can also drop files anywhere on the page, or paste SVG code and images.

## Controls

| On the artwork              |               |
| --------------------------- | ------------- |
| Drag                        | Orbit         |
| Shift-drag or right-drag    | Move          |
| Scroll or pinch             | Zoom          |
| Double-click the background | Recenter      |
| Space                       | Play or pause |

The artwork starts out paused and facing you, so press Play to see it move. Double click on artwork to reset it. Embeds play by themselves.

I went a little overboard with the settings, so there's a **Surprise me** button. It restyles whatever is on stage and
leaves your words or picture alone. You can undo and redo from the panel, or with Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z.
Hover over a control for a hint, and double-click any slider to reset it. `puff` remembers your settings between visits,
but it doesn't keep uploaded models, images and fonts.

Some settings need more explaining than a hint has room for:

- **Color by: Gradient** goes from the characters' color to a second one. An **Angle** of 0° points up, 90° to the right
  and 180° down. The gradient is fitted to the artwork, and it keeps its angle on screen while the artwork turns.
- **Color by: Full color** shows the artwork's own colors. Text gets a new color for each letter, and artwork that has no
  color, such as an STL file or a black icon, gets stripes. You choose those colors under **Palette**, or paste hex codes
  or the address of a palette from a site like Coolors. The ready-made palettes are in `src/paints.ts`.
- **Jiggle when pressed**, in the Motion section, makes the artwork dent under the cursor and wobble back. It's off by
  default, and _Squish_ sets how deep the dent goes. If a piece has it on, its embeds jiggle too, unless they're set to
  react to nothing. Exported files never show a dent.

## Doodles

Pick **Doodle** under Source and start drawing. If you end a stroke where it started, it becomes a shape that can be
filled. Strokes also join up where their ends meet, so you can draw an outline in parts, or draw one half of it against
the mirror line.

| On the pad                     |                                             |
| ------------------------------ | ------------------------------------------- |
| Drag                           | Draw, or erase whole strokes with **Erase** |
| Tap                            | A dot                                       |
| [ and ]                        | A smaller or bigger brush                   |
| Shift-drag                     | A straight line, in steps of 15°            |
| Drag an end of the mirror line | Turn it. Shift snaps to 15°                 |
| Escape                         | Drop the stroke, or finish                  |

**Brush**, **Mirror** and **Copies** only affect the strokes you draw next, so you can mix them in one doodle. `puff` keeps
the strokes as you drew them, which means you can still change **Smoothing**, **Line noise**, **Fill** and **Outlines**
afterwards. **Line width** makes every line thicker or thinner than its brush was. Under Fine-tune, _Raise lines_ sets
how far lines stand out from filled shapes, and _Join gaps_ sets how close two ends have to be to join.

Doodles are saved between visits, and they travel in links, where very long ones lose a little detail. The code is in
`src/doodle.ts` and is modeled on the doodle pad in Plotka.

## Puffing up

**Puff up**, in the Motion section, makes the inflating part of the loop. With _In and out_ the balloon goes flat again at
the end, and with _Pop_ it bursts. Text and SVGs start flat. 3D models can't be flattened, so they grow from nothing
instead. Breaths, bounce and crinkle are under Fine-tune.

**Letter by letter** turns every letter into its own balloon. _Take turns_ sets how long they wait for each other, and
_Letter bob_ lets them float about. Arabic is split by word because its letters join up.

## What comes out

|               |                                                                            |
| ------------- | -------------------------------------------------------------------------- |
| GIF           | Up to 25 frames a second, at 1× or 2× the size on screen                   |
| Animated HTML | One self-contained page of real text                                       |
| Image         | PNG of the current frame                                                   |
| Video         | MP4, always with a background                                              |
| Text          | A `.txt` file or the clipboard                                             |
| Live embed    | A script or an `<iframe>` that runs `puff` on another site                 |
| Terminal      | A shell script, a Node module, an asciinema recording or one colored frame |

Every motion setting completes a whole number of cycles per loop, so GIFs, videos and HTML repeat without a jump.

### Transparent backgrounds

For a transparent GIF, PNG or HTML page, pick **None** next to Background in the Color section, or turn **Background**
off in the Export menu. That leaves out the background color and the background character, and the stage shows a
checkerboard where the file will be see-through. GIFs and PNGs are trimmed to the artwork, so you can put them straight
onto a site. If you open a transparent picture by itself in a browser tab, the browser puts a plain gray box behind it,
but the box isn't in the file.

GIF has no partial transparency, so the characters get hard edges. They stay smooth in PNG and HTML.

### GIF size

A GIF only stores what changes from one frame to the next, with four shades from paper to ink. If you set **GIF edges** to
_Crisp_, it uses nothing but the colors you picked and comes out about a quarter smaller. Transparent GIFs are always
crisp, but they're also larger: GIF can't erase, so every frame has to be stored whole. If a file is still too big, lower
the frame rate or shorten the loop.

### Formats

Pick 9:16, 4:5, 1:1 or 16:9 in the Export menu and a frame appears on the stage. Whatever is inside it gets saved, at
1080 × 1920, 1080 × 1350, 1080 × 1080 or 1920 × 1080. A GIF at 1× is half that size. Scroll, pinch or shift-drag to frame
the piece. This zoom and position only apply to the format, so the normal view, links and embeds don't change. With the
background off, the file keeps the size of the format and isn't trimmed.

For 9:16, **Safe zone** shows where TikTok, Reels and Stories put their own buttons and captions, and **Fit** moves the
artwork clear of them. The guides don't end up in the file. Their sizes are in `GUIDES` in `src/formats.ts`. I rounded
them from published guides that don't fully agree, so check a test post.

**Video length** repeats the loop, up to a minute.

## Embedding

**Live embed** in the Export menu has two ways to put a piece on a site.

**Your site** downloads `name.puff.js`, a single file with the player, fonts and artwork in it, uploads included. It
defines an element, so this is all the page needs:

```html
<script type="module" src="name.puff.js"></script>
<puff-name></puff-name>
```

Size it with CSS. `text="Other words"` changes what a text piece says, and `element.replay()` puffs it up again. Anything
you put between the tags shows if WebGL isn't available. The file can be imported during server rendering. Each
`.puff.js` file has its own copy of the player, which is about 170 KB compressed, or 330 KB with an uploaded 3D model.

**puff** gives you an `<iframe>` that loads `embed.html` from wherever `puff` is published. It carries the same things as a
shared link, so uploaded models, images and fonts won't be in it.

Both kinds rest while they're out of view, and hold still for people who prefer reduced motion.

## Terminal

`puff` draws the artwork again at terminal proportions, at up to 15 frames a second. `bash name.sh` and `node name.mjs` play
until you press Ctrl+C. Add a number, as in `node name.mjs 3`, to play it that many times. To use one in your own tool:

```js
import { play, still } from './name.mjs'
await play({ times: 1 }) // false if it isn't a terminal or doesn't fit
console.log(still())
```

## Sharing

**Copy link** puts every setting in the address, for example `#v=1&text=hello&noise=0.4`, so you can also write a link by
hand. Pasted SVGs go along if they're small enough. Uploaded models, images and fonts can't, and the app tells you so.
Opening someone's link doesn't touch your saved settings until you change something.

Links are measured against `src/baseline.v1.json`. Leave that file alone when you change defaults, or links that are
already out there will change too. The same goes for the character set names in `src/looks.ts`.

## Search and link previews

The site's address is `homepage` in `package.json`. The build puts it wherever `%SITE%` stands in `index.html` and `seo/`,
so changing it there also changes the canonical link, previews, sitemap and the rest.

- `index.html` has the title, description, preview tags and structured data, plus a plain introduction to `puff`. The app
  replaces the introduction when it starts, so only browsers without WebGL 2 and crawlers that don't run scripts see it.
- `seo/robots.txt` lets every crawler in, including the AI ones. `seo/llms.txt` tells AI assistants what `puff` does and
  doesn't do. When features change, update it along with the introduction and `featureList`.
- `public/og-image.png` is the preview for every link. A shared piece comes after the `#` in its link, and servers never
  see that part, so a piece can't have a preview of its own.

## Privacy

`puff` has no backend. It opens your files in the browser and never uploads them, and it keeps your latest work in local
storage. The Privacy text behind the info icon next to the title says this too, along with the fact that Cloudflare hosts
the site and counts visits with its Web Analytics. If any of that stops being true, change the text in
`src/ui/InfoDialog.tsx`.

## How it works

1. **Inflate** (`src/source`). Text and SVGs are drawn to a canvas, so anything the browser can draw will work. A worker
   solves a Poisson equation over the shape with the outline held at zero, and the square root of the result is the
   balloon's height. A disc comes out as an exact hemisphere.
2. **Shade** (`src/engine/material.ts`). three.js renders the scene at 4×6 samples per character, and writes lit color,
   normals with depth, and unlit color in a single draw. Letters are posed through a small texture with one column for
   each. Pressing the artwork makes a dent on a spring (`src/engine/poke.ts`). To find what's under the cursor, `puff` draws
   a few pixels again with positions in place of colors.
3. **Pick characters** (`CELL_FRAG` in `src/engine/shaders.ts`). A pass with one pixel per character compares six regions
   of each cell with the measured ink of every glyph and keeps the closest.
4. **Print** (`PRINT_FRAG`). Glyphs are copied from an atlas pixel for pixel. Text and HTML exports read the output of
   step 3, so they always match the screen.

`src/embed` is the player for other sites. `vite.config.ts` packs it into `embed/puff.js`, and the Live embed dialog adds a
piece's settings and files to that.

Every setting and its default is in `src/settings.ts`. The live values and undo are in `src/store.ts`, and the looks,
character sets and palettes are in `src/looks.ts`.
