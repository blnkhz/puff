import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Mesh,
  TorusGeometry,
  TorusKnotGeometry,
} from 'three'
import { TeapotGeometry } from 'three/addons/geometries/TeapotGeometry.js'

function paint(geometry: BufferGeometry, at: (x: number, y: number, z: number) => string) {
  const pos = geometry.getAttribute('position')
  const colors = new Float32Array(pos.count * 3)
  const c = new Color()
  for (let i = 0; i < pos.count; i++) {
    c.set(at(pos.getX(i), pos.getY(i), pos.getZ(i))).toArray(colors, i * 3)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

export const MODEL_SAMPLES: { id: string; label: string; make: () => Mesh }[] = [
  {
    id: 'donut',
    label: 'Donut',
    make: () => {
      const g = new TorusGeometry(1, 0.44, 48, 128)
      // Icing with a wavy edge.
      paint(g, (x, y, z) => (z > 0.1 + 0.09 * Math.sin(Math.atan2(y, x) * 9) ? '#ff7ab8' : '#c98a4b'))
      g.rotateX(-Math.PI / 4.5)
      return new Mesh(g)
    },
  },
  {
    id: 'teapot',
    label: 'Teapot',
    make: () => new Mesh(new TeapotGeometry(1, 14)),
  },
  {
    id: 'knot',
    label: 'Knot',
    make: () => new Mesh(new TorusKnotGeometry(1, 0.34, 320, 40, 2, 3)),
  },
  {
    id: 'pebble',
    label: 'Pebble',
    make: () => {
      const g = new IcosahedronGeometry(1, 40)
      const pos = g.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i)
        const y = pos.getY(i)
        const z = pos.getZ(i)
        const k =
          1 +
          0.16 * Math.sin(3 * x + 1.7 * y) * Math.cos(2.4 * z) +
          0.1 * Math.sin(4.1 * y - 2.2 * z + 1)
        pos.setXYZ(i, x * k, y * k, z * k)
      }
      // The icosahedron has no shared vertices, so take normals from the same field.
      smoothByPosition(g)
      return new Mesh(g)
    },
  },
]

/** Averages normals across vertices that sit at the same point. */
function smoothByPosition(g: BufferGeometry) {
  g.computeVertexNormals()
  const pos = g.getAttribute('position')
  const nor = g.getAttribute('normal')
  const sums = new Map<string, [number, number, number]>()
  const key = (i: number) =>
    `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`
  for (let i = 0; i < pos.count; i++) {
    const s = sums.get(key(i)) ?? [0, 0, 0]
    s[0] += nor.getX(i)
    s[1] += nor.getY(i)
    s[2] += nor.getZ(i)
    sums.set(key(i), s)
  }
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = sums.get(key(i))!
    const l = Math.hypot(x, y, z) || 1
    nor.setXYZ(i, x / l, y / l, z / l)
  }
}

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`

const petals = Array.from(
  { length: 8 },
  (_, i) =>
    `<ellipse cx="50" cy="24" rx="12" ry="20" fill="${i % 2 ? '#ff8fc4' : '#ffb84d'}" transform="rotate(${i * 45} 50 50)"/>`,
).join('')

export const SVG_SAMPLES: { id: string; label: string; markup: string }[] = [
  {
    id: 'smiley',
    label: 'Smiley',
    markup: svg(
      '<circle cx="50" cy="50" r="46" fill="#ffd23f"/>' +
        '<ellipse cx="34" cy="40" rx="6.5" ry="10" fill="#2b1a4a"/><ellipse cx="66" cy="40" rx="6.5" ry="10" fill="#2b1a4a"/>' +
        '<path d="M25 60c7 19 43 19 50 0" fill="none" stroke="#2b1a4a" stroke-width="7" stroke-linecap="round"/>',
    ),
  },
  {
    id: 'flower',
    label: 'Flower',
    markup: svg(`${petals}<circle cx="50" cy="50" r="14" fill="#6b3fd4"/>`),
  },
  {
    id: 'heart',
    label: 'Heart',
    markup: svg(
      '<path d="M50 90C18 66 6 50 6 32 6 18 17 8 29 8c9 0 17 5 21 13C54 13 62 8 71 8c12 0 23 10 23 24 0 18-12 34-44 58z" fill="#ff4d6d"/>',
    ),
  },
  {
    id: 'bolt',
    label: 'Bolt',
    markup: svg('<path d="M60 4 18 56h26l-8 40 46-56H54z" fill="#ffcf33" stroke="#ffcf33" stroke-width="5" stroke-linejoin="round"/>'),
  },
  {
    id: 'swirl',
    label: 'Swirl',
    markup: svg(
      '<path d="M50 50c0-5 8-5 8 2 0 10-18 11-19-3-1-17 25-22 32-4 8 23-19 41-39 30C8 61 16 22 45 15c30-7 52 21 44 47" fill="none" stroke="#5ad1ff" stroke-width="9" stroke-linecap="round"/>',
    ),
  },
]
