import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import s from './controls.module.css';
import { cx } from '../lib/cx';

interface FieldShellProps {
  label: ReactNode;
  optional?: boolean;
  children: (id: string) => ReactNode;
  count?: { value: number; max: number };
}

function FieldShell({ label, optional, children, count }: FieldShellProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={s.fieldLabel}>
        {label} {optional && <span className={s.fieldOptional}>(optional)</span>}
      </label>
      {children(id)}
      {count && (
        <div className={cx(s.fieldCount, count.value > count.max && s.fieldCountOver)} aria-live="polite">
          {count.value}/{count.max}
        </div>
      )}
    </div>
  );
}

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: ReactNode;
  optional?: boolean;
  display?: boolean;
}

export function TextField({ label, optional, display, className, ...rest }: TextFieldProps) {
  return (
    <FieldShell label={label} optional={optional}>
      {(id) => <input id={id} className={cx(s.input, display && s.inputDisplay, className)} {...rest} />}
    </FieldShell>
  );
}

interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: ReactNode;
  optional?: boolean;
  max?: number;
}

export function TextAreaField({ label, optional, max, className, value, ...rest }: TextAreaFieldProps) {
  const length = typeof value === 'string' ? value.length : 0;
  return (
    <FieldShell label={label} optional={optional} count={max ? { value: length, max } : undefined}>
      {(id) => <textarea id={id} className={cx(s.textarea, className)} value={value} {...rest} />}
    </FieldShell>
  );
}
