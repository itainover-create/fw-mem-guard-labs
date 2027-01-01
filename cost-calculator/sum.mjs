// What do the chosen lines take together? The calculator on the web page uses this function too.
//   Flash, static RAM   every part of the libraries that at least one of the lines needs, once
//   heap                all blocks that the lines keep, and the largest amount that one of them takes for a moment
//   stack               the deepest of the lines
// r is one library of one processor from a results file, chosen a BigInt with one bit per line.
// heap and stack are null if one of the lines ends the program.
export function total(r, chosen) {
  const has = mask => (mask & chosen) !== 0n, add = (list, i) => list.reduce((n, e) => has(e[0]) ? n + e[i] : n, 0);
  let moment = 0, stack = 0, known = true;
  for (let i = 0; i < r.stack.length; i++) if (has(1n << BigInt(i))) { if (r.stack[i] === null) known = false; moment = Math.max(moment, r.moment[i]); stack = Math.max(stack, r.stack[i]); }
  // libgcc has two objects with the same multiplication. A program with the second one does not get the first.
  return {flash: add(r.parts, 1) - r.instead.reduce((n, e) => has(e[0]) && has(e[1]) ? n + e[2] : n, 0), ram: add(r.parts, 2), heap: known ? add(r.heap, 1) + moment : null, stack: known ? stack : null};
}

// The masks are hexadecimal in the results files.
export const load = r => { const big = list => list.map(e => [BigInt('0x' + e[0]), ...e.slice(1)]); return {...r, parts: big(r.parts), heap: big(r.heap), instead: r.instead.map(([a, b, n]) => [BigInt('0x' + a), BigInt('0x' + b), n])}; };
