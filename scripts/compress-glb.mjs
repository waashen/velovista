import fs from 'node:fs';
import path from 'node:path';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function summarizeDoc(doc) {
  const root = doc.getRoot();
  const meshes = root.listMeshes();
  const skins = root.listSkins();
  const textures = root.listTextures();
  const materials = root.listMaterials();
  const extensions = root.listExtensionsUsed().map((e) => e.extensionName);
  const morphTargets = meshes.reduce((sum, m) => {
    const prim = m.listPrimitives()[0];
    return sum + (prim ? prim.listTargets().length : 0);
  }, 0);
  const jointCount = skins.reduce((sum, s) => sum + s.listJoints().length, 0);
  return {
    meshes: meshes.length,
    skins: skins.length,
    joints: jointCount,
    morphTargets,
    textures: textures.length,
    materials: materials.length,
    materialNames: materials.map((m) => m.getName()).filter(Boolean),
    extensions,
  };
}

async function main() {
  const [, , inputArg, outputArg] = process.argv;
  if (!inputArg) {
    console.error('Usage: node scripts/compress-glb.mjs <input.glb> [output.glb]');
    process.exit(1);
  }

  const inputPath = path.resolve(inputArg);
  const outputPath = path.resolve(outputArg || inputArg);
  if (!fs.existsSync(inputPath)) {
    console.error(`Input file not found: ${inputPath}`);
    process.exit(1);
  }

  const beforeBytes = fs.statSync(inputPath).size;
  await MeshoptEncoder.ready;

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
    });

  const doc = await io.read(inputPath);
  const before = summarizeDoc(doc);

  await doc.transform(
    // Preserve distinct named materials (e.g. Mat_Socks vs Mat_Jersey_White) for live apparel recoloring
    dedup({
      propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE],
    }),
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      resize: [1024, 1024],
      quality: 90,
    }),
    meshopt({
      encoder: MeshoptEncoder,
      level: 'medium',
    }),
  );

  const after = summarizeDoc(doc);
  const glbBytes = await io.writeBinary(doc);
  const tmpPath = `${outputPath}.tmp`;
  fs.writeFileSync(tmpPath, glbBytes);
  fs.renameSync(tmpPath, outputPath);

  const afterBytes = fs.statSync(outputPath).size;
  const pct = (((beforeBytes - afterBytes) / beforeBytes) * 100).toFixed(1);

  console.log(`Compressed ${path.relative(process.cwd(), inputPath)} -> ${path.relative(process.cwd(), outputPath)}`);
  console.log(`  Size:       ${formatBytes(beforeBytes)} -> ${formatBytes(afterBytes)} (-${pct}%)`);
  console.log(`  Meshes:     ${before.meshes} -> ${after.meshes}`);
  console.log(`  Skins/Jnts: ${before.skins}/${before.joints} -> ${after.skins}/${after.joints}`);
  console.log(`  Morphs:     ${before.morphTargets} -> ${after.morphTargets}`);
  console.log(`  Textures:   ${before.textures} -> ${after.textures}`);
  console.log(`  Materials:  ${before.materials} -> ${after.materials}`);
  console.log(`  Extensions: ${after.extensions.join(', ') || 'none'}`);

  const missingMats = before.materialNames.filter((n) => !after.materialNames.includes(n));
  if (missingMats.length > 0) {
    console.warn(`  WARNING: material names changed/removed: ${missingMats.join(', ')}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
