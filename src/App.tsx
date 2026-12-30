import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  FileText,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Header, type AppView } from './components/Header';
import { UnifiedResultsView } from './components/UnifiedResultsView';
import { SequenceMatchView } from './components/SequenceMatchView';
import { ReferenceDbView } from './components/ReferenceDbView';
import { HistoryView } from './components/HistoryView';
import { SAMPLE_DATASETS } from './data/referenceDb';
import { detectDatasetFormat } from './lib/genomics';
import type { UnifiedAnalysisResponse } from './types';

const HERO_IMAGE_PATH = '/src/assets/images/gworld_helix_banner_1798646090673.jpg';

const PIPELINE_STEPS = [
  {
    step: 1,
    title: 'Sequence Analysis & Reference Matching',
    desc: 'Aligns input against stored human GRCh38/RefSeq catalog',
  },
  {
    step: 2,
    title: 'Live Public Database Comparison',
    desc: 'Queries NCBI Gene, ClinVar, Ensembl, UniProt, Open Targets & PubChem',
  },
  {
    step: 3,
    title: 'Unified AI Model (Disease & Drug Discovery)',
    desc: 'Predicts condition and ranks suitable drugs in one step',
  },
];

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('analyzer');
  const [datasetInput, setDatasetInput] = useState<string>('');
  const [sampleLabel, setSampleLabel] = useState<string>('');
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [activeStep, setActiveStep] = useState<number>(0);
  const [progressMessage, setProgressMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [currentResult, setCurrentResult] = useState<UnifiedAnalysisResponse | null>(null);
  const [history, setHistory] = useState<UnifiedAnalysisResponse[]>([]);
  const [heroImgFailed, setHeroImgFailed] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  useEffect(() => {
    if (!isRunning) {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const fetchHistory = useCallback(async () => {
    try {
      const resp = await fetch('/api/history');
      if (!resp.ok) return;
      const data = (await resp.json()) as { items?: UnifiedAnalysisResponse[] };
      if (Array.isArray(data.items)) {
        setHistory(data.items);
      }
    } catch {
      // Ignore transient history load error
    }
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const detectedFormat = datasetInput.trim() ? detectDatasetFormat(datasetInput) : null;

  const runUnifiedAnalysis = useCallback(
    async (overrideDataset?: string, overrideLabel?: string) => {
      const raw = (overrideDataset ?? datasetInput).trim();
      if (!raw || raw.length < 3) {
        setErrorMessage(
          'Please enter or upload a genetic dataset (FASTA, DNA, RNA, VCF, protein, gene symbol, or rsID).'
        );
        textareaRef.current?.focus();
        return;
      }

      setActiveView('analyzer');
      setErrorMessage(null);
      setCurrentResult(null);
      setIsRunning(true);
      setActiveStep(1);
      setProgressMessage('Parsing dataset & aligning against stored human reference sequences');

      try {
        const resp = await fetch('/api/analyze?stream=1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataset: raw,
            sampleLabel: (overrideLabel ?? sampleLabel).trim(),
          }),
        });

        if (!resp.ok) {
          const errBody = await resp.json().catch(() => ({}));
          throw new Error(errBody.error || `Request failed with status ${resp.status}`);
        }

        if (!resp.body) {
          throw new Error('Empty response stream from server');
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let receivedResult = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            let event: {
              type?: string;
              step?: number;
              label?: string;
              data?: UnifiedAnalysisResponse;
              error?: string;
            };
            try {
              event = JSON.parse(trimmed);
            } catch {
              continue;
            }
            if (event.type === 'progress') {
              if (event.step) setActiveStep(event.step);
              if (event.label) setProgressMessage(event.label);
            } else if (event.type === 'result' && event.data) {
              receivedResult = true;
              setCurrentResult(event.data);
              setHistory((prev) =>
                [event.data!, ...prev.filter((h) => h.id !== event.data!.id)].slice(0, 40)
              );
            } else if (event.type === 'error') {
              throw new Error(event.error || 'Analysis failed');
            }
          }
        }

        if (!receivedResult) {
          throw new Error('Analysis stream ended before results were returned.');
        }
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to complete analysis.');
      } finally {
        setIsRunning(false);
        setActiveStep(0);
      }
    },
    [datasetInput, sampleLabel]
  );

  const processUploadedFile = (file: File) => {
    if (file.size > 250 * 1024) {
      setErrorMessage('File exceeds 250 KB limit. Please provide a targeted sequence or variant snippet.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setDatasetInput(content);
      setSampleLabel(file.name.replace(/\.[^.]+$/, ''));
      setErrorMessage(null);
    };
    reader.readAsText(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processUploadedFile(file);
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processUploadedFile(file);
    }
  };

  const handleLoadSample = (preset: (typeof SAMPLE_DATASETS)[number]) => {
    setDatasetInput(preset.dataset);
    setSampleLabel(preset.label);
    setErrorMessage(null);
  };

  const handleNewAnalysis = () => {
    setActiveView('analyzer');
    setCurrentResult(null);
    setErrorMessage(null);
    setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const handleDeleteHistory = async (id: string) => {
    try {
      const resp = await fetch(`/api/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (resp.ok) {
        setHistory((prev) => prev.filter((item) => item.id !== id));
      }
    } catch {
      // Ignore network error
    }
  };

  const handleAnalyzeGeneFromCatalog = (geneSymbol: string) => {
    const preset = SAMPLE_DATASETS.find((s) => s.geneSymbol === geneSymbol);
    if (preset) {
      setDatasetInput(preset.dataset);
      setSampleLabel(preset.label);
      runUnifiedAnalysis(preset.dataset, preset.label);
    } else {
      setDatasetInput(geneSymbol);
      setSampleLabel(`${geneSymbol} lookup`);
      runUnifiedAnalysis(geneSymbol, `${geneSymbol} lookup`);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <Header
        activeView={activeView}
        onNavigate={setActiveView}
        onNewAnalysis={handleNewAnalysis}
        historyCount={history.length}
      />

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {activeView === 'analyzer' && (
          <div className="space-y-8">
            {/* Minimalist Dataset Ingestion Form */}
            {!currentResult && !isRunning && (
              <section className="relative bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                {/* Subtle right-aligned scientific visual illustration */}
                {!heroImgFailed && (
                  <div className="hidden lg:block absolute inset-y-0 right-0 w-[42%] pointer-events-none select-none overflow-hidden">
                    <img
                      src={HERO_IMAGE_PATH}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-cover object-center opacity-85"
                    />
                    <div className="absolute inset-0 bg-gradient-to-r from-white via-white/80 to-transparent" />
                  </div>
                )}

                <div className="relative z-10 p-6 sm:p-10 lg:max-w-2xl space-y-6">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                      <span>NCBI</span>
                      <span aria-hidden="true">·</span>
                      <span>ClinVar</span>
                      <span aria-hidden="true">·</span>
                      <span>Ensembl</span>
                      <span aria-hidden="true">·</span>
                      <span>UniProt</span>
                      <span aria-hidden="true">·</span>
                      <span>Open Targets</span>
                      <span aria-hidden="true">·</span>
                      <span>PubChem</span>
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
                      Genetic Dataset Analysis &amp; Drug Discovery
                    </h1>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Enter your genetic dataset. Gworld automatically matches sequences against human reference genomes and live databases, recognizing disease and identifying suitable therapeutic drugs in a single step.
                    </p>
                  </div>

                  {/* Clean Input Form with Drag & Drop */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runUnifiedAnalysis();
                    }}
                    className="space-y-4"
                  >
                    <div
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      className={`relative rounded-xl border transition-all bg-white ${
                        isDragging
                          ? 'border-[#1D4ED8] bg-blue-50/40 ring-2 ring-[#1D4ED8]/20'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100 text-xs">
                        <div className="flex items-center gap-2">
                          <label htmlFor="dataset-input" className="font-semibold text-slate-800">
                            Dataset Input
                          </label>
                          {datasetInput.trim() && detectedFormat && (
                            <span className="font-mono text-[#0E7490] font-medium">
                              ({detectedFormat.toUpperCase()})
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          {datasetInput.trim() && (
                            <button
                              type="button"
                              onClick={() => {
                                setDatasetInput('');
                                setSampleLabel('');
                              }}
                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 text-slate-600 hover:text-[#1D4ED8] font-medium cursor-pointer transition-colors"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            Upload File
                          </button>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept=".fasta,.fa,.fna,.vcf,.txt,.csv"
                            onChange={handleFileInputChange}
                            className="hidden"
                            aria-label="Upload genetic dataset file"
                          />
                        </div>
                      </div>

                      <textarea
                        ref={textareaRef}
                        id="dataset-input"
                        rows={7}
                        value={datasetInput}
                        onChange={(e) => {
                          setDatasetInput(e.target.value);
                          if (errorMessage) setErrorMessage(null);
                        }}
                        spellCheck={false}
                        placeholder="Paste or upload any genetic dataset (FASTA, DNA, RNA, Protein, VCF, rsID, Accession, or Gene symbol), or drag & drop a file here..."
                        className="w-full px-4 py-3 text-xs sm:text-sm font-mono bg-transparent border-0 text-slate-900 placeholder:text-slate-400 placeholder:font-sans focus:outline-none resize-y"
                      />

                      {/* Display status footer ONLY when user has entered data or is dragging */}
                      {(datasetInput.trim().length > 0 || isDragging) && (
                        <div className="px-4 py-2 flex items-center justify-between text-xs font-mono text-slate-500 border-t border-slate-100 bg-slate-50/70 rounded-b-xl">
                          <span>
                            {detectedFormat ? `Format: ${detectedFormat.toUpperCase()}` : 'Detecting format...'} · {datasetInput.trim().length} characters
                          </span>
                          {isDragging && <span className="text-[#1D4ED8] font-semibold">Drop file to load</span>}
                        </div>
                      )}
                    </div>

                    {/* Sample label + Action row */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                      <div className="flex-1">
                        <label htmlFor="sample-label" className="sr-only">
                          Optional sample label
                        </label>
                        <input
                          id="sample-label"
                          type="text"
                          value={sampleLabel}
                          onChange={(e) => setSampleLabel(e.target.value)}
                          placeholder="Optional sample label (e.g. Patient sample 104)"
                          className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={isRunning}
                        className="px-6 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-slate-300 rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2"
                      >
                        <Sparkles className="w-4 h-4" />
                        Run Unified Analysis
                      </button>
                    </div>

                    {errorMessage && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2.5"
                      >
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{errorMessage}</span>
                      </div>
                    )}
                  </form>

                  {/* Benchmark presets */}
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <p className="text-xs text-slate-500 font-medium">Quick benchmark datasets:</p>
                    <div className="flex flex-wrap gap-2">
                      {SAMPLE_DATASETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleLoadSample(preset)}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Live Sequential Progress Modal/Card */}
            {isRunning && (
              <section
                aria-live="polite"
                data-testid="analysis-progress"
                className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 max-w-2xl mx-auto space-y-6 shadow-xs"
              >
                <div className="flex items-center gap-3">
                  <Loader2 className="w-5 h-5 text-[#1D4ED8] animate-spin shrink-0" />
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Executing Unified Analysis</h2>
                    <p className="text-xs text-slate-500 mt-0.5">{progressMessage}</p>
                  </div>
                </div>

                <div className="space-y-4 pt-1">
                  {PIPELINE_STEPS.map((s) => {
                    const done = activeStep > s.step;
                    const current = activeStep === s.step;
                    return (
                      <div key={s.step} className="flex items-start gap-3">
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-mono font-semibold shrink-0 mt-0.5 transition-colors ${
                            done
                              ? 'bg-emerald-100 text-emerald-800'
                              : current
                                ? 'bg-[#1D4ED8] text-white'
                                : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {done ? '✓' : s.step}
                        </span>
                        <div>
                          <p
                            className={`text-sm font-medium ${
                              current ? 'text-slate-900 font-semibold' : done ? 'text-slate-700' : 'text-slate-400'
                            }`}
                          >
                            {s.title}
                          </p>
                          <p className="text-xs text-slate-500">{s.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-500 pt-3 border-t border-slate-100">
                  <span>
                    Elapsed:{' '}
                    <strong className="text-slate-800 font-semibold tabular-nums">
                      {Math.floor(elapsedSeconds / 60)}m {String(elapsedSeconds % 60).padStart(2, '0')}s
                    </strong>
                  </span>
                  <span>Fast analysis: ~20–45s (guaranteed &lt; 2 min)</span>
                </div>
              </section>
            )}

            {/* Results Dashboard: Analysis, Disease Recognition & Drug Discovery */}
            {!isRunning && currentResult && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleNewAnalysis}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Enter New Dataset
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runUnifiedAnalysis(currentResult.dataset.rawInput, currentResult.sampleLabel)
                    }
                    className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    Re-run with latest live database data
                  </button>
                </div>

                <UnifiedResultsView result={currentResult} />
              </div>
            )}
          </div>
        )}

        {activeView === 'match' && <SequenceMatchView />}

        {activeView === 'reference' && <ReferenceDbView onAnalyzeGene={handleAnalyzeGeneFromCatalog} />}

        {activeView === 'history' && (
          <HistoryView
            items={history}
            onSelect={(entry) => {
              setCurrentResult(entry);
              setDatasetInput(entry.dataset.rawInput);
              setSampleLabel(entry.sampleLabel);
              setActiveView('analyzer');
            }}
            onDelete={handleDeleteHistory}
          />
        )}
      </main>
    </div>
  );
}
