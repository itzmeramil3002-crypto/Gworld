import type {
  AlignmentResult,
  DatasetFormat,
  DetectedMismatch,
  ParsedDataset,
  ParsedVcfRecord,
  ReferenceGene,
  ReferenceVariant,
} from '../types';

const CODON_TABLE: Record<string, string> = {
  TTT: 'F', TTC: 'F', TTA: 'L', TTG: 'L',
  TCT: 'S', TCC: 'S', TCA: 'S', TCG: 'S',
  TAT: 'Y', TAC: 'Y', TAA: '*', TAG: '*',
  TGT: 'C', TGC: 'C', TGA: '*', TGG: 'W',
  CTT: 'L', CTC: 'L', CTA: 'L', CTG: 'L',
  CCT: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  CAT: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q',
  CGT: 'R', CGC: 'R', CGA: 'R', CGG: 'R',
  ATT: 'I', ATC: 'I', ATA: 'I', ATG: 'M',
  ACT: 'T', ACC: 'T', ACA: 'T', ACG: 'T',
  AAT: 'N', AAC: 'N', AAA: 'K', AAG: 'K',
  AGT: 'S', AGC: 'S', AGA: 'R', AGG: 'R',
  GTT: 'V', GTC: 'V', GTA: 'V', GTG: 'V',
  GCT: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  GAT: 'D', GAC: 'D', GAA: 'E', GAG: 'E',
  GGT: 'G', GGC: 'G', GGA: 'G', GGG: 'G',
};

const AA_WEIGHTS: Record<string, number> = {
  A: 89.09, R: 174.2, N: 132.12, D: 133.1, C: 121.16,
  E: 147.13, Q: 146.15, G: 75.07, H: 155.16, I: 131.17,
  L: 131.17, K: 146.19, M: 149.21, F: 165.19, P: 115.13,
  S: 105.09, T: 119.12, W: 204.23, Y: 181.19, V: 117.15,
};

export function detectDatasetFormat(raw: string): DatasetFormat {
  const trimmed = raw.trim();
  if (!trimmed) return 'identifier';

  if (trimmed.startsWith('>')) return 'fasta';

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const looksLikeVcf = lines.some((l) => {
    if (l.startsWith('##fileformat=VCF') || l.startsWith('#CHROM')) return true;
    const cols = l.split(/\s+/);
    return (
      cols.length >= 5 &&
      /^(chr)?([1-9]|1[0-9]|2[0-2]|X|Y|MT?)$/i.test(cols[0]) &&
      /^\d+$/.test(cols[1]) &&
      /^[ACGTNacgtn]+$/.test(cols[3]) &&
      /^[ACGTNacgtn.,]+$/.test(cols[4])
    );
  });
  if (looksLikeVcf) return 'vcf';

  const compact = trimmed.replace(/\s+/g, '').toUpperCase();
  if (compact.length >= 12 && /^[ACGTN]+$/.test(compact)) return 'dna';
  if (compact.length >= 12 && /^[ACGUN]+$/.test(compact) && compact.includes('U')) return 'rna';
  if (compact.length >= 12 && /^[ACDEFGHIKLMNPQRSTVWY*]+$/.test(compact) && /[^ACGTUN]/.test(compact)) {
    return 'protein';
  }

  return 'identifier';
}

export function parseVcfRecords(raw: string): ParsedVcfRecord[] {
  const records: ParsedVcfRecord[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cols = trimmed.split(/\s+/);
    if (cols.length >= 5) {
      const pos = Number.parseInt(cols[1], 10);
      if (Number.isFinite(pos) && pos > 0) {
        records.push({
          chrom: cols[0].replace(/^chr/i, ''),
          pos,
          id: cols[2] || '.',
          ref: cols[3].toUpperCase(),
          alt: cols[4].toUpperCase(),
          qual: cols[5] || '.',
          filter: cols[6] || '.',
          info: cols[7] || '.',
        });
      }
    }
  }
  return records;
}

export function extractGeneOrIdentifier(raw: string, header: string, vcfRecords: ParsedVcfRecord[]): string {
  const haystack = `${header} ${raw}`.trim();

  // 1. rsID
  const rsMatch = haystack.match(/\brs\d{3,}\b/i);
  if (rsMatch) return rsMatch[0].toLowerCase();

  // 2. RefSeq / GenBank / Ensembl accession
  const refSeqMatch = haystack.match(/\b(NM|NC|NP|NR|XM|NG)_\d+(\.\d+)?\b/i);
  if (refSeqMatch) return refSeqMatch[0].toUpperCase();

  const ensemblMatch = haystack.match(/\bENSG\d{8,}\b/i);
  if (ensemblMatch) return ensemblMatch[0].toUpperCase();

  // 3. HGVS protein or coding notation (e.g. p.Val600Glu, c.1799T>A)
  const hgvsMatch = haystack.match(/\b(c\.\d+[^ \t\r\n;,]+|p\.[A-Za-z]{3}\d+[A-Za-z]{3,4})\b/i);
  if (hgvsMatch) return hgvsMatch[0];

  // 4. Known human disease names or common terms mapped to canonical loci
  const diseaseMap: Array<[RegExp, string]> = [
    [/\b(sickle cell|hba|hbb|hemoglobin s|sickling)\b/i, 'HBB'],
    [/\b(cystic fibrosis|cftr|mucoviscidosis)\b/i, 'CFTR'],
    [/\b(li-fraumeni|p53|tp53)\b/i, 'TP53'],
    [/\b(non-small cell lung|egfr|erbb1)\b/i, 'EGFR'],
    [/\b(melanoma|braf|v600)\b/i, 'BRAF'],
    [/\b(huntington|huntingtin|htt|cag repeat)\b/i, 'HTT'],
    [/\b(breast cancer|ovarian cancer|brca1)\b/i, 'BRCA1'],
    [/\b(brca2)\b/i, 'BRCA2'],
    [/\b(kras|pancreatic ductal)\b/i, 'KRAS'],
    [/\b(alzheimer|apoe)\b/i, 'APOE'],
    [/\b(hypercholesterolemia|ldlr)\b/i, 'LDLR'],
    [/\b(her2|erbb2)\b/i, 'ERBB2'],
    [/\b(alk kinase|alk)\b/i, 'ALK'],
    [/\b(spinal muscular atrophy|smn1)\b/i, 'SMN1'],
    [/\b(duchenne|dmd|dystrophin)\b/i, 'DMD'],
  ];
  for (const [pattern, sym] of diseaseMap) {
    if (pattern.test(haystack)) return sym;
  }

  // 5. Broad list of standard human genes
  const commonGenes = [
    'HBB', 'CFTR', 'TP53', 'EGFR', 'BRAF', 'BRCA1', 'BRCA2', 'KRAS', 'HTT', 'APOE', 'LDLR',
    'ERBB2', 'ALK', 'MET', 'RET', 'ROS1', 'PIK3CA', 'PTEN', 'AKT1', 'IDH1', 'IDH2', 'JAK2',
    'KIT', 'PDGFRA', 'SMN1', 'DMD', 'HEXA', 'GBA', 'HFE', 'F5', 'G6PD', 'CFH', 'SERPINA1',
    'COL1A1', 'FBN1', 'MYH7', 'MYBPC3', 'KCNQ1', 'KCNH2', 'SCN5A', 'ATP7B', 'BTK', 'ATM',
    'CHEK2', 'PALB2', 'VHL', 'APC', 'RB1', 'WT1', 'NF1', 'NF2', 'MLH1', 'MSH2', 'CDKN2A'
  ];
  for (const sym of commonGenes) {
    const re = new RegExp(`\\b${sym}\\b`, 'i');
    if (re.test(haystack)) return sym;
  }

  if (vcfRecords.length > 0 && vcfRecords[0].id !== '.') {
    return vcfRecords[0].id;
  }

  // 6. Generic uppercase gene symbol extraction (2 to 8 uppercase alphanumeric chars)
  const token = raw.trim().split(/[\s|,;>\n\r]+/)[0] || '';
  if (/^[A-Z][A-Z0-9]{1,8}$/i.test(token) && !/^(THE|FOR|AND|VCF|DNA|RNA|PASS|SAMPLE|SEQ|CHR\d*|CHROM)$/i.test(token)) {
    return token.toUpperCase();
  }

  return token.slice(0, 40);
}

export function translateDnaToProtein(seq: string): string {
  const dna = seq.toUpperCase().replace(/U/g, 'T').replace(/[^ACGT]/g, '');
  let out = '';
  for (let i = 0; i + 2 < dna.length; i += 3) {
    const codon = dna.slice(i, i + 3);
    const aa = CODON_TABLE[codon] ?? 'X';
    out += aa;
  }
  return out;
}

export function countConsecutiveCagRepeats(seq: string): number | null {
  const dna = seq.toUpperCase().replace(/U/g, 'T').replace(/[^ACGT]/g, '');
  const match = dna.match(/(CAG){5,}/g);
  if (!match) return null;
  let longest = 0;
  for (const run of match) {
    const count = Math.floor(run.length / 3);
    if (count > longest) longest = count;
  }
  return longest >= 5 ? longest : null;
}

export function computeShannonEntropy(seq: string): number {
  if (!seq.length) return 0;
  const counts: Record<string, number> = {};
  for (const ch of seq) {
    counts[ch] = (counts[ch] || 0) + 1;
  }
  let entropy = 0;
  const len = seq.length;
  for (const key of Object.keys(counts)) {
    const p = counts[key] / len;
    if (p > 0) entropy -= p * Math.log2(p);
  }
  return Number(entropy.toFixed(3));
}

export function parseGeneticDataset(rawInput: string): ParsedDataset {
  const trimmed = rawInput.trim();
  const format = detectDatasetFormat(trimmed);
  let header = '';
  let sequence = '';
  let vcfRecords: ParsedVcfRecord[] = [];

  if (format === 'fasta') {
    const lines = trimmed.split(/\r?\n/);
    const seqParts: string[] = [];
    for (const line of lines) {
      const l = line.trim();
      if (!l) continue;
      if (l.startsWith('>') && !header) {
        header = l.slice(1).trim();
      } else if (!l.startsWith('>')) {
        seqParts.push(l.replace(/\s+/g, '').toUpperCase());
      }
    }
    sequence = seqParts.join('');
  } else if (format === 'vcf') {
    vcfRecords = parseVcfRecords(trimmed);
    header = vcfRecords.length > 0 ? `VCF (${vcfRecords.length} variant record${vcfRecords.length === 1 ? '' : 's'})` : 'VCF input';
  } else if (format === 'dna' || format === 'rna' || format === 'protein') {
    sequence = trimmed.replace(/\s+/g, '').toUpperCase();
    header = `Direct ${format.toUpperCase()} sequence`;
  } else {
    header = trimmed.slice(0, 80);
  }

  const normalizedType: 'dna' | 'rna' | 'protein' | 'none' =
    format === 'protein'
      ? 'protein'
      : format === 'rna' || (format === 'fasta' && sequence.includes('U') && !sequence.includes('T'))
        ? 'rna'
        : sequence.length > 0 && /[^ACGTUN]/.test(sequence)
          ? 'protein'
          : sequence.length > 0
            ? 'dna'
            : 'none';

  const baseCounts: Record<string, number> = {};
  for (const ch of sequence) {
    baseCounts[ch] = (baseCounts[ch] || 0) + 1;
  }

  const length = sequence.length;
  const gCount = baseCounts['G'] || 0;
  const cCount = baseCounts['C'] || 0;
  const aCount = baseCounts['A'] || 0;
  const tCount = (baseCounts['T'] || 0) + (baseCounts['U'] || 0);

  const gcContent = normalizedType !== 'protein' && length > 0 ? Number((((gCount + cCount) / length) * 100).toFixed(2)) : 0;
  const atContent = normalizedType !== 'protein' && length > 0 ? Number((((aCount + tCount) / length) * 100).toFixed(2)) : 0;

  let molecularWeightDa = 0;
  if (normalizedType === 'dna' && length > 0) {
    molecularWeightDa = Number(
      (aCount * 313.21 + tCount * 304.2 + gCount * 329.21 + cCount * 289.18 - 61.96).toFixed(1)
    );
  } else if (normalizedType === 'rna' && length > 0) {
    molecularWeightDa = Number(
      (aCount * 329.21 + tCount * 306.17 + gCount * 345.21 + cCount * 305.18 - 61.96).toFixed(1)
    );
  } else if (normalizedType === 'protein' && length > 0) {
    let sum = 18.02;
    for (const ch of sequence) {
      sum += AA_WEIGHTS[ch] || 110;
    }
    molecularWeightDa = Number(sum.toFixed(1));
  }

  let meltingTempC: number | null = null;
  if (normalizedType === 'dna' && length >= 8 && length <= 250) {
    if (length < 14) {
      meltingTempC = Number((2 * (aCount + tCount) + 4 * (gCount + cCount)).toFixed(1));
    } else {
      meltingTempC = Number((64.9 + (41 * (gCount + cCount - 16.4)) / length).toFixed(1));
    }
  }

  const translatedProtein =
    normalizedType === 'dna' || normalizedType === 'rna'
      ? translateDnaToProtein(sequence)
      : normalizedType === 'protein'
        ? sequence
        : '';

  const identifier = extractGeneOrIdentifier(trimmed, header, vcfRecords);
  const complexityScore = computeShannonEntropy(sequence);
  const cagRepeatCount = normalizedType === 'dna' || normalizedType === 'rna' ? countConsecutiveCagRepeats(sequence) : null;

  return {
    rawInput: trimmed,
    format,
    header,
    sequence,
    vcfRecords,
    identifier,
    length,
    gcContent,
    atContent,
    baseCounts,
    molecularWeightDa: Math.max(0, molecularWeightDa),
    meltingTempC,
    complexityScore,
    translatedProtein,
    cagRepeatCount,
  };
}

/**
 * Semi-global Needleman-Wunsch alignment optimized for short/medium DNA snippets
 * against human reference exons (free terminal gaps on query start/end so partial
 * exon reads still align cleanly with exact mismatches & indels).
 */
export function alignSequences(
  queryRaw: string,
  refRaw: string,
  options?: { matchScore?: number; mismatchPenalty?: number; gapPenalty?: number }
): {
  queryAligned: string;
  refAligned: string;
  matchLine: string;
  score: number;
  matches: number;
  mismatches: number;
  gaps: number;
  identityPercent: number;
  coveragePercent: number;
  refStartPos: number;
  refEndPos: number;
} {
  const matchScore = options?.matchScore ?? 2;
  const mismatchPenalty = options?.mismatchPenalty ?? -2;
  const gapPenalty = options?.gapPenalty ?? -3;

  const query = queryRaw.toUpperCase().replace(/U/g, 'T').replace(/[^A-Z]/g, '');
  const ref = refRaw.toUpperCase().replace(/U/g, 'T').replace(/[^A-Z]/g, '');

  // Limit DP matrix size to keep runtime sub-50ms in browser and server.
  const q = query.slice(0, 600);
  const r = ref.slice(0, 600);
  const m = q.length;
  const n = r.length;

  if (m === 0 || n === 0) {
    return {
      queryAligned: '',
      refAligned: '',
      matchLine: '',
      score: 0,
      matches: 0,
      mismatches: 0,
      gaps: 0,
      identityPercent: 0,
      coveragePercent: 0,
      refStartPos: 1,
      refEndPos: 0,
    };
  }

  // Semi-global alignment (query fits into reference OR reference fits into query)
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  const trace: Uint8Array[] = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1)); // 1=diag, 2=up(gap in ref), 3=left(gap in query)

  // Free leading gaps in ref (row 0 = 0) and leading gaps in query (col 0 = gap penalty only if query shorter)
  if (m <= n) {
    for (let i = 1; i <= m; i++) {
      dp[i][0] = i * gapPenalty;
      trace[i][0] = 2;
    }
    for (let j = 1; j <= n; j++) {
      dp[0][j] = 0;
      trace[0][j] = 3;
    }
  } else {
    for (let i = 1; i <= m; i++) {
      dp[i][0] = 0;
      trace[i][0] = 2;
    }
    for (let j = 1; j <= n; j++) {
      dp[0][j] = j * gapPenalty;
      trace[0][j] = 3;
    }
  }

  for (let i = 1; i <= m; i++) {
    const qc = q[i - 1];
    const row = dp[i];
    const prev = dp[i - 1];
    const tr = trace[i];
    for (let j = 1; j <= n; j++) {
      const diag = prev[j - 1] + (qc === r[j - 1] ? matchScore : mismatchPenalty);
      const up = prev[j] + gapPenalty;
      const left = row[j - 1] + gapPenalty;
      if (diag >= up && diag >= left) {
        row[j] = diag;
        tr[j] = 1;
      } else if (up >= left) {
        row[j] = up;
        tr[j] = 2;
      } else {
        row[j] = left;
        tr[j] = 3;
      }
    }
  }

  let bestI = m;
  let bestJ = n;
  let bestScore = dp[m][n];

  if (m <= n) {
    // End anywhere along last row
    bestScore = -Infinity;
    for (let j = 1; j <= n; j++) {
      if (dp[m][j] > bestScore) {
        bestScore = dp[m][j];
        bestI = m;
        bestJ = j;
      }
    }
  } else {
    // End anywhere along last col
    bestScore = -Infinity;
    for (let i = 1; i <= m; i++) {
      if (dp[i][n] > bestScore) {
        bestScore = dp[i][n];
        bestI = i;
        bestJ = n;
      }
    }
  }

  let i = bestI;
  let j = bestJ;
  const qAln: string[] = [];
  const rAln: string[] = [];

  while (i > 0 && j > 0) {
    const step = trace[i][j];
    if (step === 1) {
      qAln.push(q[i - 1]);
      rAln.push(r[j - 1]);
      i--;
      j--;
    } else if (step === 2) {
      qAln.push(q[i - 1]);
      rAln.push('-');
      i--;
    } else {
      qAln.push('-');
      rAln.push(r[j - 1]);
      j--;
    }
  }

  const refStartPos = j + 1;
  const refEndPos = bestJ;

  qAln.reverse();
  rAln.reverse();

  const queryAligned = qAln.join('');
  const refAligned = rAln.join('');
  let matches = 0;
  let mismatches = 0;
  let gaps = 0;
  let matchLine = '';

  for (let k = 0; k < queryAligned.length; k++) {
    const qc = queryAligned[k];
    const rc = refAligned[k];
    if (qc === rc && qc !== '-') {
      matches++;
      matchLine += '|';
    } else if (qc === '-' || rc === '-') {
      gaps++;
      matchLine += ' ';
    } else {
      mismatches++;
      matchLine += '×';
    }
  }

  const alignedLength = Math.max(1, queryAligned.length);
  const identityPercent = Number(((matches / alignedLength) * 100).toFixed(2));
  const coveragePercent = Number(((Math.min(bestJ - j, n) / n) * 100).toFixed(1));

  return {
    queryAligned,
    refAligned,
    matchLine,
    score: bestScore,
    matches,
    mismatches,
    gaps,
    identityPercent,
    coveragePercent,
    refStartPos,
    refEndPos,
  };
}

export function extractMismatches(
  alignment: { queryAligned: string; refAligned: string; refStartPos: number },
  knownVariants: ReferenceVariant[]
): { detected: DetectedMismatch[]; matchedKnown: ReferenceVariant[] } {
  const detected: DetectedMismatch[] = [];
  const matchedSet = new Set<string>();
  const matchedKnown: ReferenceVariant[] = [];

  let refPos = alignment.refStartPos;
  let i = 0;
  while (i < alignment.queryAligned.length) {
    const qc = alignment.queryAligned[i];
    const rc = alignment.refAligned[i];

    if (qc === rc) {
      refPos++;
      i++;
      continue;
    }

    if (qc === '-') {
      // Group contiguous deletions
      let delBases = '';
      const delStart = refPos;
      while (i < alignment.queryAligned.length && alignment.queryAligned[i] === '-') {
        delBases += alignment.refAligned[i];
        refPos++;
        i++;
      }
      const known = knownVariants.find(
        (v) => Math.abs(v.position - delStart) <= 3 && (v.alt === '-' || v.ref.length > v.alt.length || v.hgvsC.includes('del'))
      );
      if (known && !matchedSet.has(known.id)) {
        matchedSet.add(known.id);
        matchedKnown.push(known);
      }
      detected.push({
        position: delStart,
        refBase: delBases,
        queryBase: '-',
        type: 'deletion',
        knownVariant: known,
      });
    } else if (rc === '-') {
      // Group contiguous insertions
      let insBases = '';
      const insPos = refPos;
      while (i < alignment.queryAligned.length && alignment.refAligned[i] === '-') {
        insBases += alignment.queryAligned[i];
        i++;
      }
      const known = knownVariants.find(
        (v) => Math.abs(v.position - insPos) <= 4 && (v.hgvsC.includes('ins') || v.hgvsC.includes('dup') || v.alt.length > v.ref.length)
      );
      if (known && !matchedSet.has(known.id)) {
        matchedSet.add(known.id);
        matchedKnown.push(known);
      }
      detected.push({
        position: insPos,
        refBase: '-',
        queryBase: insBases,
        type: 'insertion',
        knownVariant: known,
      });
    } else {
      const known = knownVariants.find(
        (v) => v.position === refPos && v.ref.toUpperCase() === rc && v.alt.toUpperCase() === qc
      ) ?? knownVariants.find((v) => Math.abs(v.position - refPos) <= 1 && v.hgvsC.includes('>'));
      if (known && !matchedSet.has(known.id)) {
        matchedSet.add(known.id);
        matchedKnown.push(known);
      }
      detected.push({
        position: refPos,
        refBase: rc,
        queryBase: qc,
        type: 'substitution',
        knownVariant: known,
      });
      refPos++;
      i++;
    }
  }

  return { detected, matchedKnown };
}

export function matchDatasetToReferences(
  dataset: ParsedDataset,
  references: ReferenceGene[]
): { best: AlignmentResult | null; topMatches: AlignmentResult[]; matchedGene: ReferenceGene | null } {
  const results: AlignmentResult[] = [];
  const rawUpper = dataset.rawInput.toUpperCase();
  const identUpper = dataset.identifier.toUpperCase();

  for (const gene of references) {
    // Check explicit identifier/symbol/rsID match
    const matchesSymbol =
      identUpper === gene.symbol.toUpperCase() ||
      new RegExp(`\\b${gene.symbol}\\b`, 'i').test(dataset.header) ||
      new RegExp(`\\b${gene.symbol}\\b`, 'i').test(dataset.rawInput);
    const matchesRefSeq = rawUpper.includes(gene.refSeqId.split('.')[0]);
    const matchesVariant = gene.variants.some(
      (v) =>
        rawUpper.includes(v.rsId.toUpperCase()) ||
        rawUpper.includes(v.hgvsC.toUpperCase()) ||
        rawUpper.includes(v.hgvsP.toUpperCase())
    );

    if (dataset.sequence.length >= 12 && gene.sequenceType === 'dna' && dataset.format !== 'protein') {
      const aln = alignSequences(dataset.sequence, gene.referenceSequence);
      const { detected, matchedKnown } = extractMismatches(aln, gene.variants);

      // Special repeat-expansion check for HTT CAG tract
      let isRepeatExpansion = false;
      let repeatCount: number | undefined;
      let normalRepeatMax: number | undefined;
      if (gene.symbol === 'HTT' && dataset.cagRepeatCount && dataset.cagRepeatCount >= 20 && aln.identityPercent >= 65) {
        repeatCount = dataset.cagRepeatCount;
        normalRepeatMax = 35;
        if (dataset.cagRepeatCount >= 36) {
          isRepeatExpansion = true;
          const httVar = gene.variants[0];
          if (httVar && !matchedKnown.some((v) => v.id === httVar.id)) {
            matchedKnown.push(httVar);
          }
        }
      }

      // Boost ranking slightly only when header explicitly names the gene or rsID
      const tieBoost = matchesSymbol || matchesRefSeq || matchesVariant ? 5 : 0;
      results.push({
        geneSymbol: gene.symbol,
        refSeqId: gene.refSeqId,
        identityPercent: aln.identityPercent,
        coveragePercent: aln.coveragePercent,
        score: aln.score + tieBoost,
        matches: aln.matches,
        mismatches: aln.mismatches,
        gaps: aln.gaps,
        queryAligned: aln.queryAligned,
        matchLine: aln.matchLine,
        refAligned: aln.refAligned,
        refStartPos: aln.refStartPos,
        refEndPos: aln.refEndPos,
        detectedMismatches: detected,
        matchedKnownVariants: matchedKnown,
        isRepeatExpansion,
        repeatCount,
        normalRepeatMax,
      });
    } else if (matchesSymbol || matchesRefSeq || matchesVariant) {
      const matchedKnown = gene.variants.filter(
        (v) =>
          rawUpper.includes(v.rsId.toUpperCase()) ||
          rawUpper.includes(v.hgvsC.toUpperCase()) ||
          rawUpper.includes(v.hgvsP.toUpperCase())
      );
      results.push({
        geneSymbol: gene.symbol,
        refSeqId: gene.refSeqId,
        identityPercent: 100,
        coveragePercent: 100,
        score: matchesVariant ? 200 : 150,
        matches: gene.referenceSequence.length,
        mismatches: 0,
        gaps: 0,
        queryAligned: gene.referenceSequence,
        matchLine: '|'.repeat(gene.referenceSequence.length),
        refAligned: gene.referenceSequence,
        refStartPos: 1,
        refEndPos: gene.referenceSequence.length,
        detectedMismatches: [],
        matchedKnownVariants: matchedKnown.length > 0 ? matchedKnown : [gene.variants[0]].filter(Boolean),
        isRepeatExpansion: false,
      });
    }
  }

  results.sort((a, b) => b.score - a.score || b.identityPercent - a.identityPercent);
  const best = results[0] ?? null;
  const matchedGene = best ? references.find((g) => g.symbol === best.geneSymbol) ?? null : null;

  return {
    best,
    topMatches: results.slice(0, 5),
    matchedGene,
  };
}

export function sanitizeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
