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
      className="w-full overflow-x-auto rounded-[8px] border border-[rgba(241,237,230,0.18)] bg-[#17181B] focus-visible:outline-2 focus-visible:outline-[#C6A477]"
    >
      <table className="w-full min-w-[540px] border-collapse text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-[rgba(198,164,119,0.28)] bg-[#242528]">
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={`px-4 py-3.5 text-sm font-semibold tracking-wide text-[#F1EDE6] ${
                  col.align === 'right' ? 'text-right' : 'text-left'
                }`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[rgba(241,237,230,0.1)]">
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                className="px-4 py-6 text-center text-[15px] text-[#929395]"
              >
                {emptyLabel}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)} className="hover:bg-[#242528]/60">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-4 py-3.5 text-[15px] text-[#F1EDE6] ${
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
      className={`rounded-[6px] border backdrop-blur-md ${
        elevated
          ? 'border-[rgba(198,164,119,0.32)] bg-[#1C1D20]/84 shadow-[0_12px_36px_rgba(0,0,0,0.42)]'
          : 'border-[rgba(241,237,230,0.12)] bg-[#151619]/78 shadow-[0_8px_32px_rgba(0,0,0,0.32)]'
      } p-5 sm:p-6 ${className}`}
    >
      {children}
    </section>
  );
}
