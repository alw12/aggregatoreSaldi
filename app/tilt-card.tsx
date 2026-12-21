"use client";

import type { PointerEvent, ReactNode } from "react";
import { motion, useMotionTemplate, useReducedMotion, useSpring } from "motion/react";

/** Molle morbide: la carta segue il mouse con un po' di peso e torna piatta quando lo lasci. */
const SPRING = { stiffness: 180, damping: 18, mass: 0.6 };
const MAX_X = 8; // gradi verso l'alto/basso
const MAX_Y = 11; // gradi verso destra/sinistra

/**
 * Una carta che s'inclina verso il mouse, con il riflesso (.pay-card::after, --gx/--gy) che segue il puntatore
 * come la luce su una carta vera. Solo con il mouse o la penna: col dito la pagina deve scorrere, quindi
 * niente inclinazione. Con "riduci movimento" la carta resta ferma e piatta.
 */
export function TiltCard({ className, children }: { className: string; children: ReactNode }) {
  const reduce = useReducedMotion();
  const rx = useSpring(0, SPRING);
  const ry = useSpring(0, SPRING);
  const gx = useSpring(70, SPRING);
  const gy = useSpring(0, SPRING);
  const glare = { "--gx": useMotionTemplate`${gx}%`, "--gy": useMotionTemplate`${gy}%` };

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType === "touch") return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    rx.set((0.5 - py) * 2 * MAX_X);
    ry.set((px - 0.5) * 2 * MAX_Y);
    gx.set(px * 100);
    gy.set(py * 100);
  };
  const leave = () => {
    rx.set(0);
    ry.set(0);
    gx.set(70);
    gy.set(0);
  };

  return (
    <motion.div
      className={className}
      style={{ rotateX: rx, rotateY: ry, transformPerspective: 900, ...glare }}
      onPointerMove={move}
      onPointerLeave={leave}
    >
      {children}
    </motion.div>
  );
}
