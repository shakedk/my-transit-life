'use client';
// Step 4: how the poster looks: text, layout and paper, map background, colors (palette presets
// and each route's color), fonts, and line and stop sizes. Rapid changes (typing, dragging a
// slider or the color picker) coalesce into one undo step per control.

import { useId, useMemo, type CSSProperties } from 'react';
import { useRoutes } from '@/data/hooks';
import { FONT_IDS, FONTS, type FontId } from '@/domain/fonts';
import type { HexColor } from '@/domain/geo';
import { ORIENTATIONS, PAPER_SIZES } from '@/domain/paper';
import {
  BASEMAP_LABELS,
  BASEMAP_TONES,
  currentNetwork,
  DOT_SHAPES,
  LAYOUT_IDS,
  POSTER_LIMITS,
  type Basemap,
  type LayoutId,
  type Palette,
  type Poster,
} from '@/domain/poster';
import {
  basemapChoices,
  basemapLabels,
  basemapTone,
  isDesignedStyle,
  plainBasemap,
  tiledBasemap,
} from '@/map/basemaps';
import { autoBadgeText } from '@/poster/content';
import { layoutFonts } from '@/poster/layouts';
import {
  applyLayoutFonts,
  applyLook,
  applyPalette,
  currentLook,
  applyRouteColors,
  hasLayoutFonts,
  setBadgeText,
  setBasemap,
  setFonts,
  setLayoutId,
  setOrientation,
  setPalette,
  setPaper,
  setRouteColor,
  setStyle,
  setSubtitle,
  setTitle,
} from '../actions';
import { useNetworkProvider } from '../data/network-data';
import { LOOKS, lookPalette } from '../looks';
import { PALETTE_PRESETS, ROUTE_COLOR_SETS } from '../palettes';
import { useEditorStore, type UpdateOptions } from '../store';
import {
  Button,
  ColorField,
  Group,
  Section,
  Segmented,
  Slider,
  TextField,
  cx,
} from '../ui/controls';
import { RoutePill } from './RoutePill';
import { basemapName, LayoutThumb, LookPreview, MapPreview, sameBasemapChoice } from './previews';
import styles from './steps.module.css';

const LAYOUT_LABELS: Record<LayoutId, string> = {
  classic: 'Classic',
  'full-bleed': 'Full bleed',
  swiss: 'Swiss',
  framed: 'Framed',
};

const TONE_LABELS: Record<(typeof BASEMAP_TONES)[number], string> = {
  natural: 'Natural',
  muted: 'Muted',
  faded: 'Faded',
};

const PLACE_NAME_LABELS: Record<(typeof BASEMAP_LABELS)[number], string> = {
  none: 'None',
  minimal: 'Few',
  all: 'All',
};

const DOT_LABELS: Record<(typeof DOT_SHAPES)[number], string> = {
  circle: 'Circle',
  ring: 'Ring',
  square: 'Square',
  bar: 'Bar',
  none: 'None',
};

const PALETTE_FIELDS: readonly { key: keyof Palette; label: string }[] = [
  { key: 'paper', label: 'Paper' },
  { key: 'ink', label: 'Text' },
  { key: 'accent', label: 'Accent' },
  { key: 'stopFill', label: 'Stop fill' },
  { key: 'stopStroke', label: 'Stop outline' },
];

function useEdit() {
  const update = useEditorStore((s) => s.update);
  return (edit: (p: Poster) => Poster, coalesce?: string) => {
    const options: UpdateOptions = coalesce ? { coalesce } : {};
    update(edit, options);
  };
}

function TextSection() {
  const text = useEditorStore((s) => s.poster.text);
  const layoutId = useEditorStore((s) => s.poster.layout.id);
  const routes = useEditorStore((s) => s.poster.routes);
  const autoBadge = useMemo(() => autoBadgeText({ routes }), [routes]);
  const edit = useEdit();
  return (
    <Section title="Text">
      <TextField
        label="Title"
        value={text.title}
        maxLength={POSTER_LIMITS.title}
        placeholder="Your city, your line"
        onChange={(v) => edit((p) => setTitle(p, v), 'text.title')}
      />
      <TextField
        label="Subtitle"
        value={text.subtitle}
        maxLength={POSTER_LIMITS.subtitle}
        placeholder="A line about it"
        multiline
        onChange={(v) => edit((p) => setSubtitle(p, v), 'text.subtitle')}
      />
      {layoutId === 'swiss' ? (
        <>
          <TextField
            label="Badge"
            value={text.badgeText ?? ''}
            maxLength={POSTER_LIMITS.badge}
            placeholder={autoBadge ? `Automatic: ${autoBadge}` : 'Automatic'}
            onChange={(v) => edit((p) => setBadgeText(p, v), 'text.badgeText')}
          />
          <p className={styles.tip}>
            The big square of the Swiss layout. Leave it empty for the line’s name, the lines’
            shared letter or their count.
          </p>
        </>
      ) : null}
    </Section>
  );
}

function LayoutSection() {
  const layout = useEditorStore((s) => s.poster.layout);
  const palette = useEditorStore((s) => s.poster.palette);
  const basemap = useEditorStore((s) => s.poster.basemap);
  const edit = useEdit();
  const name = useId();
  const mapColor = basemap.kind === 'plain' ? basemap.color : basemap.fallbackColor;
  const thumbColors: CSSProperties & Record<`--thumb-${'paper' | 'ink' | 'map'}`, string> = {
    '--thumb-paper': palette.paper,
    '--thumb-ink': palette.ink,
    '--thumb-map': mapColor,
  };
  return (
    <Section title="Layout">
      <fieldset className={styles.fieldset}>
        <legend className={styles.visuallyHidden}>Layout</legend>
        <div className={styles.layoutGrid} style={thumbColors}>
          {LAYOUT_IDS.map((id) => (
            <label key={id} className={cx(styles.layoutCard, layout.id === id && styles.cardOn)}>
              <input
                type="radio"
                name={name}
                className={styles.cardInput}
                checked={layout.id === id}
                onChange={() => edit((p) => setLayoutId(p, id))}
              />
              <span className={styles.layoutThumb}>
                <LayoutThumb id={id} landscape={layout.orientation === 'landscape'} />
              </span>
              <span className={styles.cardLabel}>{LAYOUT_LABELS[id]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Segmented
        label="Paper size"
        value={layout.paper}
        options={PAPER_SIZES.map((size) => ({ value: size, label: size }))}
        onChange={(paper) => edit((p) => setPaper(p, paper))}
      />
      <Segmented
        label="Orientation"
        value={layout.orientation}
        options={ORIENTATIONS.map((o) => ({
          value: o,
          label: o === 'portrait' ? 'Portrait' : 'Landscape',
          icon: o,
        }))}
        onChange={(orientation) => edit((p) => setOrientation(p, orientation))}
      />
    </Section>
  );
}

function BackgroundSection() {
  const basemap = useEditorStore((s) => s.poster.basemap);
  const palette = useEditorStore((s) => s.poster.palette);
  const edit = useEdit();
  const name = useId();
  const choices = basemapChoices(palette);
  const plain = choices.filter((c) => c.basemap.kind === 'plain');
  const ours = choices.filter(
    (c) => c.basemap.kind !== 'plain' && isDesignedStyle(c.basemap.style),
  );
  const streets = choices.filter(
    (c) => c.basemap.kind !== 'plain' && !isDesignedStyle(c.basemap.style),
  );

  const pick = (choice: Basemap) => {
    edit((p) => {
      const current = p.basemap.kind === 'plain' ? p.basemap.color : p.basemap.fallbackColor;
      // Keep the poster's current map color for the plain background, and the place-name
      // setting from one street map to another (each style brings its own tone).
      const labels = p.basemap.kind === 'plain' ? undefined : p.basemap.labels;
      const next: Basemap =
        choice.kind === 'plain'
          ? { kind: 'plain', color: current }
          : labels
            ? { ...choice, labels }
            : choice;
      return setBasemap(p, next);
    });
  };

  const card = (choice: { label: string; basemap: Basemap }) => {
    const on = sameBasemapChoice(basemap, choice.basemap);
    const shown =
      choice.basemap.kind === 'plain' && basemap.kind === 'plain' ? basemap : choice.basemap;
    return (
      <label key={choice.label} className={cx(styles.mapCard, on && styles.cardOn)}>
        <input
          type="radio"
          name={name}
          className={styles.cardInput}
          checked={on}
          onChange={() => pick(choice.basemap)}
        />
        <span className={styles.mapPreview}>
          <MapPreview basemap={shown} palette={palette} />
        </span>
        <span className={styles.cardLabel}>{basemapName(choice.basemap, choice.label)}</span>
      </label>
    );
  };

  return (
    <Section title="Map background">
      <fieldset className={styles.fieldset}>
        <legend className={styles.visuallyHidden}>Map background</legend>
        <p className={styles.groupLabel}>Plain</p>
        <div className={styles.mapGrid}>{plain.map(card)}</div>
        <p className={styles.groupLabel}>Poster maps</p>
        <div className={styles.mapGrid}>{ours.map(card)}</div>
        <p className={styles.groupLabel}>Street maps</p>
        <div className={styles.mapGrid}>{streets.map(card)}</div>
      </fieldset>
      {basemap.kind === 'plain' ? (
        <ColorField
          label="Background color"
          value={basemap.color}
          onChange={(color) =>
            edit((p) => setBasemap(p, { kind: 'plain', color }), 'basemap.color')
          }
        />
      ) : (
        <>
          <Segmented
            label="Map tone"
            value={basemapTone(basemap)}
            size="sm"
            options={BASEMAP_TONES.map((tone) => ({ value: tone, label: TONE_LABELS[tone] }))}
            onChange={(tone) =>
              edit((p) =>
                p.basemap.kind === 'openfreemap' ? setBasemap(p, { ...p.basemap, tone }) : p,
              )
            }
          />
          <Segmented
            label="Place names"
            value={basemapLabels(basemap)}
            size="sm"
            options={BASEMAP_LABELS.map((labels) => ({
              value: labels,
              label: PLACE_NAME_LABELS[labels],
            }))}
            onChange={(labels) =>
              edit((p) =>
                p.basemap.kind === 'plain' ? p : setBasemap(p, { ...p.basemap, labels }),
              )
            }
          />
          <p className={styles.tip}>
            “Few” keeps district and water names, quietly. Map names always sit under the lines.
            “Poster colors” and “Land and water” follow the poster’s palette. All maps ©
            OpenStreetMap contributors, via OpenFreeMap.
          </p>
        </>
      )}
    </Section>
  );
}

function ColorsSection() {
  const palette = useEditorStore((s) => s.poster.palette);
  const routes = useEditorStore((s) => s.poster.routes);
  const network = useEditorStore((s) => currentNetwork(s.poster));
  const edit = useEdit();
  const name = useId();
  const provider = useNetworkProvider();
  // The feed's own colors, for "Network colors" (the provider caches the route list). Only the
  // current network's list is read: routes of other networks keep their colors.
  const networkRoutes = useRoutes(routes.length > 0 ? (network?.id ?? null) : null, { provider });

  const feedColors = useMemo(() => {
    if (networkRoutes.status !== 'success') return null;
    const byId = new Map(networkRoutes.data.map((r) => [r.id, r.color]));
    const colors = routes.map((r) => byId.get(r.id) ?? null);
    return colors.some((c) => c !== null) ? colors : null;
  }, [networkRoutes, routes]);

  const presetOn = (preset: (typeof PALETTE_PRESETS)[number]) =>
    PALETTE_FIELDS.every(
      ({ key }) => preset.palette[key].toLowerCase() === palette[key].toLowerCase(),
    );

  return (
    <>
      <Section title="Palette">
        <fieldset className={styles.fieldset}>
          <legend className={styles.visuallyHidden}>Palette presets</legend>
          <div className={styles.paletteGrid}>
            {PALETTE_PRESETS.map((preset) => (
              <label
                key={preset.id}
                className={cx(styles.paletteCard, presetOn(preset) && styles.cardOn)}
              >
                <input
                  type="radio"
                  name={name}
                  className={styles.cardInput}
                  checked={presetOn(preset)}
                  onChange={() => edit((p) => applyPalette(p, preset.palette, preset.mapColor))}
                />
                <span
                  className={styles.paletteSwatch}
                  style={{ background: preset.palette.paper }}
                  aria-hidden="true"
                >
                  <span style={{ background: preset.mapColor }} />
                  <span style={{ background: preset.palette.ink }} />
                  <span style={{ background: preset.palette.accent }} />
                </span>
                <span className={styles.cardLabel}>{preset.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className={styles.colorList}>
          {PALETTE_FIELDS.map(({ key, label }) => (
            <ColorField
              key={key}
              label={label}
              value={palette[key]}
              onChange={(color) => edit((p) => setPalette(p, { [key]: color }), `palette.${key}`)}
            />
          ))}
        </div>
      </Section>
      <Section title="Route colors">
        {routes.length === 0 ? (
          <p className={styles.muted}>Add routes to color them.</p>
        ) : (
          <>
            <Group label="Recolor every route" className={styles.colorSets}>
              {feedColors ? (
                <button
                  type="button"
                  className={styles.colorSet}
                  onClick={() =>
                    edit((p) => ({
                      ...p,
                      routes: p.routes.map((r, i) => ({ ...r, color: feedColors[i] ?? r.color })),
                    }))
                  }
                >
                  <span className={styles.colorSetSwatches} aria-hidden="true">
                    {routes.slice(0, 4).map((r, i) => (
                      <span key={r.id} style={{ background: feedColors[i] ?? '#cfcbc1' }} />
                    ))}
                  </span>
                  Network colors
                </button>
              ) : null}
              {ROUTE_COLOR_SETS.map((set) => (
                <button
                  key={set.id}
                  type="button"
                  className={styles.colorSet}
                  onClick={() => edit((p) => applyRouteColors(p, set.colors))}
                >
                  <span className={styles.colorSetSwatches} aria-hidden="true">
                    {set.colors.slice(0, 4).map((c) => (
                      <span key={c} style={{ background: c }} />
                    ))}
                  </span>
                  {set.label}
                </button>
              ))}
            </Group>
            <div className={styles.colorList}>
              {routes.map((route) => (
                <div key={route.id} className={styles.routeColorRow}>
                  <RoutePill name={route.shortName} color={route.color} />
                  <ColorField
                    label={route.name || route.shortName}
                    value={route.color}
                    onChange={(color: HexColor) =>
                      edit((p) => setRouteColor(p, route.id, color), `route.color.${route.id}`)
                    }
                  />
                </div>
              ))}
            </div>
          </>
        )}
      </Section>
    </>
  );
}

function FontPicker({
  label,
  value,
  sample,
  onChange,
}: {
  label: string;
  value: FontId;
  sample: string;
  onChange: (font: FontId) => void;
}) {
  const name = useId();
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.groupLabel}>{label}</legend>
      <div className={styles.fontGrid}>
        {FONT_IDS.map((id) => (
          <label key={id} className={cx(styles.fontCard, value === id && styles.cardOn)}>
            <input
              type="radio"
              name={name}
              className={styles.cardInput}
              checked={value === id}
              onChange={() => onChange(id)}
            />
            <span
              className={styles.fontSample}
              style={{ fontFamily: FONTS[id].family }}
              aria-hidden="true"
            >
              {sample}
            </span>
            <span className={styles.fontName}>{FONTS[id].label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function FontsSection() {
  const fonts = useEditorStore((s) => s.poster.fonts);
  const layoutId = useEditorStore((s) => s.poster.layout.id);
  const own = useEditorStore((s) => !hasLayoutFonts(s.poster));
  const edit = useEdit();
  const preferred = layoutFonts(layoutId);
  const names =
    preferred.title === preferred.body
      ? FONTS[preferred.title].label
      : `${FONTS[preferred.title].label} and ${FONTS[preferred.body].label}`;
  return (
    <Section
      title="Fonts"
      description="Open-licensed typefaces, bundled with the app. Each layout brings its own until you pick one here."
    >
      {own ? (
        <div className={styles.inlineNote}>
          <span>
            The {LAYOUT_LABELS[layoutId]} layout is designed for {names}.
          </span>
          <Button size="sm" onClick={() => edit((p) => applyLayoutFonts(p))}>
            Use them
          </Button>
        </div>
      ) : null}
      <FontPicker
        label="Title"
        value={fonts.title}
        sample="Aa"
        onChange={(title) => edit((p) => setFonts(p, { title }))}
      />
      <FontPicker
        label="Labels and subtitle"
        value={fonts.body}
        sample="Ag"
        onChange={(body) => edit((p) => setFonts(p, { body }))}
      />
    </Section>
  );
}

function LinesSection() {
  const style = useEditorStore((s) => s.poster.style);
  const checkpoint = useEditorStore((s) => s.checkpoint);
  const edit = useEdit();
  return (
    <Section title="Lines and stops">
      <Slider
        label="Line width"
        value={style.lineWidth}
        min={1}
        max={24}
        step={0.5}
        format={(v) => `${v}`}
        onChange={(lineWidth) => edit((p) => setStyle(p, { lineWidth }), 'style.lineWidth')}
        onCommit={checkpoint}
      />
      <Slider
        label="Gap between lines"
        value={style.lineGap}
        min={0}
        max={16}
        step={0.5}
        onChange={(lineGap) => edit((p) => setStyle(p, { lineGap }), 'style.lineGap')}
        onCommit={checkpoint}
      />
      <Segmented
        label="Stop shape"
        value={style.dot.shape}
        options={DOT_SHAPES.map((shape) => ({ value: shape, label: DOT_LABELS[shape] }))}
        size="sm"
        onChange={(shape) => edit((p) => setStyle(p, { dot: { ...p.style.dot, shape } }))}
      />
      <Slider
        label="Stop size"
        value={style.dot.size}
        min={2}
        max={40}
        onChange={(size) =>
          edit((p) => setStyle(p, { dot: { ...p.style.dot, size } }), 'style.dot.size')
        }
        onCommit={checkpoint}
      />
      <Slider
        label="Label size"
        value={style.labelSize}
        min={6}
        max={60}
        onChange={(labelSize) => edit((p) => setStyle(p, { labelSize }), 'style.labelSize')}
        onCommit={checkpoint}
      />
    </Section>
  );
}

function LooksSection() {
  const poster = useEditorStore((s) => s.poster);
  const edit = useEdit();
  const name = useId();
  const on = currentLook(poster);
  const lineColors = poster.routes.slice(0, 3).map((r) => r.color);
  return (
    <Section title="Looks">
      <fieldset className={styles.fieldset}>
        <legend className={styles.visuallyHidden}>Looks</legend>
        <div className={styles.lookGrid}>
          {LOOKS.map((look) => {
            const { palette } = lookPalette(look);
            const basemap =
              look.map === 'plain' ? plainBasemap(palette.paper) : tiledBasemap(look.map, palette);
            return (
              <label
                key={look.id}
                className={cx(styles.lookCard, on?.id === look.id && styles.cardOn)}
              >
                <input
                  type="radio"
                  name={name}
                  className={styles.cardInput}
                  checked={on?.id === look.id}
                  onChange={() => edit((p) => applyLook(p, look))}
                />
                <span className={styles.lookPreview}>
                  <LookPreview
                    basemap={basemap}
                    palette={palette}
                    titleFont={FONTS[look.fonts.title].family}
                    lineColors={lineColors}
                  />
                </span>
                <span className={styles.cardLabel}>{look.label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <p className={styles.tip}>
        A look sets the palette, the map and the fonts. Your lines keep their colors. Change any
        part below.
      </p>
    </Section>
  );
}

export function StyleStep() {
  return (
    <>
      <LooksSection />
      <TextSection />
      <LayoutSection />
      <BackgroundSection />
      <ColorsSection />
      <FontsSection />
      <LinesSection />
    </>
  );
}
