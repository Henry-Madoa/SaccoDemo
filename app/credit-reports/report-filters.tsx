'use client';

import { useQueryWriter } from '@/components/ui/filters';

/** The delinquency report's two filters, written to the URL so the view is shareable. */
export function ReportFilters({ products, productId, minClass }: { products: { id: number; name: string }[]; productId: number | null; minClass: string }) {
  const { write } = useQueryWriter();
  return (
    <div className="inline" style={{ gap: 8 }}>
      <select value={productId ?? ''} aria-label="Loan product" onChange={(e) => write('product', e.target.value)}>
        <option value="">All products</option>
        {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <select value={minClass} aria-label="From class" onChange={(e) => write('minClass', e.target.value)}>
        <option value="PERFORMING">Every disbursed loan</option>
        <option value="WATCH">Watch and worse</option>
        <option value="SUBSTANDARD">Substandard and worse</option>
        <option value="DOUBTFUL">Doubtful and loss</option>
        <option value="LOSS">Loss only</option>
      </select>
    </div>
  );
}
