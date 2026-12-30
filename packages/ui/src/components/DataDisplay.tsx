import type { ReactNode } from 'react';
import { formatInrFromPaise } from '@gahariel/domain';

export interface MoneyAmountProps {
  paise: number;
  showPaise?: boolean;
  showSign?: boolean;
  className?: string;
}

/**
 * Displays exact integer paise formatted in Indian Numbering System (en-IN)
 * using tabular numerals and high-contrast Pearl Ivory / Semantic tones.
 */
export function MoneyAmount({
  paise,
  showPaise = false,
  showSign = false,
  className = '',
}: MoneyAmountProps) {
  const formatted = formatInrFromPaise(paise, { showPaise, showSign });
  return <span className={`tabular-nums font-semibold ${className}`}>{formatted}</span>;
}

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  caption: string;
  columns: readonly TableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  emptyLabel: string;
}

export function DataTable<T>({ caption, columns, rows, rowKey, emptyLabel }: DataTableProps<T>) {
  return (
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className="w-full overflow-x-auto rounded-[8px] border border-[var(--gh-hairline-strong)] bg-[var(--gh-surface)] focus-visible:outline-2 focus-visible:outline-[var(--gh-accent)]"
    >
      <table className="w-full min-w-[540px] border-collapse text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-[var(--gh-hairline-strong)] bg-[var(--gh-bg-soft)]">
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={`px-4 py-3.5 text-sm font-semibold tracking-wide text-[var(--gh-ink)] ${
                  col.align === 'right' ? 'text-right' : 'text-left'
                }`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--gh-hairline)]">
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                className="px-4 py-6 text-center text-[15px] text-[var(--gh-ink-muted)]"
              >
                {emptyLabel}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)} className="hover:bg-[var(--gh-bg-soft)]">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-4 py-3.5 text-[15px] text-[var(--gh-ink)] ${
                      col.align === 'right' ? 'text-right tabular-nums' : 'text-left'
                    }`}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function SurfaceCard({
  children,
  className = '',
  elevated = false,
}: {
  children: ReactNode;
  className?: string;
  elevated?: boolean;
}) {
  return (
    <section
      className={`rounded-[6px] backdrop-blur-md ${
        elevated ? 'gh-glass-strong' : 'gh-glass'
      } p-5 sm:p-6 ${className}`}
    >
      {children}
    </section>
  );
}
