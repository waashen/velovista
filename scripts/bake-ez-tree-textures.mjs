import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const SRC_BASE = path.resolve('node_modules/@dgreenheck/ez-tree/src/lib/assets');
const OUT_DIR = path.resolve('src/assets/ez-tree');

const BARK_TYPES = ['pine', 'birch', 'oak'];
const BARK_MAPS = ['ao', 'color', 'normal', 'roughness'];
const LEAF_TYPES = ['pine', 'aspen', 'oak'];

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let totalIn = 0;
  let totalOut = 0;

  for (const bark of BARK_TYPES) {
    for (const map of BARK_MAPS) {
      const inPath = path.join(SRC_BASE, 'bark', `${bark}_${map}_1k.jpg`);
      const outPath = path.join(OUT_DIR, `ez-tree-bark-${bark}-${map}.webp`);
      const inSize = fs.statSync(inPath).size;
      totalIn += inSize;
      await sharp(inPath)
        .resize(512, 512, { fit: 'cover' })
        .webp({ quality: map === 'normal' ? 85 : 80, effort: 5 })
        .toFile(outPath);
      const outSize = fs.statSync(outPath).size;
      totalOut += outSize;
      console.log(
        `${path.basename(outPath)}: ${(inSize / 1024).toFixed(1)} KB -> ${(outSize / 1024).toFixed(1)} KB`,
      );
    }
  }

  for (const leaf of LEAF_TYPES) {
    const inPath = path.join(SRC_BASE, 'leaves', `${leaf}_color.png`);
    const outPath = path.join(OUT_DIR, `ez-tree-leaf-${leaf}.webp`);
    const inSize = fs.statSync(inPath).size;
    totalIn += inSize;
    await sharp(inPath)
      .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 82, alphaQuality: 90, effort: 5 })
      .toFile(outPath);
    const outSize = fs.statSync(outPath).size;
    totalOut += outSize;
    console.log(
      `${path.basename(outPath)}: ${(inSize / 1024).toFixed(1)} KB -> ${(outSize / 1024).toFixed(1)} KB`,
    );
  }

  console.log(
    `Total: ${(totalIn / 1024).toFixed(1)} KB -> ${(totalOut / 1024).toFixed(1)} KB (-${(((totalIn - totalOut) / totalIn) * 100).toFixed(1)}%)`,
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
