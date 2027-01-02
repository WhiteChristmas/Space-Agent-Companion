// Local-only V30 export. The two stable paths are intentionally never opened.
import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {mkdirSync,readFileSync,writeFileSync} from "node:fs"
import {execFileSync} from "node:child_process"
import {deliveryFlags,legacyWhaleLod,mobileWhale,pack} from "./whale_mobile.mjs"
import {splitPicoChannels} from "./whale_pico_channels.mjs"

assert.ok(process.argv.length===2 || (process.argv.length===3 && deliveryFlags.includes(process.argv[2])),
  "Usage: node tools/whale_delivery.mjs ["+deliveryFlags.join(" | ")+"]")
const version = process.argv[2]?.slice(3) ?? "30"
const sourceVersion = ({"30":"29", "30.31":"30.3", "33":"32", "35":"34", "36":"34", "46":"45", "51":"50"})[version] ?? version
const root = "build/portraits/v"+version
const digest = data => createHash("sha256").update(data).digest("hex")

function profile(source, target) {
  const end = 20 + source.readUInt32LE(12)
  const doc = JSON.parse(source.toString("utf8",20,end))
  const extras = doc.asset.extras
  assert.equal(extras.whaleLighting,1)
  assert.equal(extras.remaster,"Whale portrait study "+sourceVersion)
  Object.assign(extras,{remaster:"Whale portrait study "+version,whaleDelivery:30,profile:target})
  const chunks = doc.bufferViews.map(v => {
    const start = end+8+(v.byteOffset??0)
    return source.subarray(start,start+v.byteLength)
  })
  if (target === "headset") {
    if (Number(version) >= 51) splitPicoChannels(doc)
    // Standard glTF emission does not inherit COLOR_0. Keep painted lashes and
    // cheek tint intact even on renderers with no custom lighting support.
    for (const m of doc.materials) {
      const pbr = m.pbrMetallicRoughness
      if (!pbr?.baseColorTexture) continue
      if (["WhaleFace","Material_head.001","Material_skin_unified"].includes(m.name)) {
        m.extensions = { ...m.extensions, KHR_materials_unlit:{} }
        pbr.baseColorFactor = [1,1,1,1]
        m.emissiveFactor = [0,0,0]
      }
      m.emissiveTexture ??= {...pbr.baseColorTexture}
      m.emissiveFactor ??= [0,0,0]
    }
    const scaled = new Set()
    for (const name of ["Material_upper_body","Material_lower_body","Material_accessories","Material_skin_unified"]) {
      const mat = doc.materials.find(m => m.name===name)
      const tex = mat.pbrMetallicRoughness.baseColorTexture.index
      const image = doc.images[doc.textures[tex].source]
      assert(!scaled.has(image.bufferView))
      scaled.add(image.bufferView)
      // These four source atlases are opaque RGB. Preserve masks, normal
      // maps, eyes and the 4K head texture byte-for-byte.
      const jpeg = execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass",
        "-File","tools/whale_atlas.ps1"],{input:chunks[image.bufferView],maxBuffer:16*1024*1024})
      assert.equal(jpeg.readUInt16BE(0),0xffd8)
      chunks[image.bufferView]=jpeg
      image.mimeType="image/jpeg"
    }
  }
  return pack(doc,chunks)
}

const input = readFileSync(`build/portraits/v${sourceVersion}/whale-v${sourceVersion}.glb`)
const desktop = profile(input,"desktop")
const headset = profile(await mobileWhale(input,{legacyLod:legacyWhaleLod(version)}),"headset")
for (const name of ["headset","desktop"]) mkdirSync(root+"/"+name,{recursive:true})
writeFileSync(root+"/headset/whale-portrait.glb",headset)
writeFileSync(root+"/desktop/whale-desktop.glb",desktop)
writeFileSync(root+"/desktop/whale-desktop.glb.sha256",digest(headset)+" "+digest(desktop)+"\n")
console.log({desktop:desktop.length,headset:headset.length})
execFileSync(process.execPath,["tools/check_portraits.mjs","--v"+version],{stdio:"inherit"})
