import type {
  AlignmentMismatch,
  GCWindowPoint,
  ParsedDataset,
  ParsedVariant,
  ReferenceGeneRecord,
  SequenceAlignmentResult,
} from '../types/genomics';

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

const COMPLEMENT_MAP: Record<string, string> = {
  A: 'T', T: 'A', C: 'G', G: 'C', N: 'N',
  R: 'Y', Y: 'R', S: 'S', W: 'W', K: 'M', M: 'K',
};

const KNOWN_HUMAN_GENE_STOPWORDS = new Set([
  'DNA', 'RNA', 'MRNA', 'TRNA', 'PCR', 'SNP', 'SNV', 'INDEL', 'VCF', 'FASTA',
  'GENE', 'EXON', 'INTRON', 'CHROM', 'POS', 'REF', 'ALT', 'QUAL', 'FILTER',
  'INFO', 'FORMAT', 'PASS', 'HUMAN', 'HOMO', 'SAPIENS', 'SEQ', 'SEQUENCE',
  'MUTATION', 'VARIANT', 'PATIENT', 'SAMPLE', 'DATA', 'DATASET', 'TEST', 'READ',
  'HGVS', 'NCBI', 'CLINVAR', 'OMIM', 'GRCH', 'HG19', 'HG38', 'AND', 'THE', 'FOR',
  'WITH', 'FROM', 'DEL', 'INS', 'DUP', 'FILE', 'HEADER', 'REFERENCE', 'QUERY',
]);

export function reverseComplement(seq: string): string {
  const dna = seq.toUpperCase().replace(/U/g, 'T');
  let out = '';
  for (let i = dna.length - 1; i >= 0; i--) {
    out += COMPLEMENT_MAP[dna[i]] ?? 'N';
  }
  return out;
}

export function translateDnaToProtein(dnaSeq: string, frame = 0): string {
  const clean = dnaSeq.toUpperCase().replace(/U/g, 'T').replace(/[^ACGTN]/g, '');
  let protein = '';
  for (let i = frame; i + 2 < clean.length; i += 3) {
    const codon = clean.slice(i, i + 3);
    protein += CODON_TABLE[codon] ?? 'X';
  }
  return protein;
}

export function computeGcContent(seq: string): number {
  const clean = seq.toUpperCase().replace(/U/g, 'T').replace(/[^ACGT]/g, '');
  if (!clean.length) return 0;
  let gc = 0;
  for (let i = 0; i < clean.length; i++) {
    if (clean[i] === 'G' || clean[i] === 'C') gc++;
  }
  return Number(((gc / clean.length) * 100).toFixed(2));
}

export function computeGcWindowProfile(seq: string, windowCount = 16): GCWindowPoint[] {
  const clean = seq.toUpperCase().replace(/U/g, 'T').replace(/[^ACGT]/g, '');
  if (clean.length < 6) return [];
  const count = Math.min(windowCount, Math.max(4, Math.floor(clean.length / 6)));
  const windowSize = Math.max(3, Math.ceil(clean.length / count));
  const points: GCWindowPoint[] = [];

  for (let start = 0; start < clean.length; start += windowSize) {
    const end = Math.min(clean.length, start + windowSize);
    const slice = clean.slice(start, end);
    if (slice.length > 0) {
      points.push({
        start: start + 1,
        end,
        gcPercent: computeGcContent(slice),
      });
    }
  }
  return points;
}

export function findLongestOrf(dnaSeq: string): {
  longestOrfAa: number;
  startPosition: number;
  frame: number;
  translatedPreview: string;
} {
  const clean = dnaSeq.toUpperCase().replace(/U/g, 'T').replace(/[^ACGT]/g, '');
  if (clean.length < 9) {
    return { longestOrfAa: 0, startPosition: 0, frame: 1, translatedPreview: '' };
  }

  let bestLength = 0;
  let bestStart = 0;
  let bestFrame = 1;
  let bestProtein = '';

  for (let frame = 0; frame < 3; frame++) {
    const aa = translateDnaToProtein(clean, frame);
    let currentStart = -1;
    for (let i = 0; i < aa.length; i++) {
      if (aa[i] === 'M' && currentStart === -1) {
        currentStart = i;
      } else if (aa[i] === '*' && currentStart !== -1) {
        const len = i - currentStart;
        if (len > bestLength) {
          bestLength = len;
          bestStart = frame + currentStart * 3 + 1;
          bestFrame = frame + 1;
          bestProtein = aa.slice(currentStart, i);
        }
        currentStart = -1;
      }
    }
    if (currentStart !== -1) {
      const len = aa.length - currentStart;
      if (len > bestLength) {
        bestLength = len;
        bestStart = frame + currentStart * 3 + 1;
        bestFrame = frame + 1;
        bestProtein = aa.slice(currentStart);
      }
    }
  }

  if (bestLength === 0) {
    const fallback = translateDnaToProtein(clean, 0);
    return {
      longestOrfAa: fallback.replace(/\*/g, '').length,
      startPosition: 1,
      frame: 1,
      translatedPreview: fallback.slice(0, 60),
    };
  }

  return {
    longestOrfAa: bestLength,
    startPosition: bestStart,
    frame: bestFrame,
    translatedPreview: bestProtein.slice(0, 60),
  };
}

export function extractRsIds(text: string): string[] {
  const matches = text.match(/\brs\d{3,12}\b/gi) ?? [];
  return Array.from(new Set(matches.map((m) => m.toLowerCase())));
}

export function extractGeneSymbols(text: string, knownSymbols: string[] = []): string[] {
  const found = new Set<string>();
  const upperKnown = new Set(knownSymbols.map((s) => s.toUpperCase()));

  // First check explicitly known gene symbols with word boundaries
  for (const sym of knownSymbols) {
    const regex = new RegExp(`\\b${sym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(text)) {
      found.add(sym.toUpperCase());
    }
  }

  // Also detect HGVS gene prefix patterns like "BRCA1:c.68_69delAG" or "EGFR p.L858R"
  const hgvsGeneMatches = text.matchAll(/\b([A-Z][A-Z0-9-]{1,10})(?:\s*[:]\s*[cpg]\.|\s+[cpg]\.)/g);
  for (const m of hgvsGeneMatches) {
    const candidate = m[1].toUpperCase();
    if (!KNOWN_HUMAN_GENE_STOPWORDS.has(candidate)) {
      found.add(candidate);
    }
  }

  // Check for "GENE=XYZ" in VCF INFO
  const vcfGeneMatches = text.matchAll(/(?:GENE|SYMBOL)=([A-Z0-9-]{2,12})/gi);
  for (const m of vcfGeneMatches) {
    found.add(m[1].toUpperCase());
  }

  // If the entire input is short (e.g. user typed "CFTR F508del" or "TP53"), extract uppercase alphanumeric tokens
  const trimmed = text.trim();
  if (trimmed.length <= 160 && !trimmed.startsWith('>')) {
    const tokens = trimmed.split(/[\s,;:|/]+/);
    for (const rawTok of tokens) {
      const tok = rawTok.trim();
      if (/^[A-Z][A-Z0-9-]{1,9}$/.test(tok) && !KNOWN_HUMAN_GENE_STOPWORDS.has(tok)) {
        // Avoid classifying pure nucleotide strings as gene symbols
        if (!/^[ACGTUN]+$/.test(tok) || upperKnown.has(tok)) {
          found.add(tok);
        }
      }
    }
  }

  return Array.from(found).slice(0, 12);
}

export function parseVcfLines(text: string): ParsedVariant[] {
  const variants: ParsedVariant[] = [];
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cols = trimmed.split(/\t+|\s{2,}/);
    if (cols.length >= 5) {
      const chrom = cols[0].replace(/^chr/i, '');
      const pos = Number(cols[1]);
      const idCol = cols[2];
      const ref = cols[3].toUpperCase();
      const alt = cols[4].toUpperCase();
      if (
        /^(?:[1-9]|1[0-9]|2[0-2]|X|Y|MT?)$/i.test(chrom) &&
        Number.isInteger(pos) &&
        pos > 0 &&
        /^[ACGTN]+$/.test(ref) &&
        /^[ACGTN,.*]+$/.test(alt)
      ) {
        const info = cols[7] ?? '';
        const geneMatch = info.match(/(?:GENE|SYMBOL)=([A-Z0-9-]{2,12})/i);
        variants.push({
          raw: trimmed,
          chrom,
          pos,
          rsid: /^rs\d+$/i.test(idCol) ? idCol.toLowerCase() : undefined,
          ref,
          alt,
          gene: geneMatch ? geneMatch[1].toUpperCase() : undefined,
        });
      }
    }
  }
  return variants;
}

export function extractHgvsVariants(text: string): ParsedVariant[] {
  const variants: ParsedVariant[] = [];
  const seen = new Set<string>();
  const regex = /(?:([A-Z][A-Z0-9-]{1,10})\s*[: ]\s*)?([cpg]\.[A-Za-z0-9_>+\-*]+)/g;
  for (const match of text.matchAll(regex)) {
    const gene = match[1]?.toUpperCase();
    const hgvs = match[2];
    const key = `${gene ?? ''}:${hgvs}`;
    if (!seen.has(key)) {
      seen.add(key);
      variants.push({
        raw: match[0].trim(),
        gene: gene && !KNOWN_HUMAN_GENE_STOPWORDS.has(gene) ? gene : undefined,
        hgvs,
      });
    }
  }
  // Also catch common shorthand protein variants like L858R, F508del, V600E, E6V, R175H
  const shorthandRegex = /\b([ACDEFGHIKLMNPQRSTVWY]\d{1,5}(?:[ACDEFGHIKLMNPQRSTVWY]|del|fs|\*))\b/g;
  for (const match of text.matchAll(shorthandRegex)) {
    const hgvs = `p.${match[1]}`;
    if (!seen.has(hgvs)) {
      seen.add(hgvs);
      variants.push({ raw: match[0], hgvs });
    }
  }
  return variants.slice(0, 20);
}

export function parseGeneticDataset(rawInput: string, knownSymbols: string[] = []): ParsedDataset {
  const trimmed = rawInput.trim();
  const warnings: string[] = [];

  if (!trimmed) {
    return {
      kind: 'raw-dna',
      sequence: '',
      moleculeType: 'DNA',
      length: 0,
      gcContent: 0,
      nucleotideCounts: {},
      molecularWeightKDa: 0,
      variants: [],
      geneSymbols: [],
      rsIds: [],
      warnings: [],
      isValid: false,
      validationError: 'Please enter a genetic dataset (FASTA sequence, DNA/RNA bases, VCF rows, rsID, or gene variant).',
    };
  }

  const rsIds = extractRsIds(trimmed);
  const vcfVariants = parseVcfLines(trimmed);
  const hgvsVariants = extractHgvsVariants(trimmed);
  const geneSymbols = extractGeneSymbols(trimmed, knownSymbols);

  // Check if it looks like FASTA
  const isFasta = trimmed.startsWith('>');
  let header: string | undefined;
  let seqCandidate = trimmed;

  if (isFasta) {
    const lines = trimmed.split(/\r?\n/);
    header = lines[0].slice(1).trim();
    seqCandidate = lines.slice(1).join('');
    // Extract genes/rsIDs from header specifically as well
    for (const sym of extractGeneSymbols(header, knownSymbols)) {
      if (!geneSymbols.includes(sym)) geneSymbols.push(sym);
    }
    for (const rs of extractRsIds(header)) {
      if (!rsIds.includes(rs)) rsIds.push(rs);
    }
  }

  // Strip whitespace & digits from candidate sequence
  const strippedSeq = seqCandidate.toUpperCase().replace(/[\s\d\-_*]/g, '');
  const dnaOnly = strippedSeq.replace(/[^ACGTN]/g, '');
  const rnaOnly = strippedSeq.replace(/[^ACGUN]/g, '');
  const proteinOnly = strippedSeq.replace(/[^ACDEFGHIKLMNPQRSTVWY]/g, '');

  const isPredominantlyNucleotide =
    strippedSeq.length >= 12 &&
    (dnaOnly.length / strippedSeq.length >= 0.85 || rnaOnly.length / strippedSeq.length >= 0.85);

  const isPredominantlyProtein =
    !isPredominantlyNucleotide &&
    isFasta &&
    strippedSeq.length >= 10 &&
    proteinOnly.length / strippedSeq.length >= 0.85;

  const combinedVariants: ParsedVariant[] = [...vcfVariants];
  for (const hv of hgvsVariants) {
    if (!combinedVariants.some((v) => v.hgvs === hv.hgvs && v.gene === hv.gene)) {
      combinedVariants.push(hv);
    }
  }
  for (const rs of rsIds) {
    if (!combinedVariants.some((v) => v.rsid === rs)) {
      combinedVariants.push({ raw: rs, rsid: rs });
    }
  }

  if (vcfVariants.length > 0 && !isPredominantlyNucleotide) {
    return {
      kind: 'vcf',
      header,
      sequence: '',
      moleculeType: 'VARIANT',
      length: vcfVariants.length,
      gcContent: 0,
      nucleotideCounts: {},
      molecularWeightKDa: 0,
      variants: combinedVariants,
      geneSymbols: Array.from(
        new Set([...geneSymbols, ...vcfVariants.map((v) => v.gene).filter((g): g is string => Boolean(g))])
      ),
      rsIds,
      warnings,
      isValid: true,
    };
  }

  if (isPredominantlyNucleotide) {
    const hasU = strippedSeq.includes('U') && !strippedSeq.includes('T');
    const cleanSeq = hasU ? rnaOnly : dnaOnly;
    const normalizedDna = cleanSeq.replace(/U/g, 'T');
    const counts: Record<string, number> = {};
    for (const ch of cleanSeq) {
      counts[ch] = (counts[ch] ?? 0) + 1;
    }
    const mwKDa = Number(((cleanSeq.length * (hasU ? 0.34 : 0.65))).toFixed(2));
    if (cleanSeq.length < 24) {
      warnings.push('Short sequence (<24 bp) detected; alignment specificity may be lower than full exon reads.');
    }

    return {
      kind: isFasta ? 'fasta' : hasU ? 'raw-rna' : 'raw-dna',
      header,
      sequence: normalizedDna,
      moleculeType: hasU ? 'RNA' : 'DNA',
      length: cleanSeq.length,
      gcContent: computeGcContent(normalizedDna),
      nucleotideCounts: counts,
      molecularWeightKDa: mwKDa,
      variants: combinedVariants,
      geneSymbols,
      rsIds,
      warnings,
      isValid: true,
    };
  }

  if (isPredominantlyProtein) {
    const counts: Record<string, number> = {};
    for (const ch of proteinOnly) {
      counts[ch] = (counts[ch] ?? 0) + 1;
    }
    return {
      kind: 'raw-protein',
      header,
      sequence: proteinOnly,
      moleculeType: 'PROTEIN',
      length: proteinOnly.length,
      gcContent: 0,
      nucleotideCounts: counts,
      molecularWeightKDa: Number((proteinOnly.length * 0.11).toFixed(2)),
      variants: combinedVariants,
      geneSymbols,
      rsIds,
      warnings,
      isValid: true,
    };
  }

  if (rsIds.length > 0 && geneSymbols.length === 0 && hgvsVariants.length === 0) {
    return {
      kind: 'rsid',
      header,
      sequence: '',
      moleculeType: 'IDENTIFIER',
      length: rsIds.length,
      gcContent: 0,
      nucleotideCounts: {},
      molecularWeightKDa: 0,
      variants: combinedVariants,
      geneSymbols,
      rsIds,
      warnings,
      isValid: true,
    };
  }

  if (geneSymbols.length > 0 || hgvsVariants.length > 0) {
    return {
      kind: 'gene-hgvs',
      header,
      sequence: '',
      moleculeType: 'IDENTIFIER',
      length: Math.max(geneSymbols.length, hgvsVariants.length),
      gcContent: 0,
      nucleotideCounts: {},
      molecularWeightKDa: 0,
      variants: combinedVariants,
      geneSymbols,
      rsIds,
      warnings,
      isValid: true,
    };
  }

  return {
    kind: 'raw-dna',
    sequence: '',
    moleculeType: 'DNA',
    length: 0,
    gcContent: 0,
    nucleotideCounts: {},
    molecularWeightKDa: 0,
    variants: [],
    geneSymbols: [],
    rsIds: [],
    warnings: [],
    isValid: false,
    validationError:
      'Unrecognized format. Provide a DNA/RNA FASTA sequence (≥12 bases), VCF variant line, rsID (e.g., rs334), or human gene/variant (e.g., BRCA1 c.68_69delAG).',
  };
}

/**
 * Smith-Waterman local alignment with linear gap penalty.
 * Capped window length keeps runtime fast and deterministic in Node.js.
 */
export function smithWatermanAlign(
  refSeqRaw: string,
  querySeqRaw: string,
  options = { match: 2, mismatch: -1, gap: -2 }
): {
  score: number;
  alignedRef: string;
  alignedQuery: string;
  matchLine: string;
  refStart: number;
  matchedBases: number;
  mismatches: number;
  gaps: number;
  identityPercent: number;
  similarityPercent: number;
  coveragePercent: number;
  variantsDetected: AlignmentMismatch[];
} {
  const ref = refSeqRaw.toUpperCase().replace(/[^ACGTN]/g, '').slice(0, 600);
  const query = querySeqRaw.toUpperCase().replace(/[^ACGTN]/g, '').slice(0, 600);
  const m = ref.length;
  const n = query.length;

  if (m === 0 || n === 0) {
    return {
      score: 0,
      alignedRef: '',
      alignedQuery: '',
      matchLine: '',
      refStart: 0,
      matchedBases: 0,
      mismatches: 0,
      gaps: 0,
      identityPercent: 0,
      similarityPercent: 0,
      coveragePercent: 0,
      variantsDetected: [],
    };
  }

  const H: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  const trace: Uint8Array[] = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1)); // 1=diag, 2=up(del), 3=left(ins)

  let maxScore = 0;
  let maxI = 0;
  let maxJ = 0;

  for (let i = 1; i <= m; i++) {
    const refBase = ref[i - 1];
    const rowH = H[i];
    const prevH = H[i - 1];
    const rowT = trace[i];
    for (let j = 1; j <= n; j++) {
      const qBase = query[j - 1];
      const diag = prevH[j - 1] + (refBase === qBase ? options.match : options.mismatch);
      const up = prevH[j] + options.gap;
      const left = rowH[j - 1] + options.gap;

      let best = 0;
      let dir = 0;
      if (diag >= up && diag >= left && diag > 0) {
        best = diag;
        dir = 1;
      } else if (up >= left && up > 0) {
        best = up;
        dir = 2;
      } else if (left > 0) {
        best = left;
        dir = 3;
      }
      rowH[j] = best;
      rowT[j] = dir;
      if (best > maxScore) {
        maxScore = best;
        maxI = i;
        maxJ = j;
      }
    }
  }

  let i = maxI;
  let j = maxJ;
  let alignedRef = '';
  let alignedQuery = '';

  while (i > 0 && j > 0 && H[i][j] > 0) {
    const dir = trace[i][j];
    if (dir === 1) {
      alignedRef = ref[i - 1] + alignedRef;
      alignedQuery = query[j - 1] + alignedQuery;
      i--;
      j--;
    } else if (dir === 2) {
      alignedRef = ref[i - 1] + alignedRef;
      alignedQuery = '-' + alignedQuery;
      i--;
    } else if (dir === 3) {
      alignedRef = '-' + alignedRef;
      alignedQuery = query[j - 1] + alignedQuery;
      j--;
    } else {
      break;
    }
  }

  const refStart = i + 1;
  let matchLine = '';
  let matchedBases = 0;
  let mismatches = 0;
  let gaps = 0;
  const variantsDetected: AlignmentMismatch[] = [];
  let refPosCounter = refStart;

  for (let k = 0; k < alignedRef.length; k++) {
    const r = alignedRef[k];
    const q = alignedQuery[k];
    if (r === q) {
      matchLine += '|';
      matchedBases++;
      refPosCounter++;
    } else if (r === '-') {
      matchLine += ' ';
      gaps++;
      variantsDetected.push({
        position: refPosCounter,
        refBase: '-',
        queryBase: q,
        type: 'insertion',
      });
    } else if (q === '-') {
      matchLine += ' ';
      gaps++;
      variantsDetected.push({
        position: refPosCounter,
        refBase: r,
        queryBase: '-',
        type: 'deletion',
      });
      refPosCounter++;
    } else {
      matchLine += '.';
      mismatches++;
      variantsDetected.push({
        position: refPosCounter,
        refBase: r,
        queryBase: q,
        type: 'substitution',
      });
      refPosCounter++;
    }
  }

  const alignedLen = alignedRef.length;
  const identityPercent = alignedLen > 0 ? Number(((matchedBases / alignedLen) * 100).toFixed(2)) : 0;
  const similarityPercent =
    alignedLen > 0 ? Number((((matchedBases + mismatches * 0.25) / alignedLen) * 100).toFixed(2)) : 0;
  const coveragePercent =
    query.length > 0 ? Number((Math.min(1, (alignedLen - gaps) / query.length) * 100).toFixed(2)) : 0;

  return {
    score: maxScore,
    alignedRef,
    alignedQuery,
    matchLine,
    refStart,
    matchedBases,
    mismatches,
    gaps,
    identityPercent,
    similarityPercent,
    coveragePercent,
    variantsDetected: variantsDetected.slice(0, 40),
  };
}

export function matchAgainstReferenceStore(
  parsed: ParsedDataset,
  referenceStore: ReferenceGeneRecord[]
): SequenceAlignmentResult[] {
  const results: SequenceAlignmentResult[] = [];

  if (parsed.sequence && (parsed.moleculeType === 'DNA' || parsed.moleculeType === 'RNA')) {
    const revComp = reverseComplement(parsed.sequence);
    for (const ref of referenceStore) {
      const fwd = smithWatermanAlign(ref.referenceSequence, parsed.sequence);
      const rev = smithWatermanAlign(ref.referenceSequence, revComp);
      const useRev = rev.score > fwd.score;
      const best = useRev ? rev : fwd;

      if (best.score > 0 && best.alignedRef.length >= 8) {
        results.push({
          referenceId: ref.id,
          geneSymbol: ref.geneSymbol,
          refSeqAccession: ref.refSeqAccession,
          chromosome: ref.chromosome,
          title: `${ref.geneSymbol} — ${ref.fullName}`,
          identityPercent: best.identityPercent,
          similarityPercent: best.similarityPercent,
          alignmentScore: best.score,
          matchedBases: best.matchedBases,
          mismatches: best.mismatches,
          gaps: best.gaps,
          alignedLength: best.alignedRef.length,
          coveragePercent: best.coveragePercent,
          alignedRef: best.alignedRef,
          alignedQuery: best.alignedQuery,
          matchLine: best.matchLine,
          variantsDetected: best.variantsDetected,
          method: 'smith-waterman',
          isStrandReverseComplement: useRev,
        });
      }
    }
    results.sort((a, b) => b.alignmentScore - a.alignmentScore || b.identityPercent - a.identityPercent);
    return results.slice(0, 4);
  }

  // Identifier / VCF / Gene matching against reference store
  const queryGenes = new Set(parsed.geneSymbols.map((g) => g.toUpperCase()));
  const queryRs = new Set(parsed.rsIds.map((r) => r.toLowerCase()));
  const queryHgvs = parsed.variants.map((v) => (v.hgvs ?? '').toLowerCase()).filter(Boolean);

  for (const ref of referenceStore) {
    let score = 0;
    if (queryGenes.has(ref.geneSymbol.toUpperCase())) score += 80;
    for (const kv of ref.keyVariants) {
      if (kv.rsid && queryRs.has(kv.rsid.toLowerCase())) score += 100;
      if (queryHgvs.some((h) => kv.hgvs.toLowerCase().includes(h) || h.includes(kv.label.toLowerCase()))) {
        score += 60;
      }
    }
    if (score > 0) {
      results.push({
        referenceId: ref.id,
        geneSymbol: ref.geneSymbol,
        refSeqAccession: ref.refSeqAccession,
        chromosome: ref.chromosome,
        title: `${ref.geneSymbol} — ${ref.fullName}`,
        identityPercent: Math.min(100, Number((94 + Math.min(5.9, score / 35)).toFixed(2))),
        similarityPercent: 100,
        alignmentScore: score,
        matchedBases: ref.referenceSequence.length,
        mismatches: parsed.variants.length,
        gaps: 0,
        alignedLength: ref.referenceSequence.length,
        coveragePercent: 100,
        alignedRef: ref.referenceSequence.slice(0, 120),
        alignedQuery: ref.referenceSequence.slice(0, 120),
        matchLine: '|'.repeat(Math.min(120, ref.referenceSequence.length)),
        variantsDetected: ref.keyVariants
          .filter(
            (kv) =>
              (kv.rsid && queryRs.has(kv.rsid.toLowerCase())) ||
              queryHgvs.some((h) => kv.hgvs.toLowerCase().includes(h))
          )
          .map((kv) => ({
            position: kv.positionInRef,
            refBase: kv.refBase,
            queryBase: kv.altBase,
            type: kv.refBase.length !== kv.altBase.length ? 'deletion' : 'substitution',
          })),
        method: 'variant-lookup',
      });
    }
  }

  results.sort((a, b) => b.alignmentScore - a.alignmentScore);
  return results.slice(0, 4);
}
