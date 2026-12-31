'use client';
// The right panel: properties of what is selected (a route, a stop or its label, a sticker), or
// of the poster itself when nothing is.

import type { ReactNode } from 'react';
import { ROUTE_PALETTE } from '@/data/palette';
import {
  DOT_SHAPES,
  TEXT_ANCHORS,
  type DotStyle,
  type Poster,
  type Sticker,
} from '@/domain/poster';
import { paperMm } from '@/domain/paper';
import {
  defaultLabelText,
  isAutoLabel,
  isInterchange,
  isStopShown,
  manualOffset,
  placeLabelByHand,
  resetLabelPlacement,
  removeRoute,
  removeSticker,
  renameLabel,
  reorderSticker,
  setLabel,
  setName,
  setRouteColor,
  setStopDot,
  setStopShown,
  updateSticker,
  type ZMove,
} from './actions';
import { creditedNetworks, networkCredit } from '@/poster/content';
import { placeLabel } from './area';
import { useSearchArea } from './data/area-data';
import { MODE_LABELS } from './modes';
import { StickerThumb, stickerName } from './steps/StickersStep';
import { RoutePill } from './steps/RoutePill';
import { useEditorStore } from './store';
import { labelSpots, useUiStore } from './ui-store';
import {
  Button,
  ColorField,
  Group,
  IconButton,
  Kbd,
  Section,
  Segmented,
  Slider,
  Switch,
  TextField,
  cx,
} from './ui/controls';
import { Icon } from './ui/Icon';
import styles from './Inspector.module.css';

/** The server ends a credit it could not complete with this (server/transitland/normalize.ts). */
const INCOMPLETE_CREDIT = 'Check the data license before printing';

const ANCHOR_LABELS: Record<(typeof TEXT_ANCHORS)[number], string> = {
  start: 'Left',
  middle: 'Center',
  end: 'Right',
};

/** Closes the panel: clears the selection, and closes the drawer on narrow screens. */
function useClosePanel(): () => void {
  const select = useEditorStore((s) => s.select);
  const setInspectorOpen = useUiStore((s) => s.setInspectorOpen);
  return () => {
    select(null);
    setInspectorOpen(false);
  };
}

function Header({
  kind,
  title,
  onClose,
  closeLabel = 'Clear selection (Esc)',
  drawerOnly = false,
}: {
  kind: string;
  title: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  /** The close button shows only where the panel is a drawer. */
  drawerOnly?: boolean;
}) {
  return (
    <div className={styles.header}>
      <div className={styles.headerText}>
        <span className={styles.kind}>{kind}</span>
        <h2 className={styles.title}>{title}</h2>
      </div>
      {onClose ? (
        <IconButton
          icon="close"
          label={closeLabel}
          onClick={onClose}
          className={drawerOnly ? styles.drawerOnly : undefined}
        />
      ) : null}
    </div>
  );
}

function PosterPanel({ poster }: { poster: Poster }) {
  const update = useEditorStore((s) => s.update);
  const fit = useEditorStore((s) => s.fit);
  const setStep = useUiStore((s) => s.setStep);
  const close = useClosePanel();
  const mm = paperMm(poster.layout.paper, poster.layout.orientation);
  const shown = poster.stops.filter(isStopShown).length;
  const area = useSearchArea();
  // The systems with lines on the poster (those it credits).
  const systems = poster.routes.length > 0 ? creditedNetworks(poster) : [];
  // The credit the poster prints (networkCredit), without the map's part.
  const credit = networkCredit(poster);
  return (
    <>
      <Header
        kind="Poster"
        title={poster.name || 'Untitled poster'}
        onClose={close}
        closeLabel="Close properties"
        drawerOnly
      />
      <Section title="Details">
        <TextField
          label="Name in My posters"
          value={poster.name}
          maxLength={200}
          onChange={(name) => update((p) => setName(p, name), { coalesce: 'name' })}
        />
        <dl className={styles.facts}>
          <div>
            <dt>Place</dt>
            <dd>{area?.place ? placeLabel(area.place) : '—'}</dd>
          </div>
          <div>
            <dt>Systems</dt>
            <dd>{systems.map((n) => n.name).join(', ') || '—'}</dd>
          </div>
          <div>
            <dt>Lines</dt>
            <dd>{poster.routes.length}</dd>
          </div>
          <div>
            <dt>Paper</dt>
            <dd>
              {poster.layout.paper} · {mm.width} × {mm.height} mm
            </dd>
          </div>
          <div>
            <dt>Stops shown</dt>
            <dd>
              {shown} of {poster.stops.length}
            </dd>
          </div>
          <div>
            <dt>Stickers</dt>
            <dd>{poster.stickers.length}</dd>
          </div>
        </dl>
        {poster.routes.length > 0 ? (
          <Button icon="fit" onClick={() => fit()}>
            Fit map to routes
          </Button>
        ) : (
          <Button variant="primary" onClick={() => setStep(area?.bbox ? 'lines' : 'place')}>
            {area?.bbox ? 'Pick lines' : 'Find a place'}
          </Button>
        )}
      </Section>
      {credit ? (
        <Section title="Data credit">
          <p className={styles.note}>{credit}</p>
          {credit.includes(INCOMPLETE_CREDIT) ? (
            <p className={styles.warning} role="note">
              This credit may be incomplete: check the data license before printing.
            </p>
          ) : null}
        </Section>
      ) : null}
      <Section title="Shortcuts">
        <ul className={styles.shortcuts}>
          <li>
            <span>Undo / redo</span>
            <span>
              <Kbd>⌘</Kbd>
              <Kbd>Z</Kbd> · <Kbd>⇧</Kbd>
              <Kbd>⌘</Kbd>
              <Kbd>Z</Kbd>
            </span>
          </li>
          <li>
            <span>Nudge selection</span>
            <span>
              <Kbd>←</Kbd>
              <Kbd>→</Kbd>
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
            </span>
          </li>
          <li>
            <span>Nudge ×10</span>
            <span>
              <Kbd>⇧</Kbd> + arrows
            </span>
          </li>
          <li>
            <span>Remove / hide</span>
            <Kbd>Delete</Kbd>
          </li>
          <li>
            <span>Clear selection</span>
            <Kbd>Esc</Kbd>
          </li>
        </ul>
        <p className={styles.note}>On Windows and Linux, use Ctrl instead of ⌘.</p>
      </Section>
    </>
  );
}

function RoutePanel({ poster, routeId }: { poster: Poster; routeId: string }) {
  const update = useEditorStore((s) => s.update);
  const fit = useEditorStore((s) => s.fit);
  const close = useClosePanel();
  const setStep = useUiStore((s) => s.setStep);
  const route = poster.routes.find((r) => r.id === routeId);
  if (!route) return null;
  const stops = poster.stops.filter((s) => s.routeIds.includes(route.id));
  // Colors may come in either case (feeds use upper case): compare them folded.
  const current = route.color.toLowerCase();
  return (
    <>
      <Header
        kind="Route"
        title={
          <span className={styles.titleRow}>
            <RoutePill name={route.shortName} color={route.color} />
            <span>{route.name || `${MODE_LABELS[route.mode]} ${route.shortName}`}</span>
          </span>
        }
        onClose={close}
      />
      <Section title="Color">
        <Group label="Quick colors" className={styles.swatches}>
          {ROUTE_PALETTE.map((color) => (
            <button
              key={color}
              type="button"
              className={cx(
                styles.swatchButton,
                current === color.toLowerCase() && styles.swatchOn,
              )}
              style={{ background: color }}
              aria-label={`Use ${color}`}
              aria-pressed={current === color.toLowerCase()}
              onClick={() => update((p) => setRouteColor(p, route.id, color))}
            />
          ))}
        </Group>
        <ColorField
          label="Custom color"
          value={route.color}
          onChange={(color) =>
            update((p) => setRouteColor(p, route.id, color), {
              coalesce: `route.color.${route.id}`,
            })
          }
        />
      </Section>
      <Section title="About">
        <dl className={styles.facts}>
          <div>
            <dt>Type</dt>
            <dd>{MODE_LABELS[route.mode]}</dd>
          </div>
          <div>
            <dt>Stops</dt>
            <dd>
              {stops.filter(isStopShown).length} shown of {stops.length}
            </dd>
          </div>
          <div>
            <dt>Interchanges</dt>
            <dd>{stops.filter(isInterchange).length}</dd>
          </div>
          {route.onestopId ? (
            <div>
              <dt>Onestop id</dt>
              <dd className={styles.mono}>{route.onestopId}</dd>
            </div>
          ) : null}
        </dl>
        <div className={styles.actions}>
          <Button icon="fit" onClick={() => fit([route.id])}>
            Fit map to it
          </Button>
          <Button icon="stop" onClick={() => setStep('stops')}>
            Edit stops
          </Button>
          <Button
            variant="danger"
            icon="trash"
            onClick={() => update((p) => removeRoute(p, route.id))}
          >
            Remove
          </Button>
        </div>
      </Section>
    </>
  );
}

function StopPanel({
  poster,
  stopId,
  part,
}: {
  poster: Poster;
  stopId: string;
  part: 'stop' | 'label';
}) {
  const update = useEditorStore((s) => s.update);
  const select = useEditorStore((s) => s.select);
  const close = useClosePanel();
  const stop = poster.stops.find((s) => s.id === stopId);
  if (!stop) return null;
  const shown = isStopShown(stop);
  const routes = poster.routes.filter((r) => stop.routeIds.includes(r.id));
  const dot: DotStyle = stop.dot ?? poster.style.dot;
  const custom = stop.dot !== null && shown;
  const auto = isAutoLabel(stop.label);
  const key = `stop.${stop.id}`;
  const defaultLabel = defaultLabelText(poster, stop.id);
  return (
    <>
      <Header kind="Stop" title={stop.name} onClose={close} />
      <Section title="Stop">
        <Switch
          label="Show this stop"
          checked={shown}
          onChange={(on) => update((p) => setStopShown(p, stop.id, on))}
        />
        <div className={styles.pills}>
          {routes.map((r) => (
            <RoutePill key={r.id} name={r.shortName} color={r.color} />
          ))}
          {routes.length > 1 ? <span className={styles.note}>Interchange</span> : null}
        </div>
      </Section>
      <Section title="Label">
        <Switch
          label="Show label"
          checked={stop.label.visible}
          disabled={!shown}
          onChange={(visible) => update((p) => setLabel(p, stop.id, { visible }))}
        />
        <TextField
          label="Label text"
          value={stop.label.text}
          maxLength={120}
          onChange={(text) =>
            update((p) => setLabel(p, stop.id, { text }), { coalesce: `${key}.text` })
          }
          // Left empty, the label goes back to its default (part of the same undo step).
          onBlur={() =>
            update(
              (p) =>
                renameLabel(p, stop.id, p.stops.find((s) => s.id === stop.id)?.label.text ?? ''),
              { coalesce: `${key}.text` },
            )
          }
        />
        <Segmented
          label="Placement"
          value={auto ? 'auto' : 'hand'}
          options={[
            { value: 'auto', label: 'Automatic' },
            { value: 'hand', label: 'By hand' },
          ]}
          size="sm"
          onChange={(placement) =>
            update((p) =>
              placement === 'auto'
                ? resetLabelPlacement(p, stop.id)
                : placeLabelByHand(p, stop.id, labelSpots.current.get(stop.id)),
            )
          }
        />
        {auto ? (
          <p className={styles.note}>
            The map finds a free spot beside the stop. Drag the label on the poster, or use the
            arrow keys, to place it yourself.
          </p>
        ) : (
          <>
            <Segmented
              label="Alignment"
              value={stop.label.anchor}
              options={TEXT_ANCHORS.map((a) => ({ value: a, label: ANCHOR_LABELS[a] }))}
              size="sm"
              onChange={(anchor) => update((p) => setLabel(p, stop.id, { anchor }))}
            />
            <div className={styles.pair}>
              <Slider
                label="Offset X"
                value={stop.label.offset[0]}
                min={-300}
                max={300}
                onChange={(x) =>
                  update(
                    (p) => setLabel(p, stop.id, { offset: manualOffset(x, stop.label.offset[1]) }),
                    { coalesce: `${key}.offset` },
                  )
                }
              />
              <Slider
                label="Offset Y"
                value={stop.label.offset[1]}
                min={-300}
                max={300}
                onChange={(y) =>
                  update(
                    (p) => setLabel(p, stop.id, { offset: manualOffset(stop.label.offset[0], y) }),
                    { coalesce: `${key}.offset` },
                  )
                }
              />
            </div>
          </>
        )}
        {stop.label.text !== defaultLabel ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => update((p) => setLabel(p, stop.id, { text: defaultLabel }))}
          >
            Reset to “{defaultLabel}”
          </Button>
        ) : null}
      </Section>
      {shown ? (
        <Section title="Dot">
          <Switch
            label="Custom dot"
            hint={custom ? 'This stop has its own dot.' : 'Uses the poster’s stop style.'}
            checked={custom}
            onChange={(on) => update((p) => setStopDot(p, stop.id, on ? { ...p.style.dot } : null))}
          />
          {custom ? (
            <>
              <Segmented
                label="Shape"
                value={dot.shape}
                size="sm"
                options={DOT_SHAPES.filter((s) => s !== 'none').map((s) => ({
                  value: s,
                  label: s[0]?.toUpperCase() + s.slice(1),
                }))}
                onChange={(shape) => update((p) => setStopDot(p, stop.id, { ...dot, shape }))}
              />
              <Slider
                label="Size"
                value={dot.size}
                min={2}
                max={60}
                onChange={(size) =>
                  update((p) => setStopDot(p, stop.id, { ...dot, size }), {
                    coalesce: `${key}.dot`,
                  })
                }
              />
              <ColorField
                label="Fill"
                value={dot.fill ?? poster.palette.stopFill}
                onChange={(fill) =>
                  update((p) => setStopDot(p, stop.id, { ...dot, fill }), {
                    coalesce: `${key}.fill`,
                  })
                }
              />
              <ColorField
                label="Outline"
                value={dot.stroke ?? poster.palette.stopStroke}
                onChange={(stroke) =>
                  update((p) => setStopDot(p, stop.id, { ...dot, stroke }), {
                    coalesce: `${key}.stroke`,
                  })
                }
              />
            </>
          ) : null}
        </Section>
      ) : null}
      <Section title="Arrow keys move">
        <Segmented
          label="Arrow keys move"
          hideLabel
          size="sm"
          value={part}
          options={[
            { value: 'label', label: 'The label' },
            { value: 'stop', label: 'The stop' },
          ]}
          onChange={(kind) => select({ kind, id: stop.id })}
        />
        <p className={styles.note}>
          <Kbd>Shift</Kbd> moves 10× further. Dragging on the poster works too.
        </p>
      </Section>
    </>
  );
}

function StickerPanel({ poster, stickerId }: { poster: Poster; stickerId: string }) {
  const update = useEditorStore((s) => s.update);
  const close = useClosePanel();
  const checkpoint = useEditorStore((s) => s.checkpoint);
  const index = poster.stickers.findIndex((s) => s.id === stickerId);
  const sticker = poster.stickers[index];
  if (!sticker) return null;
  const last = poster.stickers.length - 1;
  const key = `sticker.${sticker.id}`;
  const change = (patch: Partial<Omit<Sticker, 'id'>>, coalesce?: string) =>
    update((p) => updateSticker(p, sticker.id, patch), coalesce ? { coalesce } : {});
  const move = (to: ZMove) => update((p) => reorderSticker(p, sticker.id, to));

  return (
    <>
      <Header kind="Sticker" title={stickerName(sticker.source)} onClose={close} />
      <Section title="Sticker">
        <div className={styles.stickerPreview}>
          <StickerThumb
            source={sticker.source}
            flipX={sticker.flipX === true}
            className={styles.stickerPreviewThumb}
          />
        </div>
        <Slider
          label="Size"
          value={Math.round(sticker.size * 100)}
          min={2}
          max={80}
          format={(v) => `${v}%`}
          onChange={(v) => change({ size: v / 100 }, `${key}.size`)}
          onCommit={checkpoint}
        />
        <Slider
          label="Rotation"
          value={sticker.rotation}
          min={-180}
          max={180}
          format={(v) => `${v}°`}
          onChange={(rotation) => change({ rotation }, `${key}.rotation`)}
          onCommit={checkpoint}
        />
        <div className={styles.pair}>
          <Slider
            label="Across"
            value={Math.round(sticker.x * 100)}
            min={0}
            max={100}
            format={(v) => `${v}%`}
            onChange={(v) => change({ x: v / 100 }, `${key}.position`)}
            onCommit={checkpoint}
          />
          <Slider
            label="Down"
            value={Math.round(sticker.y * 100)}
            min={0}
            max={100}
            format={(v) => `${v}%`}
            onChange={(v) => change({ y: v / 100 }, `${key}.position`)}
            onCommit={checkpoint}
          />
        </div>
        <Switch
          label="Flip horizontally"
          checked={sticker.flipX === true}
          onChange={(flipX) => change({ flipX })}
        />
      </Section>
      <Section title="Arrange">
        <Group label="Stacking order" className={styles.arrange}>
          <IconButton
            icon="toFront"
            label="Bring to front"
            disabled={index === last}
            onClick={() => move('front')}
          />
          <IconButton
            icon="arrowUp"
            label="Bring forward"
            disabled={index === last}
            onClick={() => move('forward')}
          />
          <IconButton
            icon="arrowDown"
            label="Send backward"
            disabled={index === 0}
            onClick={() => move('backward')}
          />
          <IconButton
            icon="toBack"
            label="Send to back"
            disabled={index === 0}
            onClick={() => move('back')}
          />
          <span className={styles.layer}>
            Layer {index + 1} of {poster.stickers.length}
          </span>
        </Group>
        <Button
          variant="danger"
          icon="trash"
          onClick={() => update((p) => removeSticker(p, sticker.id))}
        >
          Delete sticker
        </Button>
      </Section>
      <p className={styles.footnote}>
        <Icon name="keyboard" size={14} /> Arrow keys nudge it; <Kbd>Delete</Kbd> removes it.
      </p>
    </>
  );
}

export function Inspector() {
  const poster = useEditorStore((s) => s.poster);
  const selection = useEditorStore((s) => s.selection);
  const drawerOpen = useUiStore((s) => s.inspectorOpen);
  let body: ReactNode;
  switch (selection?.kind) {
    case 'route':
      body = <RoutePanel poster={poster} routeId={selection.id} />;
      break;
    case 'stop':
    case 'label':
      body = <StopPanel poster={poster} stopId={selection.id} part={selection.kind} />;
      break;
    case 'sticker':
      body = <StickerPanel poster={poster} stickerId={selection.id} />;
      break;
    default:
      body = <PosterPanel poster={poster} />;
  }
  return (
    <aside
      id="inspector"
      className={cx(styles.inspector, (selection || drawerOpen) && styles.open)}
      aria-label="Properties"
      data-testid="inspector"
    >
      {body}
    </aside>
  );
}
