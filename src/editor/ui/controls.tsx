'use client';
// Small UI primitives for the editor and home page: buttons, switches, segmented controls, text,
// color and range fields, sections, badges. Native inputs underneath, so keyboard and screen
// reader behavior come for free; the styles only dress them.

import {
  useId,
  useState,
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type CSSProperties,
  type Ref,
  type ReactNode,
} from 'react';
import type { HexColor } from '@/domain/geo';
import { Icon, type IconName } from './Icon';
import styles from './controls.module.css';

const cx = (...names: (string | false | null | undefined)[]): string =>
  names.filter(Boolean).join(' ');

export { cx };

// --- Buttons -----------------------------------------------------------------------------------

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement> | undefined;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  icon?: IconName | undefined;
  busy?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  busy = false,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(styles.button, styles[variant], size === 'sm' && styles.sm, className)}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? (
        <Icon name="spinner" size={16} className={styles.spin} />
      ) : icon ? (
        <Icon name={icon} size={16} />
      ) : null}
      {children}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** The accessible name, also shown as a tooltip. */
  label: string;
  icon: IconName;
  /** For toggles: on/off (aria-pressed). */
  pressed?: boolean | undefined;
  size?: 'sm' | 'md';
  tone?: 'default' | 'danger';
}

export function IconButton({
  label,
  icon,
  pressed,
  size = 'md',
  tone = 'default',
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={cx(
        styles.iconButton,
        size === 'sm' && styles.iconButtonSm,
        tone === 'danger' && styles.iconDanger,
        className,
      )}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 16 : 18} />
    </button>
  );
}

// --- Switch ------------------------------------------------------------------------------------

export function Switch({
  label,
  checked,
  onChange,
  disabled,
  hint,
  hideLabel = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean | undefined;
  hint?: string | undefined;
  hideLabel?: boolean;
}) {
  return (
    <label className={cx(styles.switchRow, disabled && styles.disabled)}>
      <span className={cx(styles.switchText, hideLabel && styles.visuallyHidden)}>
        <span>{label}</span>
        {hint ? <span className={styles.hint}>{hint}</span> : null}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        className={styles.switchInput}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className={styles.switchTrack} aria-hidden="true">
        <span className={styles.switchThumb} />
      </span>
    </label>
  );
}

// --- Segmented control (a radio group) ---------------------------------------------------------

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  /** Show only the icon (the label stays as the accessible name). */
  iconOnly?: boolean;
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  hideLabel = false,
  size = 'md',
}: {
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  hideLabel?: boolean;
  size?: 'sm' | 'md';
}) {
  const name = useId();
  return (
    <fieldset className={styles.fieldset}>
      <legend className={cx(styles.label, hideLabel && styles.visuallyHidden)}>{label}</legend>
      <div className={cx(styles.segmented, size === 'sm' && styles.segmentedSm)}>
        {options.map((option) => (
          <label
            key={option.value}
            className={cx(styles.segment, option.value === value && styles.segmentOn)}
            title={option.iconOnly ? option.label : undefined}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className={styles.segmentInput}
            />
            {option.icon ? <Icon name={option.icon} size={16} /> : null}
            <span className={option.iconOnly ? styles.visuallyHidden : undefined}>
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// --- Fields ------------------------------------------------------------------------------------

export function TextField({
  label,
  value,
  onChange,
  maxLength,
  placeholder,
  hideLabel = false,
  multiline = false,
  onBlur,
  autoComplete = 'off',
  type = 'text',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  placeholder?: string;
  hideLabel?: boolean;
  multiline?: boolean;
  onBlur?: () => void;
  /** Such as `shipping address-line1` (forms the browser may fill in). */
  autoComplete?: string;
  type?: 'text' | 'email';
}) {
  const id = useId();
  const counter = maxLength !== undefined && value.length > maxLength * 0.8;
  const change = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange(e.target.value);
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor={id} className={cx(styles.label, hideLabel && styles.visuallyHidden)}>
          {label}
        </label>
        {counter ? (
          <span className={styles.counter} aria-live="polite">
            {value.length}/{maxLength}
          </span>
        ) : null}
      </div>
      {multiline ? (
        <textarea
          id={id}
          className={cx(styles.input, styles.textarea)}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={change}
          onBlur={onBlur}
          rows={2}
        />
      ) : (
        <input
          id={id}
          className={styles.input}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={change}
          onBlur={onBlur}
          type={type}
          autoComplete={autoComplete}
          spellCheck={false}
        />
      )}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export function SelectField({
  label,
  value,
  options,
  onChange,
  autoComplete = 'off',
}: {
  label: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  autoComplete?: string;
}) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <select
        id={id}
        className={styles.input}
        value={value}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** A color: a swatch that opens the system picker, plus the hex code to type. */
export function ColorField({
  label,
  value,
  onChange,
  compact = false,
}: {
  label: string;
  value: HexColor;
  onChange: (value: HexColor) => void;
  compact?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value;
  return (
    <div className={cx(styles.colorField, compact && styles.colorCompact)}>
      <label htmlFor={`${id}-pick`} className={styles.colorLabel}>
        {label}
      </label>
      <span className={styles.colorControls}>
        <span className={styles.swatchWrap} style={{ background: value }}>
          <input
            id={`${id}-pick`}
            type="color"
            className={styles.colorInput}
            value={value.toLowerCase()}
            onChange={(e) => onChange(e.target.value)}
          />
        </span>
        {compact ? null : (
          <input
            aria-label={`${label}, hex code`}
            className={cx(styles.input, styles.hexInput)}
            value={shown}
            maxLength={7}
            spellCheck={false}
            onChange={(e) => {
              const next = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`;
              setDraft(next);
              if (HEX.test(next)) onChange(next.toLowerCase());
            }}
            onBlur={() => setDraft(null)}
          />
        )}
      </span>
    </div>
  );
}

const defaultFormat = (value: number): string => String(value);

/** A range slider with its value shown beside it. */
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format = defaultFormat,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  /** The drag ended (pointer up or key up): ends the undo step. */
  onCommit?: () => void;
}) {
  const id = useId();
  const fill = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100;
  const fillStyle: CSSProperties & Record<'--fill', string> = { '--fill': `${fill}%` };
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        <output htmlFor={id} className={styles.sliderValue}>
          {format(value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        className={styles.slider}
        style={fillStyle}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
    </div>
  );
}

// --- Layout pieces -----------------------------------------------------------------------------

export function Section({
  title,
  children,
  actions,
  description,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  description?: ReactNode;
}) {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <div className={styles.sectionHead}>
        <h3 id={id} className={styles.sectionTitle}>
          {title}
        </h3>
        {actions ? <div className={styles.sectionActions}>{actions}</div> : null}
      </div>
      {description ? <p className={styles.sectionDescription}>{description}</p> : null}
      <div className={styles.sectionBody}>{children}</div>
    </section>
  );
}

/** A labelled group of controls (a fieldset whose legend only screen readers see). */
export function Group({
  label,
  className,
  children,
}: {
  label: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <fieldset className={cx(styles.group, className)}>
      <legend className={styles.visuallyHidden}>{label}</legend>
      {children}
    </fieldset>
  );
}

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'sample' | 'live' | 'accent';
  children: ReactNode;
}) {
  return <span className={cx(styles.badge, styles[`badge-${tone}`])}>{children}</span>;
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={styles.empty}>
      <span className={styles.emptyIcon}>
        <Icon name={icon} size={22} />
      </span>
      <p className={styles.emptyTitle}>{title}</p>
      {children ? <p className={styles.emptyBody}>{children}</p> : null}
      {action}
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <output className={styles.spinner}>
      <Icon name="spinner" size={16} className={styles.spin} />
      <span className={styles.visuallyHidden}>{label}</span>
    </output>
  );
}

export function VisuallyHidden({ children }: { children: ReactNode }) {
  return <span className={styles.visuallyHidden}>{children}</span>;
}

/** A keyboard key, for shortcut hints. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className={styles.kbd}>{children}</kbd>;
}
