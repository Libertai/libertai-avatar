import { useEffect, useRef } from "react";
import { portraitUrl, type PortraitId } from "../lib/portraits";
import styles from "../app/page.module.css";

// Registration points in the 1254px originals and the expression contact sheet.
// Each frame uses the same scale for both axes to preserve the photographed anatomy.
const faces = {
  mira: { eyes: [638, 366, 166, 94, 1.36], mouth: [650, 524, 488, 802, 1115, 204, 1.33] },
  elias: { eyes: [604, 316, 161, 392, 1.25], mouth: [617, 470, 482, 797, 1107, 506, 1.28] },
  jade: { eyes: [639, 405, 169, 719, 1.25], mouth: [648, 562, 488, 801, 1115, 834, 1.29] },
  kai: { eyes: [627, 337, 169, 1039, 1.18], mouth: [635, 477, 488, 800, 1115, 1153, 1.24] }
};

function frame(x: number, y: number, sx: number, sy: number, scale: number, width: number, height: number) {
  const size = 1254;
  return {
    left: `${(100 * (x - width / 2)) / size}%`,
    top: `${(100 * (y - height / 2)) / size}%`,
    width: `${(100 * width) / size}%`,
    height: `${(100 * height) / size}%`,
    backgroundSize: `${(100 * size * scale) / width}% auto`,
    backgroundPosition: `${(100 * (sx * scale - width / 2)) / (size * scale - width)}% ${(100 * (sy * scale - height / 2)) / (size * scale - height)}%`
  };
}

export default function Portrait({
  id,
  speaking,
  mouthShapes,
  speed
}: {
  id: PortraitId;
  speaking: boolean;
  mouthShapes: () => Record<string, number> | null;
  speed: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [ex, ey, sx, sy, zoom] = faces[id].eyes;
  const [x, y, aa, ou, ee, row, scale] = faces[id].mouth;

  useEffect(() => {
    const node = container.current!;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let timer: number;
    function blink() {
      node.dataset.blink = "true";
      timer = window.setTimeout(() => {
        delete node.dataset.blink;
        timer = window.setTimeout(blink, 2400 + Math.random() * 4000);
      }, 105);
    }
    timer = window.setTimeout(blink, 3200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const node = container.current!;
    if (!speaking || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    // Browser speech has no viseme track. Use a syllable rhythm only while it plays.
    const rhythm = ["ee", "aa", "", "ou", "ee", "", "aa", "ee", "ou", ""];
    const timer = window.setInterval(() => {
      const weights = mouthShapes();
      node.dataset.mouth = weights
        ? weights.ou || weights.oh
          ? "ou"
          : weights.ee || weights.ih
            ? "ee"
            : weights.aa > 0.1
              ? "aa"
              : ""
        : rhythm[Math.floor(((performance.now() - start) * speed) / 105) % rhythm.length];
    }, 32);
    return () => {
      window.clearInterval(timer);
      delete node.dataset.mouth;
    };
  }, [speaking, mouthShapes, speed]);

  return (
    <div
      ref={container}
      className={styles.portrait}
      style={{ backgroundImage: `url(${portraitUrl(id)})` }}
      aria-hidden
    >
      <span className={styles.eyes} style={frame(ex, ey, sx, sy, zoom, 355, 113)} />
      <span className={styles.aa} style={frame(x, y + 13, aa, row + 10, scale, 240, 156)} />
      <span className={styles.ou} style={frame(x, y + 13, ou, row + 10, scale, 240, 156)} />
      <span className={styles.ee} style={frame(x, y + 13, ee, row + 10, scale, 240, 156)} />
    </div>
  );
}
