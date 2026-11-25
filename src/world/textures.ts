import * as THREE from 'three';

/** Deterministic PRNG so procedural textures look identical across runs and builds. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export type KitchenTextures = {
  floorboards: THREE.CanvasTexture;
  cupboardOak: THREE.CanvasTexture;
  wornLipOak: THREE.CanvasTexture;
  plasterWall: THREE.CanvasTexture;
  hearthBrick: THREE.CanvasTexture;
  crateWood: THREE.CanvasTexture;
  breadCrust: THREE.CanvasTexture;
  breadCrumb: THREE.CanvasTexture;
  frayedCloth: THREE.CanvasTexture;
  leatherBoot: THREE.CanvasTexture;
  ratFur: THREE.CanvasTexture;
};

/**
 * Generates all lightweight procedural painterly textures once at startup (zero external assets).
 */
export function createKitchenTextures(): KitchenTextures {
  // 1. Wide 1665 oak floorboards with soft grain, nail heads & subtle flush plank joints
  const floorboards = makeCanvas(
    512,
    512,
    (ctx, w, h) => {
      const rand = mulberry32(166501);
      ctx.fillStyle = '#534132';
      ctx.fillRect(0, 0, w, h);
      const planks = 6;
      const ph = h / planks;
      for (let i = 0; i < planks; i++) {
        const y0 = i * ph;
        const shade = (rand() - 0.5) * 16;
        const r = Math.round(92 + shade);
        const g = Math.round(72 + shade * 0.8);
        const b = Math.round(54 + shade * 0.6);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(0, y0 + 2, w, ph - 3);

        // Soft wood grain ribbons
        for (let s = 0; s < 26; s++) {
          const gy = y0 + 4 + rand() * (ph - 8);
          ctx.strokeStyle = rand() > 0.45 ? 'rgba(42,29,20,0.22)' : 'rgba(132,104,76,0.14)';
          ctx.lineWidth = 1 + rand() * 2;
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(w * 0.33, gy + (rand() - 0.5) * 7, w * 0.66, gy + (rand() - 0.5) * 7, w, gy);
          ctx.stroke();
        }

        // Shallow flush seam line (warm dark brown, NOT pitch-black gap)
        ctx.fillStyle = '#382a1e';
        ctx.fillRect(0, y0, w, 2);
        ctx.fillStyle = 'rgba(154,126,95,0.16)';
        ctx.fillRect(0, y0 + 2, w, 1.5);

        // Staggered cross-joint + forged iron nails
        const jx = ((i * 173 + 80) % (w - 80)) + 40;
        ctx.fillStyle = '#3c2e22';
        ctx.fillRect(jx, y0, 2, ph);
        for (const nx of [jx - 12, jx + 12]) {
          for (const ny of [y0 + ph * 0.28, y0 + ph * 0.72]) {
            ctx.fillStyle = '#251d17';
            ctx.beginPath();
            ctx.arc(nx, ny, 2.3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    },
    6,
    4,
  );

  // 2. Aged smoked cupboard oak
  const cupboardOak = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = mulberry32(166502);
    ctx.fillStyle = '#4e3523';
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 64) {
      ctx.fillStyle = `rgb(${72 + Math.round((rand() - 0.5) * 12)},${50 + Math.round((rand() - 0.5) * 9)},${34 + Math.round((rand() - 0.5) * 7)})`;
      ctx.fillRect(x + 1, 0, 62, h);
      for (let g = 0; g < 18; g++) {
        const gx = x + 4 + rand() * 54;
        ctx.strokeStyle = rand() > 0.4 ? 'rgba(30,19,12,0.28)' : 'rgba(116,84,56,0.18)';
        ctx.lineWidth = 1 + rand() * 1.8;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.quadraticCurveTo(gx + (rand() - 0.5) * 10, h * 0.5, gx, h);
        ctx.stroke();
      }
      ctx.fillStyle = '#2a1b11';
      ctx.fillRect(x, 0, 2, h);
    }
  });

  // 3. Worn scuffed timber lip (lighter rubbed highlights along wood grain so cupboard overhang reads crisply)
  const wornLipOak = makeCanvas(256, 128, (ctx, w, h) => {
    const rand = mulberry32(166503);
    ctx.fillStyle = '#6c4d35';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 42; i++) {
      const y = rand() * h;
      ctx.strokeStyle = rand() > 0.35 ? 'rgba(168,128,90,0.28)' : 'rgba(46,30,19,0.3)';
      ctx.lineWidth = 1.5 + rand() * 3;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y + (rand() - 0.5) * 6);
      ctx.stroke();
    }
    // Brighter worn scuff strip near lower/outer lip edge
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(38,24,15,0.25)');
    grad.addColorStop(0.65, 'rgba(198,156,112,0.14)');
    grad.addColorStop(1, 'rgba(214,174,126,0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  });

  // 4. Damp lime-plaster wall in cool slate tones matching lighting study
  const plasterWall = makeCanvas(
    256,
    256,
    (ctx, w, h) => {
      const rand = mulberry32(166504);
      ctx.fillStyle = '#4c5258';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 160; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const rad = 10 + rand() * 34;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(92,100,108,0.08)' : 'rgba(34,38,44,0.1)';
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    3,
    2,
  );

  // 5. Sooty hearth brick & mortar
  const hearthBrick = makeCanvas(
    256,
    256,
    (ctx, w, h) => {
      const rand = mulberry32(166505);
      ctx.fillStyle = '#383330';
      ctx.fillRect(0, 0, w, h);
      const rows = 8;
      const cols = 4;
      const bh = h / rows;
      const bw = w / cols;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (bw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * bw + offset;
          const y = r * bh;
          const tone = (rand() - 0.5) * 26;
          ctx.fillStyle = `rgb(${Math.round(108 + tone)},${Math.round(68 + tone * 0.65)},${Math.round(52 + tone * 0.5)})`;
          ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
        }
      }
      // Subtle soot smudge
      const soot = ctx.createLinearGradient(0, h, 0, 0);
      soot.addColorStop(0, 'rgba(18,14,12,0.42)');
      soot.addColorStop(1, 'rgba(18,14,12,0.05)');
      ctx.fillStyle = soot;
      ctx.fillRect(0, 0, w, h);
    },
    2,
    2,
  );

  // 6. Rough slatted crate wood
  const crateWood = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = mulberry32(166506);
    ctx.fillStyle = '#654930';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 42) {
      const v = Math.round((rand() - 0.5) * 18);
      ctx.fillStyle = `rgb(${108 + v},${78 + Math.round(v * 0.7)},${52 + Math.round(v * 0.5)})`;
      ctx.fillRect(0, y + 2, w, 38);
      ctx.fillStyle = '#3b2819';
      ctx.fillRect(0, y, w, 2);
      for (let k = 0; k < 10; k++) {
        ctx.strokeStyle = 'rgba(42,27,16,0.22)';
        ctx.beginPath();
        ctx.moveTo(0, y + 6 + rand() * 28);
        ctx.lineTo(w, y + 6 + rand() * 28);
        ctx.stroke();
      }
    }
  });

  // 7. Golden hearth-baked rustic bread crust with fine organic bake mottling, flour dust, & oven slashes
  const breadCrust = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = mulberry32(166507);
    const bakeGrad = ctx.createLinearGradient(0, 0, w, 0);
    bakeGrad.addColorStop(0, '#c8823c');
    bakeGrad.addColorStop(0.5, '#9d511c');
    bakeGrad.addColorStop(1, '#c8823c');
    ctx.fillStyle = bakeGrad;
    ctx.fillRect(0, 0, w, h);

    // Fine organic baked crust speckles & blistering (avoid large circular dots)
    for (let i = 0; i < 480; i++) {
      ctx.fillStyle = rand() > 0.45 ? 'rgba(92,40,12,0.14)' : 'rgba(226,166,92,0.13)';
      const r = 1.2 + rand() * 3.8;
      ctx.beginPath();
      ctx.ellipse(rand() * w, rand() * h, r * 1.4, r * 0.85, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft wheat flour dusting in creases and lower shoulders
    for (let i = 0; i < 220; i++) {
      const y = rand() * h;
      const x = rand() < 0.5 ? rand() * (w * 0.28) : w - rand() * (w * 0.28);
      ctx.fillStyle = 'rgba(248,236,208,0.13)';
      ctx.beginPath();
      ctx.arc(x, y, 1.5 + rand() * 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Diagonal curved split-crust bread slashes centered cleanly across top/back dome
    for (const [sx, sy] of [
      [w * 0.26, h * 0.24],
      [w * 0.32, h * 0.48],
      [w * 0.28, h * 0.71],
    ]) {
      ctx.strokeStyle = '#6c320f';
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, sy - 16);
      ctx.quadraticCurveTo(w * 0.5, sy, sx + 96, sy + 18);
      ctx.stroke();

      ctx.strokeStyle = '#f5e1ae';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(sx + 5, sy - 13);
      ctx.quadraticCurveTo(w * 0.5, sy, sx + 90, sy + 15);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,248,228,0.65)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  });

  // 8. Bright pale porous interior crumb (spongy artisan bread texture)
  const breadCrumb = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = mulberry32(166508);
    ctx.fillStyle = '#f8eed3';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = 1.2 + rand() * 6.0;
      ctx.fillStyle = rand() > 0.38 ? 'rgba(202,166,112,0.32)' : 'rgba(255,250,238,0.52)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // 9. Frayed woven crimson-ochre cloth landmark at nest skirting
  const frayedCloth = makeCanvas(128, 128, (ctx, w, h) => {
    const rand = mulberry32(166509);
    ctx.fillStyle = '#8b3a2b';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 4) {
      ctx.fillStyle = i % 8 === 0 ? 'rgba(214,158,92,0.26)' : 'rgba(42,16,12,0.22)';
      ctx.fillRect(i, 0, 2, h);
      ctx.fillRect(0, i, w, 2);
    }
    for (let s = 0; s < 30; s++) {
      ctx.fillStyle = 'rgba(220,185,135,0.18)';
      ctx.fillRect(rand() * w, rand() * h, 10, 2);
    }
  });

  // 10. Scuffed leather boot texture
  const leatherBoot = makeCanvas(128, 128, (ctx, w, h) => {
    const rand = mulberry32(166510);
    ctx.fillStyle = '#2d1e16';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 65; i++) {
      ctx.strokeStyle = rand() > 0.4 ? 'rgba(110,78,56,0.25)' : 'rgba(14,8,5,0.3)';
      ctx.lineWidth = 1 + rand() * 2;
      const x = rand() * w;
      const y = rand() * h;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rand() - 0.5) * 24, y + (rand() - 0.5) * 10);
      ctx.stroke();
    }
  });

  // 11. Warm natural agouti rat coat
  const ratFur = makeCanvas(128, 128, (ctx, w, h) => {
    const rand = mulberry32(166511);
    ctx.fillStyle = '#927962';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      ctx.strokeStyle = rand() > 0.45 ? 'rgba(196,172,148,0.28)' : 'rgba(84,64,48,0.26)';
      ctx.lineWidth = 1.25;
      const x = rand() * w;
      const y = rand() * h;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 8, y + (rand() - 0.5) * 3);
      ctx.stroke();
    }
  });

  return {
    floorboards,
    cupboardOak,
    wornLipOak,
    plasterWall,
    hearthBrick,
    crateWood,
    breadCrust,
    breadCrumb,
    frayedCloth,
    leatherBoot,
    ratFur,
  };
}
