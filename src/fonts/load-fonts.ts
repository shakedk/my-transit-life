// Loads the open poster fonts (src/domain/fonts.ts) from the @fontsource packages: the CSS
// declares the @font-face rules, the browser downloads a file only when text uses it, and Next
// bundles the files, so no font CDN is needed. Imported once, by the root layout.
// Static (non-variable) families load the weights FONTS lists for them.

import '@fontsource-variable/inter/index.css';
// Hebrew fallbacks after every poster font: serif for serif stacks, else sans (src/text/fonts.ts).
import '@fontsource-variable/noto-sans-hebrew/index.css';
import '@fontsource-variable/noto-serif-hebrew/index.css';
import '@fontsource-variable/space-grotesk/index.css';
import '@fontsource-variable/archivo/index.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-condensed/400.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource-variable/oswald/index.css';
import '@fontsource/bebas-neue/400.css';
import '@fontsource-variable/ibm-plex-sans/index.css';
import '@fontsource-variable/dm-sans/index.css';
import '@fontsource-variable/overpass/index.css';
import '@fontsource-variable/work-sans/index.css';
import '@fontsource-variable/playfair-display/index.css';
