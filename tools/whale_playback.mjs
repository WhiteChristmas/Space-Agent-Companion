// Load the rig and clips without a browser image decoder or a WebGL context.
import assert from "node:assert/strict"
import fs from "node:fs"
import {restorePicoChannels} from "./whale_pico_channels.mjs"
import {GLTFLoader} from "../desktop/node_modules/three/examples/jsm/loaders/GLTFLoader.js"

export async function loadPlayback(path) {
  const glb=fs.readFileSync(path)
  const end=20+glb.readUInt32LE(12)
  const json=JSON.parse(glb.toString("utf8",20,end))
  restorePicoChannels(json)
  assert.ok(json.buffers.length===1&&!json.buffers[0].uri)
  delete json.images
  delete json.textures
  delete json.materials
  for(const mesh of json.meshes)for(const p of mesh.primitives)delete p.material
  const header=Buffer.from(JSON.stringify(json))
  assert.ok(header.length<=end-20)
  glb.fill(32,20,end)
  header.copy(glb,20)
  const {scene,animations}=await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.length),"")
  return {scene,animations,json}
}
