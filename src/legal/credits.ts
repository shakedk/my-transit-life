// The Credits page's list (src/app/credits/page.tsx). Licenses read from each source and each
// package's package.json (2026-12-30). Add a line here when the app uses a new source.

export interface CreditGroup {
  title: string;
  items: readonly { name: string; url: string; text: string }[];
}

export const CREDITS: readonly CreditGroup[] = [
  {
    title: 'Maps',
    items: [
      {
        name: 'OpenStreetMap',
        url: 'https://www.openstreetmap.org/copyright',
        text: 'map data © OpenStreetMap contributors, under the Open Database License (ODbL).',
      },
      {
        name: 'OpenMapTiles',
        url: 'https://openmaptiles.org/',
        text: 'the vector tile schema of the street maps.',
      },
      {
        name: 'OpenFreeMap',
        url: 'https://openfreemap.org/',
        text: 'free map tiles and fonts for the street maps and our own map styles.',
      },
    ],
  },
  {
    title: 'Transit data',
    items: [
      {
        name: 'Transitland',
        url: 'https://www.transit.land/terms',
        text: 'transit systems, lines and stops, from Interline Technologies. Each feed has its own license; posters print the credits it asks for.',
      },
      {
        name: 'DELFI e.V.',
        url: 'https://www.delfi.de/',
        text: 'the sample Berlin lines (via opendata-oepnv.de), CC BY 4.0. Line colors: Verkehrsverbund Berlin-Brandenburg (VBB), CC BY 4.0.',
      },
    ],
  },
  {
    title: 'Place search',
    items: [
      {
        name: 'Geoapify',
        url: 'https://www.geoapify.com/',
        text: 'place search ("Powered by Geoapify"), with data © OpenStreetMap contributors.',
      },
    ],
  },
  {
    title: 'Software',
    items: [
      { name: 'MapLibre GL JS', url: 'https://maplibre.org/', text: 'BSD-3-Clause.' },
      { name: 'deck.gl', url: 'https://deck.gl/', text: 'MIT.' },
      {
        name: 'transit-braid',
        url: 'https://www.npmjs.com/package/transit-braid',
        text: 'side-by-side lines on shared track, MIT.',
      },
      { name: 'Next.js', url: 'https://nextjs.org/', text: 'MIT.' },
      { name: 'React', url: 'https://react.dev/', text: 'MIT.' },
      { name: 'Zod', url: 'https://zod.dev/', text: 'MIT.' },
      { name: 'Zustand', url: 'https://github.com/pmndrs/zustand', text: 'MIT.' },
      {
        name: 'pdf-lib (Cantoo fork)',
        url: 'https://github.com/cantoo-scribe/pdf-lib',
        text: 'MIT.',
      },
      { name: 'fflate', url: 'https://github.com/101arrowz/fflate', text: 'MIT.' },
      {
        name: 'idb-keyval',
        url: 'https://github.com/jakearchibald/idb-keyval',
        text: 'Apache-2.0.',
      },
      { name: 'bidi-js', url: 'https://github.com/lojjic/bidi-js', text: 'MIT.' },
    ],
  },
  {
    title: 'Fonts',
    items: [
      {
        name: 'Fontsource',
        url: 'https://fontsource.org/',
        text: 'Inter, Space Grotesk, Archivo, Barlow, Barlow Condensed, Oswald, Bebas Neue, IBM Plex Sans, DM Sans, Overpass, Work Sans, Playfair Display, Noto Sans Hebrew and Noto Serif Hebrew, all under the SIL Open Font License 1.1. Served from our own server.',
      },
    ],
  },
];
