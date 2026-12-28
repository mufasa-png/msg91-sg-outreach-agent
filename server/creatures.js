import { isOn } from './countries.js'

// Each country's bot: a glossy sphere wrapped in the country's flag, with a dark visor and two lit eyes.
// A new country only needs its flag in FLAGS. A bot that is off has its eyes closed.
const star = (x, y, r) => `<path fill="#fff" d="M${Array.from({ length: 10 }, (_, i) => {
  const a = (i * 36 - 90) * Math.PI / 180
  const q = i % 2 ? r * 0.4 : r
  return `${(x + q * Math.cos(a)).toFixed(1)} ${(y + q * Math.sin(a)).toFixed(1)}`
}).join('L')}z"/>`

// Drawn on a 200 x 200 square, larger than the sphere so it can be tilted.
const FLAGS = {
  sg: `<rect x="-40" y="-40" width="280" height="280" fill="#F5F6F8"/><path d="M-40-40h280v144q-140 26-280 0z" fill="#E3283A"/>
    <path d="M74 27a22 22 0 1 0 0 40 24 24 0 0 1 0-40z" fill="#fff"/>
    ${[0, 1, 2, 3, 4].map((i) => { const a = (i * 72 - 90) * Math.PI / 180; return star(97 + 14 * Math.cos(a), 47 + 14 * Math.sin(a), 6) }).join('')}`,
  uk: `<rect x="-40" y="-40" width="280" height="280" fill="#1B2F7D"/>
    <g fill="none"><path d="M-30 4Q50 62 100 100T230 196M230 4Q150 62 100 100T-30 196" stroke="#fff" stroke-width="27"/><path d="M-30 4Q50 62 100 100T230 196M230 4Q150 62 100 100T-30 196" stroke="#D5203A" stroke-width="10"/>
    <path d="M100-40v280M-40 96q140 14 280 0" stroke="#fff" stroke-width="48"/><path d="M100-40v280M-40 96q140 14 280 0" stroke="#D5203A" stroke-width="28"/></g>`
}

export function creature(c, size = '') {
  const id = `bot-${c.key}${size ? '-' + size : ''}` // the page can show the same bot twice, in two sizes
  const on = isOn(c)
  const eyes = on
    ? '<g class="eyes" fill="#E9F7FF"><rect x="76" y="91" width="12" height="26" rx="6"/><rect x="112" y="91" width="12" height="26" rx="6"/></g>'
    : '<g fill="#7F93A8"><rect x="72" y="103" width="20" height="5" rx="2.5"/><rect x="108" y="103" width="20" height="5" rx="2.5"/></g>'
  return `<svg class="creature ${size}" viewBox="0 0 200 212" aria-hidden="true">
    <defs>
      <clipPath id="${id}-ball"><circle cx="100" cy="100" r="88"/></clipPath>
      <radialGradient id="${id}-light" cx=".32" cy=".2" r=".95"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset=".28" stop-color="#fff" stop-opacity=".1"/><stop offset=".55" stop-color="#0A1020" stop-opacity="0"/><stop offset="1" stop-color="#0A1020" stop-opacity=".62"/></radialGradient>
      <linearGradient id="${id}-visor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B3546"/><stop offset=".5" stop-color="#121824"/><stop offset="1" stop-color="#070A11"/></linearGradient>
      <radialGradient id="${id}-floor"><stop offset="0" stop-color="#16212C" stop-opacity=".28"/><stop offset="1" stop-color="#16212C" stop-opacity="0"/></radialGradient>
    </defs>
    <ellipse class="floor" cx="100" cy="202" rx="62" ry="9" fill="url(#${id}-floor)"/>
    <g class="float">
      <g clip-path="url(#${id}-ball)"${on ? '' : ' opacity=".92"'}>
        <g transform="rotate(-10 100 100)">${FLAGS[c.key] || '<rect x="-40" y="-40" width="280" height="280" fill="#1E75BA"/>'}</g>
        <rect width="200" height="200" fill="url(#${id}-light)"/>
        <path d="M30 150a86 86 0 0 0 140 0 92 92 0 0 1-140 0z" fill="#fff" opacity=".22"/>
      </g>
      <rect x="45" y="75" width="110" height="58" rx="29" fill="#fff" opacity=".9"/>
      <rect x="48.500" y="78.500" width="103" height="51" rx="25.500" fill="url(#${id}-visor)"/>
      <path d="M62 84h52q-30 4-58 22-1-15 6-22z" fill="#fff" opacity=".1"/>
      ${eyes}
    </g></svg>`
}
