// Referencia de dibujo, no código de producción.
const C = {
    planificador: '#8b7cff',
    implementador: '#38bdf8',
    revisor: '#fbbf24',
    puerta: '#e879f9',
    verificador: '#2dd4bf',
  },
  $ = (i) => document.getElementById(i),
  f = (n) => n.toFixed(1),
  e2 = (n) => n.toFixed(2).replace('.', ',');
let s = 7;
const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
const hex = (x, y, r) =>
    [0, 1, 2, 3, 4, 5].map((i) => {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    }),
  P = (p) => p.map((q) => q.map(f).join()).join(' ');
const GL = {
  planificador: 'M-9-7-3-9 3-7 9-9V7L3 9-3 7-9 9ZM-3-9V7M3-7V9',
  implementador: 'M-4-7-10 0-4 7M4-7 10 0 4 7',
  revisor: 'M2.5 2.5 9 9M-8-2a6 6 0 1 0 12 0a6 6 0 1 0-12 0',
  puerta: 'M0-9 8-6V1C8 6 4 8 0 10-4 8-8 6-8 1V-6Z',
  verificador: 'M-8 0-3 6 8-6',
};

function orq() {
  const X = 350,
    Y = 300,
    r = 138;
  let o = '';
  const N = [
    ['planificador', 95, 425, 'opus'],
    ['implementador', 110, 175, 'sonnet'],
    ['revisor', 350, 62, 'opus'],
    ['puerta', 590, 175, 'sin modelo'],
    ['verificador', 605, 425, 'sin modelo'],
  ];
  o += `<defs><radialGradient id="es"><stop offset="0" stop-color="#0b4fb0" stop-opacity=".55"/><stop offset=".6" stop-color="#062a6b" stop-opacity=".45"/><stop offset=".86" stop-color="#0a6fe0" stop-opacity=".45"/><stop offset=".97" stop-color="#35c3ff" stop-opacity=".85"/><stop offset="1" stop-color="#b8f0ff"/></radialGradient>
<radialGradient id="au"><stop offset=".45" stop-color="#1590ff" stop-opacity=".5"/><stop offset="1" stop-color="#0a4bd0" stop-opacity="0"/></radialGradient>
<linearGradient id="ha" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#48c8ff" stop-opacity=".95"/><stop offset=".5" stop-color="#1c8cff" stop-opacity=".5"/><stop offset="1" stop-color="#9ff0ff" stop-opacity=".9"/></linearGradient>
<linearGradient id="hl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1c8cff" stop-opacity="0"/><stop offset=".5" stop-color="#bff4ff"/><stop offset="1" stop-color="#1c8cff" stop-opacity="0"/></linearGradient>
<linearGradient id="hx" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1769c9"/><stop offset=".5" stop-color="#07225a"/><stop offset="1" stop-color="#1358b5"/></linearGradient>
<linearGradient id="ia" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9fbff"/><stop offset="1" stop-color="#4fb8ff"/></linearGradient>
<radialGradient id="pl"><stop offset="0" stop-color="#dcfbff"/><stop offset=".25" stop-color="#29b6ff" stop-opacity=".85"/><stop offset="1" stop-color="#062455" stop-opacity=".25"/></radialGradient>
<filter id="b3" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="3"/></filter><filter id="b9" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="9"/></filter></defs>`;
  o += `<circle cx="${X}" cy="${Y}" r="250" fill="url(#au)" class="late"/>`;
  // circuitos laterales
  for (const d of [-1, 1])
    for (let k = 0; k < 11; k++) {
      const y0 = Y + (k - 5) * 8,
        y1 = Y + 20 + (k - 5) * 9.5,
        x0 = X + d * (r + 2),
        x1 = x0 + d * (22 + R() * 50),
        x2 = x1 + d * Math.abs(y1 - y0),
        x3 = X + d * (290 + R() * 60),
        na = k % 4 == 1,
        p = `M${f(x0)} ${f(y0)}H${f(x1)}L${f(x2)} ${f(y1)}H${f(x3)}`,
        col = na ? '#ff8a3d' : '#1e8fff';
      o += `<path d="${p}" fill="none" stroke="${col}" stroke-width="${na ? 1.6 : 1}" opacity="${na ? 0.8 : 0.55}"/><circle cx="${f(x3)}" cy="${f(y1)}" r="2" fill="${col}"/>`;
      if (k % 2)
        o += `<path d="${p}" pathLength="100" class="flu" style="animation-delay:-${f(R() * 5)}s" fill="none" stroke="#c9f4ff" stroke-width="2"/>`;
    }
  // plataforma
  const py = 590;
  o += `<ellipse cx="${X}" cy="${py + 8}" rx="235" ry="62" fill="#0a5bd8" opacity=".28" filter="url(#b9)"/>`;
  for (const [k, rx, dy, w, op] of [
    [0, 225, 20, 1, 0.35],
    [1, 205, 16, 1.5, 0.6],
    [2, 190, 10, 7, 0.35],
    [3, 172, 4, 1.5, 0.9],
    [4, 150, 0, 1, 0.6],
    [5, 122, -3, 4, 0.45],
    [6, 96, -5, 2, 1],
  ]) {
    const ry = rx * 0.25;
    o += `<ellipse cx="${X}" cy="${py + dy}" rx="${rx}" ry="${f(ry)}" fill="${k == 3 ? '#041232' : 'none'}" fill-opacity=".85" stroke="${k == 2 ? '#0f3f86' : '#2aa5ff'}" stroke-width="${w}" opacity="${op}"/>`;
  }
  o += `<ellipse cx="${X}" cy="${py + 10}" rx="190" ry="47.5" pathLength="100" fill="none" stroke="#ff8a3d" stroke-width="9" stroke-dasharray="9 41" stroke-dashoffset="-10" filter="url(#b3)" opacity=".8"/><ellipse cx="${X}" cy="${py + 10}" rx="190" ry="47.5" pathLength="100" fill="none" stroke="#ffb27d" stroke-width="3" stroke-dasharray="9 41" stroke-dashoffset="-10"/>`;
  o += `<ellipse cx="${X}" cy="${py + 2}" rx="161" ry="40" fill="none" stroke="#57c6ff" stroke-width="6" stroke-dasharray="1.5 7" opacity=".55"/><ellipse cx="${X}" cy="${py - 5}" rx="96" ry="24" fill="url(#pl)"/>`;
  // haz
  o += `<path d="M${X - 26} ${Y + r - 8}L${X - 62} ${py}H${X + 62}L${X + 26} ${Y + r - 8}Z" fill="url(#ha)" opacity=".38" filter="url(#b9)"/><rect x="${X - 13}" y="${Y + r - 8}" width="26" height="${py - Y - r + 8}" fill="url(#hl)" opacity=".95"/>`;
  for (let k = 0; k < 46; k++) {
    const t = R() * 2 - 1;
    o += `<circle class="sube" style="animation-delay:-${f(R() * 3.6)}s" cx="${f(X + t * 70)}" cy="${f(py - 6 - R() * 22)}" r="${f(0.6 + R() * 1.5)}" fill="${k % 7 ? '#8fe3ff' : '#ffa562'}"/>`;
  }
  // esfera
  o += `<circle cx="${X}" cy="${Y}" r="${r}" fill="none" stroke="#25b4ff" stroke-width="12" filter="url(#b9)" class="late"/><circle cx="${X}" cy="${Y}" r="${r}" fill="url(#es)"/>`;
  const pt = [...Array(230)].map((_, i) => {
    const y = 1 - (2 * (i + 0.5)) / 230,
      q = Math.sqrt(1 - y * y),
      a = i * 2.39996 + R() * 0.25;
    return [q * Math.cos(a), y, q * Math.sin(a)];
  });
  let re = '';
  pt.forEach((p, i) => {
    for (let j = i + 1; j < pt.length; j++) {
      const q = pt[j],
        d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (d < 0.27) {
        const z = (p[2] + q[2]) / 2,
          na = (i * 7 + j) % 9 == 0;
        re += `<path d="M${f(X + p[0] * r)} ${f(Y + p[1] * r)}L${f(X + q[0] * r)} ${f(Y + q[1] * r)}" stroke="${na ? '#ff9a55' : '#5fd0ff'}" stroke-width="${z > 0 ? 0.9 : 0.5}" opacity="${f(z > 0 ? 0.35 + z * 0.45 : 0.18)}"/>`;
      }
    }
    re += `<circle cx="${f(X + p[0] * r)}" cy="${f(Y + p[1] * r)}" r="${p[2] > 0 ? 1.5 : 0.8}" fill="${i % 11 ? '#c4f2ff' : '#ffb27d'}" opacity="${p[2] > 0 ? 0.95 : 0.4}"/>`;
  });
  o += `<g class="gira"><circle cx="350" cy="300" r="141" fill="none"/>${re}</g><path d="M${X - 96} ${Y - 86}A${r - 9} ${r - 9} 0 0 1 ${X + 50} ${Y - 119}" fill="none" stroke="#e6fbff" stroke-width="5" stroke-linecap="round" opacity=".45" filter="url(#b3)"/>`;
  // hexágono biselado
  const A = hex(X, Y, 100),
    B = hex(X, Y, 80),
    K = hex(X, Y, 68);
  o += `<polygon points="${P(A)}" fill="none" stroke="#2cb5ff" stroke-width="9" filter="url(#b9)"/>`;
  A.forEach((p, i) => {
    const j = (i + 1) % 6;
    o += `<polygon points="${P([p, A[j], B[j], B[i]])}" fill="${['#1f8ff5', '#0c4a9e', '#0a3a80', '#1262c4', '#1677dd', '#48b9ff'][i]}" opacity=".88" stroke="#8be0ff" stroke-width=".8"/>`;
  });
  o += `<polygon points="${P(B)}" fill="url(#hx)" stroke="#bdf0ff" stroke-width="1.6"/><polygon points="${P(K)}" fill="#041640" fill-opacity=".72" stroke="#2f9dff" stroke-width="1"/>
<text x="${X}" y="${Y + 24}" text-anchor="middle" font-size="70" font-weight="700" style="fill:#2cb5ff" filter="url(#b9)">IA</text><text x="${X}" y="${Y + 24}" text-anchor="middle" font-size="70" font-weight="700" style="fill:url(#ia)">IA</text>`;
  // rayos y nodos
  for (const [id, x, y, mo] of N) {
    const dx = x - X,
      dy = y - Y,
      L = Math.hypot(dx, dy),
      ux = dx / L,
      uy = dy / L,
      rayo = (a0, b0, am) => {
        let p = '';
        const n = 9;
        for (let i = 0; i <= n; i++) {
          const t = a0 + ((b0 - a0) * i) / n,
            w = i && i < n ? (R() - 0.5) * am : 0;
          p += (i ? 'L' : 'M') + f(X + ux * t - uy * w) + ' ' + f(Y + uy * t + ux * w);
        }
        return p;
      };
    let g = '<g class="rayo">';
    const m = rayo(r - 14, L - 44, 20);
    g += `<path d="${m}" fill="none" stroke="#ff7a2a" stroke-width="5" filter="url(#b3)" opacity=".75"/><path d="${m}" fill="none" stroke="#ffc08f" stroke-width="1.6"/><path d="${rayo(r - 22, L - 50, 30)}" fill="none" stroke="#ff8a3d" stroke-width=".9" opacity=".75"/><path d="${rayo(r - 10, L - 44, 14)}" fill="none" stroke="#49bdff" stroke-width="1" opacity=".8"/><path d="${m}" pathLength="100" class="luz" fill="none" stroke="#fff" stroke-width="3.5"/></g>`;
    const c = C[id];
    g += `<polygon class="hal" points="${P(hex(x, y, 42))}" fill="none" stroke="${c}" stroke-width="10" filter="url(#b9)"/><polygon points="${P(hex(x, y, 42))}" fill="#041029" stroke="#2399f5" stroke-width="2"/><polygon points="${P(hex(x, y, 35))}" fill="url(#hx)" fill-opacity=".45" stroke="${c}" stroke-opacity=".65" stroke-width="1"/><path d="${GL[id]}" transform="translate(${x} ${y})scale(1.7)" fill="none" stroke="${c}" stroke-width="3.4" filter="url(#b3)" opacity=".7"/><path d="${GL[id]}" transform="translate(${x} ${y})scale(1.7)" fill="none" stroke="#eafaff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    const la = id == 'revisor';
    const tx = la ? x + 52 : x,
      ty = la ? y - 6 : y + 62,
      an = la ? 'start' : 'middle';
    g += `<text x="${tx}" y="${ty}" text-anchor="${an}" font-size="15" letter-spacing=".8">${id.toUpperCase()}</text><text x="${tx}" y="${ty + 18}" text-anchor="${an}" font-size="13" class="mo" data-m="${mo}" style="fill:#8fa9cc">${mo}</text>`;
    o += `<g class="nodo" data-r="${id}">${g}</g>`;
  }
  o += `<path d="M175 742L200 700H500L525 742Z" fill="#04112b" stroke="#1b63b8"/><path d="M215 700H485" stroke="#43bfff" stroke-width="2"/><text x="350" y="727" text-anchor="middle" font-size="15" letter-spacing="1">PLANTA <tspan style="fill:#4ade80">EN VIVO</tspan></text>`;
  return `<svg viewBox="0 -78 700 832" aria-hidden="true" focusable="false">${o}<path d="M60 -48H172M528 -48H640" stroke="url(#reg)" stroke-width="1.5"/><linearGradient id="reg" gradientUnits="userSpaceOnUse" x1="60" x2="640"><stop offset="0" stop-color="#1ea7ff" stop-opacity="0"/><stop offset=".25" stop-color="#5fd0ff"/><stop offset=".75" stop-color="#5fd0ff"/><stop offset="1" stop-color="#1ea7ff" stop-opacity="0"/></linearGradient><text x="350" y="-41" text-anchor="middle" font-size="21" font-weight="600" letter-spacing="1.5" style="fill:#49b8ff">ORQUESTADOR DE AGENTES</text><text x="350" y="-18" text-anchor="middle" font-size="13" style="fill:#a9c0e0">Planifica · Implementa · Revisa · Aprueba · Verifica</text></svg>`;
}
