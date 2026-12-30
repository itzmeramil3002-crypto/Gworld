import React from 'react';
import { ArrowRight, Trash2 } from 'lucide-react';
import type { UnifiedAnalysisResponse } from '../types';

interface HistoryViewProps {
  items: UnifiedAnalysisResponse[];
  onSelect: (entry: UnifiedAnalysisResponse) => void;
  onDelete: (id: string) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({ items, onSelect, onDelete }) => {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Analysis History
        </h1>
        <p className="text-sm text-slate-600">
          Re-open any previous unified analysis run with full sequence alignment, disease recognition, and drug discovery results.
        </p>
      </div>

      {items.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl py-16 px-6 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800">No saved analyses yet</p>
          <p className="text-xs text-slate-500">
            Submit a genetic dataset on the Analyzer tab to store your first 3-stage run.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
          {items.map((entry) => {
            const gene = entry.stage1?.matchedGene || entry.matchedReference?.symbol || entry.dataset.identifier || 'Query';
            const disease =
              entry.stage2?.primaryDisease?.name ||
              entry.matchedReference?.associatedDiseases[0]?.name ||
              'Database comparison';
            const topDrug = entry.stage3?.drugs[0]?.name || entry.liveData.pubchemCompounds[0]?.name || '—';

            return (
              <div
                key={entry.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <span className="font-mono font-bold text-slate-900">{gene}</span>
                    <span className="text-sm font-medium text-[#1D4ED8] truncate">{disease}</span>
                  </div>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {entry.sampleLabel} · {new Date(entry.timestamp).toLocaleString()}
                    {entry.alignment ? ` · ${entry.alignment.identityPercent.toFixed(1)}% id` : ''}
                    {topDrug !== '—' ? ` · Top drug: ${topDrug}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelect(entry)}
                    className="px-3.5 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    Open Report
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete analysis ${entry.sampleLabel}`}
                    onClick={() => onDelete(entry.id)}
                    className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
