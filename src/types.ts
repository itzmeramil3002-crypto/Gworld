export type DatasetFormat = 'fasta' | 'dna' | 'rna' | 'protein' | 'vcf' | 'identifier';

export interface ParsedVcfRecord {
  chrom: string;
  pos: number;
  id: string;
  ref: string;
  alt: string;
  qual: string;
  filter: string;
  info: string;
}

export interface ParsedDataset {
  rawInput: string;
  format: DatasetFormat;
  header: string;
  sequence: string;
  vcfRecords: ParsedVcfRecord[];
  identifier: string;
  length: number;
  gcContent: number;
  atContent: number;
  baseCounts: Record<string, number>;
  molecularWeightDa: number;
  meltingTempC: number | null;
  complexityScore: number;
  translatedProtein: string;
  cagRepeatCount: number | null;
}

export interface ReferenceVariant {
  id: string;
  hgvsC: string;
  hgvsP: string;
  rsId: string;
  position: number;
  ref: string;
  alt: string;
  consequence: string;
  clinicalSignificance: 'Pathogenic' | 'Likely Pathogenic' | 'Risk Factor' | 'Drug Response' | 'Benign';
  disease: string;
  omimId: string;
  inheritance: string;
  alleleFrequency: string;
}

export interface ReferenceDrug {
  name: string;
  role: string;
  mechanism: string;
  status: 'FDA Approved' | 'Clinical Trial' | 'Preclinical';
  phase: string;
  target: string;
  fallbackCid?: number;
}

export interface ReferenceGene {
  symbol: string;
  name: string;
  chromosome: string;
  refSeqId: string;
  ensemblId: string;
  uniprotId: string;
  omimId: string;
  category: string;
  summary: string;
  referenceSequence: string;
  proteinDomain: string;
  sequenceType: 'dna' | 'protein';
  variants: ReferenceVariant[];
  associatedDiseases: Array<{
    name: string;
    omimId: string;
    inheritance: string;
    description: string;
  }>;
  drugs: ReferenceDrug[];
}

export interface DetectedMismatch {
  position: number; // 1-indexed relative to reference snippet
  refBase: string;
  queryBase: string;
  type: 'substitution' | 'deletion' | 'insertion';
  knownVariant?: ReferenceVariant;
}

export interface AlignmentResult {
  geneSymbol: string;
  refSeqId: string;
  identityPercent: number;
  coveragePercent: number;
  score: number;
  matches: number;
  mismatches: number;
  gaps: number;
  queryAligned: string;
  matchLine: string;
  refAligned: string;
  refStartPos: number;
  refEndPos: number;
  detectedMismatches: DetectedMismatch[];
  matchedKnownVariants: ReferenceVariant[];
  isRepeatExpansion: boolean;
  repeatCount?: number;
  normalRepeatMax?: number;
}

export interface ExternalSourceStatus {
  source: 'NCBI' | 'ClinVar' | 'Ensembl' | 'UniProt' | 'OpenTargets' | 'PubChem';
  status: 'ok' | 'empty' | 'error';
  recordCount: number;
  query: string;
  latencyMs: number;
  url: string;
}

export interface LiveDatabaseRecord {
  ncbiGenes: Array<{ uid: string; name: string; description: string; chromosome: string; summary: string; url: string }>;
  clinvarVariants: Array<{ uid: string; title: string; clinicalSignificance: string; traits: string[]; gene: string; url: string }>;
  ensemblInfo: { id: string; displayName: string; description: string; biotype: string; chromosome: string; start: number; end: number; strand: number; url: string } | null;
  uniprotInfo: { accession: string; proteinName: string; geneName: string; functionSummary: string; length: number; url: string } | null;
  openTargetsDiseases: Array<{ id: string; name: string; score: number; therapeuticAreas: string[]; url: string }>;
  openTargetsDrugs: Array<{ id: string; name: string; drugType: string; phase: number; status: string; mechanism: string; diseaseName: string; url: string }>;
  pubchemCompounds: Array<{
    name: string;
    cid: number | null;
    molecularFormula: string;
    molecularWeight: string;
    iupacName: string;
    smiles: string;
    url: string;
    imageUrl: string | null;
  }>;
  sourceStatuses: ExternalSourceStatus[];
}

export interface AnalysisStage1Result {
  matchedGene: string;
  matchedRefSeq: string;
  chromosome: string;
  sequenceQuality: string;
  structuralFindings: string[];
  variantInterpretations: Array<{
    variant: string;
    hgvs: string;
    rsId: string;
    effect: string;
    clinicalSignificance: string;
    alleleFrequency: string;
    evidence: string;
  }>;
  analysisSummary: string;
}

export interface AnalysisStage2Result {
  primaryDisease: {
    name: string;
    confidencePercent: number;
    omimId: string;
    inheritance: string;
    clinicalSignificance: string;
    mechanismSummary: string;
    keyPhenotypes: string[];
  };
  differentialDiseases: Array<{
    name: string;
    confidencePercent: number;
    omimId: string;
    rationale: string;
    associationSource: string;
  }>;
  biomarkerPathways: string[];
}

export interface DiscoveredDrug {
  name: string;
  cid: number | null;
  molecularFormula: string;
  molecularWeight: string;
  iupacName: string;
  smiles: string;
  status: 'FDA Approved' | 'Clinical Trial' | 'Preclinical';
  phase: string;
  target: string;
  mechanism: string;
  efficacyScore: number;
  suitabilityRationale: string;
  pharmacogenomicNote: string;
  pubchemUrl: string | null;
  imageUrl: string | null;
  source: 'PubChem' | 'OpenTargets' | 'Curated' | 'Unified AI';
}

export interface AnalysisStage3Result {
  strategySummary: string;
  drugs: DiscoveredDrug[];
  precisionMedicineNotes: string[];
}

export interface UnifiedAnalysisResponse {
  id: string;
  timestamp: string;
  sampleLabel: string;
  dataset: ParsedDataset;
  alignment: AlignmentResult | null;
  topMatches: AlignmentResult[];
  matchedReference: ReferenceGene | null;
  liveData: LiveDatabaseRecord;
  aiModelUsed: string;
  aiError: string | null;
  durationSeconds?: number;
  stage1: AnalysisStage1Result | null;
  stage2: AnalysisStage2Result | null;
  stage3: AnalysisStage3Result | null;
}

export interface SampleDatasetPreset {
  id: string;
  label: string;
  shortTag: string;
  geneSymbol: string;
  diseaseHint: string;
  formatLabel: string;
  dataset: string;
}
