// Número que sobe contando de `from` até `to` (frente 4: sequência que cresceu). Inteiros só,
// no máximo 400 ms; com "menos movimento" (ou sem `from`) mostra o valor final direto.
import { useEffect, useState } from 'react';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function CountUp({ from, to, duration = 400 }: { from: number | null; to: number; duration?: number }) {
  const [value, setValue] = useState(from === null || prefersReducedMotion() ? to : from);
  // `from` chega depois da montagem (vem de um efeito): volta ao valor de partida já no render,
  // senão a tela mostraria o valor final, depois o de partida, e só então contaria.
  const [seenFrom, setSeenFrom] = useState(from);
  if (from !== seenFrom) {
    setSeenFrom(from);
    if (from !== null && !prefersReducedMotion()) setValue(from);
  }

  useEffect(() => {
    if (from === null || from === to || prefersReducedMotion()) {
      setValue(to);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      // Mesma ideia da curva ease-out-expo: rápido no começo, assenta no fim.
      const eased = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
      setValue(Math.round(from + (to - from) * eased));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [from, to, duration]);

  return <>{value}</>;
}
