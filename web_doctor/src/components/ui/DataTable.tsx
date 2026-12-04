import React from 'react';

export interface DataTableColumn<T> {
  key: string;
  header: React.ReactNode;
  widthClass?: string;
  align?: 'left' | 'center' | 'right';
  headerClassName?: string;
  cellClassName?: string;
  onHeaderClick?: () => void;
  render: (item: T) => React.ReactNode;
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  rowKey: (item: T) => string;
  emptyMessage?: string;
  emptyContent?: React.ReactNode;
  isLoading?: boolean;
  loadingRows?: React.ReactNode;
  minWidthClass?: string;
  tableLayout?: 'fixed' | 'auto';
  onRowClick?: (item: T) => void;
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  emptyMessage = 'Không có dữ liệu phù hợp.',
  emptyContent,
  isLoading = false,
  loadingRows,
  minWidthClass = 'min-w-[980px]',
  tableLayout = 'fixed',
  onRowClick,
}: DataTableProps<T>) {
  const alignCls = (align: 'left' | 'center' | 'right' = 'left') =>
    align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';

  const layoutCls = tableLayout === 'fixed' ? 'table-fixed' : 'table-auto';

  return (
    <div className="overflow-x-auto">
      <table className={`w-full ${layoutCls} border-collapse text-xs ${minWidthClass}`}>
        <colgroup>
          {columns.map((col) => (
            <col key={col.key} className={col.widthClass} />
          ))}
        </colgroup>
        <thead>
          <tr className="bg-slate-50/90 border-b border-slate-100 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            {columns.map((col) => (
              <th
                key={col.key}
                onClick={col.onHeaderClick}
                className={`py-3.5 px-4 whitespace-nowrap ${alignCls(col.align)} ${
                  col.onHeaderClick ? 'cursor-pointer hover:bg-slate-100/70 transition-colors select-none group' : ''
                } ${col.headerClassName ?? ''}`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {isLoading ? (
            loadingRows ?? (
              <tr>
                <td colSpan={columns.length} className="py-12 text-center text-slate-400">
                  Đang tải dữ liệu...
                </td>
              </tr>
            )
          ) : data.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className={emptyContent ? '' : 'py-12 text-center text-slate-400'}>
                {emptyContent ?? emptyMessage}
              </td>
            </tr>
          ) : (
            data.map((item) => (
              <tr
                key={rowKey(item)}
                onClick={onRowClick ? () => onRowClick(item) : undefined}
                className={`hover:bg-slate-50/70 transition-colors ${onRowClick ? 'cursor-pointer' : ''}`}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`py-3.5 px-4 align-middle overflow-hidden ${alignCls(col.align)} ${col.cellClassName ?? ''}`}
                  >
                    {col.render(item)}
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
