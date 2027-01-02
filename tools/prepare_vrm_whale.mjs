// Converts locally supplied VRM 1.0 DeepSeek-chan (tegnike/deepseek-chan-vrm,
// CC BY-NC-SA 4.0) into a clean glTF 2.0 GLB with 44 expressive body animations
// and 4 facial control layers (jawLevel, blinkLevel, gazeLevel, gazePitch).
// Batch matching hair meshes while retaining all skin joints and Head morphs.
import {batchHair, packVrm} from "./vrm_hair.mjs"
import {conversationOffsets} from "./whale_cadence.mjs"
import {stanceTargets, solveStandingStance} from "./whale_stance.mjs"
import {clavicleOffset} from "./whale_arm_skin.mjs"
import {fingerOffsets} from "./whale_fingers.mjs"
import {expressionOffsets} from "./whale_expression.mjs"
import {layeredSecondaryMotion} from "./whale_physics.mjs"
import { conversationFace, groundShadow, faceTint, irisMask, footprint, knitRoughness, hairOcclusion, irisColor } from "./vrm_surface.mjs"
import { portraitShading } from "./portrait_shading.mjs"
import { solveLapArm, solveHeartArm, solveThinkingArm, solveGreetingArm } from "./whale_arms.mjs"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { deflateSync } from "node:zlib"

// Color-grade VRM Material_hair 4K JPEG toward the classic Tripo periwinkle-indigo palette
// while preserving 100% of the brushstroke detail and leaving neutral atlas gutters untouched.
function recolorHairJpeg(jpgBuf) {
  const tag = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  const inPath = join(tmpdir(), `vrm-hair-in-${tag}.jpg`)
  const outPath = join(tmpdir(), `vrm-hair-out-${tag}.jpg`)
  writeFileSync(inPath, jpgBuf)
  const psScript = `
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
$cs = @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class VrmHairGrader {
    private static readonly float[] TS = { 0.00f, 0.20f, 0.45f, 0.72f, 0.92f, 1.00f };
    private static readonly float[,] RAMP = {
        { 22f,  28f,  66f },
        { 40f,  50f, 109f },
        { 64f,  89f, 157f },
        { 114f, 155f, 205f },
        { 147f, 197f, 228f },
        { 178f, 219f, 241f },
    };

    private static float Clamp01(float x) { return x < 0f ? 0f : (x > 1f ? 1f : x); }
    private static byte ClampByte(float x) { return x < 0f ? (byte)0 : (x > 255f ? (byte)255 : (byte)Math.Round(x)); }

    private static void SampleRamp(float t, out float rr, out float gg, out float bb) {
        if (t <= TS[0]) { rr = RAMP[0, 0]; gg = RAMP[0, 1]; bb = RAMP[0, 2]; return; }
        for (int i = 0; i < TS.Length - 1; i++) {
            if (t <= TS[i + 1]) {
                float u = (t - TS[i]) / (TS[i + 1] - TS[i]);
                rr = RAMP[i, 0] + (RAMP[i + 1, 0] - RAMP[i, 0]) * u;
                gg = RAMP[i, 1] + (RAMP[i + 1, 1] - RAMP[i, 1]) * u;
                bb = RAMP[i, 2] + (RAMP[i + 1, 2] - RAMP[i, 2]) * u;
                return;
            }
        }
        int last = TS.Length - 1;
        rr = RAMP[last, 0]; gg = RAMP[last, 1]; bb = RAMP[last, 2];
    }

    public static void Process(string inPath, string outPath) {
        using (Bitmap src = new Bitmap(inPath))
        using (Bitmap bmp = new Bitmap(src.Width, src.Height, PixelFormat.Format24bppRgb)) {
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.DrawImage(src, 0, 0, src.Width, src.Height);
            }
            Rectangle rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
            BitmapData bd = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
            int stride = bd.Stride;
            int total = Math.Abs(stride) * bmp.Height;
            byte[] pix = new byte[total];
            Marshal.Copy(bd.Scan0, pix, 0, total);
            int w = bmp.Width, h = bmp.Height;
            for (int y = 0; y < h; y++) {
                int row = y * stride;
                for (int x = 0; x < w; x++) {
                    int off = row + x * 3;
                    float b = pix[off], gr = pix[off + 1], r = pix[off + 2];
                    float blueDiff = b - r;
                    float weight = Clamp01((blueDiff - 4.0f) / 20.0f);
                    if (weight <= 0f) continue;

                    float l = (0.299f * r + 0.587f * gr + 0.114f * b) / 255.0f;
                    float t = Clamp01((float)Math.Pow(l, 0.78) * 1.16f);
                    float rr, gg, bb;
                    SampleRamp(t, out rr, out gg, out bb);

                    // Keep a subtle 10% of strand chroma contrast shifted toward periwinkle (no neon cyan).
                    float lum255 = l * 255.0f;
                    float pr = lum255 * 0.85f + r * 0.15f;
                    float pg = lum255 * 0.90f + gr * 0.10f;
                    float pb = lum255 * 0.50f + b * 0.50f;
                    float tr = rr * 0.90f + pr * 0.10f;
                    float tg = gg * 0.90f + pg * 0.10f;
                    float tb = bb * 0.90f + pb * 0.10f;

                    pix[off]     = ClampByte(b  + (tb - b)  * weight);
                    pix[off + 1] = ClampByte(gr + (tg - gr) * weight);
                    pix[off + 2] = ClampByte(r  + (tr - r)  * weight);
                }
            }
            Marshal.Copy(pix, 0, bd.Scan0, total);
            bmp.UnlockBits(bd);

            ImageCodecInfo jpegCodec = null;
            foreach (var c in ImageCodecInfo.GetImageEncoders()) {
                if (c.MimeType == "image/jpeg") { jpegCodec = c; break; }
            }
            var ep = new EncoderParameters(1);
            ep.Param[0] = new EncoderParameter(Encoder.Quality, 92L);
            bmp.Save(outPath, jpegCodec, ep);
        }
    }
}
'@
Add-Type -TypeDefinition $cs -ReferencedAssemblies System.Drawing
[VrmHairGrader]::Process($env:VRM_HAIR_IN, $env:VRM_HAIR_OUT)
`
  try {
    execFileSync("powershell", ["-NoProfile", "-Command", psScript], {
      env: { ...process.env, VRM_HAIR_IN: inPath, VRM_HAIR_OUT: outPath },
      stdio: ["ignore", "ignore", "pipe"],
    })
    return readFileSync(outPath)
  } finally {
    try { unlinkSync(inPath) } catch {}
    try { unlinkSync(outPath) } catch {}
  }
}

// Synthesize 1:1 UV-mapped 1024x1024 cloth PBR maps (tangent-space normal + metallicRoughness)
// from each 4K dress JPEG in a single PowerShell/.NET invocation. No KHR_texture_transform is used,
// keeping PICO OS 6.3.3 free of stripe artifacts while giving embroidery, lace, satin & gold trim relief.
function buildClothPbrMaps(entries) {
  const tag = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  const files = entries.map((e, i) => ({
    name: e.name,
    isLower: e.name === "Material_lower_body" ? "1" : "0",
    inPath: join(tmpdir(), `vrm-cloth-in-${i}-${tag}.jpg`),
    nrmPath: join(tmpdir(), `vrm-cloth-nrm-${i}-${tag}.png`),
    mrPath: join(tmpdir(), `vrm-cloth-mr-${i}-${tag}.png`),
  }))
  for (let i = 0; i < entries.length; i++) writeFileSync(files[i].inPath, entries[i].jpgBuf)
  const manifest = files.map(f => `${f.inPath}|${f.nrmPath}|${f.mrPath}|${f.isLower}`).join(";")
  const psScript = `
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
$cs = @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class VrmClothPbr {
    private static float Clamp01(float x) { return x < 0f ? 0f : (x > 1f ? 1f : x); }
    private static byte ClampByte(float x) { return x < 0f ? (byte)0 : (x > 255f ? (byte)255 : (byte)Math.Round(x)); }

    public static void Build(string inPath, string nrmOut, string mrOut, bool isLower) {
        const int S = 1024;
        byte[] srcPix;
        int stride;
        using (Bitmap orig = new Bitmap(inPath))
        using (Bitmap bmp = new Bitmap(S, S, PixelFormat.Format24bppRgb)) {
            using (Graphics g = Graphics.FromImage(bmp)) {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                g.DrawImage(orig, 0, 0, S, S);
            }
            BitmapData bd = bmp.LockBits(new Rectangle(0, 0, S, S), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            stride = bd.Stride;
            srcPix = new byte[Math.Abs(stride) * S];
            Marshal.Copy(bd.Scan0, srcPix, 0, srcPix.Length);
            bmp.UnlockBits(bd);
        }

        float[] luma = new float[S * S];
        float[] metal = new float[S * S];
        float[] rough = new float[S * S];
        float[] clothMask = new float[S * S];

        for (int y = 0; y < S; y++) {
            int row = y * stride;
            int idxRow = y * S;
            for (int x = 0; x < S; x++) {
                int off = row + x * 3;
                float b = srcPix[off], g = srcPix[off + 1], r = srcPix[off + 2];
                float lum = (0.299f * r + 0.587f * g + 0.114f * b) / 255f;
                float mx = Math.Max(r, Math.Max(g, b));
                float mn = Math.Min(r, Math.Min(g, b));
                float sat = mx > 1f ? (mx - mn) / mx : 0f;
                int p = idxRow + x;
                luma[p] = lum;

                // Classify material zones smoothly: gold embroidery/buttons, cyan gem, navy velvet-satin, white cotton/lace, leather shoes.
                float goldMask = Clamp01((r - 120f) / 40f) * Clamp01((g - 85f) / 40f) * Clamp01(((r - b) - 28f) / 28f) * Clamp01(((g - b) - 14f) / 24f);
                float cyanGem = (!isLower) ? (Clamp01((g - 150f) / 40f) * Clamp01((b - 185f) / 40f) * Clamp01(((b - r) - 70f) / 50f)) : 0f;
                float metMask = Math.Max(goldMask, cyanGem * 0.85f);
                float navyMask = Clamp01(((b - r) - 10f) / 22f) * Clamp01((0.50f - lum) / 0.20f) * (1f - metMask);
                float whiteMask = Clamp01((lum - 0.62f) / 0.18f) * Clamp01((0.28f - sat) / 0.14f) * (1f - metMask);
                float shoeMask = isLower ? (Clamp01((0.26f - lum) / 0.14f) * (1f - metMask)) : 0f;

                float m = 0.0f;
                float ro = 0.68f;
                // Blend navy satin-velvet
                m = m * (1f - navyMask) + 0.07f * navyMask;
                ro = ro * (1f - navyMask) + 0.56f * navyMask;
                // Blend white plush cotton / scalloped lace
                m = m * (1f - whiteMask) + 0.0f * whiteMask;
                ro = ro * (1f - whiteMask) + 0.83f * whiteMask;
                // Blend dark glossy shoes/straps on lower_body
                if (shoeMask > 0f) {
                    m = m * (1f - shoeMask) + 0.06f * shoeMask;
                    ro = ro * (1f - shoeMask) + 0.40f * shoeMask;
                }
                // Blend metallic gold trim / brass buttons / cyan neck gem
                m = m * (1f - metMask) + 0.80f * metMask;
                ro = ro * (1f - metMask) + 0.26f * metMask;

                // Ultra-fine 2x2 plain linen/satin weave on cloth zones (suppressed on metal & shoes).
                float weave2 = (((x + y) & 1) == 0) ? 1f : -1f;
                float weaveStrength = Clamp01((navyMask * 1.0f + whiteMask * 0.65f + (1f - navyMask - whiteMask) * 0.40f) * (1f - metMask) * (1f - shoeMask));
                clothMask[p] = weaveStrength;
                ro = Clamp01(ro + weaveStrength * (weave2 * 0.009f));
                metal[p] = Clamp01(m);
                rough[p] = ro;
            }
        }

        // Build height field: high-pass artwork relief (embroidery, lace edges, seams, buttons) + diagonal twill micro-weave.
        float[] avg = new float[S * S];
        float[] tmp = new float[S * S];
        const int R = 3;
        for (int y = 0; y < S; y++) {
            int row = y * S;
            for (int x = 0; x < S; x++) {
                float sum = 0f;
                for (int k = -R; k <= R; k++) {
                    int xx = x + k;
                    if (xx < 0) xx = 0; else if (xx >= S) xx = S - 1;
                    sum += luma[row + xx];
                }
                tmp[row + x] = sum / (2 * R + 1);
            }
        }
        for (int y = 0; y < S; y++) {
            int row = y * S;
            for (int x = 0; x < S; x++) {
                float sum = 0f;
                for (int k = -R; k <= R; k++) {
                    int yy = y + k;
                    if (yy < 0) yy = 0; else if (yy >= S) yy = S - 1;
                    sum += tmp[yy * S + x];
                }
                avg[row + x] = sum / (2 * R + 1);
            }
        }

        float[] hgt = new float[S * S];
        for (int y = 0; y < S; y++) {
            int row = y * S;
            for (int x = 0; x < S; x++) {
                int p = row + x;
                float hp = (luma[p] - avg[p]) * 1.15f;
                float metBoost = 1f + metal[p] * 0.65f;
                float weave2 = (((x + y) & 1) == 0) ? 1f : -1f;
                float weave = weave2 * 0.011f * clothMask[p];
                hgt[p] = hp * metBoost + weave;
            }
        }

        using (Bitmap nrmBmp = new Bitmap(S, S, PixelFormat.Format24bppRgb))
        using (Bitmap mrBmp = new Bitmap(S, S, PixelFormat.Format24bppRgb)) {
            BitmapData nbd = nrmBmp.LockBits(new Rectangle(0, 0, S, S), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb);
            BitmapData mbd = mrBmp.LockBits(new Rectangle(0, 0, S, S), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb);
            int ns = nbd.Stride, ms = mbd.Stride;
            byte[] npix = new byte[Math.Abs(ns) * S];
            byte[] mpix = new byte[Math.Abs(ms) * S];
            const float STRENGTH = 2.6f;

            for (int y = 0; y < S; y++) {
                int ym = y > 0 ? y - 1 : 0;
                int yp = y < S - 1 ? y + 1 : S - 1;
                int nRow = y * ns, mRow = y * ms;
                for (int x = 0; x < S; x++) {
                    int xm = x > 0 ? x - 1 : 0;
                    int xp = x < S - 1 ? x + 1 : S - 1;
                    // Sobel gradient on height field
                    float tl = hgt[ym * S + xm], tc = hgt[ym * S + x], tr = hgt[ym * S + xp];
                    float ml = hgt[y * S + xm],                        mr = hgt[y * S + xp];
                    float bl = hgt[yp * S + xm], bc = hgt[yp * S + x], br = hgt[yp * S + xp];
                    float gx = ((tr + 2f * mr + br) - (tl + 2f * ml + bl)) * 0.25f;
                    float gy = ((bl + 2f * bc + br) - (tl + 2f * tc + tr)) * 0.25f;
                    float nx = -gx * STRENGTH;
                    float ny =  gy * STRENGTH;
                    float nz = 1.0f;
                    float inv = 1f / (float)Math.Sqrt(nx * nx + ny * ny + nz * nz);
                    int no = nRow + x * 3;
                    npix[no]     = ClampByte((nz * inv * 0.5f + 0.5f) * 255f); // B = Z
                    npix[no + 1] = ClampByte((ny * inv * 0.5f + 0.5f) * 255f); // G = Y
                    npix[no + 2] = ClampByte((nx * inv * 0.5f + 0.5f) * 255f); // R = X

                    int p = y * S + x;
                    int mo = mRow + x * 3;
                    mpix[mo]     = ClampByte(metal[p] * 255f); // B = Metallic
                    mpix[mo + 1] = ClampByte(rough[p] * 255f); // G = Roughness
                    mpix[mo + 2] = 255;                        // R = AO=1
                }
            }
            Marshal.Copy(npix, 0, nbd.Scan0, npix.Length);
            Marshal.Copy(mpix, 0, mbd.Scan0, mpix.Length);
            nrmBmp.UnlockBits(nbd);
            mrBmp.UnlockBits(mbd);
            nrmBmp.Save(nrmOut, ImageFormat.Png);
            mrBmp.Save(mrOut, ImageFormat.Png);
        }
    }
}
'@
Add-Type -TypeDefinition $cs -ReferencedAssemblies System.Drawing
foreach ($line in ($env:VRM_CLOTH_JOBS -split ";")) {
    $parts = $line.Trim().Split('|')
    if ($parts.Length -eq 4) {
        [VrmClothPbr]::Build($parts[0], $parts[1], $parts[2], $parts[3] -eq "1")
    }
}
`
  try {
    execFileSync("powershell", ["-NoProfile", "-Command", psScript], {
      env: { ...process.env, VRM_CLOTH_JOBS: manifest },
      stdio: ["ignore", "ignore", "pipe"],
    })
    const out = new Map()
    for (const f of files) {
      out.set(f.name, { normalPng: readFileSync(f.nrmPath), mrPng: readFileSync(f.mrPath) })
    }
    return out
  } finally {
    for (const f of files) {
      for (const p of [f.inPath, f.nrmPath, f.mrPath]) {
        try { unlinkSync(p) } catch {}
      }
    }
  }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    t[i] = c >>> 0
  }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0)
  const tag = Buffer.from(type, "ascii")
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0)
  return Buffer.concat([len, tag, data, crc])
}
function roughnessPng(size, sample) {
  const raw = Buffer.alloc(size * (1 + size * 3))
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    raw[y * (1 + size * 3) + 2 + x * 3] = Math.round(255 * sample(x, y))
  }
  return rgbPng(size, size, raw)
}

export function buildLegBriefsPng() {
  const W = 1024, H = 1024
  const stride = W * 3 + 1
  const raw = Buffer.alloc(H * stride)
  const clamp = v => v < 0 ? 0 : v > 255 ? 255 : Math.round(v)
  const mix = (a, b, t) => a + (b - a) * t
  for (let py = 0; py < H; py++) {
    const rowOff = py * stride
    raw[rowOff] = 0
    const y = 1.04 * (1 - py / (H - 1))
    for (let px = 0; px < W; px++) {
      const isFront = px < 512
      const u = px / (W - 1)
      const uHalf = isFront ? (u - 0.02) / 0.46 : (u - 0.52) / 0.46
      const ax = Math.max(0, Math.min(1, uHalf)) * 0.165

      let r = 237, g = 201, b = 198
      const yBriefEdge = (isFront
        ? 0.815 + 0.115 * smooth(0.012, 0.140, ax)
        : 0.832 + 0.068 * smooth(0.018, 0.140, ax))
        + 0.003 * Math.sin(ax * 520)

      // Cuff sits 10 cm above the bind-pose knee, clear of the bending zone.
      const belowCuff = .666 - y
      if (belowCuff >= 0) {
        const rib = Math.sin(ax * 620) * 2
        const sideShade = -10 * smooth(0.06, 0.15, ax)
        const cuff = 1 - smooth(.030, .032, belowCuff)
        const cuffRib = cuff * (3 + 4 * Math.sin(ax * 1180))
        const cuffEdge = -18 * (1 - smooth(.001, .003, Math.abs(belowCuff - .028)))
        const topRim = -24 * (1 - smooth(.002, .005, belowCuff))
        const ankleSoft = -5 * (1 - smooth(0.08, 0.22, y))
        const d = rib + sideShade + cuffRib + cuffEdge + topRim + ankleSoft
        r = 246 + d
        g = 249 + d
        b = 255 + d * 0.6
      } else if (y < yBriefEdge) {
        // Bare anime upper thighs ("绝对领域") matching UpperSkin_MatchedToFace [237,201,198]
        const bandShadow = -12 * (1 - smooth(0, .014, -belowCuff))
        const innerShade = -7 * (1 - smooth(0.0, 0.055, ax))
        const outerShade = -5 * smooth(0.11, 0.16, ax)
        const briefShadow = -10 * smooth(yBriefEdge - 0.018, yBriefEdge, y)
        const d = bandShadow + innerShade + outerShade + briefShadow
        r = 237 + d
        g = 201 + d * 0.96
        b = 198 + d * 0.92
      } else {
        // Pure cotton-white briefs with scalloped leg trim, elastic waistband, and tiny front bow
        const edgeDist = y - yBriefEdge
        const trimShadow = -11 * (1 - smooth(0.0, 0.008, edgeDist))
        const fold = Math.sin(ax * 120) * 2.5 + Math.cos(y * 95) * 1.5
        const centerSeam = isFront && ax < 0.028 ? 3 * (1 - smooth(0.0, 0.028, ax)) : 0
        const sideShade = -8 * smooth(0.08, 0.155, ax)
        const waistBand = y >= 0.972 && y <= 0.996
        const waistRib = waistBand ? Math.sin(ax * 700) * 3.5 - 6 * (1 - smooth(0.972, 0.976, y)) : 0
        const d = trimShadow + fold + centerSeam + sideShade + waistRib
        r = 250 + d
        g = 251 + d
        b = 255 + d * 0.7

        // Mirror the embroidery about the centre with the existing atlas UVs.
        const ink = (R,G,B,a) => { r=mix(r,R,a); g=mix(g,G,a); b=mix(b,B,a) }
        const stroke = (distance,width) => 1-smooth(width-.0006,width+.0006,Math.abs(distance))
        ink(155,184,237,.82*stroke(edgeDist-.003,.0024))
        ink(189,208,250,.94*stroke(edgeDist-.009,.0012))
        ink(166,190,238,.80*stroke(Math.abs(y-.984)-.009,.0017))
        // Small four-point stars and bubbles on alternating rows.
        if (edgeDist>.013 && y<.969 && ax>.032 && ax<.125) {
          const row=Math.round((y-.944)/.026)
          const dx=Math.abs((ax-.04+(row%2)*.013)/.026-Math.round((ax-.04+(row%2)*.013)/.026))*.026
          const dy=Math.abs(y-.944-row*.026)
          if(row%2) ink(150,203,232,.85*stroke(Math.hypot(dx,dy)-.0025,.0011))
          else ink(158,174,231,.94*(1-smooth(.065,.085,Math.sqrt(dx)+Math.sqrt(dy))))
        }
        // Folded periwinkle ribbon and a pearl centre.
        if(isFront && ax<.034 && y>.929 && y<.99){
          const dy=y-.962
          const tail=stroke(ax-.004+dy*.56,.005)*(1-smooth(-.004,0,dy))*smooth(-.030,-.027,dy)
          ink(107,137,208,tail)
          const loop=Math.hypot((ax-.016)/.014,(dy-.26*ax)/.011)
          ink(98,125,195,1-smooth(.96,1.06,loop))
          ink(156,193,247,1-smooth(.72,.88,loop))
          ink(228,242,255,stroke(loop-.62,.09)*smooth(.004,.012,ax))
          const pearl=Math.hypot(ax,dy)
          ink(105,128,204,1-smooth(.006,.007,pearl))
          ink(255,247,224,1-smooth(.004,.005,pearl))
        }
      }

      const pOff = rowOff + 1 + px * 3
      raw[pOff] = clamp(r)
      raw[pOff + 1] = clamp(g)
      raw[pOff + 2] = clamp(b)
    }
  }
  return rgbPng(W, H, raw)
}

export function rgbPng(W, H, raw) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(W, 0)
  ihdr.writeUInt32BE(H, 4)
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 6 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ])
}

const sha256 = data => createHash("sha256").update(data).digest("hex")
const DEG = Math.PI / 180
const TAU = Math.PI * 2

function qNorm([x, y, z, w]) {
  const l = Math.hypot(x, y, z, w) || 1
  return [x / l, y / l, z / l, w / l]
}
function qConj([x, y, z, w]) { return [-x, -y, -z, w] }
function qMul([ax, ay, az, aw], [bx, by, bz, bw]) {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}
function qFromEulerXYZ(rxDeg, ryDeg, rzDeg) {
  const hx = rxDeg * DEG * 0.5, hy = ryDeg * DEG * 0.5, hz = rzDeg * DEG * 0.5
  const cx = Math.cos(hx), sx = Math.sin(hx)
  const cy = Math.cos(hy), sy = Math.sin(hy)
  const cz = Math.cos(hz), sz = Math.sin(hz)
  // Intrinsic XYZ = Rx * Ry * Rz
  return qNorm([
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ])
}
function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x }
function smooth(a, b, x) {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

function stripExt(obj) {
  if (!obj || typeof obj !== "object") return
  if (obj.extensions) {
    for (const k of [
      "VRMC_vrm", "VRMC_springBone", "VRMC_node_constraint",
      "VRMC_materials_mtoon", "KHR_materials_emissive_strength", "KHR_materials_unlit",
    ]) delete obj.extensions[k]
    if (!Object.keys(obj.extensions).length) delete obj.extensions
  }
}

export function prepareVrmWhale({
  inputPath = "build/portraits/DeepSeek-chan.vrm",
  sculpt = null,
  irisPalette = irisColor,
  hairFinish = null,
  desktop = false,
  outPath = desktop ? "build/portraits/whale-desktop.glb" : "app/src/main/assets/whale-portrait.glb",
  mobilePath = "app/src/main/assets/whale-portrait.glb",
  hashPath = desktop ? "build/portraits/whale-desktop.glb.sha256" : null,
} = {}) {
  const src = readFileSync(inputPath)
  if (src.toString("ascii", 0, 4) !== "glTF") throw Error("Invalid VRM/GLB magic: " + inputPath)
  const jsonLen = src.readUInt32LE(12)
  const doc = JSON.parse(src.subarray(20, 20 + jsonLen).toString("utf8"))
  const binStart = 20 + jsonLen + 8
  const origBin = src.subarray(binStart, binStart + doc.buffers[0].byteLength)

  const vrm = doc.extensions?.VRMC_vrm
  if (!vrm?.humanoid?.humanBones) throw Error("Missing VRMC_vrm humanoid definition")
  const hb = vrm.humanoid.humanBones
  const byName = name => doc.nodes.findIndex(n => n.name === name)
  const boneIdx = key => hb[key]?.node ?? -1

  // Walk parent tree to compute bind-pose world quaternions.
  const parent = new Int32Array(doc.nodes.length).fill(-1)
  doc.nodes.forEach((n, i) => (n.children || []).forEach(c => { parent[c] = i }))
  const localRestQ = doc.nodes.map(n => qNorm(n.rotation || [0, 0, 0, 1]))
  const localRestT = doc.nodes.map(n => n.translation ? [...n.translation] : [0, 0, 0])
  const worldRestQ = new Array(doc.nodes.length)
  const getWorldQ = i => {
    if (worldRestQ[i]) return worldRestQ[i]
    const p = parent[i]
    worldRestQ[i] = p >= 0 ? qNorm(qMul(getWorldQ(p), localRestQ[i])) : localRestQ[i]
    return worldRestQ[i]
  }
  for (let i = 0; i < doc.nodes.length; i++) getWorldQ(i)

  // Convert a desired world-space delta EulerXYZ (degrees) into a local node rotation quaternion.
  function worldRot(nodeIdx, rx, ry, rz) {
    if (nodeIdx < 0) return [0, 0, 0, 1]
    return bindRotation(nodeIdx, qFromEulerXYZ(rx, ry, rz))
  }
  function bindRotation(nodeIdx, rW) {
    const qW = worldRestQ[nodeIdx]
    const qLocalDelta = qMul(qMul(qConj(qW), rW), qW)
    return qNorm(qMul(localRestQ[nodeIdx], qLocalDelta))
  }

  // Convert a desired world-space translation delta into a local node translation.
  function worldTrans(nodeIdx, dx, dy, dz) {
    if (nodeIdx < 0) return [0, 0, 0]
    const p = parent[nodeIdx]
    let d = [dx, dy, dz]
    if (p >= 0) {
      const qInv = qConj(worldRestQ[p])
      const [rx, ry, rz] = qMul(qMul(qInv, [dx, dy, dz, 0]), worldRestQ[p])
      d = [rx, ry, rz]
    }
    const r = localRestT[nodeIdx]
    return [r[0] + d[0], r[1] + d[1], r[2] + d[2]]
  }

  // Identify Head mesh node and morph target names.
  const headMeshNode = doc.nodes.findIndex(n => n.mesh !== undefined && doc.meshes[n.mesh]?.extras?.targetNames?.includes("EA_blink"))
  if (headMeshNode < 0) throw Error("Could not find Head mesh node with EA_blink morph target")
  const targetNames = doc.meshes[doc.nodes[headMeshNode].mesh].extras.targetNames
  const targetIdx = Object.fromEntries(targetNames.map((n, i) => [n, i]))
  const nTargets = targetNames.length

  // Exact humanoid bone indices
  const B = {
    hips: boneIdx("hips"), spine: boneIdx("spine"), chest: boneIdx("chest"),
    neck: boneIdx("neck"), head: boneIdx("head"),
    eyeL: boneIdx("leftEye"), eyeR: boneIdx("rightEye"),
    shL: boneIdx("leftShoulder"), shR: boneIdx("rightShoulder"),
    uArmL: boneIdx("leftUpperArm"), uArmR: boneIdx("rightUpperArm"),
    lArmL: boneIdx("leftLowerArm"), lArmR: boneIdx("rightLowerArm"),
    handL: boneIdx("leftHand"), handR: boneIdx("rightHand"),
    uLegL: boneIdx("leftUpperLeg"), uLegR: boneIdx("rightUpperLeg"),
    lLegL: boneIdx("leftLowerLeg"), lLegR: boneIdx("rightLowerLeg"),
    footL: boneIdx("leftFoot"), footR: boneIdx("rightFoot"),
    toeL: boneIdx("leftToes"), toeR: boneIdx("rightToes"),
  }
  const fingerCurlBones = {
    L: ["Index", "Middle", "Ring", "Little"].flatMap(f => [
      boneIdx(`left${f}Proximal`), boneIdx(`left${f}Intermediate`), boneIdx(`left${f}Distal`),
    ]).filter(i => i >= 0),
    R: ["Index", "Middle", "Ring", "Little"].flatMap(f => [
      boneIdx(`right${f}Proximal`), boneIdx(`right${f}Intermediate`), boneIdx(`right${f}Distal`),
    ]).filter(i => i >= 0),
  }
  const thumbBones = {
    L: [boneIdx("leftThumbMetacarpal"), boneIdx("leftThumbProximal"), boneIdx("leftThumbDistal")].filter(i => i >= 0),
    R: [boneIdx("rightThumbMetacarpal"), boneIdx("rightThumbProximal"), boneIdx("rightThumbDistal")].filter(i => i >= 0),
  }
  const handBoneMap = {
    L: Object.fromEntries(["thumb","index","middle","ring","little"].flatMap(f =>
      ["proximal","intermediate","distal"].map(s => [`${f}_${s}`, byName(`${f}_${s}.L`)]))),
    R: Object.fromEntries(["thumb","index","middle","ring","little"].flatMap(f =>
      ["proximal","intermediate","distal"].map(s => [`${f}_${s}`, byName(`${f}_${s}.R`)]))),
  }
  // The source T-pose is asymmetric. Measure each link from the actual rig.
  function bindLink(node) {
    const q = worldRestQ[parent[node]]
    return qMul(qMul(q, [...localRestT[node], 0]), qConj(q)).slice(0, 3)
  }
  const arms = [
    [1, B.uArmL, B.lArmL, B.handL], [-1, B.uArmR, B.lArmR, B.handR],
  ]
  const legLinks = {
    hipL: bindLink(B.uLegL), thighL: bindLink(B.lLegL), shinL: bindLink(B.footL),
    hipR: bindLink(B.uLegR), thighR: bindLink(B.lLegR), shinR: bindLink(B.footR),
  }
  const lap = new Map()
  for (const [side, upper, lower, hand] of arms) {
    const chain = solveLapArm(side, bindLink(lower), bindLink(hand), Boolean(sculpt))
    for (const [i, node] of [upper, lower, hand].entries()) lap.set(node, bindRotation(node, chain[i]))
  }
  const skirtFoldFront = [
    "DS_skirtFold_C_UpperR", "DS_skirtFold_L_Upper", "DS_skirtFold_R_Upper",
  ].map(byName).filter(i => i >= 0)
  const skirtFoldLower = [
    "DS_skirtFold_C_LowerR", "DS_skirtFold_L_Lower", "DS_skirtFold_R_Lower",
  ].map(byName).filter(i => i >= 0)
  const skirtSideL = [1, 2, 3, 4].map(k => byName(`DS_skirt_1_0${k}`)).filter(i => i >= 0)
  const skirtSideR = [1, 2, 3, 4].map(k => byName(`DS_skirt_5_0${k}`)).filter(i => i >= 0)
  const skirtFrontL = [1, 2, 3, 4].map(k => byName(`DS_skirt_8_0${k}`)).filter(i => i >= 0)
  const skirtFrontR = [1, 2, 3, 4].map(k => byName(`DS_skirt_6_0${k}`)).filter(i => i >= 0)
  const skirtBackL = [1, 2, 3, 4].map(k => byName(`DS_skirt_2_0${k}`)).filter(i => i >= 0)
  const skirtBackC = [1, 2, 3, 4].map(k => byName(`DS_skirt_3_0${k}`)).filter(i => i >= 0)
  const skirtBackR = [1, 2, 3, 4].map(k => byName(`DS_skirt_4_0${k}`)).filter(i => i >= 0)
  const skirtSideFront = ["DS_skirt_6_01", "DS_skirt_8_01"].map(byName).filter(i => i >= 0)
  const skirtFront = ["DS_skirt_7_01", ...skirtSideFront, ...skirtFoldFront].map(v => typeof v === "string" ? byName(v) : v).filter(i => i >= 0)
  const skirtBack = ["DS_skirt_3_01", "DS_skirt_2_01", "DS_skirt_4_01"].map(byName).filter(i => i >= 0)
  const skirtLeft = [byName("DS_skirt_1_01")].filter(i => i >= 0)
  const skirtRight = [byName("DS_skirt_5_01")].filter(i => i >= 0)
  const skirtAll = [
    ...skirtFront, ...skirtFoldLower,
    ...skirtSideL, ...skirtSideR,
    ...skirtFrontL, ...skirtFrontR,
    ...skirtBackL, ...skirtBackC, ...skirtBackR,
  ]
  const tailBones = [1, 2, 3, 4, 5].map(k => byName(`DS_whale_tail_0${k}`)).filter(i => i >= 0)
  const ahogeBones = [1, 2, 3, 4].map(k => byName(`DS_ahoge_0${k}`)).filter(i => i >= 0)
  const ribbonBones = [
    "DS_ribbon_tail_L_01", "DS_ribbon_tail_L_02", "DS_ribbon_tail_R_01", "DS_ribbon_tail_R_02",
  ].map(byName).filter(i => i >= 0)

  // Clean VRM extensions & normalize materials for PICO OS 6.3.3 & Three.js PBR.
  stripExt(doc)
  delete doc.extensionsRequired
  if (doc.extensionsUsed) {
    const drop = new Set([
      "VRMC_vrm", "VRMC_springBone", "VRMC_node_constraint",
      "VRMC_materials_mtoon", "KHR_materials_emissive_strength", "KHR_materials_unlit",
    ])
    doc.extensionsUsed = doc.extensionsUsed.filter(x => !drop.has(x))
    if (!doc.extensionsUsed.length) delete doc.extensionsUsed
  }
  for (const n of doc.nodes) stripExt(n)
  // Trilinear minification uses the projected texel footprint of each eye.
  for (const sampler of doc.samplers) sampler.minFilter = 9987
  doc.extensionsUsed = [...new Set([...(doc.extensionsUsed || []), "KHR_materials_anisotropy", "KHR_materials_sheen"])]
  const CLOTH_MATS = new Set(["Material_upper_body", "Material_lower_body", "Material_accessories"])
  for (const m of doc.materials || []) {
    stripExt(m)
    m.doubleSided = true
    const pbr = (m.pbrMetallicRoughness ||= {})
    pbr.metallicFactor = 0
    pbr.roughnessFactor = 1
    if (m.name === "Material_hair") {
      pbr.roughnessFactor = .54
      m.extensions = { KHR_materials_anisotropy: { anisotropyStrength: .58, anisotropyRotation: 1.5708 } }
    }
    // A warm reflected fill keeps the open smile from reading as a dark hole.
    if (m.name === "DeepSeek_Mouth_Inner") pbr.baseColorFactor = [.67,.175,.20,1]
    if (m.name === "Material_skin_unified") pbr.roughnessFactor = .8
    if (CLOTH_MATS.has(m.name)) {
      m.extensions = { KHR_materials_sheen: { sheenColorFactor: [.085,.095,.14], sheenRoughnessFactor: .74 } }
    }
    const base = pbr.baseColorFactor ? [...pbr.baseColorFactor] : [1, 1, 1, 1]
    if (!desktop) {
      // Give cloth materials stronger PBR lighting (76/24) so normal-mapped embroidery,
      // twill weave & metallic gold trim read richly without crushing navy folds to black.
      const isCloth = CLOTH_MATS.has(m.name)
      const litW = isCloth ? .76 : ["Material_head.001", "DeepSeek_Mouth_LipSkin"].includes(m.name) ? .32 : m.name === "Material_hair" ? .62 : .42
      const emW = 1 - litW
      if (pbr.baseColorTexture) {
        const texIdx = pbr.baseColorTexture.index
        pbr.baseColorFactor = [base[0] * litW, base[1] * litW, base[2] * litW, base[3] ?? 1]
        m.emissiveTexture = { index: texIdx }
        m.emissiveFactor = [base[0] * emW, base[1] * emW, base[2] * emW]
      } else {
        pbr.baseColorFactor = [base[0] * litW, base[1] * litW, base[2] * litW, base[3] ?? 1]
        m.emissiveFactor = [base[0] * emW, base[1] * emW, base[2] * emW]
      }
    } else {
      pbr.baseColorFactor = base
      delete m.emissiveTexture
      delete m.emissiveFactor
    }
  }

  doc.asset.copyright = "上善无形 / ZipZipPipe / ニケ (tegnike/deepseek-chan-vrm) / CC BY-NC-SA 4.0"
  doc.asset.extras = {
    source: "https://github.com/tegnike/deepseek-chan-vrm",
    change: "clean PBR material normalization, classic periwinkle hair palette, relaxed pose, 44 body clips and 4 facial control layers",
    vrm: true,
    format: "vrm-1.0",
    headFlippedY: true,
    skirtFrontChains: [
      "DS_skirtFold_C_UpperR", "DS_skirtFold_C_LowerR",
      "DS_skirtFold_L_Upper", "DS_skirtFold_L_Lower",
      "DS_skirtFold_R_Upper", "DS_skirtFold_R_Lower",
      "DS_skirt_6_01", "DS_skirt_8_01",
    ],
    skirtSideChains: ["DS_skirt_1_01", "DS_skirt_5_01"],
  }

  // Binary appender (keeps original VRM buffer bytes untouched and 4-byte aligned).
  const chunks = [origBin]
  let offset = origBin.length
  if (offset & 3) {
    const pad = Buffer.alloc(4 - (offset & 3))
    chunks.push(pad)
    offset += pad.length
  }
  function appendAccessor(data, type, componentType = 5126, includeMinMax = false) {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    const padLen = (-bytes.length) & 3
    const bvIdx = doc.bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: bytes.length,
    }) - 1
    chunks.push(bytes)
    offset += bytes.length
    if (padLen) {
      chunks.push(Buffer.alloc(padLen))
      offset += padLen
    }
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type]
    const acc = {
      bufferView: bvIdx,
      componentType,
      count: data.length / width,
      type,
    }
    if (includeMinMax) {
      const min = new Array(width).fill(Infinity)
      const max = new Array(width).fill(-Infinity)
      for (let i = 0; i < data.length; i += width) {
        for (let k = 0; k < width; k++) {
          const v = data[i + k]
          if (v < min[k]) min[k] = v
          if (v > max[k]) max[k] = v
        }
      }
      acc.min = min
      acc.max = max
    }
    return doc.accessors.push(acc) - 1
  }
  function appendBytes(bytes, mimeType, name = "WhaleStockingsBriefs") {
    const padLen = (-bytes.length) & 3
    const bvIdx = doc.bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: bytes.length,
    }) - 1
    chunks.push(bytes)
    offset += bytes.length
    if (padLen) {
      chunks.push(Buffer.alloc(padLen))
      offset += padLen
    }
    return doc.images.push({ bufferView: bvIdx, mimeType, name }) - 1
  }

  function roughTexture(name, size, sample) {
    const source = appendBytes(roughnessPng(size, sample), "image/png", name)
    return { index: doc.textures.push({ sampler: 0, source }) - 1 }
  }
  function colors(bytes) {
    const id = appendAccessor(new Uint8Array(bytes), "VEC4", 5121)
    doc.accessors[id].normalized = true
    return id
  }

  // Synthesize 1:1 UV cloth PBR normal + metallicRoughness maps (no KHR_texture_transform).
  {
    const jobs = []
    for (const matName of ["Material_upper_body", "Material_lower_body", "Material_accessories"]) {
      const m = (doc.materials || []).find(x => x.name === matName)
      const texIdx = m?.pbrMetallicRoughness?.baseColorTexture?.index
      const img = texIdx !== undefined ? doc.images[doc.textures[texIdx].source] : null
      if (!img) continue
      const bv = doc.bufferViews[img.bufferView]
      const jpgBuf = origBin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)
      jobs.push({ name: matName, mat: m, jpgBuf })
    }
    if (jobs.length) {
      const pbrMaps = buildClothPbrMaps(jobs)
      for (const job of jobs) {
        const maps = pbrMaps.get(job.name)
        if (!maps) continue
        const nrmImg = appendBytes(maps.normalPng, "image/png", `${job.name}_normal`)
        const mrImg = appendBytes(maps.mrPng, "image/png", `${job.name}_mr`)
        const nrmTex = doc.textures.push({ sampler: 0, source: nrmImg }) - 1
        const mrTex = doc.textures.push({ sampler: 0, source: mrImg }) - 1
        job.mat.normalTexture = { index: nrmTex, scale: 0.82 }
        job.mat.pbrMetallicRoughness.metallicRoughnessTexture = { index: mrTex }
        job.mat.pbrMetallicRoughness.metallicFactor = 1.0
        job.mat.pbrMetallicRoughness.roughnessFactor = 1.0
      }
      console.log(`VRM cloth PBR maps attached: ${jobs.map(j => j.name).join(", ")}`)
    }
  }

  // Recolor Material_hair texture to match classic Tripo periwinkle-indigo palette
  {
    const hairMat = (doc.materials || []).find(m => m.name === "Material_hair")
    const hairTexIdx = hairMat?.pbrMetallicRoughness?.baseColorTexture?.index
    const hairImg = hairTexIdx !== undefined ? doc.images[doc.textures[hairTexIdx].source] : null
    if (hairImg) {
      const bv = doc.bufferViews[hairImg.bufferView]
      const origJpg = origBin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)
      const gradedJpg = recolorHairJpeg(origJpg)
      const padLen = (-gradedJpg.length) & 3
      const newBvIdx = doc.bufferViews.push({
        buffer: 0,
        byteOffset: offset,
        byteLength: gradedJpg.length,
      }) - 1
      chunks.push(gradedJpg)
      offset += gradedJpg.length
      if (padLen) {
        chunks.push(Buffer.alloc(padLen))
        offset += padLen
      }
      hairImg.bufferView = newBvIdx
    }
  }
  function readAcc(accIdx) {
    const a = doc.accessors[accIdx]
    const bv = doc.bufferViews[a.bufferView]
    const off = (bv.byteOffset || 0) + (a.byteOffset || 0)
    const w = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type]
    const Ctor = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType]
    const out = new Ctor(a.count * w)
    const byteLen = out.byteLength
    Buffer.from(origBin.buffer, origBin.byteOffset + off, byteLen).copy(Buffer.from(out.buffer))
    return { data: out, width: w, componentType: a.componentType, count: a.count }
  }

  // Bake only local folds: separate garment pieces avoid freezing a hand
  // shadow on the dress when the arms move away.
  for (const mesh of doc.meshes) for (const prim of mesh.primitives) {
    const material = doc.materials[prim.material]
    if (!CLOTH_MATS.has(material.name) || doc.accessors[prim.indices].count < 6000) continue
    const attr = prim.attributes
    const pos = readAcc(attr.POSITION).data
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] /= 2
      pos[i+1] /= 2
      pos[i+2] = (pos[i+2] - .26) / 2
    }
    const normals = readAcc(attr.NORMAL).data
    const tint = portraitShading(pos, normals, readAcc(prim.indices).data)
    for (let i = 0; i < tint.length; i += 4) {
      // Shade the turned-under edge of the lace, leaving outward faces bright.
      const k = i / 4 * 3 + 1
      const lining = material.name === "Material_lower_body" && pos[k] > .08 && pos[k] < .15
        ? 44 * smooth(.2, .85, -normals[k]) : 0
      const shadow = 255 - tint[i] + lining
      tint[i] = Math.round(255 - .42 * shadow)
      tint[i+1] = Math.round(255 - .39 * shadow)
      tint[i+2] = Math.round(255 - .31 * shadow)
    }
    attr.COLOR_0 = colors(tint)
  }

  const locks = doc.meshes.flatMap(m=>m.primitives)
    .filter(p=>doc.materials[p.material].name==="Material_hair")
    .map(p=>({pos:readAcc(p.attributes.POSITION).data,indices:readAcc(p.indices).data}))
  const occlusion = hairOcclusion(locks)

  // Keep the roots on the head, but let the ends of long locks hang
  // against the back instead of swinging rigidly through the forearms.
  const chestIndex = doc.skins[0].joints.indexOf(B.chest)
  if (chestIndex < 0) throw Error("VRM chest joint missing")
  for (const mesh of doc.meshes) for (const prim of mesh.primitives) {
    if (doc.materials[prim.material].name !== "Material_hair") continue
    const a = prim.attributes
    const { data: pos, count } = readAcc(a.POSITION)
    const normals = readAcc(a.NORMAL).data
    const shade = new Uint8Array(count*4)
    for (let i=0;i<count;i++){
      const k=3*i,x=pos[k],y=pos[k+1],z=pos[k+2]
      const ao=occlusion(x,y,z,normals[k],normals[k+1],normals[k+2])
      const tip=1-smooth(1.04,1.43,y)
      shade.set([(255-76*tip)*(1-.44*ao),255*(1-.39*ao),255*(1-.26*ao),255],4*i)
    }
    a.COLOR_0=colors(shade)
    const { data: joints, componentType } = readAcc(a.JOINTS_0)
    const { data: weights } = readAcc(a.WEIGHTS_0)
    let changed = false
    for (let i = 0; i < count; i++) {
      const anchor = .94 * (1 - smooth(1.15, 1.47, pos[i * 3 + 1]))
      if (!anchor) continue
      changed = true
      const offset = 4 * i
      let slot = offset
      for (let j = offset + 1; j < offset + 4; j++) {
        if (weights[j] < weights[slot]) slot = j
      }
      const scale = (1 - anchor) / (1 - weights[slot])
      for (let j = offset; j < offset + 4; j++) weights[j] *= scale
      joints[slot] = chestIndex
      weights[slot] = anchor
    }
    if (changed) {
      a.JOINTS_0 = appendAccessor(joints, "VEC4", componentType)
      a.WEIGHTS_0 = appendAccessor(weights, "VEC4")
    }
  }

  // Split M0.P1 into Shoes (Material_lower_body) + Legs/Briefs (WhaleStockingsBriefs)
  {
    const p1 = doc.meshes[0].primitives[1]
    const posA = readAcc(p1.attributes.POSITION)
    const nrmA = readAcc(p1.attributes.NORMAL)
    const jntA = readAcc(p1.attributes.JOINTS_0)
    const wgtA = readAcc(p1.attributes.WEIGHTS_0)
    const idxA = readAcc(p1.indices)
    const nV = posA.count

    const uf = Int32Array.from({ length: nV }, (_, i) => i)
    const find = x => uf[x] === x ? x : (uf[x] = find(uf[x]))
    const union = (a, b) => { a = find(a); b = find(b); if (a !== b) uf[a] = b }
    for (let i = 0; i < idxA.data.length; i += 3) {
      union(idxA.data[i], idxA.data[i + 1])
      union(idxA.data[i + 1], idxA.data[i + 2])
    }
    const compMaxY = new Map()
    const compMinY = new Map()
    for (let v = 0; v < nV; v++) {
      const r = find(v), vy = posA.data[v * 3 + 1]
      if (vy > (compMaxY.get(r) ?? -9)) compMaxY.set(r, vy)
      if (vy < (compMinY.get(r) ?? 9)) compMinY.set(r, vy)
    }
    const legRoots = new Set()
    const pelvisRoots = new Set()
    for (const [r, maxY] of compMaxY) {
      if (maxY > 0.5) legRoots.add(r)
      if ((compMinY.get(r) ?? 0) > 0.80) pelvisRoots.add(r)
    }

    const shoeIndices = []
    const legTris = []
    for (let i = 0; i < idxA.data.length; i += 3) {
      const a = idxA.data[i], b = idxA.data[i + 1], c = idxA.data[i + 2]
      if (legRoots.has(find(a))) legTris.push(a, b, c)
      else shoeIndices.push(a, b, c)
    }
    const ShoeIdxCtor = idxA.componentType === 5125 ? Uint32Array : Uint16Array
    p1.indices = appendAccessor(new ShoeIdxCtor(shoeIndices), "SCALAR", idxA.componentType, true)

    // Duplicate vertices along front/back seam (cz >= 0.268) so UVs never stretch across thighs.
    const vertMap = new Map()
    const outPos = [], outNrm = [], outUv = [], outJnt = [], outWgt = [], outIdx = []
    const addVert = (origV, isFront) => {
      const key = (origV << 1) | (isFront ? 1 : 0)
      let ni = vertMap.get(key)
      if (ni !== undefined) return ni
      ni = outPos.length / 3
      vertMap.set(key, ni)
      let x = posA.data[origV * 3], y = posA.data[origV * 3 + 1], z = posA.data[origV * 3 + 2]
      const nx = nrmA.data[origV * 3], ny = nrmA.data[origV * 3 + 1], nz = nrmA.data[origV * 3 + 2]
      // Ease the upper leg into the fitted waist without moving the knee.
      const taper = smooth(.84,.92,y)
      x *= 1 - .12 * taper
      z = .268 + (z - .268) * (1 - .18 * taper)
      if (pelvisRoots.has(find(origV))) {
        const nl = Math.hypot(nx, ny, nz) || 1
        x += (nx / nl) * 0.0012
        y += (ny / nl) * 0.0012
        z += (nz / nl) * 0.0012
      }
      outPos.push(x, y, z)
      outNrm.push(nx, ny, nz)
      const u = isFront
        ? 0.02 + 0.46 * clamp01(Math.abs(x) / 0.165)
        : 0.52 + 0.46 * clamp01(Math.abs(x) / 0.165)
      const v = clamp01((1.04 - y) / 1.04)
      outUv.push(u, v)
      for (let k = 0; k < 4; k++) {
        outJnt.push(jntA.data[origV * 4 + k])
        outWgt.push(wgtA.data[origV * 4 + k])
      }
      return ni
    }
    for (let i = 0; i < legTris.length; i += 3) {
      const a = legTris[i], b = legTris[i + 1], c = legTris[i + 2]
      const cz = (posA.data[a * 3 + 2] + posA.data[b * 3 + 2] + posA.data[c * 3 + 2]) / 3
      const isFront = cz >= 0.268
      outIdx.push(addVert(a, isFront), addVert(b, isFront), addVert(c, isFront))
    }

    const JntCtor = jntA.componentType === 5123 ? Uint16Array : Uint8Array
    const legPosAcc = appendAccessor(new Float32Array(outPos), "VEC3", 5126, true)
    const legNrmAcc = appendAccessor(new Float32Array(outNrm), "VEC3", 5126, false)
    const legUvAcc = appendAccessor(new Float32Array(outUv), "VEC2", 5126, false)
    const legJntAcc = appendAccessor(new JntCtor(outJnt), "VEC4", jntA.componentType, false)
    const legWgtAcc = appendAccessor(new Float32Array(outWgt), "VEC4", 5126, false)
    const legIdxAcc = appendAccessor(new Uint16Array(outIdx), "SCALAR", 5123, true)

    const imgIdx = appendBytes(buildLegBriefsPng(), "image/png")
    const texIdx = doc.textures.push({ sampler: 0, source: imgIdx }) - 1
    const mat = {
      name: "WhaleStockingsBriefs",
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorTexture: { index: texIdx },
        metallicFactor: 0,
        roughnessFactor: 1,
        metallicRoughnessTexture: roughTexture("KnitFinish", 256, (x, y) => knitRoughness((y + .5)/256, (x + .5)/256)),
        baseColorFactor: desktop ? [1, 1, 1, 1] : [0.58, 0.58, 0.58, 1],
      },
    }
    if (!desktop) {
      mat.emissiveTexture = { index: texIdx }
      mat.emissiveFactor = [0.42, 0.42, 0.42]
    }
    const matIdx = doc.materials.push(mat) - 1
    doc.meshes[0].primitives.push({
      attributes: {
        POSITION: legPosAcc,
        NORMAL: legNrmAcc,
        TEXCOORD_0: legUvAcc,
        JOINTS_0: legJntAcc,
        WEIGHTS_0: legWgtAcc,
      },
      indices: legIdxAcc,
      material: matIdx,
    })
  }

  // Re-skin separated iris & eye-highlight connected components on head mesh to eye.L / eye.R.
  // DeepSeek-chan.vrm declares VRMC_vrm.lookAt.type="expression" and leaves eye.L/eye.R unweighted
  // on head_00001.002.P0, so gazeLevel/gazePitch otherwise rotate empty bones.
  {
    const headMesh = doc.meshes[doc.nodes[headMeshNode].mesh]
    const headPrim = headMesh.primitives[0]
    const headSkin = doc.skins[doc.nodes[headMeshNode].skin]
    const eyeLSkinIdx = headSkin.joints.indexOf(B.eyeL)
    const eyeRSkinIdx = headSkin.joints.indexOf(B.eyeR)
    if (eyeLSkinIdx < 0 || eyeRSkinIdx < 0) {
      throw Error(`eye.L (${eyeLSkinIdx}) or eye.R (${eyeRSkinIdx}) missing from head skin joints`)
    }
    const posA = readAcc(headPrim.attributes.POSITION)
    const idxA = readAcc(headPrim.indices)
    const jntA = readAcc(headPrim.attributes.JOINTS_0)
    const wgtA = readAcc(headPrim.attributes.WEIGHTS_0)
    const blinkAccIdx = headPrim.targets?.[targetIdx["EA_blink"]]?.POSITION
    if (blinkAccIdx === undefined) throw Error("EA_blink POSITION morph target missing on head prim 0")
    const blinkDelta = readAcc(blinkAccIdx)

    const nV = posA.count
    const uf = Int32Array.from({ length: nV }, (_, i) => i)
    const ufFind = i => {
      while (uf[i] !== i) { uf[i] = uf[uf[i]]; i = uf[i] }
      return i
    }
    const ufJoin = (a, b) => {
      const ra = ufFind(a), rb = ufFind(b)
      if (ra !== rb) uf[ra] = rb
    }
    for (let i = 0; i < idxA.data.length; i += 3) {
      ufJoin(idxA.data[i], idxA.data[i + 1])
      ufJoin(idxA.data[i + 1], idxA.data[i + 2])
    }
    const comps = new Map()
    for (let v = 0; v < nV; v++) {
      const r = ufFind(v)
      let list = comps.get(r)
      if (!list) { list = []; comps.set(r, list) }
      list.push(v)
    }

    const JntCtor = jntA.componentType === 5123 ? Uint16Array : Uint8Array
    const newJnt = new JntCtor(jntA.data)
    const newWgt = new Float32Array(wgtA.data)
    const iris = new Set()
    let leftCount = 0, rightCount = 0
    for (const vs of comps.values()) {
      if (vs.length < 10 || vs.length > 150) continue
      let minX = Infinity, maxX = -Infinity
      let minY = Infinity, maxY = -Infinity
      let minZ = Infinity, maxZ = -Infinity
      let minAbsX = Infinity, maxAbsX = -Infinity
      let sumX = 0, blinkMoved = 0
      for (const v of vs) {
        const x = posA.data[v * 3], y = posA.data[v * 3 + 1], z = posA.data[v * 3 + 2]
        const ax = Math.abs(x)
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (ax < minAbsX) minAbsX = ax
        if (ax > maxAbsX) maxAbsX = ax
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        if (z < minZ) minZ = z
        if (z > maxZ) maxZ = z
        sumX += x
        const bx = blinkDelta.data[v * 3], by = blinkDelta.data[v * 3 + 1], bz = blinkDelta.data[v * 3 + 2]
        if (Math.hypot(bx, by, bz) > 1e-4) blinkMoved++
      }
      if (blinkMoved !== 0) continue
      if (minY < 1.480 || maxY > 1.522) continue
      if (minZ < 0.318 || maxZ > 0.335) continue
      if (minAbsX < 0.022 || maxAbsX > 0.060) continue
      if (maxY-minY>.025) for(const v of vs) iris.add(v)
      const isLeft = sumX / vs.length > 0
      const j = isLeft ? eyeLSkinIdx : eyeRSkinIdx
      for (const v of vs) {
        newJnt[v * 4] = j; newJnt[v * 4 + 1] = 0; newJnt[v * 4 + 2] = 0; newJnt[v * 4 + 3] = 0
        newWgt[v * 4] = 1; newWgt[v * 4 + 1] = 0; newWgt[v * 4 + 2] = 0; newWgt[v * 4 + 3] = 0
      }
      if (isLeft) leftCount += vs.length
      else rightCount += vs.length
    }
    if (leftCount < 120 || rightCount < 120) {
      throw Error(`Expected >=120 iris/highlight verts per eye, got L=${leftCount} R=${rightCount}`)
    }
    // The two inner discs follow the eye joints, while the original eyelids
    // and separate glints keep their original UVs and all expression tracks.
    const discs=[...iris],remap=new Map(discs.map((v,i)=>[v,i]))
    const kept=[],triangles=[]
    for(let t=0;t<idxA.data.length;t+=3){
      const tri=idxA.data.subarray(t,t+3)
      if(tri.every(v=>iris.has(v))) triangles.push(...tri.map(v=>remap.get(v)))
      else if(tri.some(v=>iris.has(v))) throw Error("Iris shares a triangle with the face")
      else kept.push(...tri)
    }
    if(discs.length<150||!triangles.length)throw Error("Missing iris discs")
    for(const target of headPrim.targets){
      const delta=readAcc(target.POSITION).data
      if(discs.some(v=>Math.hypot(...delta.subarray(v*3,v*3+3))>.00001))
        throw Error("Iris must retain authored expression motion")
    }
    headPrim.indices=appendAccessor(new idxA.data.constructor(kept),"SCALAR",idxA.componentType,true)
    const eyeSize=256,stride=eyeSize*3+1,pixels=Buffer.alloc(eyeSize*stride)
    for(let y=0;y<eyeSize;y++)for(let x=0;x<eyeSize;x++){
      pixels.set(irisPalette((x+.5-eyeSize/2)/116,(y+.5-eyeSize/2)/116),y*stride+1+x*3)
    }
    const source=appendBytes(rgbPng(eyeSize,eyeSize,pixels),"image/png","WhaleIris")
    const tex={index:doc.textures.push({sampler:0,source})-1}
    const lit=desktop ? .52 : .40
    const material=doc.materials.push({name:"WhaleIris",doubleSided:true,
      pbrMetallicRoughness:{baseColorTexture:tex,baseColorFactor:[lit,lit,lit,1],metallicFactor:0,roughnessFactor:.35},
      emissiveTexture:tex,emissiveFactor:[1-lit,1-lit,1-lit]})-1
    function subset(data,width){
      return new data.constructor(discs.flatMap(v=>Array.from(data.subarray(v*width,v*width+width))))
    }
    const uv=new Float32Array(discs.flatMap(v=>{
      const x=posA.data[3*v],y=posA.data[3*v+1]
      return [.5+(x-Math.sign(x)*.041)*116/(.0135*eyeSize),.5+(1.50126-y)*116/(.0169*eyeSize)]
    }))
    const mesh=doc.meshes.push({name:"WhaleIris",primitives:[{material,
      indices:appendAccessor(new Uint16Array(triangles),"SCALAR",5123,true),
      attributes:{
        POSITION:appendAccessor(subset(posA.data,3),"VEC3",5126,true),
        NORMAL:appendAccessor(subset(readAcc(headPrim.attributes.NORMAL).data,3),"VEC3"),
        TEXCOORD_0:appendAccessor(uv,"VEC2"),
        JOINTS_0:appendAccessor(subset(newJnt,4),"VEC4",jntA.componentType),
        WEIGHTS_0:appendAccessor(subset(newWgt,4),"VEC4")
      }
    }]})-1
    doc.scenes[doc.scene??0].nodes.push(doc.nodes.push({mesh,name:"WhaleIris",skin:0})-1)
    const isEye = i => newJnt[4*i] === eyeLSkinIdx || newJnt[4*i] === eyeRSkinIdx
    const size = 512
    const mask = irisMask(size, readAcc(headPrim.attributes.TEXCOORD_0).data, kept, isEye)
    const face = doc.materials[headPrim.material].pbrMetallicRoughness
    face.metallicRoughnessTexture = roughTexture("IrisGloss", size, (x,y) => mask[y*size+x] ? .28 : .87)
    const tint = new Uint8Array(nV * 4).fill(255)
    for (let i=0; i<nV; i++) {
      const at=i*3
      if (isEye(i)) {
        tint.set([255,228,210,255], i*4)
        continue
      }
      const x=posA.data[at],y=posA.data[at+1],z=posA.data[at+2]
      const rgba=faceTint(x,y,z)
      // Restrict the fringe shadow to the forehead. Avoid the animated lids and mouth.
      if(y>1.505 && z>.285){
        const k=occlusion(x,y,z,0,.3,.95)*smooth(1.505,1.535,y)
        rgba[0]-=Math.round(27*k)
        rgba[1]-=Math.round(56*k)
        rgba[2]-=Math.round(38*k)
      }
      tint.set(rgba,i*4)
    }
    headPrim.attributes.COLOR_0 = colors(tint)
    headPrim.attributes.JOINTS_0 = appendAccessor(newJnt, "VEC4", jntA.componentType, false)
    headPrim.attributes.WEIGHTS_0 = appendAccessor(newWgt, "VEC4", 5126, false)
    console.log(`VRM eye skinning: eye.L (joint ${eyeLSkinIdx})=${leftCount} verts, eye.R (joint ${eyeRSkinIdx})=${rightCount} verts`)
  }

  // Build relaxed standing pose overrides (lower T-pose arms gently to sides + soft finger curl).
  // Remember world axes: +X = left, +Y = up, +Z = forward.
  // Left arm (+X) rotates -Z to hang down; Right arm (-X) rotates +Z to hang down.
  function basePose() {
    const rot = new Map()
    const pos = new Map()
    const morph = new Float32Array(nTargets)
    const addR = (node, rx, ry, rz) => {
      if (node < 0) return
      const prev = rot.get(node) || [0, 0, 0]
      rot.set(node, [prev[0] + rx, prev[1] + ry, prev[2] + rz])
    }
    const setP = (node, dx, dy, dz) => { if (node >= 0) pos.set(node, [dx, dy, dz]) }
    const setM = (name, val) => { const k = targetIdx[name]; if (k !== undefined) morph[k] = clamp01(val) }

    // Gently widen T-pose shoulder span (+1.8 cm/side split across clavicle & upper arm)
    // and relax arms in a natural A-pose so puff sleeves & hands frame the apron cleanly.
    setP(B.shL, 0.008, 0, 0)
    setP(B.shR, -0.008, 0, 0)
    setP(B.uArmL, 0.010, 0, 0)
    setP(B.uArmR, -0.010, 0, 0)
    addR(B.shL, 0, 0, -2)
    addR(B.shR, 0, 0, 2)
    addR(B.uArmL, 0, 0, -54)
    addR(B.uArmR, 0, 0, 54)
    addR(B.lArmL, -10, 12, -8)
    addR(B.lArmR, -10, -12, 8)
    for (const [side, fingers] of [[1, fingerCurlBones.L], [-1, fingerCurlBones.R]]) {
      fingers.forEach((f, i) => {
        const curl = [10, 16, 8][i % 3] * [.8, 1, 1.12, 1.25][Math.floor(i / 3)]
        addR(f, 0, 0, -side * curl)
      })
    }

    return { rot, pos, morph, addR, setP, setM }
  }

  function addSecondaryMotion(p, t, amp = 1, sit = 0) {
    if (sculpt) {
      const hipVelX = p.hipVelX ?? 0
      layeredSecondaryMotion(p, t, amp, sit, hipVelX, {
        spine: B.spine, chest: B.chest,
        tailBones, ahogeBones, ribbonBones,
        skirtFront, skirtBack, skirtLeft, skirtRight,
      })
      return
    }
    const s1 = Math.sin(t * TAU), c1 = Math.cos(t * TAU), s2 = Math.sin(t * TAU * 2)
    tailBones.forEach((b, k) => {
      const ph = t * TAU - k * 0.45
      p.addR(b, (2.2 * Math.sin(ph) * amp), (7.5 * Math.sin(ph) * amp) / (1 + k * 0.15), 0)
    })
    ahogeBones.forEach((b, k) => {
      const ph = t * TAU - k * 0.5
      p.addR(b, 3.0 * Math.sin(ph) * amp, 0, 2.2 * Math.cos(ph) * amp)
    })
    ribbonBones.forEach((b, k) => {
      const side = k < 2 ? -1 : 1
      p.addR(b, 2.5 * s1 * amp, 0, side * 3.0 * c1 * amp)
    })
    if (sit === 0) {
      skirtFront.forEach(b => p.addR(b, -1.8 * s1 * amp, 0, 0))
      skirtBack.forEach(b => p.addR(b, 1.8 * s1 * amp, 0, 0))
      skirtLeft.forEach(b => p.addR(b, 0, 0, 1.4 * c1 * amp))
      skirtRight.forEach(b => p.addR(b, 0, 0, -1.4 * c1 * amp))
      // Very subtle alive micro-breathing sway in torso
      p.addR(B.spine, 0.8 * s1 * amp, 0, 0)
      p.addR(B.chest, 0.9 * s2 * 0.35 * amp, 0, 0)
    }
  }

  const animations = []
  const shadowNode = doc.nodes.push({ name: "ContactShadow" }) - 1
  function addClip(name, duration, frames, fn, { includeMorph = true, loop = true } = {}) {
    const times = new Float32Array(frames)
    const rotTracks = new Map()
    const posTracks = new Map()
    let morphBuf = includeMorph ? new Float32Array(frames * nTargets) : null

    const sampled = []
    for (let i = 0; i < frames; i++) {
      const u = frames > 1 ? i / (frames - 1) : 0
      times[i] = duration * u
      const p = basePose()
      fn(p, u, duration * u)
      const face = conversationFace(name, u)
      if (face) for (const [key, value] of Object.entries(face)) p.setM(key, value)
      if (sculpt) {
        const expr = expressionOffsets(name, u)
        if (expr) {
          for (const [bone, angles] of Object.entries(expr.bones)) p.addR(B[bone], ...angles)
          for (const [key, delta] of Object.entries(expr.morphs)) {
            const k = targetIdx[key]
            if (k !== undefined) p.setM(key, Math.min(1, p.morph[k] + delta))
          }
        }
      }
      // Bias the resting elbow forward and out of the loose hair. Extra
      // clearance on wide head turns keeps the authored wrist arcs intact.
      if (loop) {
        const reach = name === "peek" || name === "shake" ? -31 : -22
        p.addR(B.uArmL, reach, 0, 8)
        p.addR(B.uArmR, reach, 0, -8)
        if(sculpt&&name==="idle"){
          for(const [side,upper,lower] of arms){
            p.addR(upper,6,0,-4.6*side)
            p.addR(lower,-3,0,-3*side)
            const fingers=side>0?fingerCurlBones.L:fingerCurlBones.R
            fingers.forEach((f,k)=>p.addR(f,0,0,-side*[1,4,1][k%3]*(1+Math.floor(k/3)*.18)))
          }
        }
        if(sculpt&&name!=="sitSeiza"){
          for(const [side,shNode,uArmNode] of [[1,B.shL,B.uArmL],[-1,B.shR,B.uArmR]]){
            if(p.armPose?.has(uArmNode))continue
            const {shoulder,upperArmCounter}=clavicleOffset(side,p.rot.get(uArmNode)||[0,0,0])
            if(shoulder[1]||shoulder[2]){
              p.addR(shNode,...shoulder)
              p.addR(uArmNode,...upperArmCounter)
            }
          }
          for(const [side,label] of [[1,"L"],[-1,"R"]]){
            const fPose=fingerOffsets(name,side,u,p.armWeight||0)
            if(!fPose)continue
            for(const [bName,angles] of Object.entries(fPose)){
              const bNode=handBoneMap[label][bName]
              if(bNode>=0)p.addR(bNode,...angles)
            }
          }
        }
      }
      // Enforce exact loop closure on looping body clips.
      if (loop && i === frames - 1 && sampled.length) {
        sampled.push(sampled[0])
      } else {
        sampled.push(p)
      }
    }

    const allRotNodes = new Set()
    const allPosNodes = new Set()
    for (const p of sampled) {
      for (const n of p.rot.keys()) allRotNodes.add(n)
      for (const n of p.pos.keys()) allPosNodes.add(n)
    }
    // Ensure key core joints are always written in body clips so switching clips resets cleanly.
    if (loop) {
      for (const k of Object.values(B)) {
        if (k >= 0 && k !== B.eyeL && k !== B.eyeR) allRotNodes.add(k)
      }
      if (B.hips >= 0) allPosNodes.add(B.hips)
      for (const node of [B.shL, B.shR, B.uArmL, B.uArmR]) {
        if (node >= 0) allPosNodes.add(node)
      }
      for (const b of skirtAll) allRotNodes.add(b)
      for (const b of tailBones) allRotNodes.add(b)
      for (const b of ribbonBones) allRotNodes.add(b)
      for (const side of ["L", "R"]) {
        for (const b of Object.values(handBoneMap[side])) if (b >= 0) allRotNodes.add(b)
        for (const b of thumbBones[side]) allRotNodes.add(b)
      }
    }

    const timeAcc = appendAccessor(times, "SCALAR", 5126, true)
    const samplers = []
    const channels = []

    for (const node of allRotNodes) {
      const buf = new Float32Array(frames * 4)
      let prevQ = null
      for (let i = 0; i < frames; i++) {
        const legQ = sampled[i].legPose?.get(node)
        let qOut
        if (legQ) {
          qOut = legQ
        } else {
          const e = sampled[i].rot.get(node) || [0, 0, 0]
          const q = worldRot(node, e[0], e[1], e[2])
          const target = name === "sitSeiza" ? lap.get(node) : sampled[i].armPose?.get(node)
          if (target) {
            const t = sampled[i].armWeight
            const sign = q.reduce((sum, x, k) => sum + x * target[k], 0) < 0 ? -1 : 1
            qOut = qNorm(q.map((x,k) => x * (1-t) + target[k] * sign * t))
          } else {
            qOut = q
          }
        }
        if (prevQ && (prevQ[0] * qOut[0] + prevQ[1] * qOut[1] + prevQ[2] * qOut[2] + prevQ[3] * qOut[3]) < 0) {
          qOut = [-qOut[0], -qOut[1], -qOut[2], -qOut[3]]
        }
        prevQ = qOut
        buf.set(qOut, i * 4)
      }
      const outAcc = appendAccessor(buf, "VEC4", 5126, false)
      const sIdx = samplers.push({ input: timeAcc, interpolation: "LINEAR", output: outAcc }) - 1
      channels.push({ sampler: sIdx, target: { node, path: "rotation" } })
    }
    for (const node of allPosNodes) {
      const buf = new Float32Array(frames * 3)
      for (let i = 0; i < frames; i++) {
        const d = sampled[i].pos.get(node) || [0, 0, 0]
        buf.set(worldTrans(node, d[0], d[1], d[2]), i * 3)
      }
      const outAcc = appendAccessor(buf, "VEC3", 5126, false)
      const sIdx = samplers.push({ input: timeAcc, interpolation: "LINEAR", output: outAcc }) - 1
      channels.push({ sampler: sIdx, target: { node, path: "translation" } })
    }
    // Uniform local gathering keeps each pleat continuous across skin weights.
    // The first and last frames restore unit scale before the next clip.
    if (name==="sitSeiza") {
      const gather = (node, factor) => {
        const buf=new Float32Array(frames*3)
        for(let i=0;i<frames;i++)buf.fill(1-(1-factor)*sampled[i].settle,3*i,3*i+3)
        const output=appendAccessor(buf,"VEC3",5126,false)
        const sampler=samplers.push({input:timeAcc,interpolation:"LINEAR",output})-1
        channels.push({sampler,target:{node,path:"scale"}})
      }
      for(const chain of [skirtSideL,skirtSideR,skirtBackL,skirtBackR])gather(chain[0],.52)
      gather(skirtBackC[0],.65)
      for(const chain of [skirtFrontL,skirtFrontR])gather(chain[0],.68)
      for(const key of ["C_UpperR","L_Upper","R_Upper"])gather(byName("DS_skirtFold_"+key),.86)
      for(const key of ["C_LowerR","L_Lower","R_Lower"])gather(byName("DS_skirtFold_"+key),sculpt ? .789 : .74)
      if(sculpt){
        // Let the lower folds reach the floor without moving the lap or waist.
        for(const chain of [skirtSideL,skirtSideR,skirtBackL,skirtBackR])gather(chain[2],1.06)
        for(const chain of [skirtFrontL,skirtFrontR])gather(chain[2],1.18)
        gather(skirtBackC[2],1.12)
      }
    }
    if (loop) {
      const shadows = sampled.map(p => groundShadow(p.pos.get(B.hips) ?? [0,0,0], p.settle))
      for (const path of ["scale", "translation"]) {
        const rest = path === "scale" ? 1 : 0
        const values = shadows.flatMap(shadow => shadow[path])
        if (values.every(value => Math.abs(value - rest) < 1e-6)) continue
        const output = appendAccessor(new Float32Array(values), "VEC3", 5126, false)
        const sampler = samplers.push({ input: timeAcc, interpolation: "LINEAR", output }) - 1
        channels.push({ sampler, target: { node: shadowNode, path } })
      }
    }
    if (morphBuf) {
      for (let i = 0; i < frames; i++) morphBuf.set(sampled[i].morph, i * nTargets)
      const outAcc = appendAccessor(morphBuf, "SCALAR", 5126, false)
      const sIdx = samplers.push({ input: timeAcc, interpolation: "LINEAR", output: outAcc }) - 1
      channels.push({ sampler: sIdx, target: { node: headMeshNode, path: "weights" } })
    }
    animations.push({ name, samplers, channels })
  }

  // 44 expressive body clips calibrated to DeepSeek-chan.vrm world axes.
  function addConversation(p,name,u,duration){
    for(const [bone,angles] of Object.entries(conversationOffsets(name,u,duration)))p.addR(B[bone],...angles)
  }
  function addStance(p,name,u,duration){
    const targets=stanceTargets(name,u,duration)
    if(!targets)return
    const stance=solveStandingStance(legLinks,targets)
    p.setP(B.hips,...stance.hipPos)
    const eps=1e-3
    const tPrev=stanceTargets(name,(u-eps+1)%1,duration),tNext=stanceTargets(name,(u+eps)%1,duration)
    p.hipVelX=tPrev&&tNext?(tNext.hipX-tPrev.hipX)/(2*eps*(duration||1)):0
    p.addR(B.hips,...stance.hips)
    p.addR(B.spine,...stance.spine)
    p.addR(B.chest,...stance.chest)
    if(stance.uArmRoll){
      p.addR(B.uArmL,0,0,stance.uArmRoll)
      p.addR(B.uArmR,0,0,stance.uArmRoll)
    }
    p.legPose=new Map([
      [B.uLegL,bindRotation(B.uLegL,stance.L.relUpper)],
      [B.lLegL,bindRotation(B.lLegL,stance.L.relLower)],
      [B.footL,bindRotation(B.footL,stance.L.relFoot)],
      [B.uLegR,bindRotation(B.uLegR,stance.R.relUpper)],
      [B.lLegR,bindRotation(B.lLegR,stance.R.relLower)],
      [B.footR,bindRotation(B.footR,stance.R.relFoot)],
    ])
  }
  addClip("idle", 3.6, sculpt?73:37, (p, u) => {
    const s = Math.sin(u * TAU)
    // Breathe at the shoulders and chest without floating the soles.
    const breath = (1 - Math.cos(u * TAU)) / 2
    p.addR(B.shL, 0, 0, 2.4 * breath)
    p.addR(B.shR, 0, 0, -2.4 * breath)
    p.addR(B.chest, -1.4 * breath, 0, 0)
    p.setM("EA_brow_relaxed", .14 * breath)
    p.setM("EA_happy_mouth", .22 + .13 * breath)
    if(sculpt){
      addStance(p,"idle",u,3.6)
      addConversation(p,"idle",u,3.6)
    }
    else p.addR(B.head, 1.5 * s, 2.5 * Math.sin(u * TAU * 0.5), 4.5 * breath + 1.8 * s)
    // Counter the clavicle lift so the relaxed hands do not sweep
    // through the sides of the skirt on the inward half of a breath.
    const swing=sculpt ? .8*s+1.9*breath : 2.5*s
    p.addR(B.uArmL, 0, 0, -swing)
    p.addR(B.uArmR, 0, 0, swing)
    addSecondaryMotion(p, u, 0.85)
  })
  addClip("listen", 2.6, sculpt?53:27, (p, u) => {
    if(sculpt){
      addStance(p,"listen",u,2.6)
      addConversation(p,"listen",u,2.6)
      return addSecondaryMotion(p,u,.9)
    }
    const s = Math.sin(u * TAU)
    p.addR(B.spine, 4 + 1.5 * s, 0, 0)
    p.addR(B.head, 3 + 2.5 * s, 0, 6)
    p.addR(B.uArmL, -10, 0, 2)
    p.addR(B.uArmR, -10, 0, -2)
    p.addR(B.lArmL, -12, 0, 0)
    p.addR(B.lArmR, -12, 0, 0)
    addSecondaryMotion(p, u, 0.9)
  })
  addClip("talk", 1.6, sculpt?33:25, (p, u) => {
    if(sculpt){
      addStance(p,"talk",u,1.6)
      addConversation(p,"talk",u,1.6)
      return addSecondaryMotion(p,u,1)
    }
    const s = Math.sin(u * TAU), s2 = Math.sin(u * TAU * 2)
    p.addR(B.spine, 2 * s, 3 * s, 0)
    p.addR(B.head, 3 * s2, 4 * s, 2.5 * s)
    p.addR(B.uArmL, -22 + 6 * s, 0, 8)
    p.addR(B.lArmL, -42 - 12 * s, 10, 0)
    p.addR(B.uArmR, -18 - 5 * s, 0, -6)
    p.addR(B.lArmR, -34 + 10 * s, -8, 0)
    addSecondaryMotion(p, u, 1.0)
  })
  addClip("chat", 1.9, 25, (p, u) => {
    const s = Math.sin(u * TAU)
    p.addR(B.spine, 2.5, -4 * s, 2 * s)
    p.addR(B.head, 2 * s, -6 * s, -4 * s)
    p.addR(B.uArmL, -16, 0, 6)
    p.addR(B.lArmL, -26 - 10 * s, 10, 0)
    p.addR(B.uArmR, -28 + 8 * s, 0, -10)
    p.addR(B.lArmR, -44 + 14 * s, -12, 0)
    addSecondaryMotion(p, u, 1.1)
  })
  addClip("explain", 2.2, 27, (p, u) => {
    const s = Math.sin(u * TAU)
    p.addR(B.chest, 3, 4 * s, 0)
    p.addR(B.head, 2, -3 * s, 2 * s)
    p.addR(B.uArmL, -34 + 6 * s, 0, 14)
    p.addR(B.lArmL, -48 - 10 * s, 18, 0)
    p.addR(B.uArmR, -34 - 6 * s, 0, -14)
    p.addR(B.lArmR, -48 + 10 * s, -18, 0)
    addSecondaryMotion(p, u, 1.0)
  })
  addClip("think", 3.2, 33, (p, u) => {
    const s = Math.sin(u * TAU), w = Math.sin(u * Math.PI)
    p.addR(B.spine, 3, -3 * s, 0)
    p.addR(B.head, -3 + 2 * s, -8, 9 * w)
    const chain = solveThinkingArm(bindLink(B.lArmR), bindLink(B.handR), s)
    p.armWeight = smooth(.02,.33,u)*(1-smooth(.68,.98,u))
    p.armPose = new Map([B.uArmR,B.lArmR,B.handR].map((node,i)=>[node,bindRotation(node,chain[i])]))
    fingerCurlBones.R.forEach((f,i)=>{p.rot.get(f)[2] *= 1 + (i<3 ? -.6 : 1.6)*p.armWeight})
    p.addR(B.uArmL, -18, 0, 6)
    p.addR(B.lArmL, -36, 12, 0)
    addSecondaryMotion(p, u, 0.7)
  })
  addClip("work", 1.8, 25, (p, u) => {
    const s = Math.sin(u * TAU), s3 = Math.sin(u * TAU * 3)
    p.addR(B.spine, 7, 0, 0)
    p.addR(B.head, 12 + 2 * s, 3 * s, 0)
    p.addR(B.uArmL, -36, 0, 14)
    p.addR(B.lArmL, -62 + 6 * s3, 24, 0)
    p.addR(B.uArmR, -36, 0, -14)
    p.addR(B.lArmR, -62 - 6 * s3, -24, 0)
    addSecondaryMotion(p, u, 0.85)
  })
  addClip("wave", 2.4, 37, (p, u) => {
    const env = Math.sin(u * Math.PI)
    const wag = Math.sin(u * TAU * 3) * env
    p.addR(B.spine, 0, -4 * env, 2 * env)
    p.addR(B.head, -2 * env, -5 * env, -5 * env)
    // Raise right arm up & wave side-to-side (basePose has +54 Z -> subtract 122 to reach ~-68 above shoulder)
    p.addR(B.uArmR, -18 * env, 0, -122 * env)
    p.addR(B.lArmR, -16 * env, -12 * env, -34 * env + 22 * wag)
    p.addR(B.handR, 0, 0, 18 * wag)
    for (const f of fingerCurlBones.R) p.rot.get(f)[2] *= 1 - .9 * env
    p.setM("EA_happy_mouth", 0.55 * env)
    p.setM("EA_happy_eye", 0.25 * env)
    addSecondaryMotion(p, u, 1.2)
  })
  addClip("hello", 2.6, 37, (p, u) => {
    const env = Math.sin(u * Math.PI), wag = Math.sin(u * TAU * 2) * env
    p.addR(B.spine, 0, 4 * env, -2 * env)
    p.addR(B.head, -2 * env, 5 * env, 5 * env)
    p.addR(B.uArmL, -18 * env, 0, 122 * env)
    p.addR(B.lArmL, -16 * env, 12 * env, 34 * env - 22 * wag)
    for (const f of fingerCurlBones.L) p.rot.get(f)[2] *= 1 - .9 * env
    p.setM("EA_happy_mouth", 0.5 * env)
    addSecondaryMotion(p, u, 1.15)
  })
  addClip("nod", 1.2, 19, (p, u) => {
    const n = Math.sin(u * TAU * 2) * Math.sin(u * Math.PI)
    p.addR(B.neck, 6 * Math.max(0, n), 0, 0)
    p.addR(B.head, 15 * Math.max(0, n), 0, 0)
    p.setM("EA_happy_mouth", 0.25 * Math.sin(u * Math.PI))
    addSecondaryMotion(p, u, 0.8)
  })
  addClip("shake", 1.6, 25, (p, u) => {
    const s = Math.sin(u * TAU * 2) * Math.sin(u * Math.PI)
    p.addR(B.head, 0, 15 * s, 3 * s)
    p.addR(B.neck, 0, 4 * s, 0)
    addSecondaryMotion(p, u, 1.0)
  })
  addClip("bow", 2.1, 29, (p, u) => {
    const env = Math.sin(u * Math.PI)
    p.addR(B.spine, 18 * env, 0, 0)
    p.addR(B.chest, 16 * env, 0, 0)
    p.addR(B.head, 12 * env, 0, 0)
    p.addR(B.uArmL, -16 * env, 0, 14 * env)
    p.addR(B.uArmR, -16 * env, 0, -14 * env)
    p.addR(B.lArmL, -22 * env, 18 * env, 0)
    p.addR(B.lArmR, -22 * env, -18 * env, 0)
    p.setP(B.hips, 0, -0.025 * env, -0.02 * env)
    skirtBack.forEach(b => p.addR(b, 14 * env, 0, 0))
    addSecondaryMotion(p, u, 0.7)
  })
  addClip("cheer", 1.3, 25, (p, u) => {
    const hop = Math.abs(Math.sin(u * TAU))
    const env = Math.sin(u * Math.PI)
    p.setP(B.hips, 0, 0.065 * hop, 0)
    p.addR(B.uArmL, -15 * env, 0, 128 * env)
    p.addR(B.uArmR, -15 * env, 0, -128 * env)
    p.addR(B.lArmL, -18 * env, 0, 16 * env)
    p.addR(B.lArmR, -18 * env, 0, -16 * env)
    p.addR(B.head, -6 * env, 0, 0)
    p.setM("EA_happy_eye", 0.9 * env)
    p.setM("EA_happy_mouth", 0.85 * env)
    p.setM("EA_brow_happy", 0.7 * env)
    addSecondaryMotion(p, u, 1.6)
  })
  addClip("clap", 2.4, 37, (p, u) => {
    const env = Math.sin(u * Math.PI)
    const c = Math.max(0, Math.sin(u * TAU * 4)) * env
    p.addR(B.uArmL, -42 * env, 24 * env, 18 * env)
    p.addR(B.uArmR, -42 * env, -24 * env, -18 * env)
    p.addR(B.lArmL, -46 * env, (36 + 18 * c) * env, 0)
    p.addR(B.lArmR, -46 * env, (-36 - 18 * c) * env, 0)
    p.setM("EA_happy_mouth", 0.6 * env)
    addSecondaryMotion(p, u, 1.2)
  })
  addClip("hug", 2.8, 33, (p, u) => {
    const env = Math.sin(u * Math.PI)
    p.addR(B.spine, 4 * env, 0, 0)
    p.addR(B.uArmL, -62 * env, 28 * env, 16 * env)
    p.addR(B.uArmR, -62 * env, -28 * env, -16 * env)
    p.addR(B.lArmL, -18 * env, 22 * env, 0)
    p.addR(B.lArmR, -18 * env, -22 * env, 0)
    p.setM("EA_happy_eye", 0.6 * env)
    p.setM("EA_happy_mouth", 0.6 * env)
    addSecondaryMotion(p, u, 1.1)
  })
  addClip("dance", 3.05, 49, (p, u) => {
    const s = Math.sin(u * TAU * 2), c = Math.cos(u * TAU * 2)
    p.setP(B.hips, 0.035 * s, 0.025 * Math.abs(c), 0)
    p.addR(B.hips, 0, 8 * s, 5 * s)
    p.addR(B.spine, 2 * c, -8 * s, -4 * s)
    p.addR(B.head, 4 * c, 6 * s, 8 * c)
    p.addR(B.uArmL, -25 + 22 * s, 0, 22 + 35 * Math.max(0, s))
    p.addR(B.uArmR, -25 - 22 * s, 0, -22 - 35 * Math.max(0, -s))
    p.addR(B.lArmL, -30 - 18 * c, 12, 0)
    p.addR(B.lArmR, -30 + 18 * c, -12, 0)
    skirtLeft.forEach(b => p.addR(b, 0, 0, 10 * Math.abs(s)))
    skirtRight.forEach(b => p.addR(b, 0, 0, -10 * Math.abs(s)))
    p.setM("EA_happy_mouth", 0.7)
    addSecondaryMotion(p, u, 1.7)
  })
  addClip("sway", 2.3, 33, (p, u) => {
    const s = Math.sin(u * TAU)
    p.setP(B.hips, 0.025 * s, 0.008 * Math.cos(u * TAU * 2), 0)
    p.addR(B.spine, 0, 0, -5 * s)
    p.addR(B.head, 0, 0, 7 * s)
    p.addR(B.uArmL, 0, 0, -s)
    p.addR(B.uArmR, 0, 0, -s)
    addSecondaryMotion(p, u, 1.2)
  })
  addClip("wink", 1.6, 25, (p, u) => {
    const env = Math.sin(u * Math.PI)
    p.addR(B.head, 2 * env, -7 * env, 11 * env)
    p.addR(B.spine, 0, -3 * env, -2 * env)
    if (sculpt) { p.addR(B.neck, 2 * env, -2 * env, 3 * env); p.setM("EA_brow_happy", 0.35 * env) }
    p.setM("EA_blink_R", Math.min(1, env * 1.4))
    p.setM("EA_happy_mouth", 0.75 * env)
    addSecondaryMotion(p, u, 1.1)
  })
  addClip("laugh", 1.4, 25, (p, u) => {
    const b = Math.abs(Math.sin(u * TAU * 3)), env = Math.sin(u * Math.PI)
    p.addR(B.spine, -4 * env + 4 * b, 0, 0)
    p.addR(B.head, -8 * env + 6 * b, 0, 4 * Math.sin(u * TAU))
    p.addR(B.uArmL, -22 * env, 0, 12 * env)
    p.addR(B.uArmR, -22 * env, 0, -12 * env)
    p.addR(B.lArmL, -52 * env, 18 * env, 0)
    p.addR(B.lArmR, -52 * env, -18 * env, 0)
    p.setM("EA_happy_eye", env)
    p.setM("EA_aa", 0.55 * b)
    p.setM("EA_happy_mouth", 0.8 * env)
    addSecondaryMotion(p, u, 1.4)
  })
  addClip("surprise", 1.4, 25, (p, u) => {
    const env = Math.sin(u * Math.PI)
    p.setP(B.hips, 0, 0.03 * env, -0.02 * env)
    p.addR(B.spine, -7 * env, 0, 0)
    p.addR(B.uArmL, -24 * env, 0, 32 * env)
    p.addR(B.uArmR, -24 * env, 0, -32 * env)
    p.addR(B.lArmL, -46 * env, 0, 0)
    p.addR(B.lArmR, -46 * env, 0, 0)
    p.setM("EA_surprised_eye", env)
    p.setM("EA_surprised_mouth", 0.9 * env)
    p.setM("EA_brow_surprised", env)
    addSecondaryMotion(p, u, 1.3)
  })
  addClip("peek", 3.4, 37, (p, u) => {
    const s = Math.sin(u * TAU)
    p.addR(B.spine, 4, 8 * s, 0)
    p.addR(B.head, 2, 15 * s, 4 * s)
    addSecondaryMotion(p, u, 1.0)
  })
  addClip("stretch", 3.1, 37, (p, u) => {
    const env = Math.sin(u * Math.PI)
    p.addR(B.spine, -8 * env, 0, 0)
    p.addR(B.chest, -6 * env, 0, 0)
    p.addR(B.uArmL, -16 * env, 0, 142 * env)
    p.addR(B.uArmR, -16 * env, 0, -142 * env)
    p.addR(B.lArmL, -6 * env, 0, 0)
    p.addR(B.lArmR, -6 * env, 0, 0)
    p.addR(B.head, -8 * env, 0, 0)
    p.setM("EA_relaxed_eye", 0.7 * env)
    p.setM("EA_oh", 0.35 * env)
    addSecondaryMotion(p, u, 1.1)
  })
  addClip("sleep", 4.4, 37, (p, u) => {
    const s = Math.sin(u * TAU)
    p.addR(B.spine, 6 + 1.5 * s, 0, 0)
    p.addR(B.head, 16 + 3 * s, 0, 9)
    p.setM("EA_blink", 1)
    p.setM("EA_relaxed_mouth", 0.4)
    addSecondaryMotion(p, u, 0.4)
  })
  addClip("shy", 2.8, 33, (p, u) => {
    const env = Math.sin(u * Math.PI), s = Math.sin(u * TAU * 2) * env
    p.addR(B.spine, 5 * env, 6 * s, 0)
    p.addR(B.head, 9 * env, -8 * s, 8 * env)
    p.addR(B.uArmL, -34 * env, 22 * env, 8 * env)
    p.addR(B.uArmR, -34 * env, -22 * env, -8 * env)
    p.addR(B.lArmL, -68 * env, 28 * env, 0)
    p.addR(B.lArmR, -68 * env, -28 * env, 0)
    p.setM("EA_relaxed_eye", 0.55 * env)
    p.setM("EA_happy_mouth", 0.45 * env)
    addSecondaryMotion(p, u, 0.85)
  })
  addClip("puzzle", 2.6, 33, (p, u) => {
    const env = Math.sin(u * Math.PI), s = Math.sin(u * TAU * 2) * env
    p.addR(B.head, 3 * env, -6 * env, -12 * env)
    p.addR(B.uArmR, -36 * env, 0, -101 * env)
    p.addR(B.lArmR, -28 * env, -18 * env, -44 * env + 14 * s)
    p.setM("EA_brow_sad", 0.45 * env)
    p.setM("EA_sad_mouth", 0.3 * env)
    addSecondaryMotion(p, u, 0.9)
  })
  addClip("shrug", 2.2, 29, (p, u) => {
    const env = Math.sin(u * Math.PI)
    p.addR(B.shL, 0, 0, 12 * env)
    p.addR(B.shR, 0, 0, -12 * env)
    p.addR(B.head, 0, 0, 9 * env)
    p.addR(B.uArmL, -16 * env, 0, 26 * env)
    p.addR(B.uArmR, -16 * env, 0, -26 * env)
    p.addR(B.lArmL, -48 * env, 18 * env, 22 * env)
    p.addR(B.lArmR, -48 * env, -18 * env, -22 * env)
    addSecondaryMotion(p, u, 1.0)
  })
  addClip("proud", 2.6, 33, (p, u) => {
    const env = Math.sin(u * Math.PI)
    p.addR(B.spine, -5 * env, 0, 0)
    p.addR(B.chest, -4 * env, 0, 0)
    p.addR(B.head, -5 * env, 0, 0)
    p.addR(B.uArmL, -12 * env, 0, 28 * env)
    p.addR(B.uArmR, -12 * env, 0, -28 * env)
    p.addR(B.lArmL, -46 * env, 32 * env, 0)
    p.addR(B.lArmR, -46 * env, -32 * env, 0)
    p.setM("EA_happy_eye", 0.7 * env)
    p.setM("EA_happy_mouth", 0.85 * env)
    addSecondaryMotion(p, u, 1.2)
  })
  addClip("jump", 1.5, 25, (p, u) => {
    const env = Math.sin(u * Math.PI)
    p.setP(B.hips, 0, 0.14 * env, 0)
    p.addR(B.uLegL, -14 * env, 0, 0)
    p.addR(B.lLegL, 28 * env, 0, 0)
    p.addR(B.uLegR, -14 * env, 0, 0)
    p.addR(B.lLegR, 28 * env, 0, 0)
    p.addR(B.uArmL, -16 * env, 0, 52 * env)
    p.addR(B.uArmR, -16 * env, 0, -52 * env)
    p.setM("EA_happy_mouth", 0.65 * env)
    addSecondaryMotion(p, u, 1.5)
  })
  addClip("kick", 1.7, 25, (p, u) => {
    const env = Math.sin(u * Math.PI)
    p.addR(B.uLegR, -48 * env, 0, 0)
    p.addR(B.lLegR, 14 * env, 0, 0)
    p.addR(B.spine, -6 * env, 0, 0)
    skirtFront.forEach(b => p.addR(b, -32 * env, 0, 0))
    addSecondaryMotion(p, u, 1.2)
  })
  addClip("march", 2.0, 29, (p, u) => {
    const s = Math.sin(u * TAU * 2)
    p.setP(B.hips, 0, 0.02 * Math.abs(s), 0)
    p.addR(B.uLegL, -26 * Math.max(0, s), 0, 0)
    p.addR(B.lLegL, 38 * Math.max(0, s), 0, 0)
    p.addR(B.uLegR, -26 * Math.max(0, -s), 0, 0)
    p.addR(B.lLegR, 38 * Math.max(0, -s), 0, 0)
    p.addR(B.uArmL, 12 * s, 0, 0)
    p.addR(B.uArmR, -12 * s, 0, 0)
    skirtFront.forEach(b => p.addR(b, -16 * Math.abs(s), 0, 0))
    addSecondaryMotion(p, u, 1.2)
  })
  addClip("pat", 1.8, 25, (p, u) => {
    const env = Math.sin(u * Math.PI), b = Math.sin(u * TAU * 3) * env
    p.addR(B.uArmL, -28 * env, 22 * env, 12 * env)
    p.addR(B.uArmR, -28 * env, -22 * env, -12 * env)
    p.addR(B.lArmL, (-54 - 10 * b) * env, 24 * env, 0)
    p.addR(B.lArmR, (-54 + 10 * b) * env, -24 * env, 0)
    if (sculpt) { p.addR(B.head, 4 * env, 3 * b, 6 * env); p.setM("EA_happy_eye", 0.4 * env); p.setM("EA_brow_relaxed", 0.35 * env) }
    p.setM("EA_happy_mouth", 0.55 * env)
    addSecondaryMotion(p, u, 1.0)
  })
  addClip("rub", 2.0, 29, (p, u) => {
    const env = Math.sin(u * Math.PI), s = Math.sin(u * TAU * 4) * env
    p.addR(B.uArmL, -36 * env, 22 * env, 14 * env)
    p.addR(B.uArmR, -36 * env, -22 * env, -14 * env)
    p.addR(B.lArmL, -52 * env + 8 * s, 32 * env, 0)
    p.addR(B.lArmR, -52 * env - 8 * s, -32 * env, 0)
    p.setM("EA_happy_mouth", 0.45 * env)
    addSecondaryMotion(p, u, 1.0)
  })
  // Autonomous habits only. Actions settle on both sides of the loop so
  // interruption and the return to listening use the normal standing pose.
  function habit(name, seconds, animate) {
    addClip(name, seconds, Math.round(seconds * 12) + 1, (p,u) => {
      const ease = Math.sin(Math.PI*u)**2
      animate(p, ease, Math.sin(TAU*u), u)
      addSecondaryMotion(p,u,.55 + .45*ease)
    })
  }
  habit("airHeart", 3.6, (p,e,s,u) => {
    const phase = smooth(.24,.76,u)
    p.armWeight = smooth(0,.24,u)*(1-smooth(.76,1,u))
    p.armPose = new Map()
    for (const [side, upper, lower, hand] of arms) {
      const chain = solveHeartArm(side, bindLink(lower), bindLink(hand), phase)
      for (const [i,node] of [upper,lower,hand].entries()) p.armPose.set(node,bindRotation(node,chain[i]))
      const fingers = side===1 ? fingerCurlBones.L : fingerCurlBones.R
      fingers.forEach((f,i) => { p.rot.get(f)[2] *= 1 + (i<3 ? -.95 : 1.35)*p.armWeight })
    }
    p.addR(B.head, 4*e, 0, 6*e)
    p.setM("EA_happy_eye", .55*e)
    p.setM("EA_happy_mouth", .72*e)
    p.setM("EA_brow_happy", .42*e)
  })
  habit("slowBlink", 2.4, (p,e,s,u) => {
    p.addR(B.head, 5*e, 0, -5*e)
    p.setM("EA_blink", smooth(.2,.37,u)*(1-smooth(.46,.68,u)))
    p.setM("EA_brow_relaxed", .7*e)
    p.setM("EA_happy_mouth", .56*e)
  })
  habit("yawn", 3.8, (p,e,s,u) => {
    p.addR(B.head, -12*e, -5*e, 4*e)
    p.addR(B.spine, -4*e, 0, 0)
    p.addR(B.shL,0,0,5*e)
    p.addR(B.shR,0,0,-5*e)
    p.setM("EA_blink", .94*smooth(.12,.36,u)*(1-smooth(.64,.94,u)))
    p.setM("EA_oh", .56*e)
    p.setM("EA_aa", .34*e)
    p.setM("EA_brow_sad", .32*e)
  })
  habit("shiftWeight", 4.2, (p,e,s) => {
    const lean = s * e
    p.setP(B.hips,.024*lean,0,0)
    for (const leg of [B.uLegL,B.uLegR]) p.addR(leg,0,0,-1.65*lean)
    for (const foot of [B.footL,B.footR]) p.addR(foot,0,0,1.65*lean)
    p.addR(B.spine,0,-6*e,4*lean)
    p.addR(B.head,2*e,8*e,-5*lean)
    p.setM("EA_relaxed_eye", .25*e)
  })
  habit("tiptoe", 2.8, (p,e,s) => {
    p.setP(B.hips,0,.028*e,0)
    for (const foot of [B.footL,B.footR]) p.addR(foot,10*e,0,0)
    p.addR(B.spine,5*e,0,0)
    p.addR(B.head,-9*e,10*s*e,0)
    p.setM("EA_brow_surprised", .52*e)
    p.setM("EA_ou", .28*e)
  })
  habit("tailGreeting", 2.6, (p,e,s,u) => {
    p.addR(B.chest,3*e,6*e,-4*e)
    p.addR(B.head,-3*e,-6*e,17*e)
    const chain = solveGreetingArm(bindLink(B.lArmL),bindLink(B.handL),s)
    p.armWeight = smooth(.03,.36,u)*(1-smooth(.65,.98,u))
    p.armPose = new Map([B.uArmL,B.lArmL,B.handL].map((node,i)=>[node,bindRotation(node,chain[i])]))
    fingerCurlBones.L.forEach((f,i)=>{p.rot.get(f)[2] *= 1 + (i<3 ? -.7 : .55)*p.armWeight})
    tailBones.forEach((b,i)=>p.addR(b,3*e,10*e*Math.sin(2*TAU*u-i*.6),0))
    p.setM("EA_happy_eye", .12*e)
    p.setM("EA_brow_happy", .44*e)
    p.setM("EA_happy_mouth", .72*e)
    p.setM("EA_aa", .64*e)
  })
  habit("curiousLean", 3.2, (p,e,s) => {
    p.addR(B.spine,6*e,5*e,3*e)
    p.addR(B.head,-4*e,-10*e,9*e)
    p.setM("EA_brow_surprised", .64*e)
    p.setM("EA_surprised_eye", .4*e)
    p.setM("EA_ou", .3*e)
  })
  habit("bashfulTurn", 3.0, (p,e,s) => {
    p.addR(B.spine,3*e,-8*e,0)
    p.addR(B.head,7*e,-9*e,5*e)
    p.addR(B.shL,0,0,4*e)
    p.addR(B.shR,0,0,-4*e)
    p.setM("EA_brow_happy", .65*e)
    p.setM("EA_relaxed_eye", .5*e)
    p.setM("EA_happy_mouth", .6*e)
  })
  habit("doubleWave", 2.8, (p,e,s,u) => {
    const wag = Math.sin(TAU*3*u)*e
    for (const side of [1,-1]) {
      const left = side===1
      p.addR(left?B.uArmL:B.uArmR,-15*e,0,side*90*e)
      p.addR(left?B.lArmL:B.lArmR,-12*e,side*8*e,side*28*e+13*wag)
      p.addR(left?B.handL:B.handR,0,0,16*wag)
      for (const f of fingerCurlBones[left?"L":"R"]) p.rot.get(f)[2] *= 1-.88*e
    }
    p.setM("EA_happy_eye", .5*e)
    p.setM("EA_happy_mouth", .8*e)
  })
  habit("offerHands", 3.0, (p,e,s) => {
    p.addR(B.spine,4*e,0,0)
    p.addR(B.head,3*e,0,4*e)
    for (const side of [1,-1]) {
      p.addR(side===1?B.uArmL:B.uArmR,-36*e,0,-4*side*e)
      p.addR(side===1?B.lArmL:B.lArmR,-42*e,-9*side*e,-24*side*e)
      p.addR(side===1?B.handL:B.handR,-16*e,0,6*side*e)
    }
    p.setM("EA_brow_sad", .3*e)
    p.setM("EA_happy_mouth", .55*e)
  })
  habit("report", 2.4, (p,e,s) => {
    p.addR(B.chest,2*e,-6*e,0)
    p.addR(B.head,5*e,8*e,0)
    p.addR(B.uArmL,-30*e,0,22*e)
    p.addR(B.lArmL,(-50+7*s)*e,12*e,10*e)
    for (const f of fingerCurlBones.L.slice(0,3)) p.rot.get(f)[2] *= 1-e
    p.setM("EA_brow_happy", .58*e)
    p.setM("EA_happy_mouth", .32*e)
  })

  // Seiza: spread the skirt before bending the knees, then bring the hands in.
  addClip("sitSeiza", 10.0, 241, (p, u) => {
    const kneel = u < 0.5 ? smooth(0.04, 0.24, u) : smooth(0.96, 0.76, u)
    const sf = u < 0.5 ? smooth(0.03, 0.22, u) : smooth(0.97, 0.78, u)

    const uPitch = -64 * kneel
    const lPitch = 156 * kneel
    const fPitch = 46 * kneel
    const uRad = uPitch * DEG
    const sRad = (uPitch + lPitch) * DEG
    const fRad = (uPitch + lPitch + fPitch) * DEG

    // Analytic floor-contact hipDrop keeping knee/ankle/toe cleanly above y=0 throughout transitions.
    const standHipY = 0.989
    const kneeBelow = 0.039 + 0.384 * Math.cos(uRad) + 0.062
    const ankleJointBelow = 0.039 + 0.384 * Math.cos(uRad) + 0.437 * Math.cos(sRad)
    const ankleBottomBelow = ankleJointBelow + 0.065
    // Account for full shoe length (toe + heel corners swinging downward mid-transition)
    const shoeCornerBelow = 0.129 * Math.max(0, Math.cos(fRad)) + 0.130 * Math.abs(Math.sin(fRad)) + 0.020 * kneel
    const soleBottomBelow = ankleJointBelow + shoeCornerBelow
    const lowestBelow = Math.max(kneeBelow, ankleBottomBelow, soleBottomBelow)
    // The toe arcs below the ankle early in both transitions.
    const toeClearance = .027 * (1 - (1 - clamp01(kneel / .16)) ** 2) * (1 - smooth(.2, .5, kneel))
    const hipDrop = Math.max(0, standHipY - lowestBelow) - toeClearance
    p.setP(B.hips, 0, -hipDrop, -0.04 * kneel)

    p.addR(B.uLegL, uPitch, 0, 2.5 * kneel)
    p.addR(B.uLegR, uPitch, 0, -2.5 * kneel)
    p.addR(B.lLegL, lPitch, 0, 0)
    p.addR(B.lLegR, lPitch, 0, 0)
    p.addR(B.footL, fPitch, 0, 0)
    p.addR(B.footR, fPitch, 0, 0)

    p.addR(B.spine, 4 * kneel, 0, 0)
    p.addR(B.head, 4 * kneel, 0, 0)
    const seated = smooth(.25,.34,u) * (1-smooth(.68,.75,u))
    p.addR(B.head, 2 * seated * Math.sin(4 * TAU*u), 10 * seated * Math.sin(2 * TAU*u), -4 * seated)
    p.setM("EA_brow_relaxed", .48 * seated)
    p.setM("EA_happy_mouth", 0.22 * kneel + .14 * seated)
    // Guide both hands around the apron before lowering them side by side.
    p.armWeight = smooth(.72, 1, kneel)
    for (const f of [...fingerCurlBones.L, ...fingerCurlBones.R]) p.rot.get(f)[2] *= 1 - .8 * p.armWeight
    // Follow the apron slope with the palm, then fan the knuckles over its folds.
    if(sculpt)for(const [side,label] of [[1,"L"],[-1,"R"]]){
      for(const [digit,lift] of [["thumb",14],["index",14],["middle",18],["ring",26],["little",22]]){
        p.addR(byName(digit+"_proximal."+label),0,0,side*lift*p.armWeight)
      }
    }
    const clearApron = 12 * Math.sin(Math.PI * kneel)
    p.addR(B.uArmL, -34 * kneel - clearApron, 0, -6 * kneel)
    p.addR(B.uArmR, -34 * kneel - clearApron, 0, 6 * kneel)
    p.addR(B.lArmL, -28 * kneel, -16 * kneel, -38 * kneel)
    p.addR(B.lArmR, -28 * kneel, 16 * kneel, 38 * kneel)

    // First clear the knees, then fold the hem down as the hips settle.
    const settle = smooth(.38, 1, kneel)
    const fold = (node, pitch, roll=0) => p.addR(byName("DS_skirtFold_"+node), pitch*sf,0,roll*sf)
    fold("C_UpperR",-56)
    fold("L_Upper",-56,16)
    fold("R_Upper",-56,-16)
    p.addR(byName("DS_skirtFold_C_LowerR"), 32*settle,0,0)
    for (const side of ["L","R"]) p.addR(byName("DS_skirtFold_"+side+"_Lower"),32*settle,0,0)
    p.settle=settle
    for(const side of [1,-1]){
      const drape = (chain,rx,rz) => chain.forEach((node,i)=>{
        const t=i===0?sf:settle
        p.addR(node,rx[i]*t,0,side*rz[i]*t)
      })
      drape(side>0?skirtFrontL:skirtFrontR,[-44,18,4,-6],[29,-11,7,2])
      drape(side>0?skirtSideL:skirtSideR,[-4,0,0,0],[12,6,22,12])
      drape(side>0?skirtBackL:skirtBackR,[22,6,12,8],[9,3,10,4])
    }
    skirtBackC.forEach((node,i)=>p.addR(node,[29,0,16,6][i]*(i===0?sf:settle),0,0))

    // Back waist ribbons drape gently over the back skirt
    if (ribbonBones[0] !== undefined) p.addR(ribbonBones[0], 34 * sf, 0, 12 * sf)
    if (ribbonBones[2] !== undefined) p.addR(ribbonBones[2], 34 * sf, 0, -12 * sf)

    // Lift whale tail gracefully UP above the floor (+rx raises -Z tail upward)
    const tailLift = [34, 12, 6, 0, 0]
    tailBones.forEach((b, k) => {
      p.addR(b, (tailLift[k] ?? 0) * kneel, 0, 0)
    })

    addSecondaryMotion(p, u, 0.45, kneel)
  })

  // 4 facial control layers matching PlayPet.kt (jawLevel, blinkLevel, gazeLevel, gazePitch).
  addClip("jawLevel", 1.0, 2, (p, u) => {
    p.setM("EA_aa", 0.85 * u)
    p.setM("EA_oh", 0.30 * u)
  }, { includeMorph: true, loop: false })

  addClip("blinkLevel", 1.0, 2, (p, u) => {
    p.setM("EA_blink", u)
  }, { includeMorph: true, loop: false })

  // Use distinct transform paths so blendLayer 3 (gazeLevel) and blendLayer 4 (gazePitch)
  // compose cleanly on both PICO Spatial SDK and Three.js without overwriting each other.
  {
    const times = new Float32Array([0, 0.5, 1.0])
    const timeAcc = appendAccessor(times, "SCALAR", 5126, true)
    const eyeNodes = [
      { node: B.eyeL, sideSign: 1 },
      { node: B.eyeR, sideSign: -1 },
    ].filter(e => e.node >= 0)

    const hSamplers = [], hChannels = []
    for (const { node, sideSign } of eyeNodes) {
      const buf = new Float32Array(9)
      for (let i = 0; i < 3; i++) {
        const s = i - 1 // -1 (char right / -X), 0 (neutral), +1 (char left / +X)
        const dx = 0.0048 * s
        const outward = dx * sideSign > 0
        const dz = (outward ? -0.95 : -0.25) * sideSign * dx
        buf.set(worldTrans(node, dx, 0, dz), i * 3)
      }
      const outAcc = appendAccessor(buf, "VEC3", 5126, false)
      const sIdx = hSamplers.push({ input: timeAcc, interpolation: "LINEAR", output: outAcc }) - 1
      hChannels.push({ sampler: sIdx, target: { node, path: "translation" } })
    }
    animations.push({ name: "gazeLevel", samplers: hSamplers, channels: hChannels })

    const vSamplers = [], vChannels = []
    for (const { node } of eyeNodes) {
      const buf = new Float32Array(12)
      for (let i = 0; i < 3; i++) {
        const s = i - 1 // -1 (down), 0 (neutral), +1 (up)
        // Negative X rotation tilts +Z forward upward toward +Y.
        buf.set(worldRot(node, -2.8 * s, 0, 0), i * 4)
      }
      const outAcc = appendAccessor(buf, "VEC4", 5126, false)
      const sIdx = vSamplers.push({ input: timeAcc, interpolation: "LINEAR", output: outAcc }) - 1
      vChannels.push({ sampler: sIdx, target: { node, path: "rotation" } })
    }
    animations.push({ name: "gazePitch", samplers: vSamplers, channels: vChannels })
  }

  // No extra skeleton, face channels or camera permission needed.
  const shadow = footprint()
  const shadowMaterial = doc.materials.push({
    name: "ContactShadow", alphaMode: "BLEND", doubleSided: true,
    pbrMetallicRoughness: { baseColorFactor: [.028,.023,.068,1], roughnessFactor: 1, metallicFactor: 0 },
  }) - 1
  const shadowMesh = doc.meshes.push({ name: "ContactShadow", primitives: [{
    attributes: {
      POSITION: appendAccessor(new Float32Array(shadow.pos), "VEC3", 5126, true),
      COLOR_0: colors(shadow.rgba),
    },
    indices: appendAccessor(new Uint16Array(shadow.indices), "SCALAR", 5123, true),
    material: shadowMaterial,
  }] }) - 1
  doc.nodes[shadowNode].mesh = shadowMesh
  doc.scenes[doc.scene ?? 0].nodes.push(shadowNode)
  doc.animations = animations
  if (sculpt) sculpt(doc, () => Buffer.concat(chunks), appendAccessor, {appendBytes,rgbPng})
  const finish=hairFinish?.(doc,appendBytes,rgbPng,appendAccessor)
  batchHair(doc,Buffer.concat(chunks),appendAccessor,desktop,finish)
  const packed = packVrm(doc,Buffer.concat(chunks))
  offset = packed.length

  const json = Buffer.from(JSON.stringify(doc))
  const padded = Buffer.concat([json, Buffer.alloc((-json.length) & 3, 32)])
  const totalLen = 28 + padded.length + offset
  const header = Buffer.from(new Uint32Array([0x46546c67, 2, totalLen, padded.length, 0x4e4f534a]).buffer)
  const binHdr = Buffer.from(new Uint32Array([offset, 0x004e4942]).buffer)
  const output = Buffer.concat([header, padded, binHdr, packed])

  writeFileSync(outPath, output)
  if (hashPath) {
    writeFileSync(hashPath, sha256(readFileSync(mobilePath)) + " " + sha256(output))
  }
  const totalTris = doc.meshes.reduce((s, m) => s + m.primitives.reduce((ps, p) => ps + doc.accessors[p.indices].count / 3, 0), 0)
  console.log(`VRM whale (${desktop ? "desktop" : "headset"}): ${outPath} (${(output.length / 1024 / 1024).toFixed(2)} MB, ${totalTris} tris, ${doc.meshes.length} meshes, ${animations.length} clips, ${nTargets} morphs)`)
}
