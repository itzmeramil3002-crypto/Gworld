import React, { useMemo, useState } from 'react';
import { HUMAN_REFERENCE_GENES, SAMPLE_DATASETS } from '../data/referenceDb';
import { matchDatasetToReferences, parseGeneticDataset } from '../lib/genomics';
import { SequenceAlignmentViewer } from './SequenceAlignmentViewer';

export const SequenceMatchView: React.FC = () => {
  const [selectedSymbol, setSelectedSymbol] = useState<string>('HBB');
  const [queryText, setQueryText] = useState<string>(SAMPLE_DATASETS[0].dataset);

  const selectedRef = useMemo(
    () => HUMAN_REFERENCE_GENES.find((g) => g.symbol === selectedSymbol) ?? HUMAN_REFERENCE_GENES[0],
    [selectedSymbol]
  );

  const parsed = useMemo(() => parseGeneticDataset(queryText), [queryText]);

  const alignmentData = useMemo(() => {
    if (parsed.sequence.length < 12) return null;
    const result = matchDatasetToReferences(parsed, [selectedRef]);
    return result.best;
  }, [parsed, selectedRef]);

  const allRankings = useMemo(() => {
    if (parsed.sequence.length < 12) return [];
    return matchDatasetToReferences(parsed, HUMAN_REFERENCE_GENES).topMatches;
  }, [parsed]);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Pairwise Sequence Matcher
        </h1>
        <p className="text-sm text-slate-600 max-w-2xl">
          Compare a nucleotide query sequence directly against the stored human GRCh38/RefSeq reference loci using semi-global Needleman-Wunsch alignment.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Controls */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="ref-gene-select" className="text-xs font-semibold text-slate-700 block">
              Target Human Reference Locus
            </label>
            <select
              id="ref-gene-select"
              value={selectedSymbol}
              onChange={(e) => setSelectedSymbol(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            >
              {HUMAN_REFERENCE_GENES.map((g) => (
                <option key={g.symbol} value={g.symbol}>
                  {g.symbol} — {g.name} ({g.refSeqId})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="matcher-query" className="text-xs font-semibold text-slate-700">
                Query Sequence (FASTA or DNA)
              </label>
              <button
                type="button"
                onClick={() => {
                  const preset = SAMPLE_DATASETS.find((s) => s.geneSymbol === selectedSymbol);
                  setQueryText(preset ? preset.dataset : `>${selectedSymbol}_ref\n${selectedRef.referenceSequence}`);
                }}
                className="text-xs text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Load {selectedSymbol} sample
              </button>
            </div>
            <textarea
              id="matcher-query"
              rows={7}
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              spellCheck={false}
              placeholder="Paste FASTA or raw DNA sequence (at least 12 nt)..."
              className="w-full px-3 py-2.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] resize-y"
            />
            <p className="text-xs font-mono tabular-nums text-slate-500">
              {parsed.length} nt · GC {parsed.gcContent}% · Format {parsed.format.toUpperCase()}
            </p>
          </div>

          {/* Best ranking across entire catalog */}
          {allRankings.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <p className="text-xs font-semibold text-slate-700">Top Reference Matches Across Catalog</p>
              <div className="divide-y divide-slate-100">
                {allRankings.map((m) => {
                  const isCurrent = m.geneSymbol === selectedSymbol;
                  return (
                    <button
                      key={m.geneSymbol}
                      type="button"
                      onClick={() => setSelectedSymbol(m.geneSymbol)}
                      className={`w-full py-2 px-2 flex items-center justify-between text-xs rounded-md transition-colors cursor-pointer ${
                        isCurrent ? 'bg-blue-50/70 text-[#1D4ED8] font-semibold' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-mono">{m.geneSymbol} · {m.refSeqId}</span>
                      <span className="font-mono tabular-nums">{m.identityPercent.toFixed(1)}% ({m.mismatches} sub / {m.gaps} gap)</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Alignment output */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {selectedRef.symbol} · {selectedRef.name}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{selectedRef.proteinDomain}</p>
            </div>
            {alignmentData && (
              <span className="text-xl font-bold font-mono tabular-nums text-[#1D4ED8]">
                {alignmentData.identityPercent.toFixed(2)}%
              </span>
            )}
          </div>

          {!alignmentData ? (
            <div className="py-12 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
              Enter at least 12 nucleotides in the query box to compute base-by-base alignment.
            </div>
          ) : (
            <>
              <SequenceAlignmentViewer alignment={alignmentData} dataset={parsed} />

              {alignmentData.detectedMismatches.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <h3 className="text-xs font-semibold text-slate-800">
                    Detected Differences ({alignmentData.detectedMismatches.length})
                  </h3>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3 font-medium">Pos</th>
                          <th className="py-2 px-3 font-medium">Change</th>
                          <th className="py-2 px-3 font-medium">Type</th>
                          <th className="py-2 px-3 font-medium">Known ClinVar Match</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {alignmentData.detectedMismatches.slice(0, 12).map((dm, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 tabular-nums">{dm.position}</td>
                            <td className="py-2 px-3">{dm.refBase} → {dm.queryBase}</td>
                            <td className="py-2 px-3 font-sans capitalize text-slate-600">{dm.type}</td>
                            <td className="py-2 px-3 font-sans text-slate-800">
                              {dm.knownVariant
                                ? `${dm.knownVariant.rsId} · ${dm.knownVariant.hgvsP} (${dm.knownVariant.disease})`
                                : 'Novel / unlisted position'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
