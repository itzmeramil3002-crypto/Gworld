import React, { useMemo } from 'react';
import type { AlignmentResult, ParsedDataset } from '../types';

interface SequenceAlignmentViewerProps {
  alignment: AlignmentResult;
  dataset?: ParsedDataset;
  compact?: boolean;
}

const CHUNK_SIZE = 54;

export const SequenceAlignmentViewer: React.FC<SequenceAlignmentViewerProps> = ({
  alignment,
  dataset,
  compact = false,
}) => {
  const blocks = useMemo(() => {
    const out: Array<{
      startRef: number;
      queryChunk: string;
      matchChunk: string;
      refChunk: string;
    }> = [];
    let refCursor = alignment.refStartPos;

    for (let i = 0; i < alignment.queryAligned.length; i += CHUNK_SIZE) {
      const queryChunk = alignment.queryAligned.slice(i, i + CHUNK_SIZE);
      const matchChunk = alignment.matchLine.slice(i, i + CHUNK_SIZE);
      const refChunk = alignment.refAligned.slice(i, i + CHUNK_SIZE);
      out.push({ startRef: refCursor, queryChunk, matchChunk, refChunk });
      for (const ch of refChunk) {
        if (ch !== '-') refCursor++;
      }
    }
    return out;
  }, [alignment]);

  const baseBreakdown = useMemo(() => {
    if (!dataset || dataset.length === 0) return [];
    const total = dataset.length;
    const isRna = dataset.format === 'rna' || (dataset.baseCounts.U || 0) > (dataset.baseCounts.T || 0);
    const items = [
      { label: 'A', count: dataset.baseCounts.A || 0, color: '#0E7490' },
      { label: isRna ? 'U' : 'T', count: (isRna ? dataset.baseCounts.U : dataset.baseCounts.T) || 0, color: '#64748B' },
      { label: 'G', count: dataset.baseCounts.G || 0, color: '#1D4ED8' },
      { label: 'C', count: dataset.baseCounts.C || 0, color: '#0F172A' },
    ];
    return items.map((it) => ({
      ...it,
      pct: Number(((it.count / total) * 100).toFixed(1)),
    }));
  }, [dataset]);

  return (
    <div className="space-y-5">
      {/* Legend & metrics row */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
          <span>Ref {alignment.refSeqId} ({alignment.geneSymbol})</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>Range {alignment.refStartPos}–{alignment.refEndPos}</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>Matches {alignment.matches}</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className={alignment.mismatches > 0 ? 'text-amber-700 font-medium' : ''}>
            Mismatches {alignment.mismatches}
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className={alignment.gaps > 0 ? 'text-rose-700 font-medium' : ''}>
            Gaps {alignment.gaps}
          </span>
        </div>
        <div className="flex items-center gap-4 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-slate-200 inline-block" aria-hidden="true" />
            Match (|)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-amber-300 inline-block" aria-hidden="true" />
            Substitution (×)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-rose-300 inline-block" aria-hidden="true" />
            Indel / Gap (-)
          </span>
        </div>
      </div>

      {/* Alignment blocks */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 overflow-x-auto seq-scroll">
        <div className={`font-mono text-xs leading-6 space-y-4 min-w-max ${compact ? 'max-h-72 overflow-y-auto' : ''}`}>
          {blocks.map((block, bIdx) => (
            <div key={bIdx} className="space-y-0.5">
              {/* Query line */}
              <div className="flex items-center gap-3">
                <span className="w-16 text-[11px] text-slate-400 select-none shrink-0 text-right tabular-nums">
                  Qry {bIdx * CHUNK_SIZE + 1}
                </span>
                <div className="flex tracking-[0.06em]">
                  {block.queryChunk.split('').map((ch, idx) => {
                    const mc = block.matchChunk[idx];
                    const isSub = mc === '×';
                    const isGap = mc === ' ';
                    return (
                      <span
                        key={idx}
                        className={`inline-block w-[11px] text-center ${
                          isSub
                            ? 'bg-amber-200 text-amber-950 font-semibold rounded-[2px]'
                            : isGap
                              ? 'bg-rose-200 text-rose-950 font-semibold rounded-[2px]'
                              : 'text-slate-900'
                        }`}
                      >
                        {ch}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Match track */}
              <div className="flex items-center gap-3">
                <span className="w-16 shrink-0" aria-hidden="true" />
                <div className="flex tracking-[0.06em]">
                  {block.matchChunk.split('').map((ch, idx) => (
                    <span
                      key={idx}
                      className={`inline-block w-[11px] text-center select-none ${
                        ch === '|'
                          ? 'text-slate-400'
                          : ch === '×'
                            ? 'text-amber-700 font-bold'
                            : 'text-rose-700 font-bold'
                      }`}
                    >
                      {ch === ' ' ? '·' : ch}
                    </span>
                  ))}
                </div>
              </div>

              {/* Reference line */}
              <div className="flex items-center gap-3">
                <span className="w-16 text-[11px] text-slate-400 select-none shrink-0 text-right tabular-nums">
                  Ref {block.startRef}
                </span>
                <div className="flex tracking-[0.06em]">
                  {block.refChunk.split('').map((ch, idx) => {
                    const mc = block.matchChunk[idx];
                    const isSub = mc === '×';
                    const isGap = mc === ' ';
                    return (
                      <span
                        key={idx}
                        className={`inline-block w-[11px] text-center ${
                          isSub
                            ? 'bg-slate-200 text-slate-900 font-medium rounded-[2px]'
                            : isGap
                              ? 'bg-rose-100 text-rose-900 font-medium rounded-[2px]'
                              : 'text-slate-600'
                        }`}
                      >
                        {ch}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Nucleotide Composition Bar */}
      {baseBreakdown.length > 0 && dataset && dataset.format !== 'protein' && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium text-slate-700">Nucleotide Composition</span>
            <span className="font-mono tabular-nums">
              GC {dataset.gcContent}% · AT {dataset.atContent}% · {dataset.length} nt
            </span>
          </div>
          <div
            className="h-2.5 w-full rounded-sm overflow-hidden flex bg-slate-100"
            role="img"
            aria-label={`Nucleotide composition: ${baseBreakdown.map((b) => `${b.label} ${b.pct}%`).join(', ')}`}
          >
            {baseBreakdown.map((b) => (
              <div
                key={b.label}
                style={{ width: `${b.pct}%`, backgroundColor: b.color }}
                title={`${b.label}: ${b.count} (${b.pct}%)`}
                className="h-full transition-all"
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
            {baseBreakdown.map((b) => (
              <span key={b.label} className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-[2px] inline-block"
                  style={{ backgroundColor: b.color }}
                  aria-hidden="true"
                />
                {b.label}: {b.count} ({b.pct}%)
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
