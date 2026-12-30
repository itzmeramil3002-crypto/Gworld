import React, { useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronUp, Loader2, Search } from 'lucide-react';
import { HUMAN_REFERENCE_GENES } from '../data/referenceDb';
import { sanitizeExternalUrl } from '../lib/genomics';
import type { ExternalSourceStatus, LiveDatabaseRecord } from '../types';

interface ReferenceDbViewProps {
  onAnalyzeGene: (geneSymbol: string) => void;
}

interface LiveSearchResponse {
  query: string;
  ncbiGenes: LiveDatabaseRecord['ncbiGenes'];
  clinvarVariants: LiveDatabaseRecord['clinvarVariants'];
  ensemblInfo: LiveDatabaseRecord['ensemblInfo'];
  uniprotInfo: LiveDatabaseRecord['uniprotInfo'];
  openTargetsDiseases: LiveDatabaseRecord['openTargetsDiseases'];
  openTargetsDrugs: LiveDatabaseRecord['openTargetsDrugs'];
  pubchemCompound: LiveDatabaseRecord['pubchemCompounds'][number] | null;
  sourceStatuses: ExternalSourceStatus[];
}

export const ReferenceDbView: React.FC<ReferenceDbViewProps> = ({ onAnalyzeGene }) => {
  const [expandedSymbol, setExpandedSymbol] = useState<string>('HBB');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searching, setSearching] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [liveResult, setLiveResult] = useState<LiveSearchResponse | null>(null);

  const handleLiveSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    try {
      const resp = await fetch(`/api/search/live?q=${encodeURIComponent(q)}`);
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.error || `Search failed (${resp.status})`);
      }
      const data = (await resp.json()) as LiveSearchResponse;
      setLiveResult(data);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Unable to reach live databases');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Human Reference Database &amp; Live Connectors
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl">
          Browse the backend-stored GRCh38/RefSeq reference library used for fast local alignment, or query NCBI Gene, ClinVar, Ensembl, UniProt, Open Targets, and PubChem live.
        </p>
      </div>

      {/* Live External Database Search */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <form onSubmit={handleLiveSearch} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <label htmlFor="live-db-search" className="sr-only">
              Search live NCBI, ClinVar, Ensembl, UniProt, and PubChem databases
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="live-db-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any human gene, rsID, or drug (e.g. BRCA1, rs334, Osimertinib, Hydroxyurea)"
              className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !searchQuery.trim()}
            className="px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-slate-300 rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
          >
            {searching && <Loader2 className="w-4 h-4 animate-spin" />}
            Query Live Databases
          </button>
        </form>

        {searchError && (
          <p role="alert" className="text-xs text-rose-700">
            {searchError}
          </p>
        )}

        {liveResult && (
          <div className="pt-4 border-t border-slate-100 space-y-5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-slate-600">
              <span className="font-sans font-semibold text-slate-800">Query &ldquo;{liveResult.query}&rdquo;:</span>
              {liveResult.sourceStatuses.map((s) => (
                <span key={s.source}>
                  <span className={s.status === 'ok' ? 'text-emerald-700' : s.status === 'error' ? 'text-amber-700' : 'text-slate-400'}>
                    {s.status === 'ok' ? '✓' : s.status === 'error' ? '!' : '·'}
                  </span>{' '}
                  {s.source} ({s.recordCount})
                </span>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {liveResult.ncbiGenes[0] && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">NCBI Gene · {liveResult.ncbiGenes[0].name}</span>
                    <a
                      href={sanitizeExternalUrl(liveResult.ncbiGenes[0].url) ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#1D4ED8] hover:underline inline-flex items-center gap-0.5"
                    >
                      NCBI #{liveResult.ncbiGenes[0].uid}
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-slate-600">{liveResult.ncbiGenes[0].description} · Chr {liveResult.ncbiGenes[0].chromosome}</p>
                  {liveResult.ncbiGenes[0].summary && (
                    <p className="text-slate-600 leading-relaxed line-clamp-3">{liveResult.ncbiGenes[0].summary}</p>
                  )}
                </div>
              )}

              {liveResult.ensemblInfo && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">Ensembl · {liveResult.ensemblInfo.displayName}</span>
                    <a
                      href={sanitizeExternalUrl(liveResult.ensemblInfo.url) ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#1D4ED8] hover:underline font-mono inline-flex items-center gap-0.5"
                    >
                      {liveResult.ensemblInfo.id}
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-slate-600 font-mono tabular-nums">
                    Chr {liveResult.ensemblInfo.chromosome}:{liveResult.ensemblInfo.start.toLocaleString()}–{liveResult.ensemblInfo.end.toLocaleString()} ({liveResult.ensemblInfo.biotype})
                  </p>
                  <p className="text-slate-600">{liveResult.ensemblInfo.description}</p>
                </div>
              )}

              {liveResult.uniprotInfo && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">UniProt · {liveResult.uniprotInfo.geneName}</span>
                    <a
                      href={sanitizeExternalUrl(liveResult.uniprotInfo.url) ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#1D4ED8] hover:underline font-mono inline-flex items-center gap-0.5"
                    >
                      {liveResult.uniprotInfo.accession}
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-slate-600">{liveResult.uniprotInfo.proteinName} · {liveResult.uniprotInfo.length} aa</p>
                  {liveResult.uniprotInfo.functionSummary && (
                    <p className="text-slate-600 leading-relaxed line-clamp-3">{liveResult.uniprotInfo.functionSummary}</p>
                  )}
                </div>
              )}

              {liveResult.pubchemCompound && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex items-start gap-3">
                  {liveResult.pubchemCompound.imageUrl && (
                    <img
                      src={liveResult.pubchemCompound.imageUrl}
                      alt={liveResult.pubchemCompound.name}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 bg-white border border-slate-200 rounded p-1 object-contain shrink-0"
                    />
                  )}
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 truncate">PubChem · {liveResult.pubchemCompound.name}</span>
                      <a
                        href={sanitizeExternalUrl(liveResult.pubchemCompound.url) ?? '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#1D4ED8] hover:underline font-mono shrink-0 inline-flex items-center gap-0.5"
                      >
                        CID {liveResult.pubchemCompound.cid}
                        <ArrowUpRight className="w-3 h-3" />
                      </a>
                    </div>
                    <p className="font-mono text-slate-600 tabular-nums">
                      {liveResult.pubchemCompound.molecularFormula} · {liveResult.pubchemCompound.molecularWeight}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 truncate">{liveResult.pubchemCompound.smiles}</p>
                  </div>
                </div>
              )}
            </div>

            {liveResult.clinvarVariants.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-800">ClinVar Variants Found ({liveResult.clinvarVariants.length})</p>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                  {liveResult.clinvarVariants.slice(0, 4).map((cv) => (
                    <div key={cv.uid} className="p-2.5 flex flex-wrap items-center justify-between gap-2">
                      <a
                        href={sanitizeExternalUrl(cv.url) ?? '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-[#1D4ED8] hover:underline truncate max-w-xl"
                      >
                        {cv.title}
                      </a>
                      <span className="text-slate-700 font-medium shrink-0">{cv.clinicalSignificance}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Backend-Stored Human Reference Catalog */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-lg font-bold text-slate-900">
            Stored Human Reference Library ({HUMAN_REFERENCE_GENES.length} Loci)
          </h2>
          <span className="text-xs font-mono text-slate-500">GRCh38 / RefSeq curated</span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
          {HUMAN_REFERENCE_GENES.map((gene) => {
            const open = expandedSymbol === gene.symbol;
            return (
              <div key={gene.symbol}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setExpandedSymbol(open ? '' : gene.symbol)}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4 items-baseline">
                    <span className="sm:col-span-2 font-mono font-bold text-slate-900">{gene.symbol}</span>
                    <span className="sm:col-span-4 text-sm text-slate-700 truncate">{gene.name}</span>
                    <span className="sm:col-span-3 text-xs font-mono text-slate-500 truncate">
                      {gene.refSeqId} · Chr {gene.chromosome}
                    </span>
                    <span className="sm:col-span-3 text-xs text-slate-500 truncate">
                      {gene.associatedDiseases[0]?.name}
                    </span>
                  </div>
                  {open ? (
                    <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </button>

                {open && (
                  <div className="px-5 pb-5 pt-1 bg-slate-50/60 border-t border-slate-100 space-y-4 text-xs">
                    <p className="text-slate-700 leading-relaxed max-w-4xl">{gene.summary}</p>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-slate-600">
                      <span>Ensembl {gene.ensemblId}</span>
                      <span>UniProt {gene.uniprotId}</span>
                      <span>OMIM {gene.omimId}</span>
                      <span>{gene.category}</span>
                    </div>
                    <div className="space-y-1">
                      <span className="font-semibold text-slate-800 block">Reference Sequence ({gene.proteinDomain})</span>
                      <div className="bg-white border border-slate-200 rounded-md p-3 font-mono text-[11px] text-slate-700 break-all leading-relaxed">
                        {gene.referenceSequence}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <span className="font-semibold text-slate-800 block mb-1.5">Curated Hotspot Variants</span>
                        <ul className="space-y-1 text-slate-700">
                          {gene.variants.map((v) => (
                            <li key={v.id} className="font-mono">
                              {v.rsId} · {v.hgvsC} ({v.hgvsP}) — <span className="font-sans">{v.clinicalSignificance}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <span className="font-semibold text-slate-800 block mb-1.5">Linked Compounds (PubChem / Clinical)</span>
                        <p className="text-slate-700 leading-relaxed">
                          {gene.drugs.map((d) => `${d.name} (${d.status})`).join(' · ')}
                        </p>
                      </div>
                    </div>
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => onAnalyzeGene(gene.symbol)}
                        className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer transition-colors"
                      >
                        Run Unified Analysis on {gene.symbol} Preset
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
