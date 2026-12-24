/** The model, drawn as a brain: folds on the left, circuit on the right. `r` is half its height. */
export function brain(cx: number, cy: number, r: number): string {
  const edge = [[-3, -42], [-23, -43], [-41, -28], [-49, -6], [-46, 17], [-33, 35], [-15, 44], [-3, 37]];
  const half = (s: 1 | -1) => edge.map(([x, y], i) => {
    if (!i) return `M${x * s} ${y}`;
    const [a, b] = edge[i - 1], c = (Math.hypot(x - a, y - b) * 0.58).toFixed(1);
    return `A${c} ${c} 0 0 ${s === 1 ? 0 : 1} ${x * s} ${y}`;
  }).join("") + "Z";
  const folds = "M-23 -43C-17 -36 -18 -29 -25 -26M-41 -28C-34 -29 -30 -24 -31 -18M-3 -20C-12 -22 -17 -16 -15 -9C-13 -3 -19 1 -25 -2M-49 -6C-42 -10 -36 -7 -35 -1M-3 6C-10 4 -14 9 -13 15M-46 17C-41 10 -32 9 -27 14C-23 19 -25 25 -30 26M-15 44C-19 37 -16 30 -9 29";
  const wires = "M3 -24H14L24 -33M3 -7H22L32 -16H38M3 9H15L25 19H37M3 25H11L20 34M22 -7L31 2H40";
  const nodes = [[26, -34], [40, -16], [42, 2], [39, 19], [21, 35]];
  return `<g transform="translate(${cx} ${cy}) scale(${r / 50})"><path d="${half(1)}${half(-1)}" fill="var(--hot)" stroke="var(--hot)" stroke-width="2" stroke-linejoin="round"/>`
    + `<path d="${folds}${wires}" fill="none" stroke="#12141c" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`
    + nodes.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.2" fill="#fff" stroke="#12141c" stroke-width="2.6"/>`).join("") + `</g>`;
}
