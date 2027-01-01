// Reads what measure.mjs needs from an ELF file and from the map file of GNU ld.

export function elf(b) {
  const at = (o, n) => { const e = b.indexOf(0, o); return b.toString('latin1', o, Math.min(e, o + n)); };
  const shoff = b.readUInt32LE(32), phoff = b.readUInt32LE(28), phnum = b.readUInt16LE(44), shnum = b.readUInt16LE(48), names = shoff + 40 * b.readUInt16LE(50);
  const sections = Array.from({length: shnum}, (_, i) => { const o = shoff + 40 * i, w = n => b.readUInt32LE(o + 4 * n); return {name: at(b.readUInt32LE(names + 16) + w(0), 200), type: w(1), alloc: Boolean(w(2) & 2), address: w(3), offset: w(4), size: w(5), link: w(6)}; });
  const blocks = Array.from({length: phnum}, (_, i) => { const o = phoff + 32 * i, w = n => b.readUInt32LE(o + 4 * n); return {type: w(0), virtual: w(2), physical: w(3), file: w(4), memory: w(5)}; }).filter(p => p.type === 1 && p.memory);
  const end = (list, from) => Math.max(0, ...list.filter(a => a >= from && a < from + 0x8000000).map(a => a - from));
  return {
    sections,
    bytes(address, size) { const s = sections.find(s => s.alloc && s.type !== 8 && address >= s.address && address < s.address + s.size); return s ? b.subarray(s.offset + address - s.address, s.offset + address - s.address + size) : Buffer.alloc(0); },
    // The used part of both memories, as ld reports it for the regions.
    flash: from => end(blocks.filter(p => p.file).map(p => p.physical + p.file), from),
    ram: from => end(blocks.filter(p => p.virtual !== p.physical || !p.file).map(p => p.virtual + p.memory), from),
    // A function that gives the name of the code at an address.
    functions() {
      const table = sections.find(s => s.type === 2), strings = sections[table.link], list = [];
      for (let o = table.offset; o < table.offset + table.size; o += 16) if ((b[o + 12] & 15) === 2) list.push([b.readUInt32LE(o + 4) & ~1, b.readUInt32LE(o + 8), strings.offset + b.readUInt32LE(o)]);
      list.sort((x, y) => x[0] - y[0]);
      return address => { const a = address & ~1; let found = null; for (const f of list) { if (f[0] > a) break; if (a <= f[0] + Math.max(f[1], 2)) found = f; } return found ? at(found[2], 300) : '?'; };
    }
  };
}

// The strings or constants in a block of joined ones: [key, bytes in Flash, 0].
function pieces(b, kind, width, align) {
  const list = [], up = n => Math.ceil(n / align) * align;
  if (kind === 'cst') for (let o = 0; o + width <= b.length; o += width) list.push([`constant ${b.toString('hex', o, o + width)}`, width, 0]);
  else for (let o = 0, e; o < b.length; o = e + width) { e = o; while (e < b.length && b.subarray(e, e + width).some(x => x)) e += width; if (e > o) list.push([`string ${align} ${b.toString('latin1', o, e)}`, up(e - o + width), 0]); }
  return list;
}

// parts: [key, bytes in Flash, bytes in RAM, empty bytes in front of it] of every input section that is in the program. own: the bytes of start.o, which is not part of any cost.
// minor is the 42 of ld 2.42.
export function inputSections(map, image, minor) {
  const kind = new Map(image.sections.filter(s => s.alloc && s.size).map(s => [s.name, s])), ram = s => /^\.(data|bss|tdata|tbss|noinit)/.test(s.name), all = [], count = {};
  let output = null, name = '';
  for (const [index, line] of map.slice(map.indexOf('\nLinker script and memory map')).split(/\r?\n/).entries()) {
    let m;
    if ((m = /^(\.\S+)(?:\s|$)/.exec(line))) { output = kind.get(m[1]) || null; name = ''; continue; }
    if (!output) continue;
    // ld joins equal strings and constants. This line has the size of the section in its object file.
    if ((m = /^ +0x([0-9a-f]+) \(size before relaxing\)$/.exec(line))) { const last = all[all.length - 1], n = parseInt(m[1], 16); if (last && last.line === index - 1 && last.pool) last.raw = n; continue; }
    if ((m = /^ (\S+)$/.exec(line)) && m[1] !== '*fill*') { name = m[1]; continue; }
    if ((m = /^ (?:(\S+))?\s+0x([0-9a-f]+)\s+0x([0-9a-f]+) (\S.*)$/.exec(line))) {
      const section = m[1] || name, size = parseInt(m[3], 16), file = m[4].replace(/\\/g, '/').replace(/^.*\/(?=[^/(]+(?:\(|$))/, ''); name = '';
      if (!section) continue;
      // Two lines can bring the same inline function or template. The linker keeps one of them.
      let key = /^line_/.test(file) && /^\.(?:text|rodata|data|bss|ARM\.ex\w+\.text)\._Z/.test(section) ? section : `${file}|${section}`;
      count[key] = (count[key] || 0) + 1; if (count[key] > 1) key += '|' + count[key];
      const r = ram(output);
      all.push({key, section, output, size, address: parseInt(m[2], 16), raw: size, pool: /\.(?:str|cst)[\d.]+$/.exec(section)?.[0], line: index, own: file === 'start.o', stored: !r || output.type !== 8, ram: r});
    } else if (!/^ {2,}/.test(line)) name = '';
  }
  // The strings themselves are the parts, as they stand in the program.
  // ld up to 2.41 leaves every string in the first section that has it, and 2.40 lists a section without a string of its own with a wrong size at the address of the next one.
  // From ld 2.42 on, the map gives the size of all of them to the first section, and the addresses of the others mean nothing.
  const texts = new Map();
  for (const pool of new Set(all.map(a => a.pool))) if (pool) {
    const of = all.filter(a => a.pool === pool), joined = minor > 41 ? of.filter(a => a.size > a.raw) : [], [, kind, width, align] = /\.(str|cst)(\d+)(?:\.(\d+))?$/.exec(pool);
    for (const a of joined.length ? joined : of) {
      const next = all[all.indexOf(a) + 1], room = minor < 42 && next?.output === a.output && next.address >= a.address ? next.address - a.address : a.size;
      for (const t of pieces(image.bytes(a.address, Math.min(a.size, room)), kind, Number(width), Number(align || width))) texts.set(t[0], t);
    }
  }
  // A section starts at a multiple of its alignment. For strlen() of the Cortex-M4 this is 64.
  const front = (a, i) => { let k = i - 1; while (all[k] && !all[k].size) k--; const b = all[k], n = b?.ram === a.ram ? a.address - b.address - b.size : 0; return n > 0 && n < 64 ? n : 0; };
  const rows = all.map((a, i) => [a.key, a.stored ? a.size : 0, a.ram ? a.size : 0, front(a, i)]), parts = all.map((a, i) => i).filter(i => all[i].size && !all[i].pool), own = parts.filter(i => all[i].own).map(i => rows[i]);
  return {parts: [...parts.filter(i => !all[i].own).map(i => rows[i]), ...texts.values()], own: [1, 2].map(k => own.reduce((n, a) => n + a[k], 0))};
}
