// Draws a fitted frame (fit-frame.ts) as absolutely positioned DOM: rects, text lines, the line
// badge and the legend. Every position comes from the fitted frame in poster units, scaled by
// `scale` (CSS px per poster unit); nothing here decides layout, so the canvas painter for the
// export draws the same picture from the same data.

import type { CSSProperties, ReactNode } from 'react';
import { displayText, lineTop, type FittedItem, type FittedText } from './fit-frame';
import type { Rect, TextStyle } from './layout-spec';
import styles from './Frame.module.css';

interface FrameItemsProps {
  items: readonly FittedItem[];
  /** CSS pixels per poster unit. */
  scale: number;
}

const px = (units: number, scale: number): string => `${units * scale}px`;

function box(rect: Rect, scale: number): CSSProperties {
  return {
    left: px(rect.x, scale),
    top: px(rect.y, scale),
    width: px(rect.width, scale),
    height: px(rect.height, scale),
  };
}

function font(style: TextStyle, size: number, scale: number): CSSProperties {
  return {
    fontFamily: style.family,
    fontWeight: style.weight,
    fontSize: px(size, scale),
    letterSpacing: style.tracking ? `${style.tracking}em` : undefined,
    color: style.color,
  };
}

/** A text block: one absolutely placed line per fitted line, so breaks match the export. */
function TextLines({
  rect,
  fitted,
  style,
  scale,
  placeholder = false,
}: {
  rect: Rect;
  fitted: FittedText;
  style: TextStyle;
  scale: number;
  placeholder?: boolean;
}) {
  const lineBox = fitted.size * style.lineHeight;
  return (
    <>
      {fitted.lines.map((line, i) => (
        <span
          // Lines are positional: their index is their identity.
          // oxlint-disable-next-line react/no-array-index-key
          key={i}
          className={styles.line}
          data-placeholder={placeholder || undefined}
          style={{
            ...font(style, fitted.size, scale),
            left: px(rect.x, scale),
            width: px(rect.width, scale),
            top: px(lineTop(rect, fitted, style, i), scale),
            height: px(lineBox, scale),
            lineHeight: px(lineBox, scale),
            textAlign: style.align,
            opacity: placeholder ? 0.3 : style.opacity,
          }}
        >
          {line}
        </span>
      ))}
    </>
  );
}

function Item({ item, scale }: { item: FittedItem; scale: number }): ReactNode {
  if (item.kind === 'rect') {
    return (
      <div
        className={styles.item}
        aria-hidden="true"
        style={{
          ...box(item.rect, scale),
          background: item.fill ?? undefined,
          border:
            item.stroke && item.strokeWidth > 0
              ? `${px(item.strokeWidth, scale)} solid ${item.stroke}`
              : undefined,
          borderRadius: item.radius ? px(item.radius, scale) : undefined,
          opacity: item.opacity,
        }}
      />
    );
  }
  if (item.kind === 'text') {
    return (
      <div data-frame={item.id} className={styles.group}>
        <TextLines
          rect={item.rect}
          fitted={item.fitted}
          style={item.style}
          scale={scale}
          placeholder={item.placeholder}
        />
      </div>
    );
  }
  if (item.kind === 'badge') {
    const radius = item.shape === 'circle' ? '50%' : item.shape === 'rounded' ? '14%' : undefined;
    const inner: Rect = {
      x: item.rect.x + item.rect.width * 0.08,
      y: item.rect.y + item.rect.height * 0.1,
      width: item.rect.width * 0.84,
      height: item.rect.height * 0.8,
    };
    return (
      <div data-frame="badge" className={styles.group}>
        <div
          className={styles.item}
          aria-hidden="true"
          style={{ ...box(item.rect, scale), background: item.fill, borderRadius: radius }}
        />
        <TextLines rect={inner} fitted={item.fitted} style={item.style} scale={scale} />
      </div>
    );
  }
  const { fitted, style } = item;
  return (
    <ul data-frame="legend" className={styles.legend} aria-label="Lines on this poster">
      {fitted.entries.map((entry) => {
        const sw = entry.swatch;
        return (
          <li key={entry.routeId} className={styles.group}>
            <span
              aria-hidden="true"
              className={styles.item}
              style={{
                ...box(sw.rect, scale),
                background: sw.color,
                borderRadius:
                  sw.shape === 'dot'
                    ? '50%'
                    : sw.shape === 'line'
                      ? px(sw.rect.height / 2, scale)
                      : px(sw.rect.height * 0.18, scale),
              }}
            />
            {entry.badgeText ? (
              <span
                className={styles.centered}
                style={{
                  ...font({ ...style, tracking: 0 }, entry.badgeText.size, scale),
                  fontWeight: Math.max(style.weight, 700),
                  color: entry.badgeText.color,
                  left: px(sw.rect.x, scale),
                  top: px(sw.rect.y, scale),
                  width: px(sw.rect.width, scale),
                  height: px(sw.rect.height, scale),
                  lineHeight: px(sw.rect.height, scale),
                }}
              >
                {entry.badgeText.value}
              </span>
            ) : null}
            {entry.text ? (
              <span
                className={styles.line}
                style={{
                  ...font(style, entry.text.size, scale),
                  left: px(entry.text.x, scale),
                  top: px(entry.text.y - entry.text.size * 0.75, scale),
                  height: px(entry.text.size * 1.5, scale),
                  lineHeight: px(entry.text.size * 1.5, scale),
                  opacity: style.opacity,
                }}
              >
                {displayText(entry.text.value, style)}
              </span>
            ) : null}
          </li>
        );
      })}
      {fitted.more ? (
        <li
          className={styles.line}
          style={{
            ...font(style, fitted.more.size, scale),
            left: px(fitted.more.x, scale),
            top: px(fitted.more.y - fitted.more.size * 0.75, scale),
            lineHeight: px(fitted.more.size * 1.5, scale),
            opacity: 0.7,
          }}
        >
          {fitted.more.value}
        </li>
      ) : null}
    </ul>
  );
}

/** The frame items in paint order. */
export function FrameItems({ items, scale }: FrameItemsProps) {
  return (
    <>
      {items.map((item) => (
        <Item key={item.id} item={item} scale={scale} />
      ))}
    </>
  );
}
