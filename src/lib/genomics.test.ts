import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignSequences,
  computeShannonEntropy,
  countConsecutiveCagRepeats,
  detectDatasetFormat,
  matchDatasetToReferences,
  parseGeneticDataset,
  sanitizeExternalUrl,
  translateDnaToProtein,
} from './genomics';
import { HUMAN_REFERENCE_GENES, SAMPLE_DATASETS } from '../data/referenceDb';

test('detectDatasetFormat accurately identifies FASTA, DNA, RNA, VCF, protein, and identifier inputs', () => {
  assert.equal(detectDatasetFormat('>seq1\nATGGTGCATCTGACTCCTGAG'), 'fasta');
  assert.equal(detectDatasetFormat('ATGGTGCATCTGACTCCTGAGGAGAAG'), 'dna');
  assert.equal(detectDatasetFormat('AUGGUGCAUCUGACUCCUGAGGAGAAG'), 'rna');
  assert.equal(detectDatasetFormat('MVHLTPEEKSAVTALWGKVNVDEVGGEAL'), 'protein');
  assert.equal(detectDatasetFormat('chr11\t5227002\trs334\tT\tA\t99\tPASS\t.'), 'vcf');
  assert.equal(detectDatasetFormat('rs113993960'), 'identifier');
  assert.equal(detectDatasetFormat('NM_000518.5'), 'identifier');
});

test('parseGeneticDataset computes GC%, molecular weight, and codon translation accurately', () => {
  const parsed = parseGeneticDataset('>HBB_wt\nATGGTGCATCTGACTCCTGAG\n');
  assert.equal(parsed.format, 'fasta');
  assert.equal(parsed.header, 'HBB_wt');
  assert.equal(parsed.length, 21);
  assert.equal(parsed.baseCounts.A, 4);
  assert.equal(parsed.baseCounts.T, 6);
  assert.equal(parsed.baseCounts.G, 6);
  assert.equal(parsed.baseCounts.C, 5);
  assert.equal(parsed.gcContent, Number((((6 + 5) / 21) * 100).toFixed(2)));
  assert.equal(parsed.translatedProtein, 'MVHLTPE');
  assert.ok(parsed.molecularWeightDa > 5000);
  assert.ok(parsed.complexityScore > 1.8);
});

test('translateDnaToProtein translates HBB Sickle Cell mutation GAG -> GTG (E -> V)', () => {
  const wt = translateDnaToProtein('ATGGTGCATCTGACTCCTGAGGAGAAG');
  const mut = translateDnaToProtein('ATGGTGCATCTGACTCCTGTGGAGAAG');
  assert.equal(wt, 'MVHLTPEEK');
  assert.equal(mut, 'MVHLTPVEK');
});

test('countConsecutiveCagRepeats counts HTT exon 1 expansions', () => {
  const repeat42 = 'ATGGCGACC' + 'CAG'.repeat(42) + 'CAACCG';
  assert.equal(countConsecutiveCagRepeats(repeat42), 42);
  assert.equal(countConsecutiveCagRepeats('ATGGTGCATCTGACTCCTGAG'), null);
});

test('alignSequences finds exact single-nucleotide substitution in HBB rs334', () => {
  const hbb = HUMAN_REFERENCE_GENES.find((g) => g.symbol === 'HBB')!;
  const query = hbb.referenceSequence.slice(0, 19) + 'T' + hbb.referenceSequence.slice(20);
  const aln = alignSequences(query, hbb.referenceSequence);
  assert.equal(aln.mismatches, 1);
  assert.equal(aln.gaps, 0);
  assert.ok(aln.identityPercent > 98);
});

test('matchDatasetToReferences detects HBB Sickle Cell rs334 and CFTR deltaF508 accurately', () => {
  const hbbPreset = SAMPLE_DATASETS.find((p) => p.id === 'hbb-rs334')!;
  const hbbParsed = parseGeneticDataset(hbbPreset.dataset);
  const hbbMatch = matchDatasetToReferences(hbbParsed, HUMAN_REFERENCE_GENES);
  assert.equal(hbbMatch.matchedGene?.symbol, 'HBB');
  assert.ok(hbbMatch.best!.mismatches >= 1);
  assert.ok(hbbMatch.best!.matchedKnownVariants.some((v) => v.rsId === 'rs334'));

  const cftrPreset = SAMPLE_DATASETS.find((p) => p.id === 'cftr-f508del')!;
  const cftrParsed = parseGeneticDataset(cftrPreset.dataset);
  const cftrMatch = matchDatasetToReferences(cftrParsed, HUMAN_REFERENCE_GENES);
  assert.equal(cftrMatch.matchedGene?.symbol, 'CFTR');
  assert.ok(cftrMatch.best!.gaps >= 3);
  assert.ok(cftrMatch.best!.matchedKnownVariants.some((v) => v.rsId === 'rs113993960'));
});

test('matchDatasetToReferences flags HTT CAG repeat expansion when >= 36 repeats', () => {
  const httPreset = SAMPLE_DATASETS.find((p) => p.id === 'htt-cag')!;
  const httParsed = parseGeneticDataset(httPreset.dataset);
  const httMatch = matchDatasetToReferences(httParsed, HUMAN_REFERENCE_GENES);
  assert.equal(httMatch.matchedGene?.symbol, 'HTT');
  assert.equal(httMatch.best?.isRepeatExpansion, true);
  assert.ok((httMatch.best?.repeatCount ?? 0) >= 36);
});

test('computeShannonEntropy and sanitizeExternalUrl handle edge cases safely', () => {
  assert.equal(computeShannonEntropy('AAAA'), 0);
  assert.equal(computeShannonEntropy('ACGT'), 2);
  assert.equal(sanitizeExternalUrl('https://pubchem.ncbi.nlm.nih.gov/compound/3657'), 'https://pubchem.ncbi.nlm.nih.gov/compound/3657');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl(''), null);
});
