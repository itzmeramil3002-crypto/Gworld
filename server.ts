import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import crypto from 'crypto';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { HUMAN_REFERENCE_GENES, SAMPLE_DATASETS } from './src/data/referenceDb';
import { matchDatasetToReferences, parseGeneticDataset } from './src/lib/genomics';
import {
  fetchAllLiveSources,
  fetchClinVarVariants,
  fetchEnsemblGene,
  fetchNcbiGenes,
  fetchOpenTargetsByEnsembl,
  fetchPubChemCompound,
  fetchUniprotProtein,
} from './server/bioApis';
import { runUnifiedGeminiAnalysis } from './server/geminiPipeline';
import { deleteHistoryEntry, loadHistory, saveHistoryEntry } from './server/historyStore';
import type { UnifiedAnalysisResponse } from './src/types';

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    referenceGenes: HUMAN_REFERENCE_GENES.length,
    connectedSources: ['NCBI Gene', 'ClinVar', 'Ensembl', 'UniProt', 'Open Targets', 'PubChem'],
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
});

// Stored human reference datasets catalog
app.get('/api/references', (_req: Request, res: Response) => {
  res.json({
    genes: HUMAN_REFERENCE_GENES,
    samples: SAMPLE_DATASETS,
  });
});

// Safe proxy for PubChem 2D compound structure PNGs (numeric CID only)
app.get('/api/pubchem/image/:cid', async (req: Request, res: Response) => {
  const cid = String(req.params.cid || '').trim();
  if (!/^\d{1,12}$/.test(cid)) {
    res.status(400).json({ error: 'Invalid PubChem CID' });
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cid}/PNG?image_size=300x300`;
    const upstream = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Gworld-Genomics/1.0' },
    });
    if (!upstream.ok) {
      res.status(404).end();
      return;
    }
    const arrayBuffer = await upstream.arrayBuffer();
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(arrayBuffer));
  } catch {
    res.status(502).end();
  } finally {
    clearTimeout(timer);
  }
});

// Live search across public bioinformatics databases
app.get('/api/search/live', async (req: Request, res: Response) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (!q) {
    res.status(400).json({ error: 'Query parameter q is required' });
    return;
  }

  const [ncbi, clinvar, ensembl, uniprot, pubchem] = await Promise.all([
    fetchNcbiGenes(q),
    fetchClinVarVariants(q),
    fetchEnsemblGene(q),
    fetchUniprotProtein(q),
    fetchPubChemCompound(q),
  ]);

  const ot = ensembl.item?.id
    ? await fetchOpenTargetsByEnsembl(ensembl.item.id)
    : { diseases: [], drugs: [], status: { source: 'OpenTargets' as const, status: 'empty' as const, recordCount: 0, query: q, latencyMs: 0, url: 'https://platform.opentargets.org/' } };

  res.json({
    query: q,
    ncbiGenes: ncbi.items,
    clinvarVariants: clinvar.items,
    ensemblInfo: ensembl.item,
    uniprotInfo: uniprot.item,
    openTargetsDiseases: ot.diseases,
    openTargetsDrugs: ot.drugs,
    pubchemCompound: pubchem,
    sourceStatuses: [
      ncbi.status,
      clinvar.status,
      ensembl.status,
      uniprot.status,
      ot.status,
      {
        source: 'PubChem',
        status: pubchem ? 'ok' : 'empty',
        recordCount: pubchem ? 1 : 0,
        query: q,
        latencyMs: 0,
        url: pubchem?.url ?? `https://pubchem.ncbi.nlm.nih.gov/#query=${encodeURIComponent(q)}`,
      },
    ],
  });
});

// One-step unified analysis pipeline:
// Dataset Entry -> Sequence Matching & Analysis -> Live External DB Lookup -> Unified AI 3-Stage Prediction
const analysisCache = new Map<string, { expiresAt: number; data: UnifiedAnalysisResponse }>();

app.post('/api/analyze', async (req: Request, res: Response) => {
  const startTime = Date.now();
  const rawDataset = typeof req.body?.dataset === 'string' ? req.body.dataset.trim() : '';
  const sampleLabel =
    typeof req.body?.sampleLabel === 'string' && req.body.sampleLabel.trim()
      ? req.body.sampleLabel.trim().slice(0, 80)
      : '';
  const streamMode = req.query.stream === '1';

  if (!rawDataset || rawDataset.length < 3) {
    res.status(400).json({ error: 'Please enter a valid genetic dataset (FASTA, DNA, RNA, VCF, protein, gene symbol, or rsID).' });
    return;
  }

  if (rawDataset.length > 200000) {
    res.status(400).json({ error: 'Dataset exceeds maximum size of 200,000 characters.' });
    return;
  }

  const cacheKey = crypto.createHash('sha256').update(rawDataset).digest('hex');
  const cached = analysisCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    const cachedEntry: UnifiedAnalysisResponse = {
      ...cached.data,
      id: `gw-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      sampleLabel: sampleLabel || cached.data.sampleLabel,
      durationSeconds: Number(((Date.now() - startTime) / 1000).toFixed(1)),
    };
    saveHistoryEntry(cachedEntry);
    if (streamMode) {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.write(`${JSON.stringify({ type: 'progress', step: 3, label: 'Instant cache hit: analysis & drug discovery ready' })}\n`);
      res.write(`${JSON.stringify({ type: 'result', data: cachedEntry })}\n`);
      res.end();
    } else {
      res.json(cachedEntry);
    }
    return;
  }

  const sendEvent = (payload: Record<string, unknown>) => {
    if (streamMode && !res.writableEnded) {
      res.write(`${JSON.stringify(payload)}\n`);
    }
  };

  if (streamMode) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
  }

  try {
    sendEvent({
      type: 'progress',
      step: 1,
      label: 'Step 1/3: Parsing dataset & computing pairwise reference alignment',
    });

    const parsed = parseGeneticDataset(rawDataset);
    const { best, topMatches, matchedGene } = matchDatasetToReferences(parsed, HUMAN_REFERENCE_GENES);

    const resolvedGeneSymbol = matchedGene?.symbol || parsed.identifier || 'BRCA1';
    const vcfId = parsed.vcfRecords[0]?.id && parsed.vcfRecords[0].id !== '.' ? parsed.vcfRecords[0].id : '';
    const clinvarQuery = best?.matchedKnownVariants[0]?.rsId || vcfId || resolvedGeneSymbol;

    sendEvent({
      type: 'progress',
      step: 2,
      label: `Step 2/3: Querying NCBI, ClinVar, Ensembl, UniProt, Open Targets & PubChem for ${resolvedGeneSymbol}`,
      matchedGene: resolvedGeneSymbol,
    });

    const liveData = await fetchAllLiveSources({
      geneSymbol: resolvedGeneSymbol,
      ensemblId: matchedGene?.ensemblId,
      clinvarQuery: typeof clinvarQuery === 'string' && clinvarQuery !== '.' ? clinvarQuery : resolvedGeneSymbol,
      seedDrugs: matchedGene?.drugs ?? [],
    });

    sendEvent({
      type: 'progress',
      step: 3,
      label: 'Step 3/3: Running unified AI model (disease identification & drug discovery)',
    });

    const aiResult = await runUnifiedGeminiAnalysis({
      dataset: parsed,
      alignment: best,
      matchedReference: matchedGene,
      liveData,
    });

    if (aiResult.stage3?.drugs) {
      const missingCids = aiResult.stage3.drugs.filter((d) => d.cid === null);
      if (missingCids.length > 0) {
        await Promise.all(
          missingCids.slice(0, 5).map(async (drug) => {
            const pc = await fetchPubChemCompound(drug.name);
            if (pc && pc.cid) {
              drug.cid = pc.cid;
              drug.molecularFormula = pc.molecularFormula;
              drug.molecularWeight = pc.molecularWeight;
              drug.iupacName = pc.iupacName;
              drug.smiles = pc.smiles;
              drug.pubchemUrl = pc.url;
              drug.imageUrl = pc.imageUrl;
              drug.source = 'PubChem';
            }
          })
        );
      }
    }

    const durationSeconds = Number(((Date.now() - startTime) / 1000).toFixed(1));
    const canonicalGene =
      aiResult.stage1?.matchedGene ||
      liveData.ncbiGenes[0]?.name ||
      matchedGene?.symbol ||
      parsed.identifier ||
      'Genomic Sample';

    const finalResponse: UnifiedAnalysisResponse = {
      id: `gw-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      sampleLabel:
        sampleLabel ||
        (matchedGene ? `${matchedGene.symbol} (${parsed.format.toUpperCase()})` : `${canonicalGene} (${parsed.format.toUpperCase()})`),
      dataset: parsed,
      alignment: best,
      topMatches,
      matchedReference: matchedGene,
      liveData,
      aiModelUsed: aiResult.modelUsed,
      aiError: aiResult.error,
      durationSeconds,
      stage1: aiResult.stage1,
      stage2: aiResult.stage2,
      stage3: aiResult.stage3,
    };

    // Cache successful runs for 30 minutes for instantaneous repeat loads
    if (!aiResult.error && finalResponse.stage1) {
      analysisCache.set(cacheKey, { expiresAt: Date.now() + 30 * 60 * 1000, data: finalResponse });
    }

    saveHistoryEntry(finalResponse);

    if (streamMode) {
      sendEvent({ type: 'result', data: finalResponse });
      res.end();
    } else {
      res.json(finalResponse);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal analysis error';
    if (streamMode) {
      sendEvent({ type: 'error', error: message });
      res.end();
    } else {
      res.status(500).json({ error: message });
    }
  }
});

// History routes
app.get('/api/history', (_req: Request, res: Response) => {
  res.json({ items: loadHistory() });
});

app.delete('/api/history/:id', (req: Request, res: Response) => {
  const id = String(req.params.id || '').trim();
  if (!/^gw-\d+-[a-f0-9]+$/.test(id)) {
    res.status(400).json({ error: 'Invalid history ID' });
    return;
  }
  const deleted = deleteHistoryEntry(id);
  res.json({ ok: deleted });
});

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gworld server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Gworld server:', err);
  process.exit(1);
});
