import {
  AnimationMixer,
  Box3,
  BufferGeometry,
  Group,
  LoadingManager,
  Mesh,
  Texture,
  Vector3,
  type AnimationClip,
  type Material,
  type MeshLambertMaterial,
  type Object3D,
} from 'three'
import type { ShadeMaterials } from '../engine/material'
import type { Subject } from './subject'

export const MODEL_EXTENSIONS = ['glb', 'gltf', 'obj', 'stl', 'ply', 'fbx'] as const

export const extensionOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? ''
export const isModelFile = (name: string) =>
  (MODEL_EXTENSIONS as readonly string[]).includes(extensionOf(name))

/**
 * Reads a model from dropped or picked files. Extra files (a .gltf's .bin and textures)
 * are matched by name.
 */
export async function loadModel(files: File[], materials: ShadeMaterials): Promise<Subject> {
  const main = files.find((f) => isModelFile(f.name))
  if (!main) throw new Error(`Pick a ${MODEL_EXTENSIONS.join(', ')} file`)

  const urls = new Map(files.map((f) => [f.name.toLowerCase(), URL.createObjectURL(f)]))
  const missing = new Set<string>()
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (/^data:/.test(url)) return url
    const name = decodeURIComponent(url.split(/[\\/]/).pop() ?? '').toLowerCase()
    return urls.get(name) ?? url
  })
  manager.onError = (url) => {
    if (!url.startsWith('blob:')) missing.add(decodeURIComponent(url.split(/[\\/]/).pop() ?? url))
  }

  try {
    if (extensionOf(main.name) === 'gltf') {
      for (const name of await referencedFiles(main)) if (!urls.has(name.toLowerCase())) missing.add(name)
      if (missing.size) throw new Error('missing files')
    }
    const { root, clips } = await parse(main, manager)
    return toSubject(root, clips, materials)
  } catch (err) {
    if (missing.size) {
      throw new Error(`${main.name} also needs ${[...missing].join(', ')}. Drop all the files together.`)
    }
    const reason = err instanceof Error ? err.message : String(err)
    throw new Error(`Couldn't read ${main.name}: ${reason}`)
  } finally {
    // FBX textures keep loading after parse() returns, so give them time before letting go.
    setTimeout(() => urls.forEach((url) => URL.revokeObjectURL(url)), 60_000)
  }
}

/** Files a .gltf points at. Checked up front, as some servers answer a missing file with a web page. */
async function referencedFiles(file: File): Promise<string[]> {
  const json = JSON.parse(await file.text()) as Record<'buffers' | 'images', { uri?: string }[] | undefined>
  return [...(json.buffers ?? []), ...(json.images ?? [])]
    .flatMap(({ uri }) => (uri && !uri.startsWith('data:') ? [uri] : []))
    .map((uri) => decodeURIComponent(uri.split('/').pop() ?? uri))
}

async function parse(
  file: File,
  manager: LoadingManager,
): Promise<{ root: Object3D; clips: AnimationClip[] }> {
  const wrap = (geometry: BufferGeometry) => ({ root: new Mesh(geometry), clips: [] })
  switch (extensionOf(file.name)) {
    case 'glb':
    case 'gltf': {
      const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }, js, wasm] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/loaders/DRACOLoader.js'),
        import('three/addons/libs/meshopt_decoder.module.js'),
        import('three/addons/libs/draco/gltf/draco_wasm_wrapper.js?url'),
        import('three/addons/libs/draco/gltf/draco_decoder.wasm?url'),
      ])
      const draco = new DRACOLoader()
      // Pass explicit URLs so both the dev server and the build can find the decoder.
      draco.setDecoderPath({ js: js.default, wasm: wasm.default } as unknown as string)
      try {
        const loader = new GLTFLoader(manager)
        loader.setDRACOLoader(draco)
        loader.setMeshoptDecoder(MeshoptDecoder)
        const gltf = await loader.parseAsync(await file.arrayBuffer(), '')
        return { root: gltf.scene, clips: gltf.animations }
      } finally {
        draco.dispose()
      }
    }
    case 'obj': {
      const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js')
      return { root: new OBJLoader(manager).parse(await file.text()), clips: [] }
    }
    case 'stl': {
      const { STLLoader } = await import('three/addons/loaders/STLLoader.js')
      return wrap(new STLLoader(manager).parse(await file.arrayBuffer()))
    }
    case 'ply': {
      const { PLYLoader } = await import('three/addons/loaders/PLYLoader.js')
      return wrap(new PLYLoader(manager).parse(await file.arrayBuffer()))
    }
    case 'fbx': {
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js')
      const root = new FBXLoader(manager).parse(await file.arrayBuffer(), '')
      return { root, clips: root.animations }
    }
    default:
      throw new Error('unsupported format')
  }
}

/** Many STL exporters write every normal as 0,0,0, which would leave the model unlit. */
function hasNormals(geometry: BufferGeometry) {
  const normal = geometry.getAttribute('normal')
  if (!normal) return false
  const step = Math.max(1, Math.floor(normal.count / 200))
  for (let i = 0; i < normal.count; i += step) {
    if (Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) > 0.1) return true
  }
  return false
}

/** True for models without textures or vertex colours whose parts are all the same grey. */
function isPlain(materials: MeshLambertMaterial[]) {
  if (materials.some((m) => m.map || m.emissiveMap || m.vertexColors)) return false
  const levels = materials.flatMap((m) => m.color.toArray())
  return Math.max(...levels) - Math.min(...levels) < 0.08
}

/** Swaps in our shading material, then centres the model and scales it to ±1. */
export function toSubject(
  source: Object3D,
  clips: AnimationClip[],
  materials: ShadeMaterials,
): Subject {
  const geometries = new Set<BufferGeometry>()
  const textures = new Set<Texture>()
  const made = new Set<MeshLambertMaterial>()
  const drop: Object3D[] = []

  source.traverse((node) => {
    const mesh = node as Mesh
    if (!mesh.isMesh) {
      // Lights, cameras, points and lines can't be shaded as a surface.
      if (!(node as Group).isGroup && node.type !== 'Object3D' && node.type !== 'Bone' && node !== source) {
        if (node.children.length === 0) drop.push(node)
      }
      return
    }
    const geometry = mesh.geometry
    if (!geometry.getAttribute('position')?.count) {
      drop.push(mesh)
      return
    }
    if (!hasNormals(geometry)) {
      geometry.deleteAttribute('normal')
      geometry.computeVertexNormals()
    }
    geometries.add(geometry)
    const convert = (m: Material) => {
      for (const v of Object.values(m)) if (v instanceof Texture) textures.add(v)
      const replacement = materials.from(m, geometry.hasAttribute('color'))
      made.add(replacement)
      m.dispose()
      return replacement
    }
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(convert)
      : convert(mesh.material)
    mesh.frustumCulled = false
  })
  for (const node of drop) node.removeFromParent()
  if (!geometries.size) throw new Error('there are no meshes in it')

  source.updateMatrixWorld(true)
  const box = new Box3().setFromObject(source, true)
  const size = box.getSize(new Vector3())
  const longest = Math.max(size.x, size.y, size.z)
  if (!(longest > 0) || !Number.isFinite(longest)) throw new Error('the geometry is empty')

  const root = new Group()
  const scale = 2 / longest
  root.scale.setScalar(scale)
  root.position.copy(box.getCenter(new Vector3())).multiplyScalar(-scale)
  root.add(source)

  const mixer = clips.length ? new AnimationMixer(source) : undefined
  let current = -1
  return {
    root,
    half: size.multiplyScalar(scale / 2),
    kind: 'solid',
    mono: false,
    plain: isPlain([...made]),
    letters: null,
    clips: clips.map((c, i) => ({ name: c.name || `Clip ${i + 1}`, duration: c.duration })),
    mixer,
    setClip(index, time) {
      if (!mixer) return
      if (index !== current) {
        mixer.stopAllAction()
        if (clips[index]) mixer.clipAction(clips[index]).reset().play()
        current = index
      }
      if (clips[index]) mixer.setTime(time)
    },
    dispose() {
      mixer?.stopAllAction()
      for (const g of geometries) g.dispose()
      for (const t of textures) t.dispose()
      for (const m of made) m.dispose()
    },
  }
}
