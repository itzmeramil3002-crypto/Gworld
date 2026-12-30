export type DatasetInputKind = 'fasta' | 'raw-dna' | 'raw-rna' | 'raw-protein' | 'vcf' | 'rsid' | 'gene-hgvs' | 'mixed';

export interface ParsedVariant {
  raw: string;
  gene?: string;
  rsid?: string;
  chrom?: string;
  pos?: number;
  ref?: string;
  alt?: string;
  hgvs?: string;
}

export interface ParsedDataset {
  kind: DatasetInputKind;
  header?: string;
  sequence: string;
  moleculeType: 'DNA' | 'RNA' | 'PROTEIN' | 'VARIANT' | 'IDENTIFIER';
  length: number;
  gcContent: number;
  nucleotideCounts: Record<string, number>;
  molecularWeightKDa: number;
  variants: ParsedVariant[];
  geneSymbols: string[];
  rsIds: string[];
  warnings: string[];
  isValid: boolean;
  validationError?: string;
}

export interface AlignmentMismatch {
  position: number;
  refBase: string;
  queryBase: string;
  type: 'substitution' | 'insertion' | 'deletion';
  codonIndex?: number;
  refAminoAcid?: string;
  queryAminoAcid?: string;
}

export interface SequenceAlignmentResult {
  referenceId: string;
  geneSymbol: string;
  refSeqAccession: string;
  chromosome: string;
  title: string;
  identityPercent: number;
  similarityPercent: number;
  alignmentScore: number;
  matchedBases: number;
  mismatches: number;
  gaps: number;
  alignedLength: number;
  coveragePercent: number;
  alignedRef: string;
  alignedQuery: string;
  matchLine: string;
  variantsDetected: AlignmentMismatch[];
  method: 'smith-waterman' | 'exact-substring' | 'variant-lookup';
  isStrandReverseComplement?: boolean;
}

export interface GCWindowPoint {
  start: number;
  end: number;
  gcPercent: number;
}

export interface DiseaseRecognition {
  name: string;
  geneSymbol: string;
  confidencePercent: number;
  pathogenicityClass: string;
  inheritancePattern: string;
  omimId?: string;
  clinVarId?: string;
  efoId?: string;
  mechanism: string;
  matchingEvidence: string;
  sourceLinks: { label: string; url: string }[];
  dataSources: string[];
}

export interface PubChemCompoundProfile {
  cid: number;
  name: string;
  molecularFormula: string;
  molecularWeight: number;
  iupacName: string;
  canonicalSmiles: string;
  xLogP?: number;
  hBondDonorCount?: number;
  hBondAcceptorCount?: number;
  tpsa?: number;
  rotatableBondCount?: number;
  lipinskiPass: boolean;
  lipinskiViolations: number;
  pubchemUrl: string;
  structureImageUrl: string;
}

export interface DrugCandidate {
  name: string;
  targetDisease: string;
  targetGene: string;
  mechanismOfAction: string;
  clinicalPhase: string;
  suitabilityScore: number;
  therapeuticClass: string;
  rationale: string;
  dosageOrModalityNote?: string;
  chemblId?: string;
  pubchem?: PubChemCompoundProfile | null;
  sourceLinks: { label: string; url: string }[];
  dataSources: string[];
}

export interface ExternalSourceStatus {
  id: 'ncbi-gene' | 'ncbi-clinvar' | 'ensembl' | 'opentargets' | 'pubchem' | 'chembl' | 'local-store';
  name: string;
  status: 'connected' | 'partial' | 'fallback' | 'skipped';
  recordsRetrieved: number;
  summary: string;
  endpointUrl: string;
}

export interface OpenTargetsDiseaseHit {
  diseaseId: string;
  diseaseName: string;
  score: number;
  therapeuticAreas: string[];
}

export interface OpenTargetsDrugHit {
  drugName: string;
  chemblId: string;
  maxClinicalPhase: number;
  mechanismOfAction: string;
  diseaseName: string;
}

export interface UnifiedAnalysisResult {
  id: string;
  timestamp: string;
  inputSummary: {
    rawPreview: string;
    datasetName?: string;
    kind: DatasetInputKind;
    moleculeType: string;
    sequenceLength: number;
    gcContent: number;
    detectedGenes: string[];
    detectedRsIds: string[];
    detectedVariants: ParsedVariant[];
  };
  executiveSummary: string;
  dataAnalysis: {
    primaryAlignment: SequenceAlignmentResult | null;
    alternativeMatches: SequenceAlignmentResult[];
    gcProfile: GCWindowPoint[];
    orfSummary: {
      longestOrfAa: number;
      startPosition: number;
      frame: number;
      translatedPreview: string;
    };
    aiSequencePrediction: string;
    predictedImpact: string;
  };
  diseaseRecognition: {
    primaryDisease: string;
    overallRiskLevel: string;
    diseases: DiseaseRecognition[];
    aiDiagnosticSummary: string;
  };
  drugDiscovery: {
    strategySummary: string;
    candidates: DrugCandidate[];
    repurposingOpportunities: string[];
    cautionNote: string;
  };
  sources: ExternalSourceStatus[];
  modelUsed: string;
  pipelineStepsCompleted: string[];
}

export interface ReferenceGeneRecord {
  id: string;
  geneSymbol: string;
  fullName: string;
  chromosome: string;
  refSeqAccession: string;
  ensemblId: string;
  ncbiGeneId: string;
  omimId?: string;
  category: string;
  referenceSequence: string;
  keyVariants: {
    label: string;
    rsid?: string;
    hgvs: string;
    positionInRef: number;
    refBase: string;
    altBase: string;
    clinicalSignificance: string;
    associatedDisease: string;
  }[];
  associatedDiseases: {
    name: string;
    omimId?: string;
    inheritance: string;
    summary: string;
  }[];
  approvedDrugs: {
    name: string;
    cid?: number;
    chemblId?: string;
    mechanism: string;
    phase: string;
    therapeuticClass: string;
  }[];
  description: string;
}

export interface SampleDatasetPreset {
  id: string;
  label: string;
  geneSymbol: string;
  category: string;
  description: string;
  format: string;
  payload: string;
}
