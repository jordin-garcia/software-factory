// Referencia de dibujo, no código de producción. Usa las utilidades de orquestador.js; D son los datos.
const Q = (s, r = document) => r.querySelector(s),
  QA = (s, r = document) => [...r.querySelectorAll(s)],
  svg = (t) => {
    const d = document.createElement('div');
    d.innerHTML = t;
    return d.firstElementChild;
  },
  act = new Set(['implementador', 'revisor']);
const defs = document.createElement('div');
defs.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><filter id="q3" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.5"/></filter><filter id="q6" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="6"/></filter></defs></svg>`;
document.body.prepend(defs);
// hexágono de vidrio
const HX = (x, y, r, c, gl, on, k) =>
  `<g><polygon points="${P(hex(x, y, r))}" fill="none" stroke="${c}" stroke-width="${r * 0.22}" filter="url(#q6)" opacity="${on ? 1 : 0.3}" class="${on ? 'late' : ''}"/><polygon points="${P(hex(x, y, r))}" fill="#041029" stroke="#2399f5" stroke-width="${r * 0.05}"/><polygon points="${P(hex(x, y, r * 0.83))}" fill="${c}" fill-opacity="${on ? 0.28 : 0.1}" stroke="${c}" stroke-opacity=".75" stroke-width="1"/><path d="${gl}" transform="translate(${x} ${y})scale(${k})" fill="none" stroke="${c}" stroke-width="3.6" filter="url(#q3)" opacity=".8"/><path d="${gl}" transform="translate(${x} ${y})scale(${k})" fill="none" stroke="#eefaff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></g>`;
const arco = (a, b, R1, R2, c) => {
  const q = (r, t) => f(c + r * Math.sin(t)) + ' ' + f(c - r * Math.cos(t)),
    l = b - a > Math.PI ? 1 : 0;
  return `M${q(R1, a)}A${R1} ${R1} 0 ${l} 1 ${q(R1, b)}L${q(R2, b)}A${R2} ${R2} 0 ${l} 0 ${q(R2, a)}Z`;
};
const dona = (id, cl, ps, txt) => {
  const S = ps.reduce((a, p) => a + p[1], 0);
  let a = 0,
    o = '';
  ps.forEach(([c, v], i) => {
    if (!v) return;
    const b = a + (v / S) * 2 * Math.PI,
      g = Math.min(0.022, (b - a) / 4),
      d = arco(a + g, b - g, 82, 59, 100);
    o += `<radialGradient id="${id}${i}" gradientUnits="userSpaceOnUse" cx="100" cy="100" r="82"><stop offset=".7" stop-color="${c}" stop-opacity=".4"/><stop offset="1" stop-color="${c}"/></radialGradient><path d="${d}" fill="${c}" filter="url(#q6)" opacity=".5"/><path d="${d}" fill="url(#${id}${i})"/><path d="${arco(a + g, b - g, 82, 80, 100)}" fill="#fff" opacity=".55"/>`;
    a = b;
  });
  return svg(
    `<svg class="${cl}" viewBox="0 0 200 200" aria-hidden="true" focusable="false"><circle cx="100" cy="100" r="92" fill="none" stroke="#2a7fd4" stroke-dasharray="1 5"/><circle cx="100" cy="100" r="96" pathLength="100" fill="none" stroke="#5fd0ff" stroke-width="1.5" stroke-dasharray="7 26.33"/>${o}<circle cx="100" cy="100" r="52" fill="#030c20" stroke="#174a86"/>${txt}</svg>`,
  );
};
Q('.orquestador').innerHTML = orq();
QA('.orquestador .nodo').forEach((n) => {
  const a = act.has(n.dataset.r);
  n.classList.toggle('on', a);
  const m = Q('.mo', n);
  if (a) m.textContent += ' · trabajando';
});
const RO = Object.keys(C);
QA('.tarjeta-agentes li').forEach((l, i) =>
  Q('svg', l).replaceWith(
    svg(
      `<svg width="46" height="46" viewBox="-26 -26 52 52" aria-hidden="true">${HX(0, 0, 22, C[RO[[0, 1, 2, 3, 4][i]]], GL[RO[i]], act.has(RO[i]), 0.85)}</svg>`,
    ),
  ),
);
Q('.avance-dona').replaceWith(
  dona(
    'av',
    'avance-dona',
    QA('.avance-leyenda li').map((l) => [Q('.avance-punto', l).style.backgroundColor, +Q('strong', l).textContent]),
    '',
  ),
);
// cifras clave
const IK = ['M-9-6H9M-9 0H9M-9 6H9M-4-8V-4M3-2V2M-2 4V8', 'M-8 0-3 6 8-6', 'M-5-5H5V5H-5ZM0-9V-5M0 5V9M-9 0H-5M5 0H9'];
QA('.cifra-clave').forEach((c, i) => {
  if (i < 3)
    c.append(
      svg(
        `<svg width="56" height="56" viewBox="-30 -30 60 60" aria-hidden="true">${HX(0, 0, 24, ['#8fdcff', '#4ade80', '#8fdcff'][i], IK[i], i == 2, 1)}</svg>`,
      ),
    );
  else {
    const d = D.issues.map((q) => q.i + q.r + q.p);
    let s = 0;
    const ac = d.map((v) => (s += v)),
      p = ac.map((v, k) => (k ? 'L' : 'M') + f((k * 104) / (d.length - 1)) + ' ' + f(50 - (v / s) * 44)).join('');
    c.append(
      svg(
        `<svg width="108" height="54" viewBox="0 0 108 54" aria-hidden="true"><linearGradient id="ks" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1ea7ff" stop-opacity=".65"/><stop offset="1" stop-color="#1ea7ff" stop-opacity="0"/></linearGradient><path d="${p}L104 52L0 52Z" fill="url(#ks)"/><path d="${p}" fill="none" stroke="#1ea7ff" stroke-width="4" filter="url(#q3)"/><path d="${p}" fill="none" stroke="#a5e6ff" stroke-width="1.6"/><circle cx="104" cy="6" r="2.6" fill="#fff"/></svg>`,
      ),
    );
  }
});
// línea de estaciones
QA('.linea').forEach((L, n) => {
  const vb = L.getAttribute('viewBox').split(' ');
  if (L.classList.contains('ancha')) {
    vb[3] = 395;
    L.setAttribute('viewBox', vb.join(' '));
    QA('g[role="group"]', L).forEach((g) => {
      if (/Bloqueada|pausa/i.test(g.getAttribute('aria-label'))) g.setAttribute('transform', 'translate(0 -105)');
    });
    QA('.enlace-rama', L).forEach((e) => e.setAttribute('y2', 285));
  }
  let df = '';
  QA('g[role="group"]', L).forEach((g, i) => {
    const [a, b] = QA('polygon', g);
    if (!a) return;
    const c = a.getAttribute('stroke'),
      v = a.classList.contains('placa-vacia'),
      id = `pl${n}-${i}`,
      pts = a
        .getAttribute('points')
        .split(' ')
        .map((p) => p.split(',').map(Number)),
      [x, y] = pts[0],
      [x2] = pts[1],
      yb = pts[3][1];
    df += `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="${v ? 0.22 : 0.6}"/><stop offset=".45" stop-color="${c}" stop-opacity="${v ? 0.05 : 0.16}"/><stop offset="1" stop-color="${c}" stop-opacity="${v ? 0.1 : 0.36}"/></linearGradient>`;
    a.setAttribute('fill', '#030d22');
    a.setAttribute('stroke-width', 1.4);
    a.setAttribute('stroke-opacity', v ? 0.55 : 1);
    b.setAttribute('fill', `url(#${id})`);
    b.setAttribute('fill-opacity', 1);
    b.insertAdjacentHTML(
      'afterend',
      `<path d="M${x + 2} ${y + 1}H${x2 - 2}" stroke="#fff" stroke-opacity="${v ? 0.25 : 0.8}" stroke-width="1.5"/><path d="M${x + 8} ${yb - 5}h${x2 - x - 8}" stroke="${c}" stroke-width="3" stroke-dasharray="6 3" opacity="${v ? 0.3 : 0.95}"/>${v ? '' : `<path d="${`M${x - 5} ${y + 12}V${y - 5}H${x + 12}`}M${x2 + 19} ${yb - 12}V${yb + 5}H${x2 + 2}" fill="none" stroke="${c}" stroke-width="2"/>`}`,
    );
  });
  Q('defs', L).insertAdjacentHTML('beforeend', df);
  QA('[aria-label^="Agente "]', L).forEach((g) => {
    const r = RO.find((k) => g.getAttribute('aria-label').toLowerCase().includes(k)),
      p = QA('polygon', g)
        .map((e) => e.getBBox())
        .sort((a, b) => b.width - a.width)[0];
    const bb = p && p.width ? p : null;
    let cx, cy;
    const pol = Q('polygon', g)
      .getAttribute('points')
      .split(/\s+/)
      .map((q) => q.split(',').map(Number));
    cx = (Math.min(...pol.map((q) => q[0])) + Math.max(...pol.map((q) => q[0]))) / 2;
    cy = (Math.min(...pol.map((q) => q[1])) + Math.max(...pol.map((q) => q[1]))) / 2;
    [...g.children].forEach((e) => {
      if (e.tagName !== 'text') e.remove();
    });
    g.insertAdjacentHTML(
      'afterbegin',
      HX(
        cx,
        cy - (L.classList.contains('ancha') ? 7 : 3),
        L.classList.contains('ancha') ? 25 : 20,
        C[r],
        GL[r],
        act.has(r),
        L.classList.contains('ancha') ? 1.1 : 0.9,
      ),
    );
  });
  if (L.classList.contains('ancha')) {
    let o = '';
    for (const k of [-13, 13]) o += `<path d="M10 ${165 + k}H990" stroke="#1e8fff" stroke-width="1" opacity=".5"/>`;
    for (let i = 0; i < 6; i++) {
      const x = 126 + i * 144;
      for (const k of [-13, 13]) o += `<circle cx="${x + 14}" cy="${165 + k}" r="2.2" fill="#ff8a3d"/>`;
    }
    Q('[data-testid="conducto-pista"]', L).insertAdjacentHTML('beforebegin', o);
  }
});
// costo
{
  const d = D.issues,
    W = 640,
    H = 230,
    tot = (q) => q.i + q.r + q.p,
    mx = Math.max(...d.map(tot)) * 1.12,
    x = (k) => 34 + (k * (W - 42)) / (d.length - 1),
    y = (v) => H - 24 - (v / mx) * (H - 34),
    nom = (q) => (q.p ? 'Especificación #' : 'Tarea #') + q.n,
    T = d.map((q, k) => (k ? 'L' : 'M') + f(x(k)) + ' ' + f(y(tot(q)))).join('');
  // Las especificaciones no pasan por el Revisor: no tienen punto en su línea, en lugar de caer a 0.
  const V = d
    .map((q, k) => [q, k])
    .filter(([q]) => !q.p)
    .map(([q, k], n) => (n ? 'L' : 'M') + f(x(k)) + ' ' + f(y(q.r)))
    .join('');
  let g = '';
  for (let v = 0; v <= 2; v += 0.5)
    g += `<path d="M34 ${f(y(v))}H${W - 8}" stroke="#143256"/><text x="27" y="${f(y(v) + 4)}" text-anchor="end" font-size="12" fill="#9aabc9"${v % 1 ? ' class="fino"' : ''}>${e2(v).slice(0, 3)}</text>`;
  d.forEach((q, k) => {
    if (k % 6 == 0)
      g += `<text x="${f(x(k) + (k == d.length - 1 ? 8 : 0))}" y="${H - 4}" text-anchor="${k == d.length - 1 ? 'end' : 'middle'}" font-size="12" fill="#9aabc9"${k % 12 ? ' class="fino"' : ''}>#${q.n}</text>`;
  });
  const km = d.reduce((m, q, k) => (tot(q) > tot(d[m]) ? k : m), 0),
    u = d.length - 1,
    pt = (k, v, c) =>
      `<circle cx="${f(x(k))}" cy="${f(y(v))}" r="6" fill="#071430"/><circle cx="${f(x(k))}" cy="${f(y(v))}" r="4" fill="${c}"/>`;
  const G = svg(
    `<svg class="grafico-linea" viewBox="0 0 ${W} ${H}" aria-hidden="true"><linearGradient id="ar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1ea7ff" stop-opacity=".3"/><stop offset="1" stop-color="#1ea7ff" stop-opacity="0"/></linearGradient>${g}<path d="${T}L${W - 8} ${H - 24}L34 ${H - 24}Z" fill="url(#ar)"/><path d="${T}" fill="none" stroke="#1ea7ff" stroke-width="6" filter="url(#q3)" opacity=".85"/><path d="${T}" fill="none" stroke="#e3f6ff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><path d="${V}" fill="none" stroke="#fbbf24" stroke-width="4" opacity=".45" filter="url(#q3)"/><path d="${V}" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${pt(km, tot(d[km]), '#e3f6ff')}<text x="${f(x(km) - 10)}" y="${f(y(tot(d[km])) + 4)}" text-anchor="end" font-size="13" font-weight="600" fill="#e6f1ff">#${d[km].n} · ${e2(tot(d[km]))}</text>${pt(u, tot(d[u]), '#e3f6ff')}<g class="mira" visibility="hidden"><path stroke="#8fdcff" stroke-opacity=".7"/><circle r="4.5" fill="#e3f6ff" stroke="#071430" stroke-width="2"/><circle r="4.5" fill="#fbbf24" stroke="#071430" stroke-width="2"/></g></svg>`,
  );
  const caja = document.createElement('div');
  caja.className = 'caja-costo';
  caja.tabIndex = 0;
  caja.setAttribute('role', 'group');
  caja.setAttribute(
    'aria-label',
    'Costo por issue. Con las flechas se recorre; todos los valores están en la tabla de debajo.',
  );
  Q('.grafico-linea').replaceWith(caja);
  const glo = document.createElement('div');
  glo.className = 'globo';
  glo.setAttribute('role', 'status');
  glo.hidden = true;
  caja.append(G, glo);
  caja.insertAdjacentHTML(
    'afterend',
    '<p class="ley"><span><i style="background:#e3f6ff"></i>Total por issue, en USD</span><span><i style="background:#fbbf24"></i>Parte del Revisor</span></p><details class="tabla-costo"><summary>Ver los ' +
      d.length +
      ' issues en una tabla</summary><div><table><thead><tr><th scope="col">Issue</th><th scope="col">Total</th><th scope="col">Revisor</th></tr></thead><tbody>' +
      [...d]
        .reverse()
        .map(
          (q) =>
            '<tr><th scope="row">' +
            nom(q) +
            '</th><td>' +
            e2(tot(q)) +
            '</td><td>' +
            (q.p ? '—' : e2(q.r)) +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table></div></details>',
  );
  let K = u;
  const mira = Q('.mira', G),
    ver = (k) => {
      K = Math.max(0, Math.min(u, k));
      const q = d[K],
        [c1, c2] = QA('circle', mira);
      mira.setAttribute('visibility', 'visible');
      Q('path', mira).setAttribute('d', 'M' + f(x(K)) + ' 8V' + (H - 24));
      c1.setAttribute('cx', x(K));
      c1.setAttribute('cy', y(tot(q)));
      c2.setAttribute('cx', x(K));
      c2.setAttribute('cy', y(q.r));
      c2.style.display = q.p ? 'none' : '';
      glo.hidden = false;
      glo.replaceChildren();
      for (const [c, v, n] of [
        [null, nom(q), ''],
        ['#e3f6ff', e2(tot(q)) + ' USD', 'Total'],
        ...(q.p ? [] : [['#fbbf24', e2(q.r) + ' USD', 'Revisor']]),
      ]) {
        const l = document.createElement('div');
        if (c) {
          const s = document.createElement('i');
          s.style.background = c;
          l.append(s);
        }
        const b = document.createElement(c ? 'strong' : 'span');
        b.textContent = v;
        l.append(b, ' ' + n);
        glo.append(l);
      }
      const p = (x(K) / W) * 100;
      glo.style.left = p + '%';
      glo.style.transform = 'translateX(' + (p > 60 ? 'calc(-100% - 12px)' : '12px') + ')';
    },
    no = () => {
      glo.hidden = true;
      mira.setAttribute('visibility', 'hidden');
    };
  caja.onpointermove = (e) => {
    const b = G.getBoundingClientRect();
    ver(Math.round(((((e.clientX - b.left) / b.width) * W - 34) / (W - 42)) * u));
  };
  caja.onpointerleave = no;
  caja.onfocus = () => {
    if (caja.matches(':focus-visible')) ver(K);
  };
  caja.onblur = no;
  caja.onkeydown = (e) => {
    const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (s) {
      e.preventDefault();
      ver(K + s);
    }
    if (e.key == 'Escape') no();
  };
}
{
  const t = { p: 0, i: 0, r: 0 };
  D.issues.forEach((q) => {
    for (const k in t) t[k] += q[k];
  });
  Q('.dona-costo').replaceWith(
    dona(
      'dc',
      'dona-costo',
      [
        [C.planificador, t.p],
        [C.implementador, t.i],
        [C.revisor, t.r],
      ],
      `<text x="100" y="104" text-anchor="middle" font-size="25" font-weight="600" fill="#e6f1ff">${e2(t.p + t.i + t.r)}</text><text x="100" y="122" text-anchor="middle" font-size="12" fill="#8fa9cc">USD</text>`,
    ),
  );
}
// barras segmentadas
const env = (b, cl) => {
  const w = document.createElement('div'),
    p = document.createElement('div');
  w.className = cl;
  p.className = 'pista-seg';
  b.before(w);
  w.append(p);
  p.append(b);
};
QA('.barra-apilada').forEach((b) => env(b, 'brillo-seg'));
QA('.barra-delegacion-relleno').forEach((b) => env(b, ''));
// medidor
{
  const v = D.m.porcentaje,
    mi = D.m.minimoPorcentaje,
    X = 130,
    Y = 122,
    q = (r, p) => {
      const a = Math.PI * (1 - p / 100);
      return [X + r * Math.cos(a), Y - r * Math.sin(a)];
    },
    ar = (a, b, r) => `M${q(r, a).map(f).join(' ')}A${r} ${r} 0 0 1 ${q(r, b).map(f).join(' ')}`;
  let t = '';
  for (let p = 0; p <= 100; p += 5)
    t += `<path d="M${q(76, p).map(f)}L${q(p % 25 ? 71 : 66, p).map(f)}" stroke="#3b8fe0" opacity="${p % 25 ? 0.5 : 1}"/>`;
  const a = Math.PI * (1 - v / 100),
    nx = Math.sin(a) * 4,
    ny = Math.cos(a) * 4;
  Q('.medidor-delegacion').replaceWith(
    svg(
      `<svg class="medidor-delegacion" viewBox="-34 0 328 158" aria-hidden="true"><linearGradient id="mg" gradientUnits="userSpaceOnUse" x1="34" x2="226" y1="0" y2="0"><stop offset="0" stop-color="#12a0ff"/><stop offset=".55" stop-color="#5fd0ff"/><stop offset="1" stop-color="#ff8a3d"/></linearGradient><path d="${ar(0, 100, 96)}" fill="none" stroke="#4a2a1c" stroke-width="17"/><path d="${ar(0, 100, 96)}" fill="none" stroke="#ff8a3d" stroke-opacity=".25" stroke-width="15"/><path d="${ar(0, v, 96)}" fill="none" stroke="#2fb0ff" stroke-width="17" filter="url(#q6)" opacity=".7"/><path d="${ar(0, v, 96)}" fill="none" stroke="url(#mg)" stroke-width="16"/><path d="${ar(0, v, 103)}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.2"/>${t}<path d="M${q(84, mi).map(f)}L${q(108, mi).map(f)}" stroke="#fff" stroke-width="2.5"/><text x="${f(q(113, mi)[0])}" y="${f(q(113, mi)[1] + 4)}" font-size="11" fill="#c3d5ee">mín. ${mi} %</text><path d="M${f(X + nx)} ${f(Y + ny)}L${q(80, v).map(f)}L${f(X - nx)} ${f(Y - ny)}Z" fill="#ff8a3d"/><circle cx="${X}" cy="${Y}" r="7" fill="#04122c" stroke="#ff8a3d" stroke-width="2"/><text x="${X}" y="153" text-anchor="middle" font-size="24" font-weight="600" fill="#e6f1ff">${String(v).replace('.', ',')} %</text></svg>`,
    ),
  );
}
