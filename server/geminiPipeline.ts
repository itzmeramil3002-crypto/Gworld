import { GoogleGenAI } from '@google/genai';
import type {
  AlignmentResult,
  AnalysisStage1Result,
  AnalysisStage2Result,
  AnalysisStage3Result,
  DiscoveredDrug,
  LiveDatabaseRecord,
  ParsedDataset,
  ReferenceGene,
} from '../src/types';

const MODEL_NAME = 'gemini-helium';

let cachedAiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAiClient;
}

const UNIFIED_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    stage1: {
      type: 'object',
      properties: {
        matchedGene: { type: 'string' },
        matchedRefSeq: { type: 'string' },
        chromosome: { type: 'string' },
        sequenceQuality: { type: 'string' },
        structuralFindings: { type: 'array', items: { type: 'string' } },
        variantInterpretations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              variant: { type: 'string' },
              hgvs: { type: 'string' },
              rsId: { type: 'string' },
              effect: { type: 'string' },
              clinicalSignificance: { type: 'string' },
              alleleFrequency: { type: 'string' },
              evidence: { type: 'string' },
            },
            required: ['variant', 'hgvs', 'rsId', 'effect', 'clinicalSignificance', 'alleleFrequency', 'evidence'],
          },
        },
        analysisSummary: { type: 'string' },
      },
      required: ['matchedGene', 'matchedRefSeq', 'chromosome', 'sequenceQuality', 'structuralFindings', 'variantInterpretations', 'analysisSummary'],
    },
    stage2: {
      type: 'object',
      properties: {
        primaryDisease: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            confidencePercent: { type: 'number' },
            omimId: { type: 'string' },
            inheritance: { type: 'string' },
            clinicalSignificance: { type: 'string' },
            mechanismSummary: { type: 'string' },
            keyPhenotypes: { type: 'array', items: { type: 'string' } },
          },
          required: ['name', 'confidencePercent', 'omimId', 'inheritance', 'clinicalSignificance', 'mechanismSummary', 'keyPhenotypes'],
        },
        differentialDiseases: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              confidencePercent: { type: 'number' },
              omimId: { type: 'string' },
              rationale: { type: 'string' },
              associationSource: { type: 'string' },
            },
            required: ['name', 'confidencePercent', 'omimId', 'rationale', 'associationSource'],
          },
        },
        biomarkerPathways: { type: 'array', items: { type: 'string' } },
      },
      required: ['primaryDisease', 'differentialDiseases', 'biomarkerPathways'],
    },
    stage3: {
      type: 'object',
      properties: {
        strategySummary: { type: 'string' },
        drugs: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              status: { type: 'string' },
              phase: { type: 'string' },
              target: { type: 'string' },
              mechanism: { type: 'string' },
              efficacyScore: { type: 'number' },
              suitabilityRationale: { type: 'string' },
              pharmacogenomicNote: { type: 'string' },
            },
            required: ['name', 'status', 'phase', 'target', 'mechanism', 'efficacyScore', 'suitabilityRationale', 'pharmacogenomicNote'],
          },
        },
        precisionMedicineNotes: { type: 'array', items: { type: 'string' } },
      },
      required: ['strategySummary', 'drugs', 'precisionMedicineNotes'],
    },
  },
  required: ['stage1', 'stage2', 'stage3'],
};

function normalizeDrugStatus(raw: string): 'FDA Approved' | 'Clinical Trial' | 'Preclinical' {
  const lower = raw.toLowerCase();
  if (lower.includes('approved')) return 'FDA Approved';
  if (lower.includes('trial') || lower.includes('phase')) return 'Clinical Trial';
  return 'Preclinical';
}

export function enrichDrugsWithLiveData(
  aiDrugs: Array<{
    name: string;
    status: string;
    phase: string;
    target: string;
    mechanism: string;
    efficacyScore: number;
    suitabilityRationale: string;
    pharmacogenomicNote: string;
  }>,
  liveData: LiveDatabaseRecord,
  matchedRef: ReferenceGene | null
): DiscoveredDrug[] {
  const pubchemByName = new Map(
    liveData.pubchemCompounds.map((c) => [c.name.toLowerCase(), c])
  );
  const refByName = new Map(
    (matchedRef?.drugs ?? []).map((d) => [d.name.toLowerCase(), d])
  );
  const otByName = new Map(
    liveData.openTargetsDrugs.map((d) => [d.name.toLowerCase(), d])
  );

  return aiDrugs.map((drug) => {
    const key = drug.name.toLowerCase();
    // Try exact match or substring match against PubChem records
    let pc = pubchemByName.get(key);
    if (!pc) {
      for (const [pcName, record] of pubchemByName.entries()) {
        if (pcName.includes(key) || key.includes(pcName)) {
          pc = record;
          break;
        }
      }
    }
    const refMatch = refByName.get(key);
    const otMatch = otByName.get(key);

    const cid = pc?.cid ?? refMatch?.fallbackCid ?? null;
    const source: DiscoveredDrug['source'] = pc
      ? 'PubChem'
      : otMatch
        ? 'OpenTargets'
        : refMatch
          ? 'Curated'
          : 'Unified AI';

    return {
      name: drug.name,
      cid,
      molecularFormula: pc?.molecularFormula ?? '—',
      molecularWeight: pc?.molecularWeight ?? '—',
      iupacName: pc?.iupacName ?? '',
      smiles: pc?.smiles ?? '',
      status: normalizeDrugStatus(drug.status || refMatch?.status || ''),
      phase: drug.phase || refMatch?.phase || 'Investigated',
      target: drug.target || refMatch?.target || 'Pathway target',
      mechanism: drug.mechanism || otMatch?.mechanism || refMatch?.mechanism || '',
      efficacyScore: Math.max(10, Math.min(99, Math.round(drug.efficacyScore || 70))),
      suitabilityRationale: drug.suitabilityRationale,
      pharmacogenomicNote: drug.pharmacogenomicNote,
      pubchemUrl: cid ? `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}` : pc?.url ?? null,
      imageUrl: cid ? `/api/pubchem/image/${cid}` : null,
      source,
    };
  });
}

export async function runUnifiedGeminiAnalysis(params: {
  dataset: ParsedDataset;
  alignment: AlignmentResult | null;
  matchedReference: ReferenceGene | null;
  liveData: LiveDatabaseRecord;
}): Promise<{
  stage1: AnalysisStage1Result | null;
  stage2: AnalysisStage2Result | null;
  stage3: AnalysisStage3Result | null;
  modelUsed: string;
  error: string | null;
}> {
  const ai = getGeminiClient();
  if (!ai) {
    return {
      stage1: null,
      stage2: null,
      stage3: null,
      modelUsed: MODEL_NAME,
      error:
        'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable the unified AI analysis model.',
    };
  }

  const contextPayload = {
    inputDataset: {
      format: params.dataset.format,
      header: params.dataset.header,
      identifier: params.dataset.identifier,
      length: params.dataset.length,
      gcContent: params.dataset.gcContent,
      atContent: params.dataset.atContent,
      molecularWeightDa: params.dataset.molecularWeightDa,
      meltingTempC: params.dataset.meltingTempC,
      complexityScore: params.dataset.complexityScore,
      cagRepeatCount: params.dataset.cagRepeatCount,
      translatedProteinSnippet: params.dataset.translatedProtein.slice(0, 120),
      vcfRecords: params.dataset.vcfRecords.slice(0, 10),
      sequenceSnippet: params.dataset.sequence.slice(0, 300),
    },
    localReferenceAlignment: params.alignment
      ? {
          geneSymbol: params.alignment.geneSymbol,
          refSeqId: params.alignment.refSeqId,
          identityPercent: params.alignment.identityPercent,
          coveragePercent: params.alignment.coveragePercent,
          matches: params.alignment.matches,
          mismatches: params.alignment.mismatches,
          gaps: params.alignment.gaps,
          isRepeatExpansion: params.alignment.isRepeatExpansion,
          repeatCount: params.alignment.repeatCount,
          detectedMismatches: params.alignment.detectedMismatches.slice(0, 12),
          matchedKnownVariants: params.alignment.matchedKnownVariants,
        }
      : null,
    storedHumanReference: params.matchedReference
      ? {
          symbol: params.matchedReference.symbol,
          name: params.matchedReference.name,
          chromosome: params.matchedReference.chromosome,
          refSeqId: params.matchedReference.refSeqId,
          ensemblId: params.matchedReference.ensemblId,
          uniprotId: params.matchedReference.uniprotId,
          omimId: params.matchedReference.omimId,
          associatedDiseases: params.matchedReference.associatedDiseases,
          referenceDrugs: params.matchedReference.drugs.map((d) => ({
            name: d.name,
            status: d.status,
            phase: d.phase,
            target: d.target,
            mechanism: d.mechanism,
          })),
        }
      : null,
    liveExternalDatabases: {
      ncbiGenes: params.liveData.ncbiGenes.slice(0, 2),
      clinvarVariants: params.liveData.clinvarVariants.slice(0, 4),
      ensembl: params.liveData.ensemblInfo,
      uniprot: params.liveData.uniprotInfo,
      openTargetsDiseases: params.liveData.openTargetsDiseases.slice(0, 5),
      openTargetsDrugs: params.liveData.openTargetsDrugs.slice(0, 6),
      pubchemCompounds: params.liveData.pubchemCompounds.map((c) => ({
        name: c.name,
        cid: c.cid,
        molecularFormula: c.molecularFormula,
        molecularWeight: c.molecularWeight,
      })),
    },
  };

  const systemInstruction = [
    'You are Gworld, a unified computational genomics and drug-discovery AI model.',
    'Universal Data Support: The input dataset may be a FASTA sequence, raw DNA/RNA/protein string, VCF variant record, rsID, RefSeq accession, Ensembl ID, gene symbol, or disease phenotype across ANY human chromosome or locus.',
    'In ONE single structured pass, execute all three stages strictly grounded in the provided sequence alignment, human reference data, and live external database records (NCBI, ClinVar, Ensembl, UniProt, Open Targets, PubChem):',
    'Stage 1 (Data Analysis & Sequence Matching): Interpret sequence quality, alignment identity, exact detected variants/mismatches/indels/repeat expansions, and protein codon impacts. If query is a gene symbol, rsID, or VCF, summarize the canonical gene structure and mutation.',
    'Stage 2 (Disease Recognition): Identify the primary associated human disease (with realistic confidence percentage 1–99 reflecting evidence strength, OMIM ID, inheritance mode, ClinVar significance, and key phenotypes) plus 2–4 differential/related diseases grounded in the database records.',
    'Stage 3 (Drug Discovery): Propose 4–6 suitable therapeutic drugs/compounds matching the recognized disease and exact mutation mechanism. Prioritize real FDA-approved and clinical-trial drugs found in the provided PubChem, Open Targets, and reference drug lists so compound properties link accurately. Provide realistic relative suitability scores (40–98) based on mechanistic fit and regulatory evidence.',
    'Be scientifically rigorous, concise, and clear. Never invent fake database URLs or false clinical certainty.',
    'For confidencePercent and efficacyScore, return integers between 1 and 99.',
  ].join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      system_instruction: systemInstruction,
      input: `Execute unified 3-stage genetic dataset analysis on the following evidence package:\n${JSON.stringify(contextPayload)}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: UNIFIED_ANALYSIS_SCHEMA,
      },
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return {
        stage1: null,
        stage2: null,
        stage3: null,
        modelUsed: MODEL_NAME,
        error: 'The AI model returned an empty response. Please try again.',
      };
    }

    const parsed = JSON.parse(rawText) as {
      stage1: AnalysisStage1Result;
      stage2: AnalysisStage2Result;
      stage3: {
        strategySummary: string;
        drugs: Array<{
          name: string;
          status: string;
          phase: string;
          target: string;
          mechanism: string;
          efficacyScore: number;
          suitabilityRationale: string;
          pharmacogenomicNote: string;
        }>;
        precisionMedicineNotes: string[];
      };
    };

    const enrichedDrugs = enrichDrugsWithLiveData(parsed.stage3.drugs ?? [], params.liveData, params.matchedReference);

    return {
      stage1: parsed.stage1,
      stage2: parsed.stage2,
      stage3: {
        strategySummary: parsed.stage3.strategySummary,
        drugs: enrichedDrugs,
        precisionMedicineNotes: parsed.stage3.precisionMedicineNotes ?? [],
      },
      modelUsed: MODEL_NAME,
      error: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected AI model error';
    return {
      stage1: null,
      stage2: null,
      stage3: null,
      modelUsed: MODEL_NAME,
      error: `Unified AI analysis failed: ${message}`,
    };
  }
}
