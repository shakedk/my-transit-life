'use client';
// The free phase's part of "Order a print": the invite code, the email and the shipping address.
// The browser may fill the address in (autocomplete); the server checks it again.

import { useMemo } from 'react';
import {
  countryOptions,
  FREE_FORM_LABELS as LABELS,
  needsState,
  type FreeForm,
} from '@/shop/free-order';
import { SelectField, TextField } from '../ui/controls';
import styles from './FreeOrderForm.module.css';

export function FreeOrderForm({
  form,
  onChange,
}: {
  form: FreeForm;
  onChange: (form: FreeForm) => void;
}) {
  const countries = useMemo(
    () => [{ value: '', label: 'Choose a country' }, ...countryOptions()],
    [],
  );
  const set = (key: keyof FreeForm) => (value: string) => onChange({ ...form, [key]: value });
  const required = needsState(form.country);
  return (
    <div className={styles.form} data-testid="free-order-form">
      <TextField
        label={LABELS.code}
        value={form.code}
        onChange={set('code')}
        maxLength={40}
        placeholder="XXXX-XXXX-XXXX"
      />
      <TextField
        label={LABELS.email}
        type="email"
        value={form.email}
        onChange={set('email')}
        maxLength={254}
        autoComplete="email"
      />
      <p className={styles.hint}>We email you only about this order.</p>
      <TextField
        label={LABELS.name}
        value={form.name}
        onChange={set('name')}
        maxLength={100}
        autoComplete="shipping name"
      />
      <SelectField
        label={LABELS.country}
        value={form.country}
        options={countries}
        onChange={set('country')}
        autoComplete="shipping country"
      />
      <TextField
        label={LABELS.line1}
        value={form.line1}
        onChange={set('line1')}
        maxLength={200}
        autoComplete="shipping address-line1"
      />
      <TextField
        label={LABELS.line2}
        value={form.line2}
        onChange={set('line2')}
        maxLength={200}
        autoComplete="shipping address-line2"
      />
      <div className={styles.row}>
        <TextField
          label={LABELS.city}
          value={form.city}
          onChange={set('city')}
          maxLength={100}
          autoComplete="shipping address-level2"
        />
        <TextField
          label={required ? LABELS.postalCode : `${LABELS.postalCode} (if any)`}
          value={form.postalCode}
          onChange={set('postalCode')}
          maxLength={20}
          autoComplete="shipping postal-code"
        />
      </div>
      <TextField
        label={required ? LABELS.state : `${LABELS.state} (if any)`}
        value={form.state}
        onChange={set('state')}
        maxLength={100}
        autoComplete="shipping address-level1"
      />
    </div>
  );
}
